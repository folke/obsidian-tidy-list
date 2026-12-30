import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildOptions } from "../tools/build-config.ts"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { force: true, recursive: true }))
  )
})

async function bundle(source: string, dependency?: string) {
  const directory = await mkdtemp(join(tmpdir(), "tidy-list-build-"))
  directories.push(directory)
  const entrypoint = join(directory, "main.ts")
  await Bun.write(entrypoint, source)
  if (dependency) await Bun.write(join(directory, "dependency.ts"), dependency)
  return Bun.build({ ...buildOptions(true), entrypoints: [entrypoint], outdir: undefined })
}

test.each([
  "obsidian",
  "@codemirror/autocomplete",
  "@codemirror/collab",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
])("Obsidian-provided module stays external: %s", async (specifier) => {
  const result = await bundle(
    `import * as host from ${JSON.stringify(specifier)}; console.log(host)`
  )
  expect(result.success).toBe(true)
  const output = result.outputs[0]
  expect(output).toBeDefined()
  expect(await output?.text()).toContain(`require(${JSON.stringify(specifier)})`)
  expect(Object.keys(result.metafile?.inputs ?? {})).toHaveLength(1)
})

test.each([
  "fs",
  "fs/promises",
  "process",
  "node:fs",
  "node:worker_threads",
  "electron",
  "electron/renderer",
  "bun",
  "bun:test",
])("desktop/server module fails the browser build: %s", async (specifier) => {
  const result = await bundle(
    `import * as desktop from ${JSON.stringify(specifier)}; console.log(desktop)`
  )
  expect(result.success).toBe(false)
  expect(result.logs.map((log) => log.message).join("\n")).toContain("Tidy List must run on mobile")
})

test.each(["@codemirror/not-shipped", "@lezer/not-shipped"])(
  "unresolved packages are not assumed to be supplied by Obsidian: %s",
  async (specifier) => {
    const result = await bundle(
      `import * as missing from ${JSON.stringify(specifier)}; console.log(missing)`
    )
    expect(result.success).toBe(false)
  }
)

test("transitive desktop imports also fail the build", async () => {
  const result = await bundle(
    'import { read } from "./dependency.ts"; console.log(read)',
    'export { readFile as read } from "node:fs"'
  )
  expect(result.success).toBe(false)
  expect(result.logs.map((log) => log.message).join("\n")).toContain("Tidy List must run on mobile")
})

test("opaque runtime imports cannot bypass build-time checks", async () => {
  const result = await bundle("export function load(name: string) { return require(name) }")
  expect(result.success).toBe(false)
})
