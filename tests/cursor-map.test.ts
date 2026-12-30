import { describe, expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidy, tidyWithMapping } from "../src/tidy.ts"
import { simpleCache } from "./helpers.ts"

const run = (source: string, order = DEFAULT_ORDER) =>
  tidyWithMapping(source, simpleCache(source), parseOrder(order))

// Expected destinations are explicit block positions, not label-based matching in the mapper.
function expectBlock(
  result: ReturnType<typeof tidyWithMapping>,
  sourceStart: number,
  targetStart: number,
  length: number
) {
  for (let offset = 0; offset <= length; offset++)
    expect(result.mapOffset(sourceStart + offset)).toBe(targetStart + offset)
}

describe("source identity cursor mapping", () => {
  test.each(["\n", "\r\n"])(
    "item starts and EOL have task affinity with %p separators",
    (newline) => {
      const done = "- [x] done"
      const open = "- [ ] open task"
      const source = done + newline + open + newline
      const result = run(source)
      expect(result.text).toBe(open + newline + done + newline)
      expectBlock(result, 0, open.length + newline.length, done.length)
      expectBlock(result, done.length + newline.length, 0, open.length)
      // In particular, the newline offset belongs to the preceding task, not
      // the separator's old fixed slot; the next line starts a new identity.
      expect(result.mapOffset(done.length)).toBe(result.text.length - newline.length)
      expect(result.mapOffset(done.length + newline.length)).toBe(0)
      if (newline === "\r\n") expect(result.mapOffset(done.length + 1)).toBe(result.text.length - 1)
    }
  )

  test("identical tasks in distinct sections retain their own identities when routed", () => {
    const source =
      "## One\n### Todo\n- [x] same\n- [ ] same\n### Completed\n- [x] same\n" +
      "## Two\n### Todo\n- [x] same\n- [ ] same\n### Completed\n- [x] same\n"
    const order = ["[ ]", "### Completed", "[x]"]
    const result = run(source, order)
    const expectedSection = (title: string) =>
      `## ${title}\n### Todo\n- [ ] same\n### Completed\n- [x] same\n- [x] same\n`
    expect(result.text).toBe(expectedSection("One") + expectedSection("Two"))
    for (const title of ["One", "Two"]) {
      const sourceSection = source.indexOf(`## ${title}`)
      const targetSection = result.text.indexOf(`## ${title}`)
      const originalFirst = source.indexOf("- [x] same", sourceSection)
      const originalSecond = source.indexOf("- [x] same", originalFirst + 1)
      const targetFirst = result.text.indexOf("- [x] same", targetSection)
      const targetSecond = result.text.indexOf("- [x] same", targetFirst + 1)
      expectBlock(result, originalFirst, targetFirst, "- [x] same".length)
      expectBlock(result, originalSecond, targetSecond, "- [x] same".length)
    }
  })

  test("continuations and notes follow moved parents and recursively reordered children", () => {
    const source =
      "- [x] parent\n  Parent note\n  - [x] child done\n    Child note\n" +
      "    - [x] grandchild\n  - [ ] child open\n    Open note\n- [ ] root open\n"
    const result = run(source)
    expect(result.text).toBe(
      "- [ ] root open\n- [x] parent\n  Parent note\n  - [ ] child open\n    Open note\n" +
        "  - [x] child done\n    Child note\n    - [x] grandchild\n"
    )
    for (const block of [
      "- [x] parent",
      "  Parent note",
      "  - [x] child done",
      "    Child note",
      "    - [x] grandchild",
      "  - [ ] child open",
      "    Open note",
      "- [ ] root open",
    ])
      expectBlock(result, source.indexOf(block), result.text.indexOf(block), block.length)
  })

  test("unchanged prose and source-backed gaps shift logically around routing edits", () => {
    const source =
      "Intro\n### Todo\n- [x] done\n- [ ] open\n\nSame prose.\n\n### Completed\nSummary.\n"
    const result = run(source, ["[ ]", "### Completed", "[x]"])
    for (const block of ["Intro", "### Todo", "\n\nSame prose.\n\n", "### Completed", "Summary."])
      expectBlock(result, source.indexOf(block), result.text.indexOf(block), block.length - 1)
    expect(result.text).toBe(
      tidy(source, simpleCache(source), parseOrder(["[ ]", "### Completed", "[x]"]))
    )
  })

  test("identity mapping without edits, including empty input and UTF-16 offsets", () => {
    const source = "Prose 🔺\r\nMore text\n"
    const result = tidyWithMapping(source, {}, parseOrder(DEFAULT_ORDER))
    expectBlock(result, 0, 0, source.length)
    expect(result.mapOffset(-10)).toBe(0)
    expect(result.mapOffset(source.length + 10)).toBe(source.length)
    expect(run("").mapOffset(0)).toBe(0)
  })
})
