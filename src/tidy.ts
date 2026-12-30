import type { CachedMetadata, HeadingCache, ListItemCache, SectionCache, TagCache } from "obsidian"

import type { Destination, Rule, Rules } from "./config.ts"

interface Item {
  ordered: boolean
  start: number
  end: number
  symbol?: string
  children: Item[]
  rank: number
  rule?: Rule
  priority: number
  due: string
}

interface ParsedItem {
  cached: ListItemCache
  item: Item
  parent?: ParsedItem
}

interface List {
  acceptsTasks: boolean
  start: number
  end: number
  items: Item[]
  gaps: Piece[][]
}

interface Heading {
  level: number
  title: string
  start: number
  end: number
  parent?: Heading
}

interface Edit {
  start: number
  end: number
  pieces: Piece[]
}

/** A source-backed piece retains its identity even when identical text moves. */
interface Piece {
  text: string
  source?: number
  priority: number
}

const PRIORITIES = ["🔺", "⏫", "🔼", "", "🔽", "⏬"]

function lineStarts(text: string): number[] {
  const starts = [0]
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "\n") starts.push(index + 1)
  }
  return starts
}

function lineEnd(text: string, start: number): number {
  const end = text.indexOf("\n", start)
  if (end === -1) return text.length
  return end > start && text[end - 1] === "\r" ? end - 1 : end
}

function headingsFromCache(cache: readonly HeadingCache[], length: number): Heading[] {
  const headings: Heading[] = []
  const stack: Heading[] = []
  for (const entry of cache) {
    while (stack.length && (stack[stack.length - 1]?.level ?? 0) >= entry.level) {
      const closed = stack.pop()
      if (closed) closed.end = entry.position.start.offset
    }
    const heading: Heading = {
      end: length,
      level: entry.level,
      parent: stack[stack.length - 1],
      start: entry.position.start.offset,
      title: entry.heading,
    }
    headings.push(heading)
    stack.push(heading)
  }
  return headings
}

function scopeAt(headings: Heading[], offset: number, level: number): Heading | undefined {
  let scope: Heading | undefined
  for (const heading of headings) {
    if (heading.start <= offset && offset < heading.end && heading.level < level) scope = heading
  }
  return scope
}

function targetFor(
  destination: Destination,
  offset: number,
  headings: Heading[]
): Heading | undefined {
  const scope = scopeAt(headings, offset, destination.level)
  const matches = headings.filter(
    (heading) =>
      heading.level === destination.level &&
      heading.title === destination.title &&
      scopeAt(headings, heading.start, destination.level) === scope
  )
  return matches.length === 1 ? matches[0] : undefined
}

