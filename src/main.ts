import { MarkdownView, Notice, Plugin, PluginSettingTab, TFile } from "obsidian"
import type { CachedMetadata, Editor, SettingDefinitionItem } from "obsidian"

import { DEFAULT_ORDER, isManagedNote, parseOrder, settingsFromData } from "./config.ts"
import type { Rules, Settings } from "./config.ts"
import { tidyWithMapping } from "./tidy.ts"

interface Snapshot {
  cache: CachedMetadata
  text: string
}

interface ManualRequest {
  text: string
  timer: number
}

const DEBOUNCE_MS = 500
const METADATA_WAIT_MS = 2500

function notify(message: string): Notice {
  return new Notice(message)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function positionAt(text: string, offset: number): { ch: number; line: number } {
  const before = text.slice(0, offset)
  return { ch: offset - before.lastIndexOf("\n") - 1, line: before.split("\n").length - 1 }
}

/** A single bounded replacement keeps unchanged prefixes/suffixes out of undo history. */
function replaceInEditor(
  editor: Editor,
  before: string,
  after: string,
  mapOffset: (offset: number) => number
): void {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let oldEnd = before.length
  let newEnd = after.length
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  const mapPosition = (position: { ch: number; line: number }) =>
    positionAt(after, mapOffset(editor.posToOffset(position)))

  const selections = editor.listSelections().map((selection) => ({
    from: mapPosition(selection.anchor),
    to: mapPosition(selection.head),
  }))
  const cursor = editor.getCursor()
  const mappedCursor = mapPosition(cursor)
  editor.transaction({
    changes: [
      {
        from: editor.offsetToPos(start),
        text: after.slice(start, newEnd),
        to: editor.offsetToPos(oldEnd),
      },
    ],
    selections,
  })
  if (cursor.line !== mappedCursor.line || cursor.ch !== mappedCursor.ch) {
    editor.scrollIntoView({ from: mappedCursor, to: mappedCursor })
  }
}

export default class TidyList extends Plugin {
  settings: Settings = { automatic: true, order: [...DEFAULT_ORDER] }
  private snapshots = new WeakMap<TFile, Snapshot>()
  private armed = new WeakSet<TFile>()
  private revisions = new WeakMap<TFile, number>()
  private timers = new Map<TFile, number>()
  private manual = new Map<TFile, ManualRequest>()
  private stopped = false
  private settingsTab?: TidyListSettings
  private settingsRequest = 0

  override async onload(): Promise<void> {
    this.settings = settingsFromData(await this.loadData(), this.settings)

    this.settingsTab = new TidyListSettings(this)
    this.addSettingTab(this.settingsTab)
    this.addCommand({
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView)
        if (!view?.file) return false
        if (!checking)
          void this.requestManual(view.file, view.getMode() === "source" ? view.editor : undefined)
        return true
      },
      id: "tidy-current-note",
      name: "Tidy current note",
    })

    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return
        this.revisions.set(file, (this.revisions.get(file) ?? 0) + 1)
        this.armed.add(file)
        this.cancelTimer(file)
      })
    )
    this.registerEvent(
      this.app.metadataCache.on("changed", (file, text, cache) => {
        const snapshot = { cache, text }
        this.snapshots.set(file, snapshot)
        const manual = this.manual.get(file)
        if (manual) {
          this.cancelManual(file)
          if (manual.text === text) void this.run(file, snapshot, true)
          else notify("Tidy List: note changed; run Tidy current note again.")
        }
        if (!this.armed.has(file)) return
        this.armed.delete(file)
        this.cancelTimer(file)
        const timer = window.setTimeout(() => {
          this.timers.delete(file)
          void this.run(file, snapshot, false)
        }, DEBOUNCE_MS)
        this.timers.set(file, timer)
      })
    )
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (!(file instanceof TFile)) return
        this.cancelTimer(file)
        this.cancelManual(file)
        this.snapshots.delete(file)
        this.armed.delete(file)
      })
    )
    this.register(() => {
      this.stopped = true
      for (const timer of this.timers.values()) window.clearTimeout(timer)
      for (const request of this.manual.values()) window.clearTimeout(request.timer)
      this.timers.clear()
      this.manual.clear()
    })
  }

  async onExternalSettingsChange(): Promise<void> {
    const request = ++this.settingsRequest
    const before = { automatic: this.settings.automatic, order: [...this.settings.order] }
    let saved: unknown
    try {
      saved = await this.loadData()
    } catch {
      // A settings file caught mid-sync should not reset the running plugin.
      return
    }
    if (this.isStopped() || request !== this.settingsRequest || !this.sameSettings(before)) return
    const next = settingsFromData(saved, this.settings)
    if (this.sameSettings(next)) return
    this.settings = next
    this.settingsTab?.update()
  }

  private sameSettings(other: Settings): boolean {
    return (
      this.settings.automatic === other.automatic &&
      this.settings.order.length === other.order.length &&
      this.settings.order.every((entry, index) => entry === other.order[index])
    )
  }

  private isStopped(): boolean {
    return this.stopped
  }

  private cancelTimer(file: TFile): void {
    const timer = this.timers.get(file)
    if (timer !== undefined) window.clearTimeout(timer)
    this.timers.delete(file)
  }

  private cancelManual(file: TFile): void {
    const request = this.manual.get(file)
    if (request) window.clearTimeout(request.timer)
    this.manual.delete(file)
  }

  private async requestManual(file: TFile, editor: Editor | undefined): Promise<void> {
    try {
      const text = editor ? editor.getValue() : await this.app.vault.read(file)
      if (this.isStopped()) return
      this.cancelTimer(file)
      this.cancelManual(file)
      const existing = this.snapshots.get(file)
      const seeded = existing?.text === text ? existing : await this.seedSnapshot(file, text)
      if (this.isStopped()) return
      // A paired changed event may have arrived while the bootstrap read was pending.
      const latest = this.snapshots.get(file)
      const snapshot = latest?.text === text ? latest : seeded
      if (snapshot?.text === text) {
        await this.run(file, snapshot, true)
        return
      }
      const timer = window.setTimeout(() => {
        this.manual.delete(file)
        notify(
          "Tidy List: matching metadata is not ready. Wait for indexing or save the note, then try again."
        )
      }, METADATA_WAIT_MS)
      this.manual.set(file, { text, timer })
    } catch (error) {
      if (!this.isStopped()) notify(`Tidy List: ${errorMessage(error)}`)
    }
  }

  /** Bootstrap only a manually requested, unchanged file using the public cache API. */
  private async seedSnapshot(file: TFile, expected: string): Promise<Snapshot | undefined> {
    if (this.armed.has(file)) return undefined
    const cache = this.app.metadataCache.getFileCache(file)
    if (!cache) return undefined
    const revision = this.revisions.get(file) ?? 0
    const { mtime, size } = file.stat
    const text = await this.app.vault.read(file)
    if (
      this.isStopped() ||
      text !== expected ||
      this.armed.has(file) ||
      (this.revisions.get(file) ?? 0) !== revision ||
      file.stat.mtime !== mtime ||
      file.stat.size !== size ||
      this.app.metadataCache.getFileCache(file) !== cache
    )
      return undefined
    const snapshot = { cache, text }
    this.snapshots.set(file, snapshot)
    return snapshot
  }

  private rulesFor(snapshot: Snapshot, manual: boolean): Rules | undefined {
    const frontmatter: Record<string, unknown> = snapshot.cache.frontmatter ?? {}
    const automatic =
      typeof frontmatter["tidy-list-auto"] === "boolean"
        ? frontmatter["tidy-list-auto"]
        : this.settings.automatic
    if (!manual && !automatic) return undefined
    return parseOrder(
      Object.hasOwn(frontmatter, "tidy-list") ? frontmatter["tidy-list"] : this.settings.order
    )
  }

  private sourceEditors(file: TFile): Editor[] {
    return this.app.workspace.getLeavesOfType("markdown").flatMap((leaf) => {
      const { view } = leaf
      return view instanceof MarkdownView && view.file === file && view.getMode() === "source"
        ? [view.editor]
        : []
    })
  }

  private async run(file: TFile, snapshot: Snapshot, manual: boolean): Promise<void> {
    try {
      if (this.isStopped()) return
      if (isManagedNote(snapshot.cache.frontmatter)) {
        if (manual)
          notify("Tidy List: this note is managed by Kanban or Excalidraw and is left untouched.")
        return
      }
      const rules = this.rulesFor(snapshot, manual)
      if (!rules) return
      const result = tidyWithMapping(snapshot.text, snapshot.cache, rules)
      const after = result.text
      if (after === snapshot.text) {
        if (manual) notify("Tidy List: no changes needed.")
        return
      }
      const editors = this.sourceEditors(file)
      if (editors.some((editor) => editor.getValue() !== snapshot.text)) {
        if (manual) notify("Tidy List: editor changed; wait for metadata and try again.")
        return
      }
      const editor = editors[0]
      if (editor) {
        replaceInEditor(editor, snapshot.text, after, result.mapOffset)
        return
      }
      const write = { applied: false }
      await this.app.vault.process(file, (current) => {
        // Recheck after the asynchronous read, including editors opened in the meantime.
        if (this.isStopped() || current !== snapshot.text || this.sourceEditors(file).length)
          return current
        write.applied = true
        return after
      })
      if (manual && !write.applied && !this.isStopped()) {
        notify("Tidy List: note changed or opened in an editor; try again.")
      }
    } catch (error) {
      // Automatic failures must never interrupt typing or emit repeated notices.
      if (manual && !this.isStopped()) notify(`Tidy List: ${errorMessage(error)}`)
    }
  }
}

