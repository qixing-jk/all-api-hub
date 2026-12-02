import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { TFunction } from "i18next"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { getNativeKeyResourceEditorPresentation } from "~/features/KeyManagement/presentation/nativeKeyResourceFieldPolicy"
import { NativeResourceEditorBody } from "~/features/ResourceEditor/components/NativeResourceEditorBody"
import { ResourceSecretField } from "~/features/ResourceEditor/components/ResourceSecretField"
import { type NativeResourceEditorBodyProps } from "~/features/ResourceEditor/model/nativeResourceEditorContracts"
import {
  defineResourceEditorFieldPolicy,
  RESOURCE_MULTI_SELECT_LAYOUTS,
} from "~/features/ResourceEditor/model/resourceFieldPolicy"
import {
  createSelectOptionTokenRegistry,
  createSelectOptionTokenSnapshot,
  reconcileSelectOptionTokenRegistry,
} from "~/features/ResourceEditor/options/selectOptionTokenRegistry"
import {
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { RESOURCE_FIELD_OPTION_LOAD_TRIGGERS } from "~/services/apiAdapters/contracts/resourceNative"
import { LAOZHANG_KEY_FIELD_IDS as laoZhangFields } from "~/services/apiAdapters/newApi/keys/laozhangKeyResourceFields"
import { REQUEST_OUTCOMES } from "~/types/requestHistory"

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

const t = ((key: string, options?: { field?: string; name?: string }) => {
  const value = {
    "common:actions.moveUpItem": "Move {{name}} up",
    "common:actions.moveDownItem": "Move {{name}} down",
    "example:creator": "Creator",
    "example:basic": "Basic",
    "common:status.loading": "Loading...",
    "common:status.loadingField": "Loading {{field}}...",
    "common:status.error": "Error",
    "common:actions.loadField": "Load {{field}}",
    "common:actions.retry": "Retry",
    "common:actions.refresh": "Refresh",
    "common:actions.refreshField": "Refresh {{field}}",
    "ui:multiSelect.noOptions": "No options available",
  }[key]
  return (
    value
      ?.replace("{{field}}", options?.field ?? "")
      .replace("{{name}}", options?.name ?? "") ?? key
  )
}) as TFunction

describe("NativeResourceEditorBody", () => {
  it("commits date-time changes and offers a no-expiration reset for nullable fields", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "expiresAt", type: "date-time", nullable: true },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "expiresAt",
              section: "basic",
              order: 1,
              renderer: "date-time",
              resolveLabel: () => "Expiration",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 1 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ expiresAt: "2030-01-10T09:45" }}
        onValueChange={onValueChange}
      />,
    )

    await user.click(screen.getByRole("button", { name: /Expiration/ }))
    fireEvent.change(screen.getByLabelText("common:datePicker.time"), {
      target: { value: "17:20" },
    })
    expect(onValueChange).toHaveBeenCalledWith("expiresAt", "2030-01-10T17:20")

    await user.click(
      screen.getByRole("button", { name: "common:datePicker.noExpiration" }),
    )
    expect(onValueChange).toHaveBeenLastCalledWith("expiresAt", "")
  })

  it("keeps related inline fields in one full-width row in a two-column section", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "start", type: "text" },
          { fieldId: "end", type: "text" },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "start",
              section: "basic",
              order: 1,
              renderer: "text",
              inlineGroup: "date-range",
              resolveLabel: () => "Start",
            },
            {
              fieldId: "end",
              section: "basic",
              order: 2,
              renderer: "text",
              inlineGroup: "date-range",
              resolveLabel: () => "End",
            },
          ],
          hiddenFields: [],
          sections: { basic: { columns: 2 } },
        })}
        sectionOrder={{ basic: 1 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ start: "before", end: "after" }}
        onValueChange={() => undefined}
      />,
    )

    const start = screen.getByLabelText("Start")
    const end = screen.getByLabelText("End")
    const group = start.closest(".sm\\:col-span-2")
    expect(group).toContainElement(end)
  })

  it("leaves an inline group unspanned when the section has no two-column layout", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "start", type: "text" },
          { fieldId: "end", type: "text" },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "start",
              section: "basic",
              order: 1,
              renderer: "text",
              inlineGroup: "date-range",
              resolveLabel: () => "Start",
            },
            {
              fieldId: "end",
              section: "basic",
              order: 2,
              renderer: "text",
              inlineGroup: "date-range",
              resolveLabel: () => "End",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 1 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ start: "before", end: "after" }}
        onValueChange={() => undefined}
      />,
    )

    const start = screen.getByLabelText("Start")
    const row = start.closest("div.flex.flex-wrap")
    expect(row).not.toHaveClass("sm:col-span-2")
  })

  it("shows group descriptions and recent outcomes while keeping keyboard selection on the group ID", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "group",
            type: "select",
            options: [
              {
                value: "route-a",
                displayLabel: "Token group",
                badgeLabel: "Per token",
                secondaryLabel: "0.02×",
                description: "High concurrency",
                requestHistory: [
                  REQUEST_OUTCOMES.Success,
                  REQUEST_OUTCOMES.CallerError,
                  REQUEST_OUTCOMES.UpstreamError,
                  REQUEST_OUTCOMES.Unknown,
                ],
              },
              {
                value: "route-b",
                displayLabel: "Call group",
                badgeLabel: "Per call",
                secondaryLabel: "$0.00896",
                description: "Image models",
                requestHistory: [],
              },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "group",
              section: "basic",
              order: 0,
              renderer: "select",
              resolveLabel: () => "Group",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ group: "route-a" }}
        onValueChange={onValueChange}
      />,
    )
    const select = screen.getByRole("combobox", { name: "Group" })
    select.focus()
    await user.keyboard("{ArrowDown}")
    expect(
      await screen.findByRole("option", { name: /Token group/ }),
    ).toHaveTextContent("High concurrency")
    expect(
      screen.getByRole("option", { name: /Token group/ }),
    ).toHaveTextContent("Per token")
    expect(
      screen.getByRole("option", { name: /Call group/ }),
    ).toHaveTextContent("Image models")
    expect(screen.getAllByRole("img").length).toBeGreaterThan(0)
    await user.keyboard("{End}{Enter}")
    expect(onValueChange).toHaveBeenCalledWith("group", "route-b")
    expect(select).toHaveFocus()
  })
  it("discloses long group descriptions separately from selection and keeps restrictions visible", async () => {
    const user = userEvent.setup()
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    const description =
      "A detailed routing explanation with regional availability, supported features and fallback expectations that needs more than one short line."
    function Editor() {
      const [groups, setGroups] = useState<string[]>([])
      return (
        <NativeResourceEditorBody
          t={t}
          descriptors={[
            {
              fieldId: "groups",
              type: "multi-select",
              options: [
                { value: "a", displayLabel: "Alpha", description },
                {
                  value: "b",
                  displayLabel: "Beta",
                  description,
                  disabled: true,
                },
              ],
            },
          ]}
          policy={presentation.policy}
          sectionOrder={presentation.sectionOrder}
          sectionLabelResolvers={presentation.sectionLabelResolvers}
          values={{ groups }}
          onValueChange={(_field, value) => setGroups(value as string[])}
        />
      )
    }
    render(<Editor />)
    expect(screen.queryByText(description)).not.toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:native.editor.midcode.unavailableGroup"),
    ).toBeVisible()
    await user.click(
      screen.getAllByRole("button", {
        name: "ui:resourceSelection.showDescription",
      })[0]!,
    )
    expect(screen.getByText(description)).toBeVisible()
    expect(screen.getByRole("checkbox", { name: "Alpha" })).not.toBeChecked()
    await user.click(screen.getByText("Alpha", { exact: true }))
    expect(screen.getByRole("checkbox", { name: "Alpha" })).toBeChecked()
    expect(screen.getByText(description)).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "ui:resourceSelection.hideDescription",
      }),
    )
    expect(screen.queryByText(description)).not.toBeInTheDocument()
  })

  it("keeps small group choices simple and only offers ordering for multiple selections", async () => {
    const user = userEvent.setup()
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    function Editor() {
      const [groups, setGroups] = useState<string[]>([])
      return (
        <NativeResourceEditorBody
          t={t}
          descriptors={[
            {
              fieldId: "groups",
              type: "multi-select",
              options: [
                {
                  value: "a",
                  displayLabel: "Alpha",
                  category: { id: "one", label: "Provider One" },
                },
                {
                  value: "b",
                  displayLabel: "Beta",
                  category: { id: "one", label: "Provider One" },
                },
              ],
            },
          ]}
          policy={presentation.policy}
          sectionOrder={presentation.sectionOrder}
          sectionLabelResolvers={presentation.sectionLabelResolvers}
          values={{ groups }}
          onValueChange={(_field, value) => setGroups(value as string[])}
        />
      )
    }
    render(<Editor />)
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("textbox", { name: "ui:resourceSelection.search" }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("checkbox", { name: "Alpha" }))
    expect(
      screen.queryByRole("button", { name: "Move Alpha up" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("ui:resourceSelection.primary"),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("checkbox", { name: "Beta" }))
    await user.click(screen.getByRole("button", { name: "Move Beta up" }))
    expect(
      screen.getAllByRole("checkbox", { checked: true })[0],
    ).toHaveAccessibleName("Beta")
    await user.click(screen.getByRole("button", { name: "Move Beta down" }))
    expect(
      screen.getAllByRole("checkbox", { checked: true })[0],
    ).toHaveAccessibleName("Alpha")
    await user.click(screen.getByRole("checkbox", { name: "Beta" }))
    expect(
      screen.queryByRole("button", { name: "Move Alpha up" }),
    ).not.toBeInTheDocument()
  })

  it.each(["filtered", "inactive", "inactive-small"])(
    "returns focus to a usable control when a removed group is %s",
    async (state) => {
      const user = userEvent.setup()
      const presentation = getNativeKeyResourceEditorPresentation(
        "midcode",
        "edit",
      )
      function Editor() {
        const [groups, setGroups] = useState<string[]>(["a"])
        return (
          <NativeResourceEditorBody
            t={t}
            descriptors={[
              {
                fieldId: "groups",
                type: "multi-select",
                options: [
                  {
                    value: "a",
                    displayLabel: "Alpha",
                    selectionDisabled: state !== "filtered",
                  },
                  { value: "b", displayLabel: "Beta" },
                  ...Array.from(
                    { length: state === "inactive-small" ? 0 : 4 },
                    (_, index) => ({
                      value: `extra-${index}`,
                      displayLabel: `Extra ${index}`,
                    }),
                  ),
                ],
              },
            ]}
            policy={presentation.policy}
            sectionOrder={presentation.sectionOrder}
            sectionLabelResolvers={presentation.sectionLabelResolvers}
            values={{ groups }}
            onValueChange={(_field, value) => setGroups(value as string[])}
          />
        )
      }
      render(<Editor />)
      const search = screen.queryByRole("textbox", {
        name: "ui:resourceSelection.search",
      })
      if (state === "filtered") await user.type(search!, "Beta")
      screen.getByRole("checkbox", { name: "Alpha" }).focus()
      await user.keyboard("[Space]")
      expect(
        search ?? screen.getByRole("checkbox", { name: "Beta" }),
      ).toHaveFocus()
      if (state === "filtered") {
        await user.clear(search!)
        expect(search).toHaveFocus()
        expect(
          screen.getByRole("checkbox", { name: "Alpha" }),
        ).not.toBeChecked()
      } else {
        expect(screen.getByRole("checkbox", { name: "Alpha" })).toBeDisabled()
      }
    },
  )

  it("keeps keyboard focus on the group when selecting and removing it", async () => {
    const user = userEvent.setup()
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    function Editor() {
      const [groups, setGroups] = useState<string[]>([])
      return (
        <NativeResourceEditorBody
          t={t}
          descriptors={[
            {
              fieldId: "groups",
              type: "multi-select",
              options: [
                { value: "a", displayLabel: "Alpha" },
                { value: "b", displayLabel: "Beta" },
              ],
            },
          ]}
          policy={presentation.policy}
          sectionOrder={presentation.sectionOrder}
          sectionLabelResolvers={presentation.sectionLabelResolvers}
          values={{ groups }}
          onValueChange={(_field, value) => setGroups(value as string[])}
        />
      )
    }
    render(<Editor />)
    screen.getByRole("checkbox", { name: "Alpha" }).focus()
    await user.keyboard("[Space]")
    expect(screen.getByRole("checkbox", { name: "Alpha" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Alpha" })).toHaveFocus()
    await user.keyboard("[Space]")
    expect(screen.getByRole("checkbox", { name: "Alpha" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Alpha" })).toHaveFocus()
  })

  it("explains when no routing groups are available", () => {
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "groups", type: "multi-select", options: [] }]}
        policy={presentation.policy}
        sectionOrder={presentation.sectionOrder}
        sectionLabelResolvers={presentation.sectionLabelResolvers}
        values={{ groups: [] }}
        onValueChange={vi.fn()}
      />,
    )
    expect(screen.getByText("No options available")).toBeVisible()
  })

  it("shows MidCode decision details and reorders within a provider without changing other providers", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "groups",
            type: "multi-select",
            options: [
              {
                value: "a",
                displayLabel: "Alpha",
                category: { id: "one", label: "Provider One" },
                facts: {
                  code: "alpha",
                  modelCount: 9,
                  officialPriceStatus: "available",
                  officialPriceRatio: 0.25,
                },
              },
              {
                value: "b",
                displayLabel: "Beta",
                category: { id: "one", label: "Provider One" },
              },
              {
                value: "c",
                displayLabel: "Gamma",
                category: { id: "two", label: "Provider Two" },
                disabled: true,
              },
            ],
          },
        ]}
        policy={presentation.policy}
        sectionOrder={presentation.sectionOrder}
        sectionLabelResolvers={presentation.sectionLabelResolvers}
        values={{ groups: ["a", "c", "b"] }}
        onValueChange={onValueChange}
      />,
    )
    expect(screen.getByRole("tab", { name: /Provider One/ })).toBeVisible()
    expect(screen.getByText(/alpha/)).toBeVisible()
    expect(
      screen.getByText(
        "keyManagement:native.editor.midcode.officialPriceRatio",
      ),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Move Beta up" }))
    expect(onValueChange).toHaveBeenLastCalledWith("groups", ["b", "c", "a"])
    await user.click(screen.getByRole("tab", { name: /Provider Two/ }))
    expect(
      screen.queryByRole("button", { name: "Move Gamma up" }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Gamma" })).toBeDisabled()
  })
  it("associates MidCode routing-group help and validation with an empty group selector", () => {
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "groups", type: "multi-select", options: [] }]}
        policy={presentation.policy}
        sectionOrder={presentation.sectionOrder}
        sectionLabelResolvers={presentation.sectionLabelResolvers}
        values={{ groups: [] }}
        fieldIssues={[{ fieldId: "groups", code: "required" }]}
        onValueChange={vi.fn()}
      />,
    )
    const group = screen.getByRole("group", {
      name: "keyManagement:dialog.groupLabel",
    })
    expect(group).toHaveAttribute("aria-invalid", "true")
    expect(group).toHaveAccessibleDescription(
      expect.stringContaining(
        "keyManagement:native.editor.midcode.groupOrderHelp",
      ),
    )
  })

  it("keeps a saved routing group visible while its provider label is unavailable", () => {
    const presentation = getNativeKeyResourceEditorPresentation(
      "midcode",
      "edit",
    )
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "groups", type: "multi-select", options: [] }]}
        policy={presentation.policy}
        sectionOrder={presentation.sectionOrder}
        sectionLabelResolvers={presentation.sectionLabelResolvers}
        values={{ groups: ["legacy-42"] }}
        onValueChange={vi.fn()}
      />,
    )
    expect(screen.getByRole("checkbox", { name: "legacy-42" })).toBeChecked()
  })
  it("renders resolved read-only scalar facts without an editable input", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "owner", type: "text", readOnly: true }]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "owner",
              section: "basic",
              order: 1,
              renderer: "text",
              resolveLabel: () => "Owner",
              resolveReadOnlyValue: () => "Native owner",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ owner: "native-id" }}
        onValueChange={vi.fn()}
      />,
    )
    expect(screen.getByText("Native owner")).toBeVisible()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  })
  it("uses loaded display labels without invoking inherited option resolvers", async () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "routes",
            type: "multi-select",
            options: [
              { value: "__proto__", displayLabel: "Prototype route" },
              { value: "own", displayLabel: "Loaded route" },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "routes",
              section: "basic",
              order: 1,
              renderer: "multi-select",
              resolveLabel: () => "Routes",
              optionLabelResolvers: { own: () => "Translated route" },
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ routes: ["__proto__", "own"] }}
        onValueChange={vi.fn()}
      />,
    )
    expect(await screen.findByText("Prototype route")).toBeVisible()
    expect(screen.getByText("Translated route")).toBeVisible()
  })
  it("normalizes duplicate selections before reordering and card toggling", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "routes",
            type: "multi-select",
            options: [
              {
                value: "a",
                displayLabel: "Alpha",
                secondaryLabel: "Priority",
                description: "Primary route",
              },
              { value: "b", displayLabel: "Beta" },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "routes",
              section: "basic",
              order: 1,
              renderer: "multi-select",
              multiSelectLayout: RESOURCE_MULTI_SELECT_LAYOUTS.Cards,
              ordered: true,
              resolveLabel: () => "Routes",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ routes: ["a", "a"] }}
        onValueChange={onValueChange}
      />,
    )
    expect(
      screen.getAllByRole("button", { name: "Move Alpha up" }),
    ).toHaveLength(1)
    await user.click(screen.getByRole("checkbox", { name: "Beta" }))
    expect(onValueChange).toHaveBeenLastCalledWith("routes", ["a", "b"])
    expect(
      screen.getByRole("checkbox", { name: "Alpha" }),
    ).toHaveAccessibleDescription("Primary route")
    expect(screen.getAllByText("Priority")).toHaveLength(2)
    await user.click(screen.getByRole("checkbox", { name: "Alpha" }))
    expect(onValueChange).toHaveBeenLastCalledWith("routes", [])
  })

  it.each([false, true])(
    "preserves ordered routes and fallback labels with disabled=%s",
    async (disabled) => {
      const user = userEvent.setup()
      const onValueChange = vi.fn()
      render(
        <NativeResourceEditorBody
          t={t}
          disabled={disabled}
          descriptors={[
            {
              fieldId: "routes",
              type: "multi-select",
              options: [{ value: "2", displayLabel: "OpenAI" }],
            },
          ]}
          policy={defineResourceEditorFieldPolicy({
            fields: [
              {
                fieldId: "routes",
                section: "basic",
                order: 1,
                renderer: "multi-select",
                ordered: true,
                resolveLabel: () => "Routes",
              },
            ],
            hiddenFields: [],
          })}
          sectionOrder={{ basic: 0 }}
          sectionLabelResolvers={{ basic: () => "Basic" }}
          values={{ routes: ["retired-route", "2"] }}
          onValueChange={onValueChange}
        />,
      )
      const moveFirstUp = screen.getByRole("button", {
        name: "Move retired-route up",
      })
      const moveLastDown = screen.getByRole("button", {
        name: "Move OpenAI down",
      })
      const moveLastUp = screen.getByRole("button", {
        name: "Move OpenAI up",
      })
      expect(moveFirstUp).toBeDisabled()
      expect(moveLastDown).toBeDisabled()
      if (disabled) {
        expect(moveLastUp).toBeDisabled()
        await user.click(moveLastUp)
        expect(onValueChange).not.toHaveBeenCalled()
      } else {
        await user.click(moveLastUp)
        expect(onValueChange).toHaveBeenLastCalledWith("routes", [
          "2",
          "retired-route",
        ])
      }
    },
  )
  it("lets an ordered multi-select move a route up without changing membership", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "groups",
            type: "multi-select",
            options: [
              { value: "2", displayLabel: "OpenAI", secondaryLabel: "×0.2" },
              { value: "21", displayLabel: "Claude" },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "groups",
              section: "basic",
              order: 1,
              renderer: "multi-select",
              ordered: true,
              resolveLabel: () => "Group",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ groups: ["2", "21"] }}
        onValueChange={onValueChange}
      />,
    )
    expect(screen.getByText("×0.2")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Move Claude up" }))
    expect(onValueChange).toHaveBeenLastCalledWith("groups", ["21", "2"])
    await user.click(screen.getByRole("button", { name: "Move OpenAI down" }))
    expect(onValueChange).toHaveBeenLastCalledWith("groups", ["21", "2"])
    await user.click(screen.getAllByRole("button", { name: /remove/i })[0]!)
    expect(onValueChange).toHaveBeenLastCalledWith("groups", ["21"])
  })
  it.each([
    { cached: false, layout: "compact" as const },
    { cached: true, layout: "compact" as const },
    { cached: false, layout: "cards" as const },
    { cached: true, layout: "cards" as const },
  ])(
    "preserves selected groups while labels load ($layout, cached: $cached)",
    async ({ cached, layout }) => {
      const pending =
        createDeferred<Array<{ value: string; displayLabel: string }>>()
      const options = [
        { value: "2", displayLabel: "OpenAI" },
        { value: "21", displayLabel: "Claude" },
        { value: "7", displayLabel: "Gemini" },
      ]
      const onValueChange = vi.fn()
      render(
        <NativeResourceEditorBody
          t={t}
          descriptors={[
            {
              fieldId: "groups",
              type: "multi-select",
              options: cached ? options : [],
              optionLoader: { dependsOn: [] },
            },
          ]}
          policy={defineResourceEditorFieldPolicy({
            fields: [
              {
                fieldId: "groups",
                section: "basic",
                order: 1,
                renderer: "multi-select",
                multiSelectLayout:
                  layout === "cards"
                    ? RESOURCE_MULTI_SELECT_LAYOUTS.Cards
                    : undefined,
                resolveLabel: () => "Group",
              },
            ],
            hiddenFields: [],
          })}
          sectionOrder={{ basic: 0 }}
          sectionLabelResolvers={{ basic: () => "Basic" }}
          values={{ groups: ["2", "21", "7"] }}
          onValueChange={onValueChange}
          onLoadOptions={() => pending.promise}
        />,
      )
      const input = screen.getByRole(
        layout === "cards" ? "group" : "combobox",
        { name: "Group" },
      )
      expect(screen.queryByText("2")).not.toBeInTheDocument()
      expect(screen.queryByText("21")).not.toBeInTheDocument()
      expect(screen.queryByText("7")).not.toBeInTheDocument()
      expect(input).toHaveAttribute("aria-busy", "true")
      if (cached) {
        for (const option of options)
          expect(screen.getByText(option.displayLabel)).toBeVisible()
        if (layout === "compact") expect(input).toBeEnabled()
      } else {
        if (layout === "compact") {
          expect(input).toHaveAttribute("placeholder", "Loading Group...")
          expect(input).toBeDisabled()
        } else {
          expect(screen.getByLabelText("Loading Group...")).toBeVisible()
        }
      }

      await act(async () => pending.resolve(options))
      for (const name of ["OpenAI", "Claude", "Gemini"]) {
        expect(screen.getByText(name)).toBeVisible()
      }
      if (layout === "compact") expect(input).toBeEnabled()
      else
        for (const checkbox of screen.getAllByRole("checkbox"))
          expect(checkbox).toBeEnabled()
      expect(input).not.toHaveAttribute("aria-busy", "true")
      expect(onValueChange).not.toHaveBeenCalled()
    },
  )

  it("keeps card selections visible and announces pending options until ready", async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    const options = [
      { value: "openai", displayLabel: "OpenAI" },
      { value: "anthropic", displayLabel: "Anthropic" },
    ]
    const props = {
      t,
      descriptors: [
        {
          fieldId: "protocol",
          type: "select" as const,
          options,
          optionLoader: { dependsOn: [] },
        },
      ],
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "protocol",
            section: "basic",
            order: 1,
            renderer: "select",
            selectLayout: "cards",
            resolveLabel: () => "Protocol",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: { protocol: "openai" },
      onValueChange,
    }
    const { rerender } = render(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{ protocol: { status: "loading", options } }}
      />,
    )

    expect(screen.getByRole("radio", { name: "OpenAI" })).toBeChecked()
    expect(screen.getByRole("radio", { name: "Anthropic" })).toBeDisabled()
    expect(
      screen.getByRole("radiogroup", { name: "Protocol" }),
    ).toHaveAttribute("aria-busy", "true")
    expect(
      screen.getByRole("status", { name: "Loading Protocol..." }),
    ).toBeVisible()

    rerender(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{ protocol: { status: "ready", options } }}
      />,
    )

    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(
      screen.getByRole("radiogroup", { name: "Protocol" }),
    ).toHaveAttribute("aria-busy", "false")
    expect(screen.getByRole("radio", { name: "OpenAI" })).toBeChecked()
    await user.click(screen.getByRole("radio", { name: "Anthropic" }))
    expect(onValueChange).toHaveBeenCalledWith("protocol", "anthropic")
  })

  it.each(["", "rotate"])(
    "keeps an empty native option distinct from an explicit null selection (%s)",
    async (currentValue) => {
      const user = userEvent.setup()
      const onValueChange = vi.fn()
      render(
        <NativeResourceEditorBody
          t={t}
          descriptors={[
            {
              fieldId: "routing",
              type: "select",
              nullable: true,
              options: [
                { value: "", displayLabel: "Smart" },
                { value: "rotate", displayLabel: "Round robin" },
              ],
            },
          ]}
          policy={defineResourceEditorFieldPolicy({
            fields: [
              {
                fieldId: "routing",
                section: "basic",
                order: 1,
                renderer: "select",
                resolveLabel: () => "Routing",
                resolveNullableOptionLabel: () => "No override",
              },
            ],
            hiddenFields: [],
          })}
          sectionOrder={{ basic: 0 }}
          sectionLabelResolvers={{ basic: () => "Basic" }}
          values={{ routing: currentValue }}
          onValueChange={onValueChange}
        />,
      )
      expect(
        screen.getByRole("combobox", { name: "Routing" }),
      ).toHaveTextContent(currentValue === "" ? "Smart" : "Round robin")
      await user.click(screen.getByRole("combobox", { name: "Routing" }))
      await user.click(
        screen.getByRole("option", {
          name: currentValue === "" ? "No override" : "Smart",
        }),
      )
      expect(onValueChange).toHaveBeenLastCalledWith(
        "routing",
        currentValue === "" ? null : "",
      )
    },
  )
  it("restores saved secret intent, resets an emptied replacement, and announces clearing", async () => {
    const onChange = vi.fn()
    const props = {
      t,
      id: "saved-key",
      label: "Saved key",
      descriptor: {
        fieldId: "saved-key",
        type: "secret" as const,
        secretState: "masked" as const,
        canReplace: true,
        allowClear: true,
      },
      disabled: false,
      hasErrors: false,
      help: null,
      error: null,
      onChange,
    }
    const { rerender } = render(
      <ResourceSecretField
        {...props}
        intent={{ kind: "replace", value: "draft" }}
      />,
    )
    fireEvent.change(screen.getByLabelText("Saved key"), {
      target: { value: "" },
    })
    expect(onChange).toHaveBeenLastCalledWith({ kind: "unchanged" })
    await userEvent.click(
      screen.getByRole("button", { name: "ui:secretList.restore" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({ kind: "unchanged" })
    rerender(<ResourceSecretField {...props} intent={{ kind: "clear" }} />)
    expect(screen.getByRole("status")).toHaveTextContent(
      "ui:secretList.clearedState",
    )
    expect(
      screen.getByRole("button", { name: "common:actions.clear" }),
    ).toBeDisabled()
    await userEvent.click(
      screen.getByRole("button", { name: "ui:secretList.restore" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({ kind: "unchanged" })
  })

  it("offers Reset for an unsaved replacement rather than claiming a saved key exists", async () => {
    const changed = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "translation",
            type: "secret",
            secretState: "unavailable",
            canReplace: true,
            allowClear: true,
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "translation",
              section: "basic",
              order: 0,
              renderer: "secret",
              resolveLabel: () => "Translation key",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ translation: { kind: "replace", value: "not-yet-saved" } }}
        onValueChange={changed}
      />,
    )
    await userEvent.click(
      screen.getByRole("button", { name: "common:actions.reset" }),
    )
    expect(changed).toHaveBeenLastCalledWith("translation", {
      kind: "unchanged",
    })
  })
  it("renders a password replacement without exposing the saved secret", async () => {
    const changed = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: laoZhangFields.TranslationApiKey,
            type: "secret",
            secretState: "masked",
            canReplace: true,
            allowClear: true,
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: laoZhangFields.TranslationApiKey,
              section: "basic",
              order: 0,
              renderer: "secret",
              resolveLabel: () => "MJ translation API key",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ [laoZhangFields.TranslationApiKey]: { kind: "unchanged" } }}
        onValueChange={changed}
      />,
    )
    const input = screen.getByLabelText("MJ translation API key")
    expect(input).toHaveAttribute("type", "password")
    expect(input).toHaveValue("")
    fireEvent.change(input, { target: { value: "replacement" } })
    expect(changed).toHaveBeenLastCalledWith(laoZhangFields.TranslationApiKey, {
      kind: "replace",
      value: "replacement",
    })
    await userEvent.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )
    expect(changed).toHaveBeenLastCalledWith(laoZhangFields.TranslationApiKey, {
      kind: "clear",
    })
  })
  it("renders controller-owned dynamic option state inline and disables unavailable selectors", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "workspace", type: "select", options: [] },
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: ["workspace"] },
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "workspace",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Workspace",
            },
            {
              fieldId: "creator",
              section: "basic",
              order: 2,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ workspace: "workspace-example", creator: null }}
        onValueChange={() => undefined}
        controlledOptionStates={{
          creator: {
            status: "error",
            options: [],
            errorMessage: "Permission denied",
          },
        }}
        onRetryControlledOptions={() => undefined}
      />,
    )

    expect(screen.getByRole("combobox", { name: "Creator" })).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent("Permission denied")
  })

  it("politely announces customized controlled empty option guidance", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: null }}
        onValueChange={() => undefined}
        controlledOptionStates={{
          creator: {
            status: "ready",
            options: [],
            emptyMessage: "Member assignment is unavailable.",
          },
        }}
      />,
    )

    const guidance = screen.getByRole("status")
    expect(guidance).toHaveTextContent("Member assignment is unavailable.")
    expect(guidance).toHaveAttribute("aria-live", "polite")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("renders and selects ready controller-owned options without copying them into descriptors", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        onValueChange={onValueChange}
        controlledOptionStates={{
          creator: {
            status: "ready",
            options: [
              {
                value: "member-example",
                displayLabel: "Example member",
                secondaryLabel: "member@example.invalid",
              },
            ],
          },
        }}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    expect(screen.getByText("Example member")).toBeVisible()
    expect(screen.getByText("member@example.invalid")).toBeVisible()
    await user.click(screen.getByRole("option", { name: /Example member/ }))
    expect(onValueChange).toHaveBeenCalledWith("creator", "member-example")
  })

  it("maps the explicit nullable select option to null without exposing it in the projection", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            nullable: true,
            options: [
              { value: "member-example", displayLabel: "Example member" },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Creator",
              resolveNullableOptionLabel: () => "No creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "member-example" }}
        onValueChange={onValueChange}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    await user.click(screen.getByRole("option", { name: "No creator" }))
    expect(onValueChange).toHaveBeenCalledWith("creator", null)
  })

  it("keeps a provider option that matches the legacy nullable sentinel distinct from null", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            nullable: true,
            options: [
              {
                value: "__resource_editor_null__",
                displayLabel: "Sentinel-named member",
                secondaryLabel: "member@example.invalid",
              },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Creator",
              resolveNullableOptionLabel: () => "No creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: null }}
        onValueChange={onValueChange}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    const option = screen.getByRole("option", { name: /Sentinel-named member/ })
    expect(option).toHaveTextContent("member@example.invalid")
    await user.click(option)

    expect(onValueChange).toHaveBeenCalledWith(
      "creator",
      "__resource_editor_null__",
    )
  })

  it("keeps the selected provider value and a new selection intact across a live reorder", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    const props = {
      t,
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 1,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: { creator: "member-first" },
      onValueChange,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [
              { value: "member-first", displayLabel: "First member" },
              { value: "member-second", displayLabel: "Second member" },
            ],
          },
        ]}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    expect(
      screen.getByRole("option", { name: "First member" }),
    ).toHaveAttribute("aria-selected", "true")
    await user.keyboard("{Escape}")

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [
              { value: "member-second", displayLabel: "Second member" },
              { value: "member-first", displayLabel: "First member" },
            ],
          },
        ]}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    expect(
      screen.getByRole("option", { name: "First member" }),
    ).toHaveAttribute("aria-selected", "true")
    await user.click(screen.getByRole("option", { name: "Second member" }))
    expect(onValueChange).toHaveBeenLastCalledWith("creator", "member-second")
  })

  it("ignores a queued selection from an option retired by a rerender", async () => {
    const onValueChange = vi.fn()
    const props = {
      t,
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 1,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: { creator: "member-current" },
      onValueChange,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [
              { value: "member-retired", displayLabel: "Retired member" },
              { value: "member-current", displayLabel: "Current member" },
            ],
          },
        ]}
      />,
    )

    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    const retiredOption = screen.getByRole("option", { name: "Retired member" })
    view.rerender(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [
              { value: "member-current", displayLabel: "Current member" },
            ],
          },
        ]}
      />,
    )

    fireEvent.click(retiredOption)
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it("ignores a queued selection after visibleWhen hides the select field", async () => {
    const onValueChange = vi.fn()
    const props = {
      t,
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "showCreator",
            section: "basic",
            order: 1,
            renderer: "boolean" as const,
            resolveLabel: () => "Show creator",
          },
          {
            fieldId: "creator",
            section: "basic",
            order: 2,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
            visibleWhen: (values: Record<string, unknown>) =>
              values.showCreator === true,
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      descriptors: [
        { fieldId: "showCreator", type: "boolean" as const },
        {
          fieldId: "creator",
          type: "select" as const,
          options: [
            { value: "member-stale", displayLabel: "Stale member" },
            { value: "member-current", displayLabel: "Current member" },
          ],
        },
      ],
      onValueChange,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ showCreator: true, creator: "member-current" }}
      />,
    )

    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    const staleOption = screen.getByRole("option", { name: "Stale member" })

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ showCreator: false, creator: "member-current" }}
      />,
    )
    fireEvent.click(staleOption)
    expect(onValueChange).not.toHaveBeenCalled()

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ showCreator: true, creator: "member-current" }}
      />,
    )
    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    await userEvent
      .setup()
      .click(screen.getByRole("option", { name: "Stale member" }))
    expect(onValueChange).toHaveBeenLastCalledWith("creator", "member-stale")
  })

  it("does not reuse a hidden select token for a different visible option", async () => {
    const onValueChange = vi.fn()
    const props = {
      t,
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "showCreator",
            section: "basic",
            order: 1,
            renderer: "boolean" as const,
            resolveLabel: () => "Show creator",
          },
          {
            fieldId: "creator",
            section: "basic",
            order: 2,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
            visibleWhen: (values: Record<string, unknown>) =>
              values.showCreator === true,
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          { fieldId: "showCreator", type: "boolean" as const },
          {
            fieldId: "creator",
            type: "select" as const,
            options: [{ value: "member-old", displayLabel: "Old member" }],
          },
        ]}
        values={{ showCreator: true, creator: "" }}
      />,
    )

    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    const detachedOldOption = screen.getByRole("option", {
      name: "Old member",
    })
    const firstRegistry = createSelectOptionTokenSnapshot(undefined, [
      "member-old",
    ])
    const oldToken = firstRegistry.tokenByResourceValue.get("member-old")
    reconcileSelectOptionTokenRegistry(firstRegistry, [])
    const restoredRegistry = createSelectOptionTokenSnapshot(
      undefined,
      ["member-new"],
      firstRegistry.nextToken,
    )
    expect(restoredRegistry.tokenByResourceValue.get("member-new")).not.toBe(
      oldToken,
    )

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          { fieldId: "showCreator", type: "boolean" as const },
          {
            fieldId: "creator",
            type: "select" as const,
            options: [{ value: "member-old", displayLabel: "Old member" }],
          },
        ]}
        values={{ showCreator: false, creator: "" }}
      />,
    )
    view.rerender(
      <NativeResourceEditorBody
        {...props}
        descriptors={[
          { fieldId: "showCreator", type: "boolean" as const },
          {
            fieldId: "creator",
            type: "select" as const,
            options: [{ value: "member-new", displayLabel: "New member" }],
          },
        ]}
        values={{ showCreator: true, creator: "" }}
      />,
    )

    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    const newOption = screen.getByRole("option", { name: "New member" })

    fireEvent.click(detachedOldOption)
    expect(onValueChange).not.toHaveBeenCalled()

    const user = userEvent.setup()
    await user.click(newOption)
    expect(onValueChange).toHaveBeenLastCalledWith("creator", "member-new")
  })

  it("bounds select token identity to the active options during churn", () => {
    const registry = createSelectOptionTokenRegistry()
    for (let index = 0; index < 200; index += 1) {
      const value = `member-${index}`
      registry.tokenByResourceValue.set(value, `token-${index}`)
      registry.resourceValueByToken.set(`token-${index}`, value)
      reconcileSelectOptionTokenRegistry(registry, [value])
    }

    expect([...registry.tokenByResourceValue.keys()]).toEqual(["member-199"])
    expect([...registry.resourceValueByToken.values()]).toEqual(["member-199"])

    registry.resourceValueByToken.set("orphan-token", "member-199")
    reconcileSelectOptionTokenRegistry(registry, ["member-199"])
    expect(registry.resourceValueByToken.has("orphan-token")).toBe(false)
  })

  it("uses the first duplicate option metadata and value", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [
              {
                value: "member-example",
                displayLabel: "First member",
                secondaryLabel: "first@example.invalid",
              },
              {
                value: "member-example",
                displayLabel: "Later member",
                secondaryLabel: "later@example.invalid",
              },
            ],
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 1,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        onValueChange={onValueChange}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    expect(
      screen.getByRole("option", { name: /First member/ }),
    ).toHaveTextContent("first@example.invalid")
    expect(screen.queryByText("Later member")).toBeNull()
    await user.click(screen.getByRole("option", { name: /First member/ }))
    expect(onValueChange).toHaveBeenCalledWith("creator", "member-example")
  })

  it("renders the nullable label after controlled null and concrete option rerenders", async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    const props = {
      t,
      descriptors: [
        {
          fieldId: "creator",
          type: "select" as const,
          nullable: true,
          options: [
            { value: "member-example", displayLabel: "Example member" },
          ],
        },
      ],
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 1,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
            resolveNullableOptionLabel: () => "No creator",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ creator: "member-example" }}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Creator" }))
    await user.click(screen.getByRole("option", { name: "No creator" }))
    expect(onValueChange).toHaveBeenCalledWith("creator", null)

    view.rerender(
      <NativeResourceEditorBody {...props} values={{ creator: null }} />,
    )
    expect(screen.getByRole("combobox", { name: "Creator" })).toHaveTextContent(
      "No creator",
    )

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ creator: "member-example" }}
      />,
    )
    expect(screen.getByRole("combobox", { name: "Creator" })).toHaveTextContent(
      "Example member",
    )
  })

  it("exports its props as the public editor boundary", () => {
    const props: NativeResourceEditorBodyProps<"basic"> = {
      t,
      descriptors: [],
      policy: { fields: [], hiddenFields: [] },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: {},
      onValueChange: () => undefined,
    }

    expect(props).toBeDefined()
  })

  it("lets consumers wrap a section without changing its field rendering", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "enabled", type: "boolean" }]}
        policy={{
          fields: [
            {
              fieldId: "enabled",
              section: "basic",
              order: 10,
              renderer: "boolean",
              resolveLabel: () => "Enabled",
            },
          ],
          hiddenFields: [],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ enabled: true }}
        onValueChange={() => undefined}
        renderSectionOverride={(section, label, children) =>
          section === "basic" ? (
            <details open role="group" aria-label={label}>
              <summary>{label}</summary>
              {children}
            </details>
          ) : undefined
        }
      />,
    )

    expect(screen.getByRole("group", { name: "Basic" })).toHaveAttribute("open")
    expect(screen.getByRole("switch", { name: "Enabled" })).toBeChecked()
  })

  it("renders a nullable numeric limit and the creator display label", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "limit", type: "number", nullable: true },
          {
            fieldId: "creator",
            type: "select",
            options: [{ value: "member-1", displayLabel: "Example member" }],
          },
        ]}
        policy={{
          fields: [
            {
              fieldId: "limit",
              section: "basic",
              order: 10,
              renderer: "number",
              resolveLabel: () => "Limit",
            },
            {
              fieldId: "creator",
              section: "basic",
              order: 20,
              renderer: "select",
              resolveLabel: (translate) => translate("example:creator"),
            },
          ],
          hiddenFields: [],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{
          basic: (translate) => translate("example:basic"),
        }}
        values={{ limit: null, creator: "member-1" }}
        onValueChange={() => undefined}
      />,
    )

    expect(screen.getByRole("spinbutton", { name: "Limit" })).toHaveValue(null)
    expect(screen.getByRole("combobox", { name: "Creator" })).toHaveTextContent(
      "Example member",
    )
  })

  it("aborts stale dependent option loads and renders the latest display label", async () => {
    let resolveFirst!: (
      value: readonly { value: string; displayLabel: string }[],
    ) => void
    let resolveSecond!: (
      value: readonly { value: string; displayLabel: string }[],
    ) => void
    const signals: AbortSignal[] = []
    const onLoadOptions = vi
      .fn()
      .mockImplementationOnce((_fieldId, _values, options) => {
        signals.push(options.signal)
        return new Promise((resolve) => {
          resolveFirst = resolve
        })
      })
      .mockImplementationOnce((_fieldId, _values, options) => {
        signals.push(options.signal)
        return new Promise((resolve) => {
          resolveSecond = resolve
        })
      })
    const props = {
      t,
      descriptors: [
        { fieldId: "team", type: "text" as const },
        {
          fieldId: "creator",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: ["team"] },
        },
      ],
      policy: {
        fields: [
          {
            fieldId: "team",
            section: "basic",
            order: 10,
            renderer: "text" as const,
            resolveLabel: () => "Team",
          },
          {
            fieldId: "creator",
            section: "basic",
            order: 20,
            renderer: "select" as const,
            resolveLabel: (translate: TFunction) =>
              translate("example:creator"),
          },
        ],
        hiddenFields: [],
      },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: {
        basic: (translate: TFunction) => translate("example:basic"),
      },
      fieldIssues: [],
      onValueChange: () => undefined,
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ team: "first", creator: "" }}
      />,
    )

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Creator" })).toHaveAttribute(
        "aria-busy",
        "true",
      ),
    )
    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ team: "second", creator: "" }}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(2))
    expect(signals[0]?.aborted).toBe(true)

    await act(async () =>
      resolveFirst([{ value: "stale", displayLabel: "Stale member" }]),
    )
    expect(screen.queryByText("Stale member")).toBeNull()
    await act(async () =>
      resolveSecond([{ value: "member-2", displayLabel: "Example member 2" }]),
    )
    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    expect(await screen.findByText("Example member 2")).toBeVisible()
  })

  it("loads manual options only on request and invalidates them when dependencies change", async () => {
    const user = userEvent.setup()
    const firstLoad =
      createDeferred<readonly { value: string; displayLabel: string }[]>()
    const onLoadOptions = vi
      .fn()
      .mockImplementationOnce(() => firstLoad.promise)
      .mockResolvedValueOnce([
        { value: "model-second", displayLabel: "Second model" },
      ])
    const props = {
      t,
      descriptors: [
        { fieldId: "credential", type: "text" as const },
        {
          fieldId: "models",
          type: "multi-select" as const,
          options: [{ value: "selected-model" }],
          optionLoader: {
            dependsOn: ["credential"],
            trigger: RESOURCE_FIELD_OPTION_LOAD_TRIGGERS.Manual,
          },
        },
      ],
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "credential",
            section: "basic",
            order: 1,
            renderer: "text" as const,
            resolveLabel: () => "Credential",
          },
          {
            fieldId: "models",
            section: "basic",
            order: 2,
            renderer: "multi-select" as const,
            resolveLabel: () => "Models",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange: vi.fn(),
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ credential: "first-key", models: ["selected-model"] }}
      />,
    )

    expect(onLoadOptions).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Load Models" }))
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())
    const loadingButton = await screen.findByRole("button", {
      name: "Loading Models...",
    })
    expect(loadingButton).toBeDisabled()
    expect(loadingButton).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByRole("status")).toBeNull()
    await act(async () =>
      firstLoad.resolve([
        { value: "model-first", displayLabel: "First model" },
      ]),
    )
    expect(screen.getByRole("button", { name: "Refresh Models" })).toBeVisible()
    await user.click(screen.getByRole("combobox", { name: "Models" }))
    expect(await screen.findByText("First model")).toBeVisible()
    await user.keyboard("{Escape}")

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ credential: "second-key", models: ["selected-model"] }}
      />,
    )
    expect(screen.queryByText("First model")).toBeNull()
    expect(props.onValueChange).not.toHaveBeenCalled()
    expect(onLoadOptions).toHaveBeenCalledOnce()
    expect(screen.getByRole("button", { name: "Load Models" })).toBeVisible()

    await user.click(screen.getByRole("button", { name: "Load Models" }))
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(2))
    expect(onLoadOptions.mock.calls[1]?.[1]).toEqual({
      credential: "second-key",
      models: ["selected-model"],
    })
  })

  it("shows a provider failure message when manual option loading fails", async () => {
    const onLoadOptions = vi.fn().mockRejectedValue(
      new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.UpstreamRejected,
        message: "The example upstream rejected the model lookup",
      }),
    )
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "models",
            type: "multi-select",
            options: [],
            optionLoader: {
              dependsOn: [],
              trigger: RESOURCE_FIELD_OPTION_LOAD_TRIGGERS.Manual,
            },
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "models",
              section: "basic",
              order: 1,
              renderer: "multi-select",
              resolveLabel: () => "Models",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ models: [] }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Load Models" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The example upstream rejected the model lookup",
    )
  })

  it("keeps retry and dependency reloads local to the affected option field", async () => {
    const calls: Array<{ fieldId: string; signal: AbortSignal }> = []
    const onLoadOptions = vi.fn((fieldId, _values, options) => {
      calls.push({ fieldId, signal: options.signal })
      return fieldId === "creator"
        ? Promise.reject(new Error("unavailable"))
        : new Promise<readonly { value: string }[]>(() => undefined)
    })
    const props = {
      t,
      descriptors: [
        { fieldId: "team", type: "text" as const },
        { fieldId: "region", type: "text" as const },
        {
          fieldId: "creator",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: ["team"] },
        },
        {
          fieldId: "project",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: ["region"] },
        },
      ],
      policy: {
        fields: [
          {
            fieldId: "team",
            section: "basic",
            order: 10,
            renderer: "text" as const,
            resolveLabel: () => "Team",
          },
          {
            fieldId: "region",
            section: "basic",
            order: 20,
            renderer: "text" as const,
            resolveLabel: () => "Region",
          },
          {
            fieldId: "creator",
            section: "basic",
            order: 30,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
          {
            fieldId: "project",
            section: "basic",
            order: 40,
            renderer: "select" as const,
            resolveLabel: () => "Project",
          },
        ],
        hiddenFields: [],
      },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange: () => undefined,
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ team: "first", region: "west", creator: "", project: "" }}
      />,
    )

    expect(await screen.findByRole("alert")).toHaveTextContent("unavailable")
    const projectCall = calls.find((call) => call.fieldId === "project")!
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retry Creator" }))
    await waitFor(() =>
      expect(calls.filter((call) => call.fieldId === "creator")).toHaveLength(
        2,
      ),
    )
    expect(calls.filter((call) => call.fieldId === "project")).toHaveLength(1)
    expect(projectCall.signal.aborted).toBe(false)

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ team: "second", region: "west", creator: "", project: "" }}
      />,
    )
    await waitFor(() =>
      expect(calls.filter((call) => call.fieldId === "creator")).toHaveLength(
        3,
      ),
    )
    expect(calls.filter((call) => call.fieldId === "project")).toHaveLength(1)
    expect(projectCall.signal.aborted).toBe(false)
  })

  it("does not load a policy-hidden dynamic field", () => {
    const onLoadOptions = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "name", type: "text" },
          {
            fieldId: "hiddenCreator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={{
          fields: [
            {
              fieldId: "name",
              section: "basic",
              order: 10,
              renderer: "text",
              resolveLabel: () => "Name",
            },
          ],
          hiddenFields: [{ fieldId: "hiddenCreator", reason: "unsupported" }],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ name: "Example" }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )

    expect(onLoadOptions).not.toHaveBeenCalled()
  })

  it("aborts a dynamic request when its visible policy field is hidden", async () => {
    const pending = createDeferred<readonly { value: string }[]>()
    let signal: AbortSignal | undefined
    const onLoadOptions = vi.fn((_fieldId, _values, options) => {
      signal = options.signal
      return pending.promise
    })
    const props = {
      t,
      descriptors: [
        { fieldId: "showCreator", type: "boolean" as const },
        {
          fieldId: "creator",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: [] },
        },
      ],
      policy: {
        fields: [
          {
            fieldId: "showCreator",
            section: "basic",
            order: 10,
            renderer: "boolean" as const,
            resolveLabel: () => "Show creator",
          },
          {
            fieldId: "creator",
            section: "basic",
            order: 20,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
            visibleWhen: (values: Record<string, unknown>) =>
              values.showCreator === true,
          },
        ],
        hiddenFields: [],
      },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange: () => undefined,
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ showCreator: true, creator: "" }}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ showCreator: false, creator: "" }}
      />,
    )

    expect(signal?.aborted).toBe(true)
    expect(screen.queryByRole("combobox", { name: "Creator" })).toBeNull()
  })

  it("aborts and discards a pending load when its loader disappears", async () => {
    const pending =
      createDeferred<readonly { value: string; displayLabel: string }[]>()
    let signal: AbortSignal | undefined
    const onLoadOptions = vi.fn((_fieldId, _values, options) => {
      signal = options.signal
      return pending.promise
    })
    const policy = {
      fields: [
        {
          fieldId: "creator",
          section: "basic",
          order: 10,
          renderer: "select" as const,
          resolveLabel: () => "Creator",
        },
      ],
      hiddenFields: [],
    }
    const view = render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={policy}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())

    view.rerender(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [{ value: "static", displayLabel: "Static member" }],
          },
        ]}
        policy={policy}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        onValueChange={() => undefined}
      />,
    )
    expect(signal?.aborted).toBe(true)
    await act(async () =>
      pending.resolve([{ value: "late", displayLabel: "Late member" }]),
    )
    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    expect(screen.getByText("Static member")).toBeVisible()
    expect(screen.queryByText("Late member")).toBeNull()
  })

  it("reloads when a declared dependency changes from missing to null", async () => {
    const signals: AbortSignal[] = []
    const onLoadOptions = vi.fn((_fieldId, _values, options) => {
      signals.push(options.signal)
      return new Promise<readonly { value: string }[]>(() => undefined)
    })
    const props = {
      t,
      descriptors: [
        {
          fieldId: "creator",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: ["team"] },
        },
      ],
      policy: {
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 10,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
        ],
        hiddenFields: [],
      },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange: () => undefined,
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody {...props} values={{ creator: "" }} />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        values={{ team: null, creator: "" }}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(2))
    expect(signals[0]?.aborted).toBe(true)
  })

  it("reloads dynamic options for distinct structured dependency values only", async () => {
    const onLoadOptions = vi.fn(
      () => new Promise<readonly { value: string }[]>(() => undefined),
    )
    const props = {
      t,
      descriptors: [
        {
          fieldId: "creator",
          type: "select" as const,
          options: [],
          optionLoader: { dependsOn: ["team"] },
        },
      ],
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 1,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      onValueChange: () => undefined,
      onLoadOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        values={{ team: Number.NaN, creator: "" }}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(1))

    const rerenderDependency = async (team: unknown, expectedCalls: number) => {
      view.rerender(
        <NativeResourceEditorBody
          {...props}
          values={{ team, creator: "" } as any}
        />,
      )
      await waitFor(() =>
        expect(onLoadOptions).toHaveBeenCalledTimes(expectedCalls),
      )
    }

    await rerenderDependency(Number.POSITIVE_INFINITY, 2)
    await rerenderDependency(Number.NEGATIVE_INFINITY, 3)
    await rerenderDependency(true, 4)
    await rerenderDependency(["example", null], 5)
    await rerenderDependency({ second: false, first: [1, "two"] }, 6)
    await rerenderDependency({ first: [1, "two"], second: false }, 6)
    await rerenderDependency(Symbol.for("example-dependency"), 7)
  })

  it("aborts and ignores a late load when its callback is removed", async () => {
    const pending =
      createDeferred<readonly { value: string; displayLabel: string }[]>()
    let signal: AbortSignal | undefined
    const onLoadOptions = vi.fn((_fieldId, _values, options) => {
      signal = options.signal
      return pending.promise
    })
    const props = {
      t,
      descriptors: [
        {
          fieldId: "creator",
          type: "select" as const,
          options: [{ value: "static", displayLabel: "Static member" }],
          optionLoader: { dependsOn: [] },
        },
      ],
      policy: {
        fields: [
          {
            fieldId: "creator",
            section: "basic",
            order: 10,
            renderer: "select" as const,
            resolveLabel: () => "Creator",
          },
        ],
        hiddenFields: [],
      },
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: { creator: "" },
      onValueChange: () => undefined,
    }
    const view = render(
      <NativeResourceEditorBody {...props} onLoadOptions={onLoadOptions} />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())

    view.rerender(<NativeResourceEditorBody {...props} />)
    expect(signal?.aborted).toBe(true)
    await act(async () =>
      pending.resolve([{ value: "late", displayLabel: "Late member" }]),
    )
    await userEvent
      .setup()
      .click(screen.getByRole("combobox", { name: "Creator" }))
    expect(screen.getByText("Static member")).toBeVisible()
    expect(screen.queryByText("Late member")).toBeNull()
  })

  it("aborts active option loading when the editor unmounts", async () => {
    let signal: AbortSignal | undefined
    const onLoadOptions = vi.fn((_fieldId, _values, options) => {
      signal = options.signal
      return new Promise<readonly { value: string }[]>(() => undefined)
    })
    const view = render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={{
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 10,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledOnce())

    view.unmount()
    expect(signal?.aborted).toBe(true)
  })

  it("uses generic error copy instead of rendering an internal field issue code", () => {
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[{ fieldId: "creator", type: "text" }]}
        policy={{
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 10,
              renderer: "text",
              resolveLabel: () => "Creator",
            },
          ],
          hiddenFields: [],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "" }}
        fieldIssues={[{ fieldId: "creator", code: "unsupported_option" }]}
        onValueChange={() => undefined}
      />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent("Error")
    expect(screen.queryByText("unsupported_option")).toBeNull()
  })

  it("gives each failed option field a distinct retry name", async () => {
    const onLoadOptions = vi.fn(() => Promise.reject(new Error("unavailable")))
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "creator",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
          {
            fieldId: "project",
            type: "select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={{
          fields: [
            {
              fieldId: "creator",
              section: "basic",
              order: 10,
              renderer: "select",
              resolveLabel: () => "Creator",
            },
            {
              fieldId: "project",
              section: "basic",
              order: 20,
              renderer: "select",
              resolveLabel: () => "Project",
            },
          ],
          hiddenFields: [],
        }}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ creator: "", project: "" }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )

    expect(
      await screen.findByRole("button", { name: "Retry Creator" }),
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Retry Project" })).toBeVisible()
  })

  it("edits multiline and numeric provider fields through their native values", () => {
    const onValueChange = vi.fn()
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          { fieldId: "description", type: "textarea" },
          { fieldId: "limit", type: "number", min: 0, step: 1 },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "description",
              section: "basic",
              order: 1,
              renderer: "textarea",
              rows: 4,
              resolveLabel: () => "Description",
            },
            {
              fieldId: "limit",
              section: "basic",
              order: 2,
              renderer: "number",
              resolveLabel: () => "Limit",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ description: "Before", limit: 10 }}
        onValueChange={onValueChange}
      />,
    )

    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
      target: { value: "After\nMore" },
    })
    fireEvent.change(screen.getByRole("spinbutton", { name: "Limit" }), {
      target: { value: "12" },
    })
    fireEvent.change(screen.getByRole("spinbutton", { name: "Limit" }), {
      target: { value: "" },
    })

    expect(onValueChange).toHaveBeenCalledWith("description", "After\nMore")
    expect(onValueChange).toHaveBeenCalledWith("limit", 12)
    expect(onValueChange).toHaveBeenCalledWith("limit", "")
  })

  it("surfaces controlled multi-select loading, empty, and retry states", async () => {
    const onRetryControlledOptions = vi.fn()
    const props = {
      t,
      descriptors: [
        {
          fieldId: "tags",
          type: "multi-select" as const,
          options: [],
          optionLoader: { dependsOn: [] },
        },
      ],
      policy: defineResourceEditorFieldPolicy({
        fields: [
          {
            fieldId: "tags",
            section: "basic",
            order: 1,
            renderer: "multi-select" as const,
            resolveLabel: () => "Tags",
          },
        ],
        hiddenFields: [],
      }),
      sectionOrder: { basic: 0 },
      sectionLabelResolvers: { basic: () => "Basic" },
      values: { tags: "invalid-list" },
      onValueChange: vi.fn(),
      onRetryControlledOptions,
    }
    const view = render(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{
          tags: {
            status: "error",
            options: [],
            errorMessage: "Tags are temporarily unavailable.",
          },
        }}
      />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Tags are temporarily unavailable.",
    )
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retry Tags" }))
    expect(onRetryControlledOptions).toHaveBeenCalledWith("tags")

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{
          tags: { status: "loading", options: [] },
        }}
      />,
    )
    expect(screen.getByRole("combobox", { name: "Tags" })).toHaveAttribute(
      "aria-busy",
      "true",
    )
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument()

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{
          tags: {
            status: "ready",
            options: [],
            emptyMessage: "No tags are available for this workspace.",
          },
        }}
      />,
    )
    expect(
      screen.getByText("No tags are available for this workspace."),
    ).toBeVisible()

    view.rerender(
      <NativeResourceEditorBody
        {...props}
        controlledOptionStates={{
          tags: {
            status: "ready",
            options: [
              { value: "stable", displayLabel: "Stable" },
              { value: "raw-value" },
            ],
          },
        }}
      />,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole("combobox", { name: "Tags" }))
    await user.click(screen.getByRole("option", { name: "Stable" }))
    expect(props.onValueChange).toHaveBeenCalledWith("tags", ["stable"])
  })

  it("uses local fallback copy and retry for descriptor-owned multi-select options", async () => {
    const onLoadOptions = vi
      .fn()
      .mockRejectedValueOnce(null)
      .mockResolvedValueOnce([])
    render(
      <NativeResourceEditorBody
        t={t}
        descriptors={[
          {
            fieldId: "tags",
            type: "multi-select",
            options: [],
            optionLoader: { dependsOn: [] },
          },
        ]}
        policy={defineResourceEditorFieldPolicy({
          fields: [
            {
              fieldId: "tags",
              section: "basic",
              order: 1,
              renderer: "multi-select",
              resolveLabel: () => "Tags",
            },
          ],
          hiddenFields: [],
        })}
        sectionOrder={{ basic: 0 }}
        sectionLabelResolvers={{ basic: () => "Basic" }}
        values={{ tags: [] }}
        onValueChange={() => undefined}
        onLoadOptions={onLoadOptions}
      />,
    )

    expect(await screen.findByRole("alert")).toHaveTextContent("Error")
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retry Tags" }))
    expect(await screen.findByText("No options available")).toBeVisible()
    expect(onLoadOptions).toHaveBeenCalledTimes(2)
  })
})