function listsFromCache(
  text: string,
  sections: readonly SectionCache[],
  items: readonly ListItemCache[],
  tags: readonly TagCache[],
  rules: Rules
): List[] {
  const tagsByLine = new Map<number, Set<string>>()
  for (const tag of tags) {
    const line = tag.position.start.line
    const lineTags = tagsByLine.get(line) ?? new Set<string>()
    lineTags.add(tag.tag.toLowerCase())
    tagsByLine.set(line, lineTags)
  }
  const starts = lineStarts(text)
  const lists: List[] = []
  for (const section of sections) {
    if (section.type !== "list") continue
    const sectionItems = items.filter(
      (item) =>
        item.position.start.offset >= section.position.start.offset &&
        item.position.start.offset <= section.position.end.offset
    )
    // Markdown can start a nested list on its parent's line (`- - [ ] task`).
    // Our movable blocks are line-based: shared start lines would overlap and
    // duplicate text. Leave that whole list alone rather than split its blocks.
    const startLines = new Set(sectionItems.map((item) => item.position.start.line))
    if (startLines.size !== sectionItems.length) continue
    const roots: Item[] = []
    const parsed = new Map<number, ParsedItem>()
    const groups = new Map<string, ParsedItem | undefined>()
    let safe = true
    for (const cached of sectionItems) {
      const start = starts[cached.position.start.line]
      if (start === undefined) {
        safe = false
        break
      }
      const firstLine = text.slice(start, lineEnd(text, start))
      // Restrict mutations to actual list markers, not tasks inside quotes or code.
      const marker = /^([ \t]*)([-+*]|\d+[.)])(?:[ \t]+|$)/.exec(firstLine)
      if (!marker) {
        safe = false
        break
      }
      let parent: ParsedItem | undefined
      if (cached.parent >= 0) {
        // Zero is a valid parent: the outer item can start on the first line.
        parent = parsed.get(cached.parent)
        if (!parent || parent.cached.position.start.line >= cached.position.start.line) {
          safe = false
          break
        }
      } else {
        // Negative parents identify list groups, not always the enclosing item.
        // Obsidian normalizes sibling indentation in start.col, unlike raw source
        // spaces. Including that parsed column disambiguates group-key collisions.
        const group = `${cached.parent}:${cached.position.start.col}`
        if (groups.has(group)) parent = groups.get(group)
        else {
          parent = [...parsed.values()]
            .reverse()
            .find(
              (candidate) =>
                candidate.cached.position.start.col < cached.position.start.col &&
                candidate.cached.position.end.offset >= cached.position.start.offset
            )
          if (!parent && cached.position.start.col !== section.position.start.col) {
            safe = false
            break
          }
          groups.set(group, parent)
        }
      }
      const prioritySymbol = PRIORITIES.find(
        (symbol) => symbol !== "" && firstLine.includes(symbol)
      )
      const due = /📅\s+(\d{4}-\d{2}-\d{2})(?!\d)/u.exec(firstLine)?.[1] ?? ""
      const lineTags = tagsByLine.get(cached.position.start.line)
      const ordered = /^\d/u.test(marker[2] ?? "")
      const rule = ordered
        ? undefined
        : rules.find(
            (candidate) =>
              candidate.symbol === cached.task && candidate.tags.every((tag) => lineTags?.has(tag))
          )
      const item: Item = {
        children: [],
        due,
        end: lineEnd(text, starts[cached.position.end.line] ?? cached.position.end.offset),
        ordered,
        priority: prioritySymbol ? PRIORITIES.indexOf(prioritySymbol) : 3,
        rank: rule?.rank ?? -1,
        rule,
        start,
        symbol: cached.task,
      }
      if (parent) parent.item.children.push(item)
      else roots.push(item)
      // Explicit links remain useful when a cached span omits its descendants.
      for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
        ancestor.item.end = Math.max(ancestor.item.end, item.end)
      }
      parsed.set(cached.position.start.line, { cached, item, parent })
    }
    if (!safe || !roots.length) continue
    const sectionStart = starts[section.position.start.line] ?? section.position.start.offset
    const sectionEnd = lineEnd(
      text,
      starts[section.position.end.line] ?? section.position.end.offset
    )
    if (!coveredItems(text, roots, sectionStart, sectionEnd, true)) continue
    lists.push({
      acceptsTasks: roots.some((item) => !item.ordered),
      end: sectionEnd,
      gaps: roots
        .slice(1)
        .map((item, index) => sourcePieces(text, roots[index]?.end ?? item.start, item.start)),
      items: roots,
      start: sectionStart,
    })
  }
  return lists
}

/** Unmodeled root text would be discarded when a list is rebuilt or routed. */
function coveredItems(
  text: string,
  items: Item[],
  start: number,
  end: number,
  complete = false
): boolean {
  if (start < 0 || end < start || end > text.length) return false
  let previous = start
  for (const item of items) {
    if (item.start < previous || item.end < item.start || item.end > end) return false
    if (complete && text.slice(previous, item.start).trim()) return false
    if (!coveredItems(text, item.children, item.start, item.end)) return false
    previous = item.end
  }
  return !complete || !text.slice(previous, end).trim()
}

function compareItems(left: Item, right: Item): number {
  const rank = left.rank - right.rank || left.priority - right.priority
  if (rank) return rank
  if (left.due === right.due) return 0
  if (!left.due) return 1
  if (!right.due) return -1
  return left.due.localeCompare(right.due)
}

function sortRuns(items: Item[], text: string, original: Item[] = items): Item[] {
  const result: Item[] = []
  let run: Item[] = []
  const flush = () => {
    result.push(...[...run].sort(compareItems))
    run = []
  }
  for (const item of items) {
    const previous = run[run.length - 1]
    const previousIndex = previous ? original.indexOf(previous) : -1
    if (
      previous &&
      previousIndex !== -1 &&
      original[previousIndex + 1] === item &&
      text.slice(previous.end, item.start).trim()
    )
      flush()
    if (item.rank < 0) {
      flush()
      result.push(item)
    } else run.push(item)
  }
  flush()
  return result
}

