import { describe, expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidyWithMapping } from "../src/tidy.ts"
import fixtures from "./fixtures/obsidian/hierarchy.json"
import { simpleCache } from "./helpers.ts"

const rules = parseOrder(DEFAULT_ORDER)
// Exact outputs, independent of both the sorter and the synthetic cache helper.
const expected: Record<string, string> = {
  "One space siblings": " - [ ] Second\n- [x] First\n",
  "Two space children": "- [ ] Sibling\n- [x] Parent\n  - [ ] Open\n  - [x] Done\n",
  "Wide numbered marker":
    "10. [x] Parent\n  - [ ] Sibling\n    - [ ] Child open\n    - [x] Child done\n",
  "Loose nested list":
    "- [ ] Root open\n- [x] Parent\n  Notes.\n\n  - [ ] Child open\n  - [x] Child done\n    - [ ] Grandchild open\n    - [x] Grandchild done\n\n  Parent trailing notes.\n",
  "Two separate nested lists":
    "- [ ] Parent\n  - [ ] Open A\n  - [x] Done A\n\n  A parent paragraph.\n\n  - [ ] Open B\n  - [x] Done B\n- [ ] Sibling\n",
  "Variable indent siblings": "  - [ ] C\n- [x] A\n - [x] B\n   - [ ] B child\n",
  Tabs: "- [ ] Open sibling\n- [x] Parent\n\t- [ ] Open child\n\t- [x] Done child\n",
  "Parent at line zero": "- [x] Parent\n  - [ ] Open child\n  - [x] Done child\n",
  "Different bullet lists":
    " - [ ] Open dash\n- [x] Done dash\n\n * [ ] Open star\n* [x] Done star\n",
}

function fixture(name: string) {
  const entry = fixtures.find((candidate) => candidate.name === name)
  if (!entry) throw new Error(`Missing captured hierarchy case: ${name}`)
  return entry
}

describe("captured Obsidian hierarchy", () => {
  test("covers all nine captured cases with explicit expectations", () => {
    expect(fixtures.map((entry) => entry.name).sort()).toEqual(Object.keys(expected).sort())
    expect(fixtures).toHaveLength(9)
  })

  for (const entry of fixtures) {
    test(`${entry.name}: sorts the correct siblings without changing source text`, () => {
      const originalCache = structuredClone(entry.cache)
      const result = tidyWithMapping(entry.text, entry.cache, rules)
      expect(result.text).toBe(expected[entry.name]!)
      expect(entry.cache).toEqual(originalCache)
      expect(result.text.length).toBe(entry.text.length)
      // Every line, including blank separators, survives verbatim exactly once.
      expect(result.text.split("\n").sort()).toEqual(entry.text.split("\n").sort())
      // These captures have unique nonblank lines. Check every UTF-16 position,
      // including indentation and EOL, rather than only the task label's cursor.
      let sourceStart = 0
      for (const line of entry.text.split("\n")) {
        if (line) {
          const targetStart = result.text.indexOf(line)
          expect(targetStart).toBeGreaterThanOrEqual(0)
          for (let col = 0; col <= line.length; col++)
            expect(result.mapOffset(sourceStart + col)).toBe(targetStart + col)
        }
        sourceStart += line.length + 1
      }
    })
  }

  test("one-space root siblings route independently to their own destinations", () => {
    const entry = fixture("One space siblings")
    const source = `${entry.text}\n## Open\n\n## Completed\n`
    // Preserve the actual list metadata; synthesize only the appended headings.
    const cache = { ...entry.cache, headings: simpleCache(source).headings }
    const routed = parseOrder(["## Open", "[ ]", "## Completed", "[x]"])
    const result = tidyWithMapping(source, cache, routed)
    expect(result.text).toBe("\n\n## Open\n\n - [ ] Second\n\n## Completed\n\n- [x] First\n")
    for (const line of ["- [x] First", " - [ ] Second"]) {
      for (let col = 0; col <= line.length; col++)
        expect(result.mapOffset(source.indexOf(line) + col)).toBe(result.text.indexOf(line) + col)
    }
  })

  test("line-zero parents are explicit links, not negative group identifiers", () => {
    for (const name of ["Two space children", "Parent at line zero", "Tabs"]) {
      const entry = fixture(name)
      expect(entry.cache.listItems.slice(1, 3).map((item) => item.parent)).toEqual([0, 0])
    }
  })

  test("loose negative groups are enclosed by a shallower cached parent span", () => {
    const entry = fixture("Loose nested list")
    const parent = entry.cache.listItems[0]!
    const child = entry.cache.listItems[1]!
    expect(child.parent).toBeLessThan(0)
    expect(parent.position.start.col).toBeLessThan(child.position.start.col)
    expect(parent.position.end.offset).toBeGreaterThan(child.position.start.offset)
    expect(tidyWithMapping(entry.text, entry.cache, rules).text).toBe(expected[entry.name]!)
  })

  test("ambiguous negative nesting leaves the whole list and cursor mapping untouched", () => {
    const entry = fixture("Loose nested list")
    const cache = structuredClone(entry.cache)
    // Remove the only source-range evidence that the negative child group is nested.
    cache.listItems[0]!.position.end = { line: 0, col: 12, offset: 12 }
    const result = tidyWithMapping(entry.text, cache, rules)
    expect(result.text).toBe(entry.text)
    for (let offset = 0; offset <= entry.text.length; offset++)
      expect(result.mapOffset(offset)).toBe(offset)
  })

  test("invalid positive parent does not fall back to source indentation", () => {
    const entry = fixture("Two space children")
    const cache = structuredClone(entry.cache)
    cache.listItems[1]!.parent = 999
    const result = tidyWithMapping(entry.text, cache, rules)
    expect(result.text).toBe(entry.text)
    for (let offset = 0; offset <= entry.text.length; offset++)
      expect(result.mapOffset(offset)).toBe(offset)
  })
})

describe("limited synthetic hierarchy helper", () => {
  test("links conventional children directly, including parent line zero", () => {
    const source =
      "- [x] parent\n  Parent note\n  - [x] child\n    - [ ] grandchild\n  - [ ] other child\n- [ ] root\n"
    expect(simpleCache(source).listItems?.map((item) => item.parent)).toEqual([-1, 0, 2, 0, -1])
  })

  test("uses marker content width, not just any increase in whitespace", () => {
    const source =
      "10. [x] wide root\n  - [ ] sibling\n    - [x] child\n\n- [x] root\n - [ ] sibling\n\t- [ ] child\n"
    expect(simpleCache(source).listItems?.map((item) => item.parent)).toEqual([
      -1, -1, 1, -5, -5, 5,
    ])
  })
})
