import { describe, expect, test } from "bun:test"

import { DEFAULT_ORDER, parseOrder } from "../src/config.ts"
import { tidy } from "../src/tidy.ts"
import { simpleCache } from "./helpers.ts"

const routing = ["[ ]", "## Done", "[x]"]
const run = (text: string, order = routing) => tidy(text, simpleCache(text), parseOrder(order))

function expectRouting(source: string, expected: string, order = routing) {
  expect(run(source, order)).toBe(expected)
  // Reparse the result rather than reusing offsets from the original source.
  expect(run(expected, order)).toBe(expected)
}

describe("routed arrival batches", () => {
  test.each([false, true])(
    "one source list preserves arrival order with destination first = %p",
    (destinationFirst) => {
      const source = "## Todo\n- [x] first\n- [ ] stays\n- [x] second\n"
      const destination = "## Done\n- [x] existing first\n- [x] existing second\n"
      const remaining = "## Todo\n- [ ] stays\n"
      const expected =
        "## Done\n- [x] first\n- [x] second\n- [x] existing first\n- [x] existing second\n"
      expectRouting(
        destinationFirst ? destination + source : source + destination,
        destinationFirst ? expected + remaining : remaining + expected
      )
    }
  )

  test.each([false, true])(
    "multiple source lists preserve global source order with destination first = %p",
    (destinationFirst) => {
      const sources =
        "## Todo\n- [x] first\n- [x] second\n- [ ] stays first\n\nBetween lists.\n\n" +
        "- [x] third\n- [x] fourth\n- [ ] stays second\n"
      const destination = "## Done\n- [x] existing\n"
      const remaining = "## Todo\n- [ ] stays first\n\nBetween lists.\n\n- [ ] stays second\n"
      const expected =
        "## Done\n- [x] first\n- [x] second\n- [x] third\n- [x] fourth\n- [x] existing\n"
      expectRouting(
        destinationFirst ? destination + sources : sources + destination,
        destinationFirst ? expected + remaining : remaining + expected
      )
    }
  )

  test("arrivals from lists on both sides of the destination keep source order", () => {
    expectRouting(
      "## Before\n- [x] first\n- [ ] stays before\n## Done\n- [x] existing\n" +
        "## After\n- [x] second\n- [ ] stays after\n",
      "## Before\n- [ ] stays before\n## Done\n- [x] first\n- [x] second\n- [x] existing\n" +
        "## After\n- [ ] stays after\n"
    )
  })

  test("arrival ties win, but rule rank, priority and due date still take precedence", () => {
    const order = ["[/]", "## Inbox", "[ ] #urgent", "[ ]"]
    expectRouting(
      "## Todo\n- [ ] incoming #urgent\n- [ ] incoming high ⏫ 📅 2027-01-01\n" +
        "- [ ] incoming tie 📅 2027-02-01\n- [/] stays\n## Inbox\n" +
        "- [ ] existing highest 🔺\n- [ ] existing urgent #urgent\n" +
        "- [ ] existing early 📅 2027-01-01\n- [ ] existing tie 📅 2027-02-01\n",
      "## Todo\n- [/] stays\n## Inbox\n- [ ] incoming #urgent\n- [ ] existing urgent #urgent\n" +
        "- [ ] existing highest 🔺\n- [ ] incoming high ⏫ 📅 2027-01-01\n" +
        "- [ ] existing early 📅 2027-01-01\n- [ ] incoming tie 📅 2027-02-01\n" +
        "- [ ] existing tie 📅 2027-02-01\n",
      order
    )
  })

  test("ordinary sorting without routes keeps equal-key source order", () => {
    const source = "- [x] done first\n- [ ] open first\n- [x] done second\n- [ ] open second\n"
    expectRouting(
      source,
      "- [ ] open first\n- [ ] open second\n- [x] done first\n- [x] done second\n",
      DEFAULT_ORDER
    )
  })

  test("reopened fallback prepends a whole batch to the first ordinary list", () => {
    expectRouting(
      "## Todo\n- [ ] existing\n\nParagraph.\n\n- [ ] other list\n## Done\n" +
        "- [ ] reopened first\n- [x] still done\n- [ ] reopened second\n",
      "## Todo\n- [ ] reopened first\n- [ ] reopened second\n- [ ] existing\n" +
        "\nParagraph.\n\n- [ ] other list\n## Done\n- [x] still done\n"
    )
  })

  test.each(["- Plain note", "- [?] unknown", "1. [x] ordered"])(
    "top-of-list barrier %p stays between arrivals and existing sortable tasks",
    (barrier) => {
      expectRouting(
        "## Todo\n- [x] incoming second\n- [x] incoming first ⏫\n- [ ] stays\n" +
          `## Done\n${barrier}\n- [x] existing low 🔽\n- [x] existing highest 🔺\n`,
        "## Todo\n- [ ] stays\n## Done\n- [x] incoming first ⏫\n- [x] incoming second\n" +
          `${barrier}\n- [x] existing highest 🔺\n- [x] existing low 🔽\n`
      )
    }
  )
})
