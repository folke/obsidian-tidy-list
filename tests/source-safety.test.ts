import { describe, expect, test } from "bun:test"
import type { CachedMetadata } from "obsidian"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidyWithMapping } from "../src/tidy.ts"
import fixtures from "./fixtures/obsidian/bare-bullets.json"
import { simpleCache } from "./helpers.ts"

const defaults = parseOrder(DEFAULT_ORDER)
const routing = parseOrder(["[ ]", "## Done", "[x]"])
type Result = ReturnType<typeof tidyWithMapping>

// Check identities, not just string inclusion: repeated characters must each have
// their own destination, and no new nonwhitespace characters may appear either.
function expectConserved(source: string, result: Result) {
  const destinations = new Set<number>()
  const characters = (text: string) =>
    text
      .split("")
      .filter((char) => /\S/u.test(char))
      .sort()
  expect(characters(result.text)).toEqual(characters(source))
  for (let offset = 0; offset < source.length; offset++) {
    if (!/\S/u.test(source[offset]!)) continue
    const target = result.mapOffset(offset)
    expect(Number.isInteger(target)).toBe(true)
    expect(target).toBeGreaterThanOrEqual(0)
    expect(target).toBeLessThan(result.text.length)
    expect(result.text[target]).toBe(source[offset])
    expect(destinations.has(target)).toBe(false)
    destinations.add(target)
  }
}

function expectIdentity(source: string, result: Result) {
  expect(result.text).toBe(source)
  for (let offset = 0; offset <= source.length; offset++)
    expect(result.mapOffset(offset)).toBe(offset)
}

const expected: Record<string, string> = {
  "Bare bullet in middle": "## Todo\n- [ ] a\n-\n  important note\n- [x] b\n## Done\n- [x] z\n",
  "Leading bare bullet": "## Todo\n-\n  important note\n- [ ] a\n- [x] b\n",
  "Bare plus bullet": "## Todo\n+\n  important note\n+ [ ] a\n+ [x] b\n",
  "Bare star bullet": "## Todo\n*\n  important note\n* [ ] a\n* [x] b\n",
  "Bare numbered marker": "## Todo\n1.\n   important note\n2. [x] b\n3. [ ] a\n",
  "Nested bare bullet": "- [ ] Parent\n  -\n    important note\n  - [ ] Open\n  - [x] Done\n",
  "Empty bullet at end": "- [ ] Open\n- [x] Done\n-\n",
  "Empty bullet at EOF": "- [ ] Open\n- [x] Done\n-",
}

describe("captured bare-marker source safety", () => {
  test("all eight captured cases have exact expectations", () => {
    expect(fixtures).toHaveLength(8)
    expect(fixtures.map((fixture) => fixture.name).sort()).toEqual(Object.keys(expected).sort())
  })

  for (const fixture of fixtures) {
    test(`${fixture.name}: exact default output and source identities`, () => {
      const result = tidyWithMapping(fixture.text, fixture.cache, defaults)
      expect(result.text).toBe(expected[fixture.name]!)
      expectConserved(fixture.text, result)
    })

    // Obsidian already omits the nested bare marker from its captured cache;
    // that continuation is safely retained by its parent (covered above).
    if (fixture.cache.listItems.some((item) => !("task" in item))) {
      test(`${fixture.name}: missing bare-item metadata leaves containing list untouched`, () => {
        const cache = structuredClone(fixture.cache)
        const bare = cache.listItems.findIndex((item) => !("task" in item))
        expect(bare).toBeGreaterThanOrEqual(0)
        cache.listItems.splice(bare, 1)
        const result = tidyWithMapping(fixture.text, cache, routing)
        expectIdentity(fixture.text, result)
        expectConserved(fixture.text, result)
      })
    }
  }

  test("routes b to Done without losing the middle bare bullet or its note", () => {
    const fixture = fixtures.find((entry) => entry.name === "Bare bullet in middle")!
    const result = tidyWithMapping(fixture.text, fixture.cache, routing)
    expect(result.text).toBe("## Todo\n- [ ] a\n-\n  important note\n## Done\n- [x] z\n- [x] b\n")
    // Explicit source/target positions, including indentation and internal spaces.
    for (const [source, target, length] of [
      [0, 0, 7],
      [8, 8, 7],
      [16, 16, 18],
      [35, 51, 7],
      [43, 35, 7],
      [51, 43, 7],
    ]) {
      for (let offset = 0; offset < length!; offset++)
        expect(result.mapOffset(source! + offset)).toBe(target! + offset)
    }
    expectConserved(fixture.text, result)
  })

  test("an unsafe captured list does not prevent an independent safe list from sorting", () => {
    const fixture = fixtures.find((entry) => entry.name === "Leading bare bullet")!
    const suffix = "\n## Independent\n- [x] later\n- [ ] earlier\n"
    const source = fixture.text + suffix
    const cache = simpleCache(source)
    // Use real metadata for the problematic list, synthetic metadata only for
    // the independent conventional list. Delete the captured bare-item entry.
    const captured = structuredClone(fixture.cache)
    cache.listItems = [
      ...captured.listItems.filter((item) => "task" in item),
      ...cache.listItems!.filter((item) => item.position.start.offset >= fixture.text.length),
    ]
    cache.sections = [
      ...captured.sections,
      ...cache.sections!.filter((section) => section.position.start.offset >= fixture.text.length),
    ]
    const result = tidyWithMapping(source, cache, defaults)
    expect(result.text).toBe(`${fixture.text}\n## Independent\n- [ ] earlier\n- [x] later\n`)
    expectConserved(source, result)
  })
})

