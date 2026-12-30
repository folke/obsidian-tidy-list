import { fileURLToPath } from "node:url"

import json from "@eslint/json"
import { defineConfig, globalIgnores } from "eslint/config"
import obsidianmd from "eslint-plugin-obsidianmd"
import tseslint from "typescript-eslint"

const root = fileURLToPath(new URL("../../", import.meta.url))

// Oxlint handles general-purpose rules. This checker adds only Obsidian rules,
// including their type-aware checks and the manifest/license validation.
export default defineConfig([
  globalIgnores(["**/node_modules/**", "main.js", "tests/**", "tools/**"]),
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: "./tools/obsidian-lint/tsconfig.json",
        tsconfigRootDir: root,
      },
    },
    plugins: { obsidianmd },
    rules: {
      ...obsidianmd.ruleConfigs.recommended,
      ...obsidianmd.ruleConfigs.recommendedTypeChecked,
      "obsidianmd/ui/sentence-case": "warn",
    },
  },
  {
    files: ["manifest.json"],
    language: "json/json",
    plugins: { json, obsidianmd },
    rules: { "obsidianmd/validate-manifest": ["error", { checkId: true }] },
  },
  {
    files: ["LICENSE"],
    language: "obsidianmd/plain-text",
    plugins: { obsidianmd },
    rules: { "obsidianmd/validate-license": "error" },
  },
])