function sourcePieces(text: string, start: number, end: number, priority = 0): Piece[] {
  return end > start ? [{ priority, source: start, text: text.slice(start, end) }] : []
}

function inserted(text: string): Piece[] {
  return text ? [{ priority: 0, text }] : []
}

function slicePieces(pieces: Piece[], start: number, end: number): Piece[] {
  const result: Piece[] = []
  let offset = 0
  for (const piece of pieces) {
    const from = Math.max(start - offset, 0)
    const to = Math.min(end - offset, piece.text.length)
    if (from < to)
      result.push({
        ...piece,
        source: piece.source === undefined ? undefined : piece.source + from,
        text: piece.text.slice(from, to),
      })
    offset += piece.text.length
    if (offset >= end) break
  }
  return result
}

function applyEdits(pieces: Piece[], length: number, edits: Edit[]): Piece[] {
  const result: Piece[] = []
  let offset = 0
  // Stable ordering also preserves the existing insertion/replacement boundary behavior.
  for (const edit of [...edits].sort((left, right) => left.start - right.start)) {
    result.push(...slicePieces(pieces, offset, edit.start), ...edit.pieces)
    offset = edit.end
  }
  result.push(...slicePieces(pieces, offset, length))
  return result
}

function mappedResult(pieces: Piece[], source: string) {
  let target = 0
  const spans = pieces
    .flatMap((piece) => {
      const start = target
      target += piece.text.length
      return piece.source === undefined
        ? []
        : [
            {
              end: piece.source + piece.text.length,
              priority: piece.priority,
              start: piece.source,
              target: start,
            },
          ]
    })
    .sort((left, right) => left.start - right.start)
  // Sorting may replace whitespace separators, but it must preserve every other
  // source character exactly once. Fail closed even if malformed cache ranges or
  // a future edit bug escaped the per-list checks above.
  let covered = 0
  let intact = true
  for (const span of spans) {
    if (span.start < covered || source.slice(covered, span.start).trim()) {
      intact = false
      break
    }
    covered = span.end
  }
  if (
    !intact ||
    source.slice(covered).trim() ||
    pieces.some((piece) => piece.source === undefined && piece.text.trim())
  ) {
    return {
      mapOffset: (offset: number) => Math.max(0, Math.min(source.length, offset)),
      text: source,
    }
  }
  return {
    mapOffset: (offset: number): number => {
      offset = Math.max(0, Math.min(source.length, offset))
      // Both code units of CRLF belong to the preceding line, not the next
      // item's separator slot. Normal editor EOL positions point at the CR.
      const crlf = source[offset] === "\n" && source[offset - 1] === "\r" ? 1 : 0
      offset -= crlf
      const mapped = (position: number) => Math.min(target, position + crlf)
      let low = 0
      let high = spans.length
      while (low < high) {
        const middle = (low + high) >>> 1
        if (spans[middle]!.start <= offset) low = middle + 1
        else high = middle
      }
      const current = spans[low - 1]
      const previous = spans[low - 2]
      // Task endpoints beat stationary separators. Deeper child blocks beat their
      // parent's adjacent fragments; EOL therefore has left affinity, while the
      // next line's first character follows that next item.
      let match = current && offset <= current.end ? current : undefined
      if (offset === previous?.end && (!match || previous.priority > match.priority))
        match = previous
      if (match) return mapped(match.target + offset - match.start)
      const next = spans[low]
      // Removed whitespace has no identity: clamp to the nearest surviving edge.
      if (current && (!next || offset - current.end <= next.start - offset))
        return mapped(current.target + current.end - current.start)
      return mapped(next?.target ?? 0)
    },
    text: pieces.map((piece) => piece.text).join(""),
  }
}

/** Reorders source blocks using metadata from the exact same Markdown snapshot. */
export function tidy(text: string, cache: CachedMetadata, rules: Rules): string {
  return tidyWithMapping(text, cache, rules).text
}

