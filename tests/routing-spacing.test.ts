import { expect, test } from "bun:test"

import { parseOrder } from "../src/config.ts"
import { tidy } from "../src/tidy.ts"
import { simpleCache } from "./helpers.ts"

const rules = parseOrder(["## Watching", "[/]", "## To Watch", "[ ]"])
const run = (text: string) => tidy(text, simpleCache(text), rules)

test.each(["\n", "\r\n"])(
  "repeated section round-trips do not accumulate blank lines: %p",
  (newline) => {
    let text = ["## Watching", "", "- [/] Arrival", "", "## To Watch", ""].join(newline)
    const lengths: number[] = []
    for (let index = 0; index < 12; index++) {
      text = run(text.replace("- [/] Arrival", "- [ ] Arrival"))
      text = run(text.replace("- [ ] Arrival", "- [/] Arrival"))
      lengths.push(text.length)
      expect(text.match(/Arrival/gu)).toHaveLength(1)
      expect(run(text)).toBe(text)
    }
    expect(new Set(lengths).size).toBe(1)
  }
)

test("reuses excessive existing whitespace when routing into an empty section", () => {
  const source = `## Watching\n${"\n".repeat(11)}## To Watch\n\n- [/] Arrival\n`
  const result = run(source)
  expect(result.startsWith("## Watching\n\n- [/] Arrival\n\n## To Watch\n")).toBe(true)
})

test("preserves prose and Markdown hard-break spaces above an arriving task", () => {
  const source = "## Watching\n\nKeep this.  \n\n\n## To Watch\n\n- [/] Arrival\n"
  const result = run(source)
  expect(result).toContain("## Watching\n\nKeep this.  \n\n- [/] Arrival\n\n## To Watch")
})

test("creates a separated list before child headings without growing the gap", () => {
  const source = "## Watching\n\n\n### Notes\nKeep me.\n\n## To Watch\n\n- [/] Arrival\n"
  expect(run(source)).toContain("## Watching\n\n- [/] Arrival\n\n### Notes\nKeep me.")
})
