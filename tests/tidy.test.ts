import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidy } from "../src/tidy.ts"
import capturedCache from "./fixtures/obsidian/task-blocks.cache.json"
import { simpleCache } from "./helpers.ts"

const scopedOrder = ["[/]", "[ ]", "### Completed", "[x]", "[-]"]
const run = (text: string, order: string[] = DEFAULT_ORDER) =>
  tidy(text, simpleCache(text), parseOrder(order))

describe("task sorting", () => {
  test("sorts the default status order and preserves stable equal-status order", () => {
    const source =
      "- [-] cancelled\n- [x] done\n- [ ] first open\n- [/] active\n- [ ] second open\n"
    expect(run(source)).toBe(
      "- [/] active\n- [ ] first open\n- [ ] second open\n- [x] done\n- [-] cancelled\n"
    )
  })

  test("sorts every priority with normal tasks above low priority", () => {
    const source =
      "- [ ] lowest ⏬\n- [ ] normal\n- [ ] medium 🔼\n- [ ] low 🔽\n- [ ] highest 🔺\n- [ ] high ⏫\n"
    expect(run(source)).toBe(
      "- [ ] highest 🔺\n- [ ] high ⏫\n- [ ] medium 🔼\n- [ ] normal\n- [ ] low 🔽\n- [ ] lowest ⏬\n"
    )
  })

  test("status precedes priority, and priority precedes due date", () => {
    const source =
      "- [x] done 🔺\n- [ ] normal 📅 2026-01-01\n- [ ] high ⏫ 📅 2027-01-01\n- [/] active ⏬\n"
    expect(run(source)).toBe(
      "- [/] active ⏬\n- [ ] high ⏫ 📅 2027-01-01\n- [ ] normal 📅 2026-01-01\n- [x] done 🔺\n"
    )
  })

  test("sorts due dates ascending, puts undated last, and keeps ties stable", () => {
    const source =
      "- [ ] undated first\n- [ ] later 📅 2027-02-01\n- [ ] first tie 📅 2027-01-01\n- [ ] second tie 📅 2027-01-01\n- [ ] undated second\n"
    expect(run(source)).toBe(
      "- [ ] first tie 📅 2027-01-01\n- [ ] second tie 📅 2027-01-01\n- [ ] later 📅 2027-02-01\n- [ ] undated first\n- [ ] undated second\n"
    )
  })

  test("unknown statuses and plain list notes divide independent sortable runs", () => {
    const source =
      "- [x] done A\n- [ ] open A\n- [?] unknown\n- [x] done B\n- [ ] open B\n- Plain note\n- [x] done C\n- [ ] open C\n"
    expect(run(source)).toBe(
      "- [ ] open A\n- [x] done A\n- [?] unknown\n- [ ] open B\n- [x] done B\n- Plain note\n- [ ] open C\n- [x] done C\n"
    )
  })

  test("sorts recursively while moving each complete subtree with its parent", () => {
    const source =
      "- [x] completed parent\n  Parent continuation\n  - [x] done child\n    - [x] grandchild\n  - [ ] open child\n- [ ] open parent\n  - [x] its child\n"
    expect(run(source)).toBe(
      "- [ ] open parent\n  - [x] its child\n- [x] completed parent\n  Parent continuation\n  - [ ] open child\n  - [x] done child\n    - [x] grandchild\n"
    )
  })

  test("preserves prose, unrelated sections, and independent lists", () => {
    const source =
      "Intro\n\n- [x] done\n- [ ] open\n\nA paragraph.\n\n- [-] cancelled\n- [/] active\n\n## End\nKeep this.\n"
    expect(run(source)).toBe(
      "Intro\n\n- [ ] open\n- [x] done\n\nA paragraph.\n\n- [/] active\n- [-] cancelled\n\n## End\nKeep this.\n"
    )
  })

  test.each(["\n", "\r\n"])(
    "preserves newline style %p and absence of trailing newline",
    (newline) => {
      const source = ["## Tasks", "", "- [x] done", "- [ ] open"].join(newline)
      const expected = ["## Tasks", "", "- [ ] open", "- [x] done"].join(newline)
      expect(run(source)).toBe(expected)
      expect(run(expected)).toBe(expected)
    }
  )

  test("does nothing without metadata instead of parsing arbitrary Markdown", () => {
    const source = "- [x] done\n- [ ] open\n"
    expect(tidy(source, {}, parseOrder(DEFAULT_ORDER))).toBe(source)
    expect(run(source, [])).toBe(source)
  })
})

