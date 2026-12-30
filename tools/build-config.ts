import { isBuiltin } from "node:module"

import type { BuildConfig, BunPlugin } from "bun"

const mobileOnly: BunPlugin = {
  name: "mobile-compatible-imports",
  setup(build) {
    build.onResolve({ filter: /.*/u }, ({ path }) => {
      if (
        isBuiltin(path) ||
        path.startsWith("node:") ||
        path === "electron" ||
        path.startsWith("electron/") ||
        path === "bun" ||
        path.startsWith("bun:")
      ) {
        throw new Error(
          `Cannot bundle "${path}": Tidy List must run on mobile without Node.js, Electron, or Bun APIs.`
        )
      }
    })
  },
}

export function buildOptions(production = false): BuildConfig {
  return {
    allowUnresolved: [],
    entrypoints: ["src/main.ts"],
    external: [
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
    ],
    format: "cjs",
    metafile: true,
    minify: production,
    naming: "main.js",
    outdir: ".",
    plugins: [mobileOnly],
    sourcemap: production ? "none" : "inline",
    target: "browser",
    throw: false,
  }
}
