import { describe, expect, test } from "bun:test"

import { parseOrder } from "../src/config.ts"
import { tidy } from "../src/tidy.ts"
import { simpleCache } from "./helpers.ts"

const run = (text: string, order: string[]) => tidy(text, simpleCache(text), parseOrder(order))

describe("tagged task rules", () => {
  test("rule ordering beats checkbox status, priority, and date", () => {
    const source = "- [/] active 🔺\n- [ ] ordinary 🔺 📅 2026-01-01\n- [ ] urgent #urgent ⏬\n"
    expect(run(source, ["[ ] #urgent", "[/]", "[ ]"])).toBe(
      "- [ ] urgent #urgent ⏬\n- [/] active 🔺\n- [ ] ordinary 🔺 📅 2026-01-01\n"
    )
  })

  test("multiple tags are AND conditions and the first matching rule wins", () => {
    const source =
      "- [ ] ordinary\n- [ ] movie #movie\n- [ ] urgent #urgent\n- [ ] both #urgent #movie\n"
    expect(run(source, ["[ ] #movie #urgent", "[ ] #movie", "[ ] #urgent"])).toBe(
      "- [ ] both #urgent #movie\n- [ ] movie #movie\n- [ ] urgent #urgent\n- [ ] ordinary\n"
    )
    expect(run(source, ["[ ] #movie", "[ ] #movie #urgent", "[ ] #urgent"])).toBe(
      "- [ ] movie #movie\n- [ ] both #urgent #movie\n- [ ] urgent #urgent\n- [ ] ordinary\n"
    )
  })

  test("matches full tag names case-insensitively without prefix or parent-tag matching", () => {
    const source = "- [ ] plural #movies\n- [ ] nested #movie/sub\n- [ ] exact #MoViE\n"
    expect(run(source, ["[ ] #MOVIE"])).toBe(
      "- [ ] exact #MoViE\n- [ ] plural #movies\n- [ ] nested #movie/sub\n"
    )
  })

  test("an explicit earlier bare rule can deliberately shadow later tagged rules", () => {
    const source = "- [ ] ordinary\n- [ ] movie #movie\n"
    expect(run(source, ["[ ]", "[ ] #movie"])).toBe(source)
  })

  test("only the task's own first line supplies tags, not children or continuations", () => {
    const source =
      "- [ ] parent\n  continuation #urgent\n  - [ ] child #urgent\n- [ ] own tag #urgent\n"
    expect(run(source, ["[ ] #urgent"])).toBe(
      "- [ ] own tag #urgent\n- [ ] parent\n  continuation #urgent\n  - [ ] child #urgent\n"
    )
  })

  test("missing cache.tags means no tags, with no inline regex fallback", () => {
    const source = "- [ ] ordinary\n- [ ] urgent #urgent\n"
    const cache = simpleCache(source)
    delete cache.tags
    expect(tidy(source, cache, parseOrder(["[ ] #urgent"]))).toBe(source)
    expect(tidy(source, { ...cache, tags: [] }, parseOrder(["[ ] #urgent"]))).toBe(source)
  })

  test("uses Obsidian tag metadata rather than hashtag-looking code, escapes, or link URLs", () => {
    const source =
      "- [ ] code `#urgent`\n- [ ] escaped \\#urgent\n- [ ] link [site](https://example.com/#urgent)\n- [ ] real #urgent\n"
    const cache = simpleCache(source)
    const offset = source.lastIndexOf("#urgent")
    cache.tags = [
      {
        tag: "#urgent",
        position: {
          start: { line: 3, col: 11, offset },
          end: { line: 3, col: 18, offset: offset + 7 },
        },
      },
    ]
    expect(tidy(source, cache, parseOrder(["[ ] #urgent"]))).toBe(
      "- [ ] real #urgent\n- [ ] code `#urgent`\n- [ ] escaped \\#urgent\n- [ ] link [site](https://example.com/#urgent)\n"
    )
  })

  test("priority and due date still sort within the matched rule", () => {
    const source =
      "- [ ] ordinary 🔺\n- [ ] late #urgent 📅 2027-01-01\n- [ ] high #urgent ⏫\n- [ ] early #urgent 📅 2026-01-01\n"
    expect(run(source, ["[ ] #urgent"])).toBe(
      "- [ ] high #urgent ⏫\n- [ ] early #urgent 📅 2026-01-01\n- [ ] late #urgent 📅 2027-01-01\n- [ ] ordinary 🔺\n"
    )
  })
})

describe("tagged destinations", () => {
  test("Watch routing uses the first tagged match and an explicit fallback destination", () => {
    const order = ["## Watch", "[ ] #movie #urgent", "[ ] #movie", "## Inbox", "[ ]"]
    const source =
      "## Todo\n- [ ] ordinary\n- [ ] movie #movie\n- [ ] urgent movie #urgent #movie\n## Watch\n- [ ] existing #movie\n## Inbox\n- [ ] existing inbox\n"
    const expected =
      "## Todo\n\n## Watch\n- [ ] urgent movie #urgent #movie\n- [ ] existing #movie\n- [ ] movie #movie\n## Inbox\n- [ ] existing inbox\n- [ ] ordinary\n"
    expect(run(source, order)).toBe(expected)
    expect(run(expected, order)).toBe(expected)
  })

  test("implicit fallback inherits the last tagged destination, not the first", () => {
    const source =
      "## Todo\n- [ ] ordinary\n- [ ] movie #movie\n- [ ] book #book\n## Watch\n- [ ] watched #movie\n## Read\n- [ ] reading #book\n"
    expect(run(source, ["## Watch", "[ ] #movie", "## Read", "[ ] #book"])).toBe(
      "## Todo\n\n## Watch\n- [ ] watched #movie\n- [ ] movie #movie\n## Read\n- [ ] reading #book\n- [ ] book #book\n- [ ] ordinary\n"
    )
  })

  test("first matching tagged destination wins when a task matches several rules", () => {
    const source =
      "## Todo\n- [ ] both #movie #urgent\n## Watch\n- [ ] existing #movie\n## Urgent\n- [ ] existing urgent #urgent\n"
    expect(run(source, ["## Watch", "[ ] #movie", "## Urgent", "[ ] #urgent"])).toBe(
      "## Todo\n\n## Watch\n- [ ] existing #movie\n- [ ] both #movie #urgent\n## Urgent\n- [ ] existing urgent #urgent\n"
    )
  })

  test("tag rules sort nested siblings but never route them independently", () => {
    const source =
      "## Todo\n- [/] parent\n  - [ ] ordinary child\n  - [ ] movie child #movie\n## Watch\n- [ ] existing #movie\n"
    expect(run(source, ["[/]", "## Watch", "[ ] #movie"])).toBe(
      "## Todo\n- [/] parent\n  - [ ] movie child #movie\n  - [ ] ordinary child\n## Watch\n- [ ] existing #movie\n"
    )
  })
})
