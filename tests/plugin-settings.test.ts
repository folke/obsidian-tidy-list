import { afterAll, describe, expect, mock, test } from "bun:test"
import type { CachedMetadata, TFile } from "obsidian"

import { DEFAULT_ORDER } from "../src/config.ts"
import type { Settings } from "../src/config.ts"
import type TidyList from "../src/main.ts"
import { simpleCache } from "./helpers.ts"

class MockPlugin {
  cleanups: (() => void)[] = []
  tabs: MockSettingsTab[] = []
  loadData = mock(async (): Promise<unknown> => null)
  saveData = mock(async (_data: unknown) => {})
  app = {
    metadataCache: { on: mock(() => ({})) },
    vault: {
      on: mock(() => ({})),
      process: mock(async (_file: unknown, transform: (text: string) => string) =>
        transform(source)
      ),
    },
    workspace: {
      getLeavesOfType: mock((): { view: MockMarkdownView }[] => []),
    },
  }

  addCommand(_command: unknown): void {}
  addSettingTab(tab: MockSettingsTab): void {
    this.tabs.push(tab)
  }
  registerEvent(_event: unknown): void {}
  register(cleanup: () => void): void {
    this.cleanups.push(cleanup)
  }
}

class MockSettingsTab {
  update = mock(() => {})
  getControlValue(_key: string): unknown {
    return undefined
  }
}

class MockFile {
  path = "tasks.md"
}
class MockMarkdownView {
  file: unknown
  editor = { getValue: mock(() => source), transaction: mock(() => {}) }
  getMode(): string {
    return "source"
  }
}

const notices: string[] = []
await mock.module("obsidian", () => ({
  MarkdownView: MockMarkdownView,
  Notice: class {
    constructor(message: string) {
      notices.push(message)
    }
    hide(): void {}
  },
  Plugin: MockPlugin,
  PluginSettingTab: MockSettingsTab,
  TFile: MockFile,
}))
const { default: Plugin } = await import("../src/main.ts")
const { TFile: File } = await import("obsidian")
afterAll(() => mock.restore())

const source = "- [x] done\n- [ ] open\n"

async function setup(saved: unknown = null) {
  const plugin = new (Plugin as unknown as new () => TidyList)()
  const host = plugin as unknown as MockPlugin
  host.loadData.mockResolvedValue(saved)
  await plugin.onload()
  const tab = host.tabs[0]!
  return { host, plugin, tab }
}

function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe("plugin settings lifecycle", () => {
  test("startup validates saved fields independently and retains the settings tab", async () => {
    const { host, plugin, tab } = await setup({ automatic: false, order: ["not a rule"] })
    expect(plugin.settings).toEqual({ automatic: false, order: DEFAULT_ORDER })
    expect(plugin.settings.order).not.toBe(DEFAULT_ORDER)
    expect(host.tabs).toHaveLength(1)
    expect(tab.getControlValue("order")).toBe(DEFAULT_ORDER.join("\n"))
    expect(host.saveData).not.toHaveBeenCalled()
  })

  test("external changes update live settings and refresh the retained tab without saving", async () => {
    const { host, plugin, tab } = await setup()
    const saved = { automatic: false, order: ["[x]", "[ ]"] }
    host.loadData.mockResolvedValue(saved)
    await plugin.onExternalSettingsChange()
    expect(plugin.settings).toEqual(saved)
    expect(plugin.settings.order).not.toBe(saved.order)
    expect(tab.getControlValue("order")).toBe("[x]\n[ ]")
    expect(tab.update).toHaveBeenCalledTimes(1)
    expect(host.saveData).not.toHaveBeenCalled()
  })

  test("unchanged, missing, invalid, and unreadable external data neither reset nor refresh", async () => {
    const initial = { automatic: false, order: ["[x]", "[ ]"] }
    const { host, plugin, tab } = await setup(initial)
    for (const saved of [initial, null, {}, { automatic: "yes", order: ["bad"] }]) {
      host.loadData.mockResolvedValue(saved)
      await plugin.onExternalSettingsChange()
    }
    host.loadData.mockRejectedValue(new Error("sync in progress"))
    await plugin.onExternalSettingsChange()
    expect(plugin.settings).toEqual(initial)
    expect(tab.update).not.toHaveBeenCalled()
    expect(host.saveData).not.toHaveBeenCalled()
  })

  test("external partial data applies its valid field while preserving invalid fields", async () => {
    const { host, plugin, tab } = await setup({ order: ["[x]", "[ ]"] })
    host.loadData.mockResolvedValue({ automatic: false, order: ["invalid"] })
    await plugin.onExternalSettingsChange()
    expect(plugin.settings).toEqual({ automatic: false, order: ["[x]", "[ ]"] })
    expect(tab.update).toHaveBeenCalledTimes(1)
    expect(host.saveData).not.toHaveBeenCalled()
  })

  test("a slower external request cannot overwrite a newer completed request", async () => {
    const { host, plugin, tab } = await setup()
    const older = deferred()
    const newer = deferred()
    host.loadData.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const first = plugin.onExternalSettingsChange()
    const second = plugin.onExternalSettingsChange()
    newer.resolve({ automatic: false, order: ["[x]"] })
    await second
    older.resolve({ automatic: true, order: ["[ ]"] })
    await first
    expect(plugin.settings).toEqual({ automatic: false, order: ["[x]"] })
    expect(tab.update).toHaveBeenCalledTimes(1)
  })

  test.each(["automatic", "order"])("pending reload preserves local %s edits", async (field) => {
    const { host, plugin, tab } = await setup()
    const pending = deferred()
    host.loadData.mockReturnValueOnce(pending.promise)
    const reload = plugin.onExternalSettingsChange()
    if (field === "automatic") plugin.settings.automatic = false
    else plugin.settings.order.reverse()
    const local: Settings = { ...plugin.settings, order: [...plugin.settings.order] }
    pending.resolve({ automatic: true, order: ["[x]"] })
    await reload
    expect(plugin.settings).toEqual(local)
    expect(tab.update).not.toHaveBeenCalled()
    expect(host.saveData).not.toHaveBeenCalled()
  })

  test("unloading while a reload is pending prevents a late update", async () => {
    const { host, plugin, tab } = await setup()
    const before = { ...plugin.settings, order: [...plugin.settings.order] }
    const pending = deferred()
    host.loadData.mockReturnValueOnce(pending.promise)
    const reload = plugin.onExternalSettingsChange()
    for (const cleanup of host.cleanups) cleanup()
    pending.resolve({ automatic: false, order: [] })
    await reload
    expect(plugin.settings).toEqual(before)
    expect(tab.update).not.toHaveBeenCalled()
    expect(host.saveData).not.toHaveBeenCalled()
  })
})

