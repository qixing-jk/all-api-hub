import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  toAccountSourceValue,
  toProfileSourceValue,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useModelSourceSelect } from "~/features/ModelList/catalog/ModelSourceSelect"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

describe("useModelSourceSelect", () => {
  it("builds account and profile choices and reports source changes", () => {
    const setSelectedSourceValue = vi.fn()
    const { result } = renderHook(() =>
      useModelSourceSelect({
        selectedSourceValue: "",
        setSelectedSourceValue,
        accounts: [{ id: "north", name: "Northstar" }],
        profiles: [{ id: "profile", name: "Profile", baseUrl: "not a URL" }],
      }),
    )
    expect(result.current.options.map((option) => option.value)).toEqual([
      "all",
      toAccountSourceValue("north"),
      toProfileSourceValue("profile"),
    ])
    expect(result.current.options.at(-1)?.label).toContain("not a URL")
    result.current.onChange(toProfileSourceValue("profile"))
    expect(setSelectedSourceValue).toHaveBeenCalledWith(
      toProfileSourceValue("profile"),
    )
  })

  it("records unknown analytics source values without changing the selection contract", () => {
    const setSelectedSourceValue = vi.fn()
    const { result } = renderHook(() =>
      useModelSourceSelect({
        selectedSourceValue: "unknown-source",
        setSelectedSourceValue,
        accounts: [],
        profiles: [],
      }),
    )

    result.current.onChange("unknown-source")
    expect(setSelectedSourceValue).toHaveBeenCalledWith("unknown-source")
  })
})
