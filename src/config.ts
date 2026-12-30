export const DEFAULT_ORDER = ["[/]", "[ ]", "[x]", "[-]"]

export interface Destination {
  level: number
  title: string
}

export interface Rule {
  symbol: string
  tags: readonly string[]
  rank: number
  destination?: Destination
}

export type Rules = readonly Rule[]

export function parseOrder(value: unknown): Rules {
  if (!Array.isArray(value)) throw new Error("tidy-list must be a list of symbols and headings.")

  const explicit: Rule[] = []
  const seen = new Set<string>()
  let destination: Destination | undefined
  for (const entry of value as unknown[]) {
    if (typeof entry !== "string") throw new Error("Each tidy-list entry must be text.")
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(entry.trim())
    if (heading?.[1] && heading[2]) {
      destination = { level: heading[1].length, title: heading[2] }
      continue
    }

    const checkbox = /^\[([^\r\n])\](?:[ \t]+(.+))?$/u.exec(entry.trim())
    const symbol = checkbox?.[1]
    if (symbol === undefined) throw new Error(`Invalid tidy-list entry: ${entry}`)
    const tags = checkbox?.[2]?.split(/\s+/u).map((tag) => tag.toLowerCase()) ?? []
    if (
      tags.some((tag) => !/^#[\p{L}\p{M}\p{N}_/-]+$/u.test(tag) || !/[\p{L}\p{M}_/-]/u.test(tag))
    ) {
      throw new Error(`Invalid tags in tidy-list entry: ${entry}`)
    }
    const normalized = [...new Set(tags)].sort()
    const key = JSON.stringify([symbol, normalized])
    if (seen.has(key)) throw new Error(`Duplicate checkbox rule: ${entry}`)
    seen.add(key)
    explicit.push({ destination, rank: explicit.length, symbol, tags: normalized })
  }

  const bare = new Set(explicit.filter((rule) => !rule.tags.length).map((rule) => rule.symbol))
  const lastTagged = new Map(explicit.map((rule, index) => [rule.symbol, index]))
  const rules: Rule[] = []
  for (const [index, rule] of explicit.entries()) {
    rules.push({ ...rule, rank: rules.length })
    if (rule.tags.length && !bare.has(rule.symbol) && lastTagged.get(rule.symbol) === index) {
      rules.push({ ...rule, rank: rules.length, tags: [] })
    }
  }
  return rules
}
