import { describe, expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"

describe("parseOrder", () => {
  test("default order gives in-progress, open, completed, cancelled ranks", () => {
    expect(parseOrder(DEFAULT_ORDER)).toEqual([
      { symbol: "/", tags: [], rank: 0 },
      { symbol: " ", tags: [], rank: 1 },
      { symbol: "x", tags: [], rank: 2 },
      { symbol: "-", tags: [], rank: 3 },
    ])
  })

  test("headings apply to subsequent rules without consuming ranks", () => {
    expect(
      parseOrder([" [/] ", "[ ]", " ## Completed ", "[x]", "[-]", "### Archive", "[>]"])
    ).toEqual([
      { symbol: "/", tags: [], rank: 0 },
      { symbol: " ", tags: [], rank: 1 },
      { symbol: "x", tags: [], rank: 2, destination: { level: 2, title: "Completed" } },
      { symbol: "-", tags: [], rank: 3, destination: { level: 2, title: "Completed" } },
      { symbol: ">", tags: [], rank: 4, destination: { level: 3, title: "Archive" } },
    ])
  })

  test("accepts empty configuration and arbitrary single-character Unicode symbols", () => {
    expect(parseOrder([])).toEqual([])
    expect(parseOrder(["[?]", "[🔥]", "[漢]"]).map((rule) => rule.symbol)).toEqual([
      "?",
      "🔥",
      "漢",
    ])
  })

  test("normalizes tag names and accepts multiple Obsidian tags", () => {
    expect(parseOrder([" [ ] #URGENT #Work/映画 #foo_bar #due-2027 #123a ", "[ ]"])).toEqual([
      { symbol: " ", tags: ["#123a", "#due-2027", "#foo_bar", "#urgent", "#work/映画"], rank: 0 },
      { symbol: " ", tags: [], rank: 1 },
    ])
  })

  test("inserts fallback immediately after the last tagged rule and reindexes all ranks", () => {
    expect(parseOrder(["[ ] #urgent", "[/]", "## Later", "[ ] #work", "[x]"])).toEqual([
      { symbol: " ", tags: ["#urgent"], rank: 0 },
      { symbol: "/", tags: [], rank: 1 },
      { symbol: " ", tags: ["#work"], rank: 2, destination: { level: 2, title: "Later" } },
      { symbol: " ", tags: [], rank: 3, destination: { level: 2, title: "Later" } },
      { symbol: "x", tags: [], rank: 4, destination: { level: 2, title: "Later" } },
    ])
  })

  test("each symbol gets its own implicit fallback", () => {
    expect(
      parseOrder(["[ ] #urgent", "[x] #archive"]).map(({ symbol, tags, rank }) => ({
        symbol,
        tags,
        rank,
      }))
    ).toEqual([
      { symbol: " ", tags: ["#urgent"], rank: 0 },
      { symbol: " ", tags: [], rank: 1 },
      { symbol: "x", tags: ["#archive"], rank: 2 },
      { symbol: "x", tags: [], rank: 3 },
    ])
  })

  test("preserves explicit bare rules wherever written, including before tagged rules", () => {
    expect(parseOrder(["[ ]", "## Watch", "[ ] #movie", "## Inbox", "[x] #review", "[x]"])).toEqual(
      [
        { symbol: " ", tags: [], rank: 0 },
        { symbol: " ", tags: ["#movie"], rank: 1, destination: { level: 2, title: "Watch" } },
        { symbol: "x", tags: ["#review"], rank: 2, destination: { level: 2, title: "Inbox" } },
        { symbol: "x", tags: [], rank: 3, destination: { level: 2, title: "Inbox" } },
      ]
    )
  })

  test.each([undefined, null, "[ ]", 1, {}])("rejects non-array configuration: %p", (value) => {
    expect(() => parseOrder(value)).toThrow("must be a list")
  })

  test.each([null, 1, {}, ["[ ]"]].map((entry) => ({ entry })))(
    "rejects non-text entries: %p",
    ({ entry }) => {
      expect(() => parseOrder([entry])).toThrow("must be text")
    }
  )

  test.each([
    "",
    "[]",
    "[xx]",
    "[\n]",
    "[\r]",
    "plain text",
    "####### Too deep",
    "##",
    "## ",
    "[x] extra",
    "[ ] #",
    "[ ] #123",
    "[ ] #movie*",
    "[ ] !#movie",
    "[ ] #movie #123",
    "[ ] #movie.tag",
    "[ ] #movie,",
    "[ ] #movie extra",
  ])("rejects malformed entries: %p", (entry) => {
    expect(() => parseOrder([entry])).toThrow("Invalid")
  })

  test("rejects duplicate bare rules even after changing destination", () => {
    expect(() => parseOrder(["[x]", "## Completed", "[x]"])).toThrow()
  })

  test.each([
    { entries: ["[ ] #movie", "[ ] #MOVIE"] },
    { entries: ["[ ] #movie #urgent", "[ ] #URGENT #Movie"] },
    { entries: ["[ ] #movie", "## Watch", "[ ] #movie"] },
  ])("rejects duplicate normalized symbol and tag sets: %p", ({ entries }) => {
    expect(() => parseOrder(entries)).toThrow()
  })

  test("allows distinct tag sets and the same tags on different symbols", () => {
    expect(parseOrder(["[ ] #movie", "[ ] #movie #urgent", "[x] #movie"])).toHaveLength(5)
  })
})