class TidyListSettings extends PluginSettingTab {
  constructor(private plugin: TidyList) {
    super(plugin.app, plugin)
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        aliases: ["automatic sorting", "auto-sort"],
        control: { defaultValue: true, key: "automatic", type: "toggle" },
        desc: "Tidy after edits. A note's tidy-list-auto property can override this setting.",
        name: "Automatic tidying",
      },
      {
        aliases: ["sorting", "grouping", "tags", "sections", "checkboxes"],
        control: {
          defaultValue: DEFAULT_ORDER.join("\n"),
          key: "order",
          rows: 10,
          type: "textarea",
          validate: (value) => {
            try {
              this.orderFromText(value)
            } catch (error) {
              return errorMessage(error)
            }
          },
        },
        desc: "One checkbox rule (e.g. [ ] #movie) or heading per line. First match wins; headings route the rules below them.",
        name: "Order and destinations",
      },
    ]
  }

  override getControlValue(key: string): unknown {
    return key === "order" ? this.plugin.settings.order.join("\n") : super.getControlValue(key)
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    if (key !== "order") {
      await super.setControlValue(key, value)
      return
    }
    if (typeof value !== "string") throw new Error("Order must be text.")
    this.plugin.settings.order = this.orderFromText(value)
    await this.plugin.saveData(this.plugin.settings)
  }

  private orderFromText(value: string): string[] {
    const order = value
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
    parseOrder(order)
    return order
  }
}
