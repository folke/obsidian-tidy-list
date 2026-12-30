# Contributing to Tidy List

## Development

Use Bun 1.5.0, matching `packageManager` in `package.json` and the CI workflow. Bun is required for development, not for running the plugin.

```sh
bun install
bun run dev          # rebuild main.js on edits, with an inline source map
bun run build        # produce a minified main.js for release
bun test             # Bun's native test runner
bun run check        # type-check source and tests
bun run lint         # strict oxlint, with tsrs for type-aware rules
bun run format:check # oxfmt (bun run format to apply fixes)
```

The build uses `esbuild.config.mjs`, following the official Obsidian sample plugin. `node esbuild.config.mjs production` produces a minified CommonJS `main.js`; without `production`, esbuild's native watch mode rebuilds with inline source maps. There is no custom build runner or watcher, dev server, or npm publishing step.

Obsidian and its shared CodeMirror/Lezer libraries are external so we don't bundle duplicate editor libraries. Unlike the desktop-capable sample setup, Node.js built-ins and Electron are not externalized: the browser target catches accidental desktop-only imports instead of leaving them for the mobile runtime.

### Testing locally in Obsidian

Use a dedicated test vault. Copy `main.js` and `manifest.json` to `<vault>/.obsidian/plugins/tidy-list/`, then enable **Tidy List** in Community plugins. Alternatively, on systems supporting symlinks, link the checkout into the vault:

```sh
mkdir -p /path/to/test-vault/.obsidian/plugins
ln -s "$PWD" /path/to/test-vault/.obsidian/plugins/tidy-list
bun run dev
```

Watch mode rebuilds after edits; toggle the plugin off/on to reload the new code. A symlink makes rebuilt files available to Obsidian, but does not reload the plugin automatically.

## Implementation and tests

- `src/config.ts` parses the ordered rules and adds implicit untagged fallbacks.
- `src/tidy.ts` sorts and routes original source blocks, tracks source identity for cursor mapping, and validates source preservation.
- `src/main.ts` integrates with Obsidian, manages snapshots and settings, and applies edits. The settings tab uses `getSettingDefinitions()` for native rendering and search indexing. Control value overrides expose the stored rule array as textarea text; validation runs before saving, and persisted settings keep their existing array format.

The sorting engine is independent of Obsidian runtime code and consumes metadata from the matching Markdown snapshot. Tests use `bun:test`. Real Obsidian metadata captures live in [`tests/fixtures/obsidian`](tests/fixtures/obsidian/README.md); the synthetic helper in `tests/helpers.ts` is deliberately limited and is not a Markdown parser.

When fixing parsing or nesting bugs, confirm the metadata in real Obsidian and capture a fixture. Add tests for source preservation, cursor mapping, and repeated tidying—not just the expected order. Nesting follows parsed parent links and list groups. Missing links may be reconstructed from enclosing cached source ranges; ambiguous lists must remain untouched. Lists containing same-line nesting, such as `- - [ ] task`, are intentionally unsupported by the line-based block model.

### Edit safety

Empty bullets, including a bare `-`, `+`, or `*` with no following space, remain plain-item boundaries with their continuation text intact. Before rebuilding a list, Tidy List checks that its source ranges do not overlap and account for all non-whitespace content; unsupported or incomplete lists are left untouched. A final source-span audit rejects the entire rewrite if it would duplicate original source spans or omit non-whitespace source characters. Intentional whitespace separator normalization is still allowed.

Notes with `kanban-plugin` or `excalidraw-plugin` frontmatter are excluded before the sorting engine runs, including for manual commands. Keep this protection independent of the note's automatic-tidying and rule settings.

Global settings reload through `onExternalSettingsChange()` without writing back to disk. Missing or invalid fields preserve their current values. Stale reads, reads completed after unload, and reads that would overwrite settings edited locally while awaiting sync are ignored; accepted changes refresh the searchable settings definitions.

The normal edit path uses the text and metadata supplied together by Obsidian's `metadataCache.changed` event. Automatic tidying is armed by a file modification, not by metadata indexing alone.

For an unchanged note whose metadata was cached before the plugin loaded, the manual command can bootstrap from Obsidian's existing cache. It checks cache identity, file timestamp and size, and whether a modification occurred during the read. Modified notes instead wait for paired metadata. If matching metadata is not ready, the command waits briefly and then asks you to retry rather than using offsets against different text.

An open source editor is changed with one bounded transaction, preserving undo history. The cursor and selection follow their original task or note text through sorting and routing, including nested content and duplicate task names. When the cursor moves, the editor scrolls to keep it visible. If any open source editor for the file differs from the metadata snapshot, tidying skips that edit. For files without a source editor, including Reading view, `vault.process` checks that the current text still matches before writing. A concurrent edit or newly opened source editor causes the write to be skipped. Automatic failures do not show repeated notices; use the manual command to see configuration or processing errors.

## Releases

GitHub Actions runs the checks, tests, and build on pull requests and pushes to `main`. Successful pushes to `main` also run release-please, using conventional commits to maintain a release PR with version bumps and a changelog. The initial release is `0.1.0`.

Merging that PR creates a GitHub release. The workflow then checks out the exact tagged commit, verifies that the tag matches `manifest.json`, builds the plugin, generates GitHub build-provenance attestations, and attaches `main.js` and `manifest.json`. Obsidian requires a plain version tag such as `0.1.0`, **not** `v0.1.0`. Release-please updates both `package.json` and `manifest.json`; nothing is published to npm.

The workflow uses GitHub's built-in `GITHUB_TOKEN`; no App credentials or custom secrets are needed. In the repository's **Settings → Actions → General → Workflow permissions**, enable **Allow GitHub Actions to create and approve pull requests** so release-please can open its PRs.

### Checking a release PR

Release-please PRs may show a CI run awaiting approval. Approve that run from the PR to check the release before merging. If no run is available, manually run the **CI** workflow against the release branch and leave `release_tag` empty. Merging the PR also runs CI on `main` before release-please creates the release.

### Release attestations

The release-build job uses `actions/attest` to attest the exact `main.js` and `manifest.json` files uploaded to the release. GitHub's built-in token and OIDC identity handle signing; no custom signing secrets are needed. Attestation permissions are scoped to that job, not pull-request builds.

For a downloaded release asset, verify its provenance with:

```sh
gh attestation verify main.js --repo folke/obsidian-tidy-list
```

Automatic provenance records the workflow run's commit. Attestation is therefore generated only when that commit matches the checked-out release source. Historical rebuilds of a different commit skip attestation with a warning rather than attest the wrong source. Existing releases do not gain attestations just because the workflow changes; publish a new release through the updated workflow.

### Recovering a failed asset upload

Asset uploads use a separate job with scoped write permissions. If an upload fails, manually run the **CI** workflow on `main` with `release_tag` set to the existing release version. It rebuilds and uploads from the tagged commit without creating a new release.

Once an initial release and its assets are available, submit the repository to the [Obsidian Community directory](https://community.obsidian.md). Subsequent versions only require new GitHub releases, not another directory submission.