describe("malformed metadata fails closed without dropping source", () => {
  const source = "- [x] first\n- [x] second\n- [ ] third\n- [ ] fourth\n"

  test.each([
    ["prefix", 0],
    ["gap", 1],
    ["suffix", 3],
  ] as const)("uncovered nonwhitespace %s", (_name, index) => {
    const cache = simpleCache(source)
    expect(tidyWithMapping(source, cache, defaults).text).not.toBe(source)
    cache.listItems!.splice(index, 1)
    const result = tidyWithMapping(source, cache, defaults)
    expectIdentity(source, result)
    expectConserved(source, result)
  })

  test("overlapping sibling spans cannot duplicate their shared source", () => {
    const cache = simpleCache(source)
    cache.listItems![0]!.position.end = { ...cache.listItems![1]!.position.end }
    const result = tidyWithMapping(source, cache, defaults)
    expectIdentity(source, result)
    expectConserved(source, result)
  })

  test("unsupported cached source marker leaves its entire list untouched", () => {
    const cache = simpleCache(source)
    const unsupported = source.replace("- [x] first", "> [x] first")
    const result = tidyWithMapping(unsupported, cache, defaults)
    expectIdentity(unsupported, result)
    expectConserved(unsupported, result)
  })

  test("duplicate independently valid top-level sections trigger the final provenance guard", () => {
    const cache = simpleCache(source)
    expect(cache.sections).toHaveLength(1)
    expect(tidyWithMapping(source, cache, defaults).text).not.toBe(source)
    cache.sections!.push(structuredClone(cache.sections![0]!))
    const result = tidyWithMapping(source, cache, defaults)
    expectIdentity(source, result)
    expectConserved(source, result)
  })

  test("partially overlapping top-level sections pass individually but fail globally", () => {
    const text = "- [x] first\n- [ ] second\n- [x] third\n- [ ] fourth\n"
    const cache = simpleCache(text)
    const first = structuredClone(cache.sections![0]!)
    const second = structuredClone(first)
    first.position.end = { ...cache.listItems![2]!.position.end }
    second.position.start = { ...cache.listItems![1]!.position.start }
    // Each section alone has complete, nonoverlapping root coverage and sorts.
    for (const section of [first, second]) {
      const valid = tidyWithMapping(text, { ...cache, sections: [section] }, defaults)
      expect(valid.text).not.toBe(text)
      expectConserved(text, valid)
    }
    const result = tidyWithMapping(text, { ...cache, sections: [first, second] }, defaults)
    expectIdentity(text, result)
    expectConserved(text, result)
  })
})

describe("seeded source-conservation regression", () => {
  test("mixed plain text, tasks, empty markers and damaged caches preserve every source identity", () => {
    let state = 0x51_af_e1_23
    const next = (max: number) => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
      return state % max
    }
    const markers = ["-", "+", "*", "1.", "2)"]
    for (let iteration = 0; iteration < 160; iteration++) {
      const lines: string[] = []
      for (let line = 0, count = 4 + next(14); line < count; line++) {
        const marker = markers[next(markers.length)]!
        const label = `item-${iteration}-${line} é 📝`
        switch (next(7)) {
          case 0: {
            lines.push(marker)
            break
          }
          case 1: {
            lines.push(`${marker} `)
            break
          }
          case 2: {
            lines.push(`${marker} plain ${label}`, "  continuation note")
            break
          }
          case 3: {
            lines.push("", `Plain ${label}`, "")
            break
          }
          default: {
            lines.push(`${marker} [${next(2) ? "x" : " "}] ${label}`)
          }
        }
      }
      const newline = next(2) ? "\n" : "\r\n"
      const source = lines.join(newline) + (next(2) ? newline : "")
      const cache: CachedMetadata = simpleCache(source)
      // Some corruptions still permit valid text-preserving edits. Assert the
      // invariant, not a blanket no-op requirement for every damaged cache.
      switch (iteration % 4) {
        case 1: {
          if (cache.listItems!.length) cache.listItems!.splice(next(cache.listItems!.length), 1)
          break
        }
        case 2: {
          if (cache.sections!.length)
            cache.sections!.push(structuredClone(cache.sections![next(cache.sections!.length)]!))
          break
        }
        case 3: {
          if (cache.listItems!.length > 1)
            cache.listItems![0]!.position.end = { ...cache.listItems![1]!.position.end }
        }
      }
      const result = tidyWithMapping(source, cache, defaults)
      expectConserved(source, result)
      const repeated = tidyWithMapping(source, cache, defaults)
      expect(repeated.text).toBe(result.text)
      for (let offset = 0; offset < source.length; offset++)
        if (/\S/u.test(source[offset]!))
          expect(repeated.mapOffset(offset)).toBe(result.mapOffset(offset))
    }
  })
})
