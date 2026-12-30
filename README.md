# Tidy List

Sort tasks in your Markdown notes, with optional routing to existing headings. Tidy List edits the note itself; it does not create a separate task view.

## Usage

Enable **Tidy List** in Obsidian's Community plugins. Automatic tidying is **on by default**: after a Markdown file is modified and Obsidian updates its metadata, the plugin waits about 500 ms before tidying. This includes checkbox changes in Reading view. Simply opening a note or indexing the vault does not trigger a tidy, and enabling the plugin does not rewrite all your notes.

Run **Tidy List: Tidy current note** from the command palette to tidy the active Markdown note explicitly. The command works even when automatic tidying is disabled.

### Default order

Under **Settings → Tidy List**, edit **Order and destinations**, with one entry per line. The default is:

```text
[/]
[ ]
[x]
[-]
```

Earlier matching rules sort first. Symbols are case-sensitive, so `[X]` is different from `[x]`; add any custom single-character checkbox states you use, including Unicode symbols. Duplicate rules (the same symbol and tag set) and malformed entries are rejected. An empty order disables sorting and routing for all symbols.

Within each matching rule, tasks sort by:

1. Priority: `🔺`, `⏫`, `🔼`, no priority, `🔽`, `⏬`.
2. Due date written as `📅 YYYY-MM-DD`, earliest first; undated tasks come last.
3. Original order when the keys are equal.

Priority and date markers are read from the task's first line. This is not a full Tasks-plugin query or date parser.

### Tagged rules

Add tags after a checkbox symbol to give matching tasks their own position in the order:

```text
[ ] #urgent #work
[ ] #urgent
[/]
[ ]
[x]
[-]
```

A rule matches its checkbox symbol and **all** its tags. The first matching rule wins: in this example, urgent work tasks come first, other urgent open tasks next, then in-progress tasks, then other open tasks. Rule order takes precedence over priority and due date. Put more specific rules before broader ones when you want them to win.

Tags match exact full names, case-insensitively: `#MOVIE` matches `#movie`, but `#movie` does not match `#movies` or `#movie/sub`. Rule tags are normalized to lowercase with a leading `#`; duplicate rules are rejected even if their tags differ only in case or ordering. Tag names may contain letters, numbers, Unicode characters, `_`, `-`, and `/`, but cannot be purely numeric. Wildcards and negation are not supported.

Only actual tags reported by Obsidian's metadata cache on a task's **own first line** count. Tags in child tasks or continuation lines do not apply to the parent. Hashtag-looking text in inline code, escaped tags, and Markdown link URLs is not treated as a tag when Obsidian does not report it. If tag metadata is unavailable, no tags match; the plugin does not scan the text as a substitute.

Each configured symbol always has an untagged fallback, which matches that symbol regardless of tags:

- An explicit bare rule such as `[ ]` keeps exactly the position and destination you give it. A bare rule before tagged rules intentionally shadows those later rules.
- If there is no explicit bare rule anywhere for a symbol, an implicit bare rule is inserted immediately after that symbol's **last tagged rule**, inheriting that last rule's destination. Tagged-only configuration does not exclude other tasks with that checkbox symbol.

### Per-note settings

The `tidy-list` property **replaces**, rather than extends, the global order. Quote the entries in YAML:

```yaml
---
tidy-list:
  - "[/]"
  - "[ ]"
  - "[x]"
  - "[-]"
tidy-list-auto: false
---
```

`tidy-list-auto` must be a YAML boolean (`true` or `false`). It overrides the global **Automatic tidying** toggle for that note; without a boolean override, the global setting applies. It never disables the manual command. An invalid note order is not silently replaced by the global order: automatic tidying skips the note, and the manual command reports the error.

### Route tasks to headings

Insert a heading entry to give the rules that follow it a destination:

```yaml
---
tidy-list:
  - "[/]"
  - "[ ]"
  - "## Done"
  - "[x]"
  - "## Cancelled"
  - "[-]"
---
```

With existing `## Done` and `## Cancelled` headings, completed and cancelled top-level tasks move into those sections. Symbols before the first heading have no explicit destination. The same entries can be entered in the global settings textarea, without YAML quoting or list markers.

Tagged rules can route tasks too. For example, with existing `## Watch` and `## Inbox` headings:

```text
[/]
## Watch
[ ] #movie
## Inbox
[ ]
## Done
[x]
```

