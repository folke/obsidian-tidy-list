import { expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidyWithMapping } from "../src/tidy.ts"
import fixture from "./fixtures/obsidian/same-line-list.json"
import { simpleCache } from "./helpers.ts"

const rules = parseOrder(DEFAULT_ORDER)

test("same-line nesting is present in real Obsidian metadata", () => {
  const items = fixture.cache.listItems.filter((item) => item.position.start.line === 0)
  expect(items.map((item) => item.position.start.col)).toEqual([0, 2])
})

test("same-line nested lists stay untouched instead of duplicating source ranges", () => {
  const result = tidyWithMapping(fixture.text, fixture.cache, rules)
  expect(result.text).toBe(fixture.text)
  for (let offset = 0; offset <= fixture.text.length; offset++) {
    expect(result.mapOffset(offset)).toBe(offset)
  }
  for (let pass = 0; pass < 20; pass++) {
    expect(tidyWithMapping(result.text, fixture.cache, rules).text).toBe(fixture.text)
  }
})

test("other independent lists still sort when one list has same-line nesting", () => {
  const suffix = "\nOther list.\n\n- [x] done\n- [ ] open\n"
  const source = fixture.text + suffix
  const synthetic = simpleCache(source)
  const cache = {
    ...fixture.cache,
    sections: [
      ...fixture.cache.sections,
      ...(synthetic.sections ?? []).filter(
        (section) => section.position.start.offset >= fixture.text.length
      ),
    ],
    listItems: [
      ...fixture.cache.listItems,
      ...(synthetic.listItems ?? []).filter(
        (item) => item.position.start.offset >= fixture.text.length
      ),
    ],
  }
  expect(tidyWithMapping(source, cache, rules).text).toBe(
    fixture.text + suffix.replace("- [x] done\n- [ ] open", "- [ ] open\n- [x] done")
  )
})

test("routing does not extract the inline nested tasks from their parent", () => {
  const routed = parseOrder(["## Open", "[ ]", "## Completed", "[x]"])
  const text = `${fixture.text}\n## Open\n\n## Completed\n`
  const cache = { ...fixture.cache, headings: simpleCache(text).headings }
  expect(tidyWithMapping(text, cache, routed).text).toBe(text)
})