describe("scoped section routing", () => {
  test("routes matching tasks only to the same nearest ancestor scope", () => {
    const source =
      "## Alpha\n### Todo\n- [x] alpha done\n- [ ] alpha open\n### Completed\n- [x] alpha existing\n## Beta\n### Todo\n- [x] beta done\n- [ ] beta open\n### Completed\n- [x] beta existing\n"
    expect(run(source, scopedOrder)).toBe(
      "## Alpha\n### Todo\n- [ ] alpha open\n### Completed\n- [x] alpha done\n- [x] alpha existing\n## Beta\n### Todo\n- [ ] beta open\n### Completed\n- [x] beta done\n- [x] beta existing\n"
    )
  })

  test("sorts incoming tasks when the destination occurs before the source", () => {
    const source =
      "## Project\n### Completed\n- [x] late 📅 2027-03-01\n### Todo\n- [x] early 📅 2027-01-01\n- [ ] open\n"
    expect(run(source, scopedOrder)).toBe(
      "## Project\n### Completed\n- [x] early 📅 2027-01-01\n- [x] late 📅 2027-03-01\n### Todo\n- [ ] open\n"
    )
  })

  test("combines and sorts multiple incoming lists into one initially empty destination", () => {
    const source =
      "## Project\n### Completed\n\n### Todo\n- [x] late 📅 2027-03-01\n- [ ] open\n\nNotes between lists.\n\n- [x] early 📅 2027-01-01\n- [ ] other open\n"
    expect(run(source, scopedOrder)).toBe(
      "## Project\n### Completed\n\n- [x] early 📅 2027-01-01\n- [x] late 📅 2027-03-01\n\n### Todo\n- [ ] open\n\nNotes between lists.\n\n- [ ] other open\n"
    )
  })

  test("creates a list below an empty destination, preserving its prose", () => {
    const source = "## Project\n### Todo\n- [x] done\n- [ ] open\n### Completed\nSummary.\n"
    expect(run(source, scopedOrder)).toBe(
      "## Project\n### Todo\n- [ ] open\n### Completed\nSummary.\n\n- [x] done\n"
    )
  })

  test("routes root subtrees but never independently routes nested tasks", () => {
    const source =
      "## Project\n### Todo\n- [ ] open parent\n  - [x] nested done\n- [x] completed parent\n  - [ ] nested open\n### Completed\n- [x] existing\n"
    expect(run(source, scopedOrder)).toBe(
      "## Project\n### Todo\n- [ ] open parent\n  - [x] nested done\n### Completed\n- [x] completed parent\n  - [ ] nested open\n- [x] existing\n"
    )
  })

  test("reopens into only the first ordinary task list in the same project", () => {
    const source =
      "## Alpha\n### Todo\n- [ ] alpha\n## Beta\n### Notes\n- Plain note\n### Todo\n- [ ] beta first\n\nParagraph.\n\n- [ ] beta second\n### Completed\n- [ ] reopened\n- [x] still done\n"
    expect(run(source, scopedOrder)).toBe(
      "## Alpha\n### Todo\n- [ ] alpha\n## Beta\n### Notes\n- Plain note\n### Todo\n- [ ] reopened\n- [ ] beta first\n\nParagraph.\n\n- [ ] beta second\n### Completed\n- [x] still done\n"
    )
  })

  test("does not fall back into a different project when its own has no ordinary list", () => {
    const source =
      "## Alpha\n### Todo\n- [ ] alpha\n## Beta\n### Completed\n- [ ] reopened\n- [x] done\n"
    expect(run(source, scopedOrder)).toBe(source)
  })

  test("an explicit destination takes precedence over reopening fallback", () => {
    const order = ["### Inbox", "[ ]", "### Completed", "[x]"]
    const source =
      "## Project\n### Todo\n- [ ] ordinary\n### Inbox\n- [ ] existing\n### Completed\n- [ ] reopened\n- [x] done\n"
    expect(run(source, order)).toBe(
      "## Project\n### Todo\n\n### Inbox\n- [ ] ordinary\n- [ ] reopened\n- [ ] existing\n### Completed\n- [x] done\n"
    )
  })

  test.each([
    "## Project\n### Todo\n- [x] stays\n- [ ] open\n## Other\n### Completed\n- [x] other\n",
    "## Project\n### Todo\n- [x] stays\n- [ ] open\n### Completed\n### Completed\n",
  ])("missing or ambiguous destinations leave tasks in their source: %p", (source) => {
    expect(run(source, scopedOrder)).toBe(
      source.replace("- [x] stays\n- [ ] open", "- [ ] open\n- [x] stays")
    )
  })

  test("matches both heading title and level exactly", () => {
    const source = "## Project\n### Todo\n- [x] stays\n- [ ] open\n#### Completed\n### completed\n"
    expect(run(source, scopedOrder)).toBe(
      source.replace("- [x] stays\n- [ ] open", "- [ ] open\n- [x] stays")
    )
  })

  test("preserves CRLF routing and is idempotent with refreshed metadata", () => {
    const source =
      "## Project\r\n### Todo\r\n- [x] done\r\n- [ ] open\r\n### Completed\r\n- [x] existing"
    const result = run(source, scopedOrder)
    expect(result).toBe(
      "## Project\r\n### Todo\r\n- [ ] open\r\n### Completed\r\n- [x] done\r\n- [x] existing"
    )
    expect(run(result, scopedOrder)).toBe(result)
  })
})

describe("captured Obsidian 1.16.2 metadata", () => {
  const source = readFileSync(new URL("fixtures/obsidian/task-blocks.md", import.meta.url), "utf8")

  test("moves multiline parent blocks, continuations, links and block IDs intact", () => {
    const parentStart = source.indexOf("- [>] Parent task")
    const siblingStart = source.indexOf("- [ ] Sibling")
    const parent = source.slice(parentStart, siblingStart)
    const expected = `${source.slice(0, parentStart)}- [ ] Sibling\n${parent.trimEnd()}${source.slice(siblingStart + "- [ ] Sibling".length)}`
    expect(tidy(source, capturedCache, parseOrder(["[ ]", "[>]", "[/]", "[x]"]))).toBe(expected)
  })

  test("preserves quoted and fenced tasks, paragraphs, and both ordered marker styles", () => {
    expect(tidy(source, capturedCache, parseOrder(["[x]", "[>]", "[ ]", "[/]"]))).toBe(source)
  })
})
