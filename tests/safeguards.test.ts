import { describe, expect, test } from "bun:test"

import { DEFAULT_ORDER, isManagedNote, settingsFromData } from "../src/config.ts"

const current = { automatic: true, order: ["[ ]", "## Done", "[x]"] }

describe("settings data", () => {
  test("valid synced settings replace fields without sharing the stored arrays", () => {
    const stored = { automatic: false, order: ["[ ] #movie", "[x]"] }
    const next = settingsFromData(stored, current)
    expect(next).toEqual(stored)
    expect(next.order).not.toBe(stored.order)
    expect(current).toEqual({ automatic: true, order: ["[ ]", "## Done", "[x]"] })
  })

  test("missing, partial, or invalid sync data does not reset working preferences", () => {
    for (const value of [
      undefined,
      null,
      [],
      {},
      "incomplete",
      { automatic: "false" },
      { order: ["bad"] },
    ]) {
      expect(settingsFromData(value, current)).toEqual(current)
    }
    expect(settingsFromData({ automatic: false }, current)).toEqual({
      ...current,
      automatic: false,
    })
    expect(settingsFromData({ order: ["[/]", "[ ]"] }, current)).toEqual({
      automatic: true,
      order: ["[/]", "[ ]"],
    })
  })

  test("invalid fields do not prevent an independent valid field from updating", () => {
    expect(settingsFromData({ automatic: false, order: ["bad"] }, current)).toEqual({
      ...current,
      automatic: false,
    })
  })

  test("an explicitly empty rule list is valid, not missing", () => {
    expect(settingsFromData({ order: [] }, current)).toEqual({ automatic: true, order: [] })
  })

  test("startup can use defaults without mutating their rule list", () => {
    const defaults = { automatic: true, order: [...DEFAULT_ORDER] }
    const next = settingsFromData(null, defaults)
    expect(next).toEqual(defaults)
    expect(next.order).not.toBe(defaults.order)
  })
})

describe("managed-note protection", () => {
  test.each(["kanban-plugin", "excalidraw-plugin"])("recognizes %s by property presence", (key) => {
    for (const value of ["basic", "parsed", true, false, null, ""]) {
      expect(isManagedNote({ [key]: value, "tidy-list-auto": true })).toBe(true)
    }
  })

  test("ordinary notes and their task settings are not excluded", () => {
    expect(isManagedNote()).toBe(false)
    expect(isManagedNote({})).toBe(false)
    expect(isManagedNote({ "tidy-list": DEFAULT_ORDER, "tidy-list-auto": true })).toBe(false)
    expect(isManagedNote({ tags: ["kanban", "excalidraw"] })).toBe(false)
  })
})
