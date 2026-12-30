import { expect, test } from "bun:test"
import { createRequire } from "node:module"

const root = createRequire(new URL("../package.json", import.meta.url))
const tool = createRequire(new URL("../tools/obsidian-lint/package.json", import.meta.url))

async function typescriptVersion(resolve: NodeJS.Require): Promise<string> {
  const pkg: { version: string } = await Bun.file(resolve.resolve("typescript/package.json")).json()
  return pkg.version
}

test("the lint workspace isolates TypeScript 6 from the main TypeScript 7 compiler", async () => {
  expect(await typescriptVersion(root)).toMatch(/^7\./u)
  expect(await typescriptVersion(tool)).toMatch(/^6\./u)
})

test("the Obsidian plugin and parser resolve the lint workspace's TypeScript", async () => {
  const expected = await typescriptVersion(tool)
  for (const name of ["eslint-plugin-obsidianmd", "typescript-eslint"]) {
    const dependency = createRequire(tool.resolve(name))
    expect(await typescriptVersion(dependency)).toBe(expected)
  }
})
