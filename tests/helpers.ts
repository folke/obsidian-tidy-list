import type {
  CachedMetadata,
  HeadingCache,
  ListItemCache,
  Pos,
  SectionCache,
  TagCache,
} from "obsidian"

/** Synthetic metadata for small test examples, not an Obsidian Markdown parser.
 * Supports ATX headings and contiguous conventional lists with indented continuations.
 * Parent links use marker content columns (tabs advance to four-column stops), not
 * arbitrary increases in indentation. Loose lists and Markdown normalization still
 * require captured caches; this intentionally is not a general Markdown parser.
 * Real-world Markdown behavior is covered separately by captured Obsidian metadata.
 */
export function simpleCache(text: string): CachedMetadata {
  const lines = text.split(/\r?\n/u)
  const offsets: number[] = []
  let offset = 0
  for (const line of lines) {
    offsets.push(offset)
    offset += line.length + (text.slice(offset + line.length).startsWith("\r\n") ? 2 : 1)
  }
  const position = (start: number, end = start, col = 0): Pos => ({
    start: { line: start, col, offset: (offsets[start] ?? 0) + col },
    end: {
      line: end,
      col: lines[end]?.length ?? 0,
      offset: (offsets[end] ?? 0) + (lines[end]?.length ?? 0),
    },
  })
  const headings: HeadingCache[] = []
  const listItems: ListItemCache[] = []
  const tags: TagCache[] = []
  const sections: SectionCache[] = []
  let listStart: number | undefined
  let listEnd = 0
  const ancestors: { item: ListItemCache; contentColumn: number }[] = []
  const column = (prefix: string) => {
    let col = 0
    for (const char of prefix) col += char === "\t" ? 4 - (col % 4) : 1
    return col
  }
  const closeList = () => {
    if (listStart !== undefined)
      sections.push({ type: "list", position: position(listStart, listEnd) })
    listStart = undefined
    ancestors.length = 0
  }
  for (const [lineNumber, line] of lines.entries()) {
    // Basic synthetic tag positions only; real Markdown tag recognition belongs to Obsidian.
    for (const match of line.matchAll(/(^|[\s([{])(?<tag>#[\p{L}\p{M}\p{N}_/-]+)/gu)) {
      const tag = match.groups?.tag
      if (!tag) continue
      const col = match.index + (match[1]?.length ?? 0)
      tags.push({
        tag,
        position: {
          start: { line: lineNumber, col, offset: (offsets[lineNumber] ?? 0) + col },
          end: {
            line: lineNumber,
            col: col + tag.length,
            offset: (offsets[lineNumber] ?? 0) + col + tag.length,
          },
        },
      })
    }
    const marker = /^(\s*)(?:[-+*]|\d+[.)])[ \t]+/u.exec(line)
    const task = marker && /^\[([^\r\n])\][ \t]+/u.exec(line.slice(marker[0].length))
    if (marker) {
      listStart ??= lineNumber
      listEnd = lineNumber
      const indent = column(marker[1] ?? "")
      while (ancestors.length && indent < ancestors[ancestors.length - 1]!.contentColumn)
        ancestors.pop()
      const parent = ancestors.at(-1)?.item
      const item: ListItemCache = {
        parent: parent?.position.start.line ?? -(listStart + 1),
        position: position(lineNumber, lineNumber, marker[1]?.length ?? 0),
        ...(task?.[1] === undefined ? {} : { task: task[1] }),
      }
      listItems.push(item)
      ancestors.push({ item, contentColumn: column(marker[0]) })
      continue
    }
    if (listStart !== undefined && /^\s+\S/u.test(line)) {
      listEnd = lineNumber
      const last = listItems.at(-1)
      if (last) last.position.end = position(lineNumber).end
      continue
    }
    closeList()
    const heading = /^(#{1,6}) (.+)$/u.exec(line)
    if (heading)
      headings.push({
        level: heading[1]?.length ?? 1,
        heading: heading[2] ?? "",
        position: position(lineNumber),
      })
  }
  closeList()
  return { headings, listItems, sections, tags }
}
