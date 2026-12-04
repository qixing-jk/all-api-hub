import { describe, expect, it } from "vitest"

import { readOption } from "../../../scripts/dev-bridge/arguments.mjs"

describe("native bridge command arguments", () => {
  it("returns the value following the requested option", () => {
    expect(
      readOption(["--browser", "edge", "--extension-id", "abc"], "--browser"),
    ).toBe("edge")
  })

  it("returns undefined when the option or its value is missing", () => {
    expect(readOption(["--browser"], "--browser")).toBeUndefined()
    expect(readOption(["--browser", ""], "--browser")).toBeUndefined()
    expect(readOption(["--browser", "edge"], "--extension-id")).toBeUndefined()
  })
})
