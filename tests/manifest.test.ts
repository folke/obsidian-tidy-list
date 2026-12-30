import { expect, test } from "bun:test"

import manifest from "../manifest.json"
import pkg from "../package.json"

test("manifest matches the package ID and release version", () => {
  expect(manifest.id).toBe(pkg.name)
  expect(manifest.version).toBe(pkg.version)
})
