import { expect, test } from "bun:test"

import config from "../.github/release-please-config.json"

test("release tags are plain versions matching Obsidian's manifest convention", () => {
  expect(config["include-v-in-tag"]).toBe(false)
  expect(config["include-component-in-tag"]).toBe(false)
})

test("release-please updates the plugin manifest alongside package.json", () => {
  expect(config["release-type"]).toBe("node")
  expect(config.packages["."]["extra-files"]).toContainEqual({
    jsonpath: "$.version",
    path: "manifest.json",
    type: "json",
  })
})
