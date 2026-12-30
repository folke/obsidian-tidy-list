import { expect, test } from "bun:test"

import manifest from "../manifest.json"
import pkg from "../package.json"
import verifiedCache from "./fixtures/obsidian/task-blocks.cache.json"

test("minimum Obsidian version matches the verified real-app fixtures", () => {
  expect(manifest.minAppVersion).toBe(verifiedCache.obsidianVersion)
})

test("manifest matches the package ID and release version", () => {
  expect(manifest.id).toBe(pkg.name)
  expect(manifest.version).toBe(pkg.version)
})