Open tasks tagged `#movie` route to Watch, other open tasks route to Inbox, and completed tasks route to Done. The explicit `[ ]` fallback supplies its own Inbox destination. Without that bare rule, the implicit fallback would follow `[ ] #movie` and inherit Watch, so **all open tasks** would route to Watch. Heading entries apply to every following rule until the next heading, just as with untagged rules. The first matching rule determines both sorting rank and destination.

Routing is scoped by heading branch, not by a global title search:

- A destination must match both heading level and title. For a `##` destination, matching is confined to the source task's enclosing `#` branch; deeper destinations use the nearest enclosing shallower heading.
- The destination must be unique within that scope. Missing or ambiguous destinations leave the task in its source list; the plugin does not create missing headings.
- A task already inside its destination section stays there. Otherwise, a routed task uses the destination's first direct list, or a new list within that existing heading if needed.
- If a task inside a configured destination changes to a state with **no explicit destination**, it falls back to the first non-destination list containing a task in the same heading scope. If there is no such list, it stays where it is. This fallback does not search unrelated heading branches.

### Boundaries and nested tasks

Only configured checkbox states participate in sorting and routing. Plain list items and unknown checkbox states are boundaries: configured tasks sort in runs on either side rather than crossing them. Routing to an explicit destination is a separate operation and can move a configured top-level task out of its source list.

Numbered items (`1.` or `1)`) keep their original sequence and never route between sections. Their bulleted child lists still sort recursively; numbered child lists also keep their sequence. Routed tasks use bulleted lists, not existing numbered procedure lists.

Nested tasks sort among their siblings, but **never route independently**. Nesting follows Obsidian's parsed parent links and list groups, rather than raw indentation. Where a parent link is missing, a containing cached source range can establish it; ambiguous lists are left untouched. A moved parent carries its child lists and continuation content with it. Code fences and quoted lists are not treated as ordinary task lists. A list containing same-line nesting, such as `- - [ ] task`, is left untouched: its items share source lines and cannot safely be moved as independent line-based blocks.

## Edit safety

Empty bullets, including a bare `-`, `+`, or `*` with no following space, remain plain-item boundaries with their continuation text intact. Before rebuilding a list, Tidy List checks that its source ranges do not overlap and account for all non-whitespace content; unsupported or incomplete lists are left untouched. A final source-span audit rejects the entire rewrite if it would duplicate original source spans or omit non-whitespace source characters. Intentional whitespace separator normalization is still allowed.

The normal edit path uses the text and metadata supplied together by Obsidian's `metadataCache.changed` event. Automatic tidying is armed by a file modification, not by metadata indexing alone.

For an unchanged note whose metadata was cached before the plugin loaded, the manual command can bootstrap from Obsidian's existing cache. It checks cache identity, file timestamp and size, and whether a modification occurred during the read. Modified notes instead wait for paired metadata. If matching metadata is not ready, the command waits briefly and then asks you to retry rather than using offsets against different text.

An open source editor is changed with one bounded transaction, preserving undo history. The cursor and selection follow their original task or note text through sorting and routing, including nested content and duplicate task names. When the cursor moves, the editor scrolls to keep it visible. If any open source editor for the file differs from the metadata snapshot, tidying skips that edit. For files without a source editor, including Reading view, `vault.process` checks that the current text still matches before writing. A concurrent edit or newly opened source editor causes the write to be skipped. Automatic failures do not show repeated notices; use the manual command to see configuration or processing errors.

Keep normal backups or version history: routing changes the Markdown file, and undo is available through the editor only when an editor transaction was used.

## Development

```sh
bun install
bun run dev          # rebuild main.js on changes, with an inline source map
bun run build        # produce a minified main.js for release
bun test             # Bun's native test runner
bun run check        # type-check source and tests
bun run lint         # strict oxlint
bun run format:check # oxfmt (bun run format to apply fixes)
```

The sorting engine is independent of Obsidian runtime code and consumes metadata from the matching Markdown snapshot. Tests use `bun:test`.

Bun is required for development, not for running the plugin. The build outputs a CommonJS `main.js`; Obsidian provides the `obsidian` module at runtime.

For local installation, copy `main.js` and `manifest.json` to `<vault>/.obsidian/plugins/tidy-list/`, then enable **Tidy List**. After copying a rebuild, reload the plugin in Obsidian. Watch mode rebuilds the checkout only; it does not deploy or reload it.
