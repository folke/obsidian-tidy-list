import { expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidyWithMapping } from "../src/tidy.ts"
import { simpleCache } from "./helpers.ts"

const run = (text: string, order: string[] = DEFAULT_ORDER) =>
  tidyWithMapping(text, simpleCache(text), parseOrder(order))

test.each([".", ")"])("numbered tasks retain their order and never route: %s", (marker) => {
  const source = `1${marker} [x] First\n2${marker} [ ] Second\n3${marker} [/] Third\n\n## Completed\n`
  expect(run(source).text).toBe(source)
  const routed = run(source, ["[/]", "[ ]", "## Completed", "[x]"])
  expect(routed.text).toBe(source)
  for (let offset = 0; offset <= source.length; offset++) {
    expect(routed.mapOffset(offset)).toBe(offset)
  }
})

test("bulleted children sort recursively under fixed numbered procedure steps", () => {
  const source =
    "1. [x] First step\n   - [x] Finished\n     - [x] Finished grandchild\n     - [ ] Open grandchild\n   - [ ] Open\n2. [ ] Second step\n"
  const expected =
    "1. [x] First step\n   - [ ] Open\n   - [x] Finished\n     - [ ] Open grandchild\n     - [x] Finished grandchild\n2. [ ] Second step\n"
  expect(run(source).text).toBe(expected)
  expect(run(expected).text).toBe(expected)
})

test("nested numbered steps keep their order while their bulleted children sort", () => {
  const source =
    "- [ ] Parent\n  1. [x] Step one\n     - [x] Done\n     - [ ] Open\n  2. [ ] Step two\n"
  expect(run(source).text).toBe(
    "- [ ] Parent\n  1. [x] Step one\n     - [ ] Open\n     - [x] Done\n  2. [ ] Step two\n"
  )
})

test("routing creates a separate bullet list instead of inserting into numbered steps", () => {
  const source = "## Inbox\n- [x] Finished task\n\n## Completed\n1. [x] Step one\n2. [ ] Step two\n"
  const result = run(source, ["[ ]", "## Completed", "[x]"]).text
  expect(result).toBe(
    "## Inbox\n\n\n## Completed\n1. [x] Step one\n2. [ ] Step two\n\n- [x] Finished task\n"
  )
  expect(run(result, ["[ ]", "## Completed", "[x]"]).text).toBe(result)
})

test("reopened tasks do not fall back into numbered procedure lists", () => {
  const source = "## Procedure\n1. [ ] First\n2. [ ] Second\n\n## Completed\n- [ ] Reopened\n"
  expect(run(source, ["[ ]", "## Completed", "[x]"]).text).toBe(source)
})
