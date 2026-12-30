import { expect, test } from "bun:test"

import { parseOrder } from "../src/config.ts"
import { tidy } from "../src/tidy.ts"
import fixtures from "./fixtures/obsidian/sorter-cases.json"

for (const fixture of fixtures.cases) {
  test(`Obsidian ${fixtures.obsidianVersion} metadata: ${fixture.name}`, () => {
    expect(tidy(fixture.text, fixture.cache, parseOrder(fixture.config))).toBe(fixture.output)
  })
}
