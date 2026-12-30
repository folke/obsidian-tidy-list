# Obsidian metadata fixtures

Captured from the real Obsidian 1.16.2 desktop app in an isolated vault/profile, without third-party parsing or mock metadata.

- `task-blocks.md` and `task-blocks.cache.json` cover continuation paragraphs, nested tasks, block IDs, custom statuses, numbered lists, quotes, and fenced code. Source Markdown is intentionally excluded from formatting so cached offsets remain valid.
- `sorter-cases.json` pairs each input with its actual `metadataCache` output and verified sorted Markdown. The live probe also wrote each result back to Obsidian, waited for indexing, and verified a second tidy made no further changes.

- `tag-routing.json` records actual Obsidian tag metadata and routing: case-insensitive exact tags, nested tag names, and exclusion of inline code, escaped tags, link URL fragments, and frontmatter tags. Nested tasks remain with their parent.

- `same-line-list.json` confirms Obsidian emits separate parent and child items on the same line for `- - [ ] task`. These overlapping line-based blocks must not be independently sorted or routed.

- `hierarchy.json` captures one-space and variable-indent siblings, explicit nested parent links (including parent line zero), tabs, wide numbered markers, and loose multiline nested lists. All nine cases were sorted, reparsed by Obsidian, and checked for idempotence.

- `bare-bullets.json` captures empty `-`, `+`, `*`, and numbered markers, leading and trailing empty items, nested continuations, and a bare bullet at EOF. The original implementation lost text with these actual caches. All eight fixed outputs were reparsed by Obsidian and verified idempotent.

The Bun tests replay the recorded metadata without launching Obsidian. `tests/helpers.ts` supplies a deliberately limited synthetic cache for additional focused cases; it is not a Markdown parser or a substitute for these real-app fixtures.
