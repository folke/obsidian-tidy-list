import { expect, test } from "bun:test"

import { parseOrder } from "../src/config.ts"
import { tidyWithMapping } from "../src/tidy.ts"
import fixture from "./fixtures/obsidian/tag-routing.json"

test("real Obsidian tags route tasks without matching code, escaped tags, URLs or note tags", () => {
  const result = tidyWithMapping(fixture.text, fixture.cache, parseOrder(fixture.config))
  expect(result.text).toBe(fixture.output)
  for (let offset = 0; offset < fixture.text.length; offset++) {
    const character = fixture.text[offset] ?? ""
    if (character.trim()) expect(result.text[result.mapOffset(offset)]).toBe(character)
  }
})