/** Returns source-identity cursor mapping, using O(blocks) spans rather than characters. */
export function tidyWithMapping(
  text: string,
  cache: CachedMetadata,
  rules: Rules
): { text: string; mapOffset: (offset: number) => number } {
  const newline = text.includes("\r\n") ? "\r\n" : "\n"
  const headings = headingsFromCache(cache.headings ?? [], text.length)
  const lists = listsFromCache(
    text,
    cache.sections ?? [],
    cache.listItems ?? [],
    cache.tags ?? [],
    rules
  )
  const destinations = rules.flatMap((rule) => (rule.destination ? [rule.destination] : []))
  const configured = (heading: Heading) =>
    destinations.some(
      (destination) => destination.level === heading.level && destination.title === heading.title
    )
  const within = (list: List, heading: Heading) =>
    list.start > heading.start && list.start < heading.end
  const containedInDestination = (list: List) =>
    headings.some((heading) => configured(heading) && within(list, heading))
  const originalItems = new Map(lists.map((list) => [list, [...list.items]]))
  const incoming = new Map<Heading, Item[]>()
  const arrivals = new Map<List, Item[]>()

  // Route only original root items. Nested lists are handled exclusively by rendering.
  for (const list of lists) {
    for (const item of originalItems.get(list) ?? []) {
      if (item.rank < 0 || item.symbol === undefined) continue
      const rule = item.rule
      let targetList: List | undefined
      let targetHeading: Heading | undefined
      if (rule?.destination) {
        targetHeading = targetFor(rule.destination, item.start, headings)
        if (!targetHeading || within(list, targetHeading)) continue
        // Only use a list directly in the destination, not inside a child section.
        const destinationHeading = targetHeading
        targetList = lists.find(
          (candidate) =>
            candidate.acceptsTasks &&
            within(candidate, destinationHeading) &&
            !headings.some(
              (heading) =>
                heading.start > destinationHeading.start &&
                heading.start < candidate.start &&
                candidate.start < heading.end
            )
        )
      } else {
        const source = [...headings]
          .reverse()
          .find((heading) => configured(heading) && within(list, heading))
        if (!source) continue
        const scope = scopeAt(headings, source.start, source.level)
        targetList = lists.find(
          (candidate) =>
            candidate.acceptsTasks &&
            !containedInDestination(candidate) &&
            scopeAt(headings, candidate.start, source.level) === scope &&
            (candidate.items.some((candidateItem) => candidateItem.symbol !== undefined) ||
              arrivals.has(candidate))
        )
        if (!targetList) continue
      }
      list.items = list.items.filter((candidate) => candidate !== item)
      if (targetList) {
        const pending = arrivals.get(targetList) ?? []
        pending.push(item)
        arrivals.set(targetList, pending)
      } else if (targetHeading) {
        const pending = incoming.get(targetHeading) ?? []
        pending.push(item)
        incoming.set(targetHeading, pending)
      }
    }
  }

  // Prepend once per destination so source order is preserved within each batch.
  for (const [list, items] of arrivals) list.items = [...items, ...list.items]

  const renderItem = (item: Item, depth = 1): Piece[] => {
    const pieces = sourcePieces(text, item.start, item.end, depth)
    if (!item.children.length) return pieces
    const sorted = sortRuns(item.children, text)
    const edits = item.children.map((child, index) => ({
      end: child.end - item.start,
      pieces: renderItem(sorted[index] ?? child, depth + 1),
      start: child.start - item.start,
    }))
    return applyEdits(pieces, item.end - item.start, edits)
  }

  const edits: Edit[] = lists.map((list) => {
    const original = originalItems.get(list) ?? []
    const sorted = sortRuns(list.items, text, original)
    const unchangedCount = sorted.length === original.length
    return {
      end: list.end,
      pieces: sorted.flatMap((item, index) => {
        const gap = unchangedCount ? (list.gaps[index - 1] ?? inserted(newline)) : inserted(newline)
        return [...(index ? gap : []), ...renderItem(item)]
      }),
      start: list.start,
    }
  })
  for (const [heading, items] of incoming) {
    // Append at the end of the heading's own content, before any child heading.
    const child = headings.find((candidate) => candidate.parent === heading)
    const end = child?.start ?? heading.end
    // Reuse the section's trailing blank lines rather than appending a new list
    // after them. Otherwise each round-trip leaves another separator behind.
    const trailing = /(?:\r?\n[ \t]*)+$/.exec(text.slice(heading.start, end))
    const start = end - (trailing?.[0].length ?? 0)
    edits.push({
      end,
      pieces: [
        ...inserted(newline + newline),
        ...sortRuns(items, text, []).flatMap((item, index) => [
          ...(index ? inserted(newline) : []),
          ...renderItem(item),
        ]),
        ...inserted(newline + (end < text.length ? newline : "")),
      ],
      start,
    })
  }
  return mappedResult(applyEdits(sourcePieces(text, 0, text.length), text.length, edits), text)
}