function run(plugin: TidyList, file: TFile, cache: CachedMetadata, manual: boolean) {
  return (
    plugin as unknown as {
      run: (
        file: TFile,
        snapshot: { cache: CachedMetadata; text: string },
        manual: boolean
      ) => Promise<void>
    }
  ).run(file, { cache, text: source }, manual)
}

describe("managed-note write guards", () => {
  test.each(["kanban-plugin", "excalidraw-plugin"])(
    "%s blocks automatic and manual writes, even with explicit tidy overrides",
    async (key) => {
      const { host, plugin } = await setup()
      const file = new File()
      const view = new MockMarkdownView()
      view.file = file
      for (const openEditor of [false, true]) {
        host.app.workspace.getLeavesOfType.mockReturnValue(openEditor ? [{ view }] : [])
        for (const value of ["basic", false, null]) {
          const cache = {
            ...simpleCache(source),
            frontmatter: {
              [key]: value,
              "tidy-list-auto": true,
              "tidy-list": ["[ ]", "[x]"],
            },
          }
          notices.length = 0
          await run(plugin, file, cache, false)
          expect(notices).toEqual([])
          await run(plugin, file, cache, true)
          expect(notices).toEqual([
            "Tidy List: this note is managed by Kanban or Excalidraw and is left untouched.",
          ])
        }
      }
      expect(host.app.vault.process).not.toHaveBeenCalled()
      expect(view.editor.transaction).not.toHaveBeenCalled()
      expect(view.editor.getValue).not.toHaveBeenCalled()
      expect(host.app.workspace.getLeavesOfType).not.toHaveBeenCalled()
    }
  )

  test("managed-note protection precedes even invalid explicit rule parsing", async () => {
    const { host, plugin } = await setup()
    notices.length = 0
    await run(
      plugin,
      new File(),
      { ...simpleCache(source), frontmatter: { "kanban-plugin": null, "tidy-list": ["bad"] } },
      true
    )
    expect(notices).toEqual([
      "Tidy List: this note is managed by Kanban or Excalidraw and is left untouched.",
    ])
    expect(host.app.vault.process).not.toHaveBeenCalled()
  })

  test("ordinary notes still reach the vault write path", async () => {
    const { host, plugin } = await setup()
    await run(plugin, new File(), simpleCache(source), false)
    expect(host.app.vault.process).toHaveBeenCalledTimes(1)
    await expect(host.app.vault.process.mock.results[0]?.value).resolves.toBe(
      "- [ ] open\n- [x] done\n"
    )
  })
})
