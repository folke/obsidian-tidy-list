import { buildOptions } from "./build-config"

const production = process.argv.includes("--minify")
const result = await Bun.build(buildOptions(production))

if (result.success) {
  console.log(`Built main.js${production ? " (minified)" : ""}`)
} else {
  for (const diagnostic of result.logs) {
    console.error(diagnostic)
  }
  process.exitCode = 1
}
