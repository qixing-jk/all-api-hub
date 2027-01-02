import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createInstance } from "i18next"
import { StrictMode, useState } from "react"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import {
  AccountKeyResourceEditorDialog,
  type AccountKeyResourceEditorDialogProps,
  type AccountKeyResourceEditorDialogState,
} from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import { useAccountKeyResourceEditorDraft } from "~/features/KeyManagement/resources/useAccountKeyResourceEditorDraft"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { modelGroupNotice } from "~/features/ModelList/keySelection/modelGroupNotice"
import { NATIVE_RESOURCE_EDITOR_LOADING_REVEALS } from "~/features/ResourceEditor/opening/nativeResourceEditorOpeningState"
import { OneTimeSecretDialog } from "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog"
import zhKeyManagement from "~/locales/zh-CN/keyManagement.json"
import { createAimlApiKeyEditor } from "~/services/apiAdapters/aimlapi/keyEditor"
import { APIONE_KEY_FIELD_IDS as apione } from "~/services/apiAdapters/apione/keyResourceFields"
import { createBananaRouterKeyEditor } from "~/services/apiAdapters/bananarouter/keyEditor"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_OPTION_LOAD_TRIGGERS,
  RESOURCE_FIELD_TYPES as types,
} from "~/services/apiAdapters/contracts/resourceNative"
import { createCubenceKeyEditor } from "~/services/apiAdapters/cubence/keyEditor"
import { createDayaKeyEditor } from "~/services/apiAdapters/daya/keyEditor"
import { createFoxCodeKeyEditor } from "~/services/apiAdapters/foxcode/keyEditor"
import { createNewApiKeyEditor } from "~/services/apiAdapters/newApi/keys/keyResourceEditor"
import { resolveNewApiKeyVariant } from "~/services/apiAdapters/newApi/keys/keyVariant"
import { novitaKeyEditor } from "~/services/apiAdapters/novita/keyEditor"
import {
  OPENROUTER_KEY_FIELD_IDS,
  OPENROUTER_KEY_LIMIT_MODES,
  OPENROUTER_KEY_LIMIT_RESETS,
} from "~/services/apiAdapters/openrouter/keys/keyResourceFields"
import { createPmApiKeyEditor } from "~/services/apiAdapters/pmapi/keyEditor"
import {
  createPmplanKeyEditor,
  editPmplanKeyEditor,
} from "~/services/apiAdapters/pmplan/keyEditor"
import { createRightCodeKeyEditor } from "~/services/apiAdapters/rightcode/keys/keyResourceEditor"
import { createSub2ApiKeyEditor } from "~/services/apiAdapters/sub2api/keys/keyResourceEditor"
import { createVoApiV2KeyEditor } from "~/services/apiAdapters/voapiV2/keyResourceEditor"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"
import { fireEvent, render, screen, waitFor } from "~~/tests/test-utils/render"

const field = OPENROUTER_KEY_FIELD_IDS

const apioneFields: AccountKeyResourceEditorDialogState["fields"] = [
  { fieldId: apione.Name, type: types.Text },
  {
    fieldId: apione.Group,
    type: types.Select,
    options: [{ value: "4", displayLabel: "Standard" }],
  },
  { fieldId: apione.Models, type: types.MultiSelect, options: [] },
  { fieldId: apione.ExpiresAt, type: types.DateTime, nullable: true },
  { fieldId: apione.IdleDays, type: types.Number },
]

it("labels APIONE's fixed-date reset separately from the idle expiry", async () => {
  const values = {
    [apione.Name]: "example",
    [apione.Group]: "4",
    [apione.Models]: [],
    [apione.ExpiresAt]: null,
    [apione.IdleDays]: 10,
  }
  const onValuesChange = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.APIONE,
        mode: editorModes.Create,
        fields: apioneFields,
        initialValues: values,
        values,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={onValuesChange}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const user = userEvent.setup()
  const picker = screen.getByRole("button", {
    name: "keyManagement:dialog.expiration",
  })
  const reset = "keyManagement:native.editor.apione.noFixedExpiry"
  expect(picker).toHaveTextContent(reset)
  await user.click(picker)
  await user.click(screen.getByRole("button", { name: reset }))
  expect(onValuesChange.mock.lastCall?.[1]).toMatchObject({
    [apione.ExpiresAt]: "",
    [apione.IdleDays]: 10,
  })
})

it("reopens an APIONE offset expiry in local time and preserves untouched seconds", async () => {
  const expiresAt = "2030-01-01T14:35:31+08:00"
  const values = {
    [apione.Name]: "example",
    [apione.Group]: "4",
    [apione.Models]: [],
    [apione.ExpiresAt]: expiresAt,
    [apione.IdleDays]: 0,
    [apione.Enabled]: true,
  }
  const onSubmit = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.APIONE,
        mode: editorModes.Edit,
        fields: [
          ...apioneFields.map((field) =>
            field.fieldId === apione.Group
              ? { ...field, readOnly: true }
              : field,
          ),
          { fieldId: apione.Enabled, type: types.Boolean },
        ],
        initialValues: values,
        values,
      }}
      onClose={vi.fn()}
      onSubmit={onSubmit}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    screen.getByRole("button", { name: "keyManagement:dialog.expiration" }),
  ).toHaveTextContent(
    new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(expiresAt)),
  )
  expect(
    screen.getByText("keyManagement:native.editor.apione.lockedGroup"),
  ).toBeInTheDocument()
  expect(screen.queryByRole("spinbutton")).toBeNull()
  await userEvent.click(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  )
  expect(onSubmit).toHaveBeenCalledWith(1, values)
})

it("sets and clears BananaRouter expiry from the create form", async () => {
  const definition = createBananaRouterKeyEditor({ groups: [] })
  const onValuesChange = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.BANANAROUTER,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={onValuesChange}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const user = userEvent.setup()
  const expiryPicker = screen.getByRole("button", {
    name: "keyManagement:dialog.expiration",
  })
  expect(screen.getAllByText("keyManagement:dialog.expiration")).toHaveLength(1)
  expect(expiryPicker).toHaveTextContent("common:datePicker.noExpiration")
  await user.click(expiryPicker)
  await user.click(
    screen.getByRole("button", {
      name: "keyManagement:native.editor.emrank.expirationOptions.day",
    }),
  )
  const expiry = onValuesChange.mock.lastCall?.[1]?.expiresAt
  expect(new Date(expiry).getTime() - Date.now()).toBeGreaterThan(
    22 * 3_600_000,
  )
  await user.click(expiryPicker)
  await user.click(
    screen.getByRole("button", {
      name: "keyManagement:native.editor.emrank.expirationOptions.never",
    }),
  )
  expect(onValuesChange.mock.lastCall?.[1]?.expiresAt).toBeNull()
})

it("picks a local expiry date and preserves its time while changing the day", async () => {
  const user = userEvent.setup()
  const definition = createBananaRouterKeyEditor({ groups: [] })
  const values = { ...definition.initialValues, expiresAt: "2030-01-10T09:45" }
  const onValuesChange = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.BANANAROUTER,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: values,
        values,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={onValuesChange}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const expiryPicker = screen.getByRole("button", {
    name: "keyManagement:dialog.expiration",
  })
  await user.click(expiryPicker)
  await user.click(screen.getByRole("button", { name: /January 18th, 2030/ }))
  expect(onValuesChange.mock.lastCall?.[1]?.expiresAt).toBe("2030-01-18T09:45")

  const time = screen.getByLabelText("common:datePicker.time")
  expect(time).toHaveValue("09:45")
  fireEvent.change(time, { target: { value: "17:20" } })
  expect(onValuesChange.mock.lastCall?.[1]?.expiresAt).toBe("2030-01-18T17:20")
  await user.keyboard("{Escape}")
  expect(expiryPicker).toHaveFocus()
})

it("opens PM-Plan model editing without immutable expiry fields", () => {
  const definition = editPmplanKeyEditor(
    {
      id: 7,
      key_prefix: "sk-pm-test",
      status: "active",
      all_models: false,
      models: ["model-a"],
      expires_at: null,
    },
    ["model-a", "model-b"],
  )
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.PMPLAN,
        mode: editorModes.Edit,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    screen.getByRole("combobox", {
      name: "keyManagement:dialog.availableModels",
    }),
  ).toBeVisible()
  expect(screen.queryByLabelText("keyManagement:dialog.expiration")).toBeNull()
})

it.each([null, "2026-12-01T00:00:00Z"])(
  "shows immutable AI/ML API expiration as a fact rather than an input: %s",
  (expiresAt) => {
    const definition = createAimlApiKeyEditor({
      detail: {
        prefix: "12345678",
        name: "key",
        disabled: false,
        scopes: null,
        limit: null,
        expiresAt,
        allowedModels: null,
        allowedTools: null,
        createdAt: "2026-10-01T00:00:00Z",
        updatedAt: "2026-10-01T00:00:00Z",
        totalUsageUsd: 0,
        monthlyUsageUsd: 0,
      },
    })
    const { container } = render(
      <AccountKeyResourceEditorDialog
        editor={{
          editorId: 1,
          siteType: SITE_TYPES.AIMLAPI,
          mode: editorModes.Edit,
          fields: definition.fields,
          initialValues: definition.initialValues,
          values: definition.initialValues,
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        onValuesChange={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      container.ownerDocument.querySelector('input[type="datetime-local"]'),
    ).toBeNull()
    const value = screen.getByRole("status", {
      name: "keyManagement:dialog.expiration",
    })
    expect(value.tagName).toBe("OUTPUT")
    expect(value).not.toBeEmptyDOMElement()
    if (!expiresAt)
      expect(value).toHaveTextContent("keyManagement:keyDetails.neverExpires")
  },
)

it("lets AI/ML API users search and select models without typing IDs", async () => {
  const definition = createAimlApiKeyEditor({})
  const onValuesChange = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.AIMLAPI,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
        optionsByField: {
          allowedModels: [{ value: "openai/gpt-5.2", displayLabel: "GPT 5.2" }],
          allowedTools: [{ value: "search/web", displayLabel: "Web search" }],
        },
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={onValuesChange}
      onLoadOptions={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const models = await screen.findByRole("combobox", {
    name: "keyManagement:native.editor.aimlapi.allowedModels",
  })
  const user = userEvent.setup()
  await user.click(models)
  await user.type(models, "GPT")
  await user.click(await screen.findByRole("option", { name: "GPT 5.2" }))
  expect(onValuesChange).toHaveBeenLastCalledWith(
    1,
    expect.objectContaining({ allowedModels: ["openai/gpt-5.2"] }),
  )
  expect(
    screen.getByRole("combobox", {
      name: "keyManagement:native.editor.aimlapi.allowedTools",
    }),
  ).toBeEnabled()
  expect(
    screen.getByRole("combobox", {
      name: "keyManagement:native.editor.aimlapi.spendLimit",
    }),
  ).toHaveTextContent("keyManagement:native.editor.aimlapi.limit.unlimited")
  await user.click(
    screen.getByRole("button", {
      name: "keyManagement:dialog.advancedSettings",
    }),
  )
  await user.click(
    screen.getByRole("combobox", {
      name: "keyManagement:native.editor.aimlapi.scopes",
    }),
  )
  expect(
    await screen.findByRole("option", {
      name: "keyManagement:native.editor.aimlapi.endpoint.chat",
    }),
  ).toBeVisible()
})

it("keeps Novita model entry enabled when console options fall back to an empty list", async () => {
  const definition = novitaKeyEditor({
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    baseUrl: "https://novita.ai",
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: "novita-console:session",
    },
  })
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.NOVITA,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
        optionsByField: { allowed_models: [], excluded_models: [] },
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
      onLoadOptions={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    await screen.findByRole("combobox", {
      name: "keyManagement:native.editor.novita.excludedModels",
    }),
  ).toBeEnabled()
})

it("keeps a PM-API draft blocked until a matching group replaces changed inheritance", () => {
  const definition = createPmApiKeyEditor({
    groups: [{ name: "Free", ratio: 0, description: "Trial" }],
    models: ["other"],
    intent: { modelSupportedGroups: ["Free"] },
    inheritedGroup: "base",
  })
  const draft = {
    ...definition.initialValues,
    name: "My draft",
    models: ["other"],
  }
  const state: AccountKeyResourceEditorDialogState = {
    editorId: 1,
    siteType: SITE_TYPES.PMAPI,
    mode: editorModes.Create,
    fields: definition.fields,
    initialValues: definition.initialValues,
    values: draft,
    checkModelGroup: definition.checkModelGroup,
    feedback: { code: failureCodes.InheritedGroupChanged },
  }
  const translate = vi.fn((key: string) => key)
  const notice = (editor: AccountKeyResourceEditorDialogState) =>
    modelGroupNotice(
      translate as unknown as Parameters<typeof modelGroupNotice>[0],
      "gpt-4",
      editor,
    )
  expect(notice({ ...state, checkModelGroup: undefined })).toBeUndefined()
  expect(notice({ ...state, feedback: undefined })).toMatchObject({
    description: "modelList:keyDialog.groupChoose",
  })
  expect(translate).toHaveBeenCalledWith("modelList:keyDialog.groupChoose", {
    modelId: "gpt-4",
    groups: "Trial (Free)",
  })
  expect(notice(state)).toBeUndefined()
  const view = (editor: AccountKeyResourceEditorDialogState) => (
    <AccountKeyResourceEditorDialog
      editor={editor}
      notice={notice(editor)}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
    />
  )
  const { rerender } = render(view(state), {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  const feedback = "keyManagement:native.editor.feedback.inheritedGroupChanged"
  expect(screen.getByText(feedback)).toBeVisible()
  const submit = () =>
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton)
  expect(submit()).toBeDisabled()
  rerender(view({ ...state, values: { ...draft, grp: "Free" } }))
  expect(screen.queryByText(feedback)).not.toBeInTheDocument()
  expect(screen.getByDisplayValue("My draft")).toBeVisible()
  expect(screen.getByText("modelList:keyDialog.modelExcluded")).toBeVisible()
  expect(submit()).toBeEnabled()
  rerender(view({ ...state, values: { ...draft, grp: "Free", models: [] } }))
  expect(
    screen.queryByText("modelList:keyDialog.modelExcluded"),
  ).not.toBeInTheDocument()
})

it("shows the account-group choice for a PM-API token without an explicit group", () => {
  const definition = createPmApiKeyEditor({
    groups: [{ name: "Free", ratio: 0 }],
    models: [],
  })
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.PMAPI,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    screen.getByRole("combobox", { name: "keyManagement:dialog.groupLabel" }),
  ).toHaveTextContent("keyManagement:keyDetails.followsAccountGroup")
})

it("presents PM-Plan expiry and model access with a custom time that cannot be cleared", async () => {
  const user = userEvent.setup()
  const definition = createPmplanKeyEditor(["agnes-2.5-flash"])
  const view = (values = definition.initialValues) => (
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.PMPLAN,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
    />
  )
  const { rerender } = render(view(), {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  const basic = screen.getByRole("group", {
    name: "keyManagement:dialog.basicInfo",
  })
  expect(basic).toContainElement(
    screen.getByRole("combobox", { name: "keyManagement:dialog.expiration" }),
  )
  expect(basic).toContainElement(
    screen.getByRole("combobox", {
      name: "keyManagement:dialog.availableModels",
    }),
  )
  expect(
    screen.queryByRole("group", {
      name: "keyManagement:dialog.advancedSettings",
    }),
  ).not.toBeInTheDocument()
  rerender(view({ ...definition.initialValues, expiry: "custom" }))
  await user.click(
    screen.getByRole("button", {
      name: "keyManagement:native.editor.emrank.expirationOptions.custom",
    }),
  )
  expect(screen.getByRole("grid")).toBeVisible()
  expect(
    screen.queryByRole("button", { name: "common:actions.clear" }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole("button", { name: "common:datePicker.noExpiration" }),
  ).not.toBeInTheDocument()
})

it("shows Daya routing context and Fast preference while keeping advanced drafts", async () => {
  const user = userEvent.setup()
  const loadOptions = vi.fn()
  const definition = createDayaKeyEditor({
    groups: [
      {
        id: 2,
        name: "OpenAI",
        platform: "openai",
        rateMultiplier: 0.2,
        description: "OpenAI routing description",
      },
    ],
  })
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.DAYA,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      onValuesChange={vi.fn()}
      onLoadOptions={loadOptions}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  for (const section of ["basicInfo", "quotaSettings", "lifecycle"]) {
    expect(
      screen.getByRole("button", {
        name: `keyManagement:dialog.${section}`,
      }),
    ).toHaveAttribute("aria-expanded", "true")
  }
  expect(screen.getByRole("checkbox", { name: "OpenAI" })).toBeVisible()
  expect(loadOptions).not.toHaveBeenCalled()
  expect(screen.getByText("OpenAI routing description")).toBeVisible()
  expect(
    screen.getByRole("checkbox", { name: "OpenAI" }),
  ).toHaveAccessibleDescription("OpenAI routing description")
  await user.click(screen.getByRole("checkbox", { name: "OpenAI" }))
  expect(screen.getByRole("checkbox", { name: "OpenAI" })).toBeChecked()
  await user.click(screen.getByRole("checkbox", { name: "OpenAI" }))
  expect(screen.getByRole("checkbox", { name: "OpenAI" })).not.toBeChecked()
  expect(screen.getByText("×0.2")).toBeVisible()
  expect(
    screen.getByRole("switch", {
      name: "keyManagement:native.editor.daya.allowFast",
    }),
  ).toBeChecked()
  expect(
    screen.getByRole("button", {
      name: "keyManagement:dialog.advancedSettings",
    }),
  ).toHaveAttribute("aria-expanded", "false")
  const advanced = screen.getByRole("button", {
    name: "keyManagement:dialog.advancedSettings",
  })
  await user.click(advanced)
  const whitelist = screen.getByLabelText(
    "keyManagement:native.editor.daya.ipWhitelist",
  )
  await user.type(whitelist, "192.0.2.0/24")
  await user.click(advanced)
  expect(whitelist).not.toBeVisible()
  expect(advanced).toHaveTextContent(
    "keyManagement:native.editor.daya.ipWhitelist",
  )
  await user.click(advanced)
  expect(whitelist).toHaveValue("192.0.2.0/24")
  const name = screen.getByLabelText("keyManagement:dialog.tokenName")
  await user.clear(name)
  await user.type(name, "Keep my draft")
  const basic = screen.getByRole("button", {
    name: "keyManagement:dialog.basicInfo",
  })
  await user.click(basic)
  expect(name).not.toBeVisible()
  await user.click(basic)
  expect(name).toBeVisible()
  expect(name).toHaveValue("Keep my draft")
})

it("keeps the native RightCode command valid after changing the model dependency", async () => {
  const user = userEvent.setup()
  const submit = vi.fn()
  const definition = createRightCodeKeyEditor({
    channels: [
      { id: 1, name: "Default", prefix: "/default", models: ["example-model"] },
      { id: 2, name: "Premium", prefix: "/premium", models: ["other-model"] },
    ],
  })
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.RIGHT_CODE,
        mode: editorModes.Create,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
      }}
      onClose={vi.fn()}
      onSubmit={submit}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const channel = screen
    .getAllByRole("combobox")
    .find((element) => element.id === "resource-editor-channel")!
  await user.click(channel)
  await user.click(screen.getByRole("option", { name: /Default/ }))
  await user.click(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  )
  expect(submit).toHaveBeenCalledOnce()
  expect(definition.validate(submit.mock.calls[0]![1]).valid).toBe(true)
})
const nativeRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://example.invalid",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "example",
    userId: 1,
  },
}

it("projects never and finite New API expiry values into editor fields", () => {
  const variant = resolveNewApiKeyVariant(SITE_TYPES.NEW_API)
  const neverExpires = createNewApiKeyEditor(variant, nativeRequest)
  const expiresAt = 2_000_000_000
  const expiring = createNewApiKeyEditor(
    variant,
    nativeRequest,
    buildNewApiToken({ expired_time: expiresAt }),
  )

  expect(neverExpires.initialValues.expires_at).toBe("")
  expect(expiring.initialValues.expires_at).toBe(
    new Date(expiresAt * 1000).toISOString(),
  )
})

it("submits an existing unrestricted FoxCode key without selecting a channel", async () => {
  const user = userEvent.setup()
  const onSubmit = vi.fn()
  const definition = createFoxCodeKeyEditor(async () => [], {
    id: "existing-key",
    userId: "sample-account",
    name: "Unrestricted",
    description: "",
    key: "sk-example",
    channelKey: null,
    isActive: true,
    quotaLimit: -1,
    quotaUsed: 0,
    createdAt: "2026-10-01T00:00:00Z",
    lastUsedAt: null,
    modelIds: null,
    baseUrl: "https://inference.example",
  })
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 1,
        siteType: SITE_TYPES.FOXCODE,
        mode: editorModes.Edit,
        fields: definition.fields,
        initialValues: definition.initialValues,
        values: definition.initialValues,
        optionsByField: { channelKey: [] },
      }}
      onClose={vi.fn()}
      onSubmit={onSubmit}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const name = screen.getByRole("textbox", {
    name: /keyManagement:dialog.tokenName/,
  })
  await user.clear(name)
  await user.type(name, "Renamed")
  await user.click(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  )
  expect(onSubmit).toHaveBeenCalledWith(
    1,
    expect.objectContaining({ name: "Renamed", channelKey: null }),
  )
  expect(definition.validate(onSubmit.mock.calls[0]![1]).valid).toBe(true)
})

it.each([false, true])(
  "fills a late group label while preserving a manually edited name (%s)",
  async (manualName) => {
    const user = userEvent.setup()
    const definition = createSub2ApiKeyEditor(nativeRequest)
    const values = { ...definition.initialValues, group_id: "11" }
    const onValuesChange = vi.fn()
    const state: AccountKeyResourceEditorDialogState = {
      editorId: 1,
      siteType: SITE_TYPES.SUB2API,
      mode: editorModes.Create,
      fields: definition.fields,
      initialValues: values,
      values,
    }
    const props = {
      onClose: vi.fn(),
      onSubmit: vi.fn(),
      onValuesChange,
      onLoadOptions: vi.fn(),
    }
    const { rerender } = render(
      <AccountKeyResourceEditorDialog editor={state} {...props} />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const name = screen.getByRole("textbox", {
      name: /keyManagement:dialog.tokenName/,
    })
    if (manualName) {
      await user.clear(name)
      await user.type(name, "Custom key")
    }
    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...state,
          optionsByField: {
            group_id: [{ value: "11", displayLabel: "Priority" }],
          },
        }}
        {...props}
      />,
    )
    expect(name).toHaveValue(
      manualName ? "Custom key" : "Priority group (auto)",
    )
    if (!manualName)
      expect(onValuesChange).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          name: "Priority group (auto)",
          group_id: "11",
        }),
      )
  },
)

const editor = (mode: AccountKeyResourceEditorMode = editorModes.Create) => ({
  editorId: 1,
  siteType: SITE_TYPES.OPENROUTER,
  mode,
  fields: [
    { fieldId: field.Name, type: "text" as const, required: true },
    {
      fieldId: field.Workspace,
      type: "select" as const,
      required: true,
      readOnly: mode === editorModes.Edit,
      options: [
        { value: "workspace-example", displayLabel: "Example team" },
        { value: "workspace-next", displayLabel: "Next team" },
      ],
    },
    {
      fieldId: field.Creator,
      type: "select" as const,
      nullable: true,
      readOnly: mode === editorModes.Edit,
      options: [],
      ...(mode === editorModes.Create
        ? { optionLoader: { dependsOn: [field.Workspace] } }
        : {}),
    },
    {
      fieldId: field.LimitMode,
      type: "select" as const,
      required: true,
      options: Object.values(OPENROUTER_KEY_LIMIT_MODES).map((value) => ({
        value,
      })),
    },
    { fieldId: field.Limit, type: "number" as const, nullable: true, min: 0 },
    {
      fieldId: field.LimitReset,
      type: "select" as const,
      required: true,
      options: Object.values(OPENROUTER_KEY_LIMIT_RESETS).map((value) => ({
        value,
      })),
    },
    {
      fieldId: field.ExpiresAt,
      type: "date-time" as const,
      nullable: true,
      readOnly: mode === editorModes.Edit,
    },
    ...(mode === editorModes.Edit
      ? [{ fieldId: field.Disabled, type: "boolean" as const }]
      : []),
    { fieldId: field.IncludeByokInLimit, type: "boolean" as const },
  ],
  initialValues: {
    [field.Name]: "Example key",
    [field.Workspace]: "workspace-example",
    [field.Creator]: "member-example",
    [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Unlimited,
    [field.Limit]: null,
    [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.None,
    [field.ExpiresAt]: "2030-01-01T00:00",
    [field.Disabled]: false,
    [field.IncludeByokInLimit]: false,
  },
  values: {
    [field.Name]: "Example key",
    [field.Workspace]: "workspace-example",
    [field.Creator]: "member-example",
    [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Unlimited,
    [field.Limit]: null,
    [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.None,
    [field.ExpiresAt]: "2030-01-01T00:00",
    [field.Disabled]: false,
    [field.IncludeByokInLimit]: false,
  },
})

describe("AccountKeyResourceEditorDialog", () => {
  it("drops duplicate draft submissions and submissions during inventory refresh", async () => {
    let finish!: () => void
    const submit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const currentEditor = editor()
    const { result, rerender } = renderHook(
      ({ refreshing }) =>
        useAccountKeyResourceEditorDraft({
          editor: currentEditor,
          onSubmit: submit,
          onValuesChange: vi.fn(),
          onCommitClose: vi.fn(),
          isInventoryRefreshing: refreshing,
        }),
      { initialProps: { refreshing: true } },
    )
    await act(async () => {
      await result.current.submit()
    })
    expect(submit).not.toHaveBeenCalled()
    rerender({ refreshing: false })
    let pending!: Promise<void>
    act(() => {
      pending = result.current.submit()
    })
    await act(async () => {
      await result.current.submit()
    })
    expect(submit).toHaveBeenCalledOnce()
    await act(async () => {
      finish()
      await pending
    })
    expect(result.current.isSubmitting).toBe(false)
  })
  it.each(["authentication_failed", "permission_denied"] as const)(
    "uses generic %s guidance for a New API editor",
    async (code) => {
      const locale = createInstance()
      await locale.init({
        lng: "zh-CN",
        resources: { "zh-CN": { keyManagement: zhKeyManagement } },
        interpolation: { escapeValue: false },
      })
      const definition = createNewApiKeyEditor(
        resolveNewApiKeyVariant(SITE_TYPES.NEW_API),
        nativeRequest,
      )
      render(
        <I18nextProvider i18n={locale}>
          <AccountKeyResourceEditorDialog
            editor={{
              editorId: 1,
              siteType: SITE_TYPES.NEW_API,
              mode: editorModes.Create,
              fields: definition.fields,
              initialValues: definition.initialValues,
              values: definition.initialValues,
              feedback: { code },
            }}
            onClose={vi.fn()}
            onSubmit={vi.fn()}
            onValuesChange={vi.fn()}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(
        await screen.findByText(
          code === "authentication_failed"
            ? "请重新登录或更新此账号的凭据，然后重试。"
            : "请使用有权查看和管理密钥的凭据，然后重试。",
        ),
      ).toBeVisible()
      expect(document.body).not.toHaveTextContent("OpenRouter")
      expect(document.body).not.toHaveTextContent("工作区")
    },
  )

  it("does not add an undeclared expiry field to a native creation command", async () => {
    const user = userEvent.setup()
    const submit = vi.fn()
    const definition = createSub2ApiKeyEditor(nativeRequest)
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          editorId: 1,
          siteType: SITE_TYPES.SUB2API,
          mode: editorModes.Create,
          fields: definition.fields,
          initialValues: definition.initialValues,
          values: definition.initialValues,
        }}
        onClose={vi.fn()}
        onSubmit={submit}
        onValuesChange={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
    )
    expect(submit).toHaveBeenCalledWith(1, definition.initialValues)
    expect(atIndex(submit.mock.calls, 0)[1]).not.toHaveProperty("expires_at")
  })

  it.each([editorModes.Create, editorModes.Edit] as const)(
    "follows groups for automatic names and preserves custom names in %s mode",
    async (mode) => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const onValuesChange = vi.fn()
      const definition = createNewApiKeyEditor(
        resolveNewApiKeyVariant(SITE_TYPES.NEW_API),
        nativeRequest,
      )
      render(
        <AccountKeyResourceEditorDialog
          editor={{
            editorId: 1,
            siteType: SITE_TYPES.NEW_API,
            mode,
            fields: definition.fields,
            initialValues: definition.initialValues,
            values: definition.initialValues,
            optionsByField: {
              group: [
                { value: "default", displayLabel: "default" },
                { value: "vip", displayLabel: "vip" },
                { value: "paid", displayLabel: "paid" },
              ],
              model_limits: [],
            },
          }}
          onClose={vi.fn()}
          onSubmit={onSubmit}
          onValuesChange={onValuesChange}
          onLoadOptions={vi.fn()}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const name = screen.getByRole("textbox", {
        name: /keyManagement:dialog.tokenName/,
      })
      const group = screen.getByRole("combobox", {
        name: /keyManagement:dialog.groupLabel/,
      })
      expect(name).toHaveValue("user group (auto)")
      await user.click(group)
      await user.click(await screen.findByRole("option", { name: "vip" }))
      expect(name).toHaveValue("vip group (auto)")
      expect(onValuesChange).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          name: "vip group (auto)",
          group: "vip",
        }),
      )

      await user.click(group)
      await user.click(await screen.findByRole("option", { name: "default" }))
      expect(name).toHaveValue("user group (auto)")

      await user.clear(name)
      await user.type(name, "My custom key")
      await user.click(group)
      await user.click(await screen.findByRole("option", { name: "paid" }))
      expect(name).toHaveValue("My custom key")
      await user.click(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
      )
      expect(onSubmit).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          name: "My custom key",
          group: "paid",
        }),
      )
    },
  )

  it.each([
    SITE_TYPES.SUB2API,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.CUBENCE,
    SITE_TYPES.FOXCODE,
  ])(
    "names %s keys after the visible group while retaining native group IDs",
    async (siteType) => {
      const user = userEvent.setup()
      const onValuesChange = vi.fn()
      const isMultiple = siteType === SITE_TYPES.VO_API_V2
      const isCubence = siteType === SITE_TYPES.CUBENCE
      const isFoxCode = siteType === SITE_TYPES.FOXCODE
      const groupField = isMultiple
        ? "groups"
        : isCubence
          ? "group"
          : isFoxCode
            ? "channelKey"
            : "group_id"
      const definition = isMultiple
        ? createVoApiV2KeyEditor(nativeRequest)
        : isCubence
          ? createCubenceKeyEditor(async () => [])
          : isFoxCode
            ? createFoxCodeKeyEditor(async () => [])
            : createSub2ApiKeyEditor(nativeRequest)
      render(
        <AccountKeyResourceEditorDialog
          editor={{
            editorId: 1,
            siteType,
            mode: editorModes.Create,
            fields: definition.fields,
            initialValues: definition.initialValues,
            values: definition.initialValues,
            optionsByField: {
              [groupField]: [
                { value: "11", displayLabel: "Priority" },
                { value: "15", displayLabel: "Backup" },
              ],
            },
          }}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
          onValuesChange={onValuesChange}
          onLoadOptions={vi.fn()}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )

      const name = screen.getByRole("textbox", {
        name: /keyManagement:dialog.tokenName/,
      })
      const group = screen.getByRole("combobox", {
        name: isFoxCode
          ? /keyManagement:native.editor.channel/
          : /keyManagement:dialog.groupLabel/,
      })
      await user.click(group)
      await user.click(await screen.findByRole("option", { name: "Priority" }))
      expect(name).toHaveValue("Priority group (auto)")
      expect(onValuesChange).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          name: "Priority group (auto)",
          [groupField]: isMultiple ? ["11"] : "11",
        }),
      )

      if (isMultiple) {
        await user.click(screen.getByRole("option", { name: "Backup" }))
        expect(name).toHaveValue("user group (auto)")
        await user.click(screen.getByRole("option", { name: "Priority" }))
        expect(name).toHaveValue("Backup group (auto)")
        await user.keyboard("{Escape}")
      } else {
        await user.click(group)
        await user.click(await screen.findByRole("option", { name: "Backup" }))
        expect(name).toHaveValue("Backup group (auto)")
      }
      await user.clear(name)
      await user.type(name, "Model specific key")
      await user.click(group)
      await user.click(await screen.findByRole("option", { name: "Priority" }))
      expect(name).toHaveValue("Model specific key")
    },
  )

  it.each([
    {
      initialName: "Priority group (auto)",
      expectedName: "Backup group (auto)",
    },
    { initialName: "My custom key", expectedName: "My custom key" },
    { initialName: "Other group (auto)", expectedName: "Other group (auto)" },
  ])(
    "changes an existing FoxCode channel with name $initialName",
    async ({ initialName, expectedName }) => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const definition = createFoxCodeKeyEditor(async () => [], {
        id: "existing-key",
        userId: "sample-account",
        name: initialName,
        description: "",
        key: "sk-example",
        channelKey: "11",
        isActive: true,
        quotaLimit: -1,
        quotaUsed: 0,
        createdAt: "2026-10-01T00:00:00Z",
        lastUsedAt: null,
        modelIds: null,
        baseUrl: "https://inference.example",
      })
      render(
        <AccountKeyResourceEditorDialog
          editor={{
            editorId: 1,
            siteType: SITE_TYPES.FOXCODE,
            mode: editorModes.Edit,
            fields: definition.fields,
            initialValues: definition.initialValues,
            values: definition.initialValues,
            optionsByField: {
              channelKey: [
                { value: "11", displayLabel: "Priority" },
                { value: "15", displayLabel: "Backup" },
              ],
            },
          }}
          onClose={vi.fn()}
          onSubmit={onSubmit}
          onValuesChange={vi.fn()}
          onLoadOptions={vi.fn()}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      await user.click(
        screen.getByRole("combobox", {
          name: /keyManagement:native.editor.channel/,
        }),
      )
      await user.click(await screen.findByRole("option", { name: "Backup" }))
      expect(
        screen.getByRole("textbox", { name: /keyManagement:dialog.tokenName/ }),
      ).toHaveValue(expectedName)
      await user.click(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
      )
      expect(onSubmit).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ name: expectedName, channelKey: "15" }),
      )
    },
  )

  it("edits native USD quota and preserves untouched expiry precision without OpenRouter fields", async () => {
    const onSubmit = vi.fn()
    const initialValues = {
      name: "Native key",
      quota: 7.25,
      unlimited: false,
      expires_at: "2030-01-01T00:00:31.000Z",
      group_id: null,
      enabled: true,
      ip_whitelist: "",
    }
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          editorId: 1,
          siteType: SITE_TYPES.SUB2API,
          mode: editorModes.Edit,
          fields: [
            { fieldId: "name", type: "text", required: true },
            { fieldId: "quota", type: "number", min: 0 },
            { fieldId: "unlimited", type: "boolean" },
            { fieldId: "expires_at", type: "date-time", nullable: true },
            {
              fieldId: "group_id",
              type: "select",
              nullable: true,
              options: [],
            },
            { fieldId: "enabled", type: "boolean" },
            { fieldId: "ip_whitelist", type: "textarea" },
          ],
          initialValues,
          values: initialValues,
        }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        onValuesChange={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.queryByText("keyManagement:openRouter.editor.summary"),
    ).toBeNull()
    const quota = screen.getByRole("spinbutton", {
      name: "keyManagement:native.editor.totalQuotaUsd",
    })
    expect(quota).toHaveValue(7.25)
    fireEvent.change(quota, { target: { value: "9.5" } })
    await userEvent.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
    )
    expect(onSubmit).toHaveBeenCalledWith(1, { ...initialValues, quota: 9.5 })
  })

  it("delays the initial loading skeleton and uses the final editor frame when it appears", () => {
    vi.useFakeTimers()
    try {
      render(
        <AccountKeyResourceEditorDialog
          editor={null}
          opening={{
            attemptId: 1,
            status: "loading",
            mode: editorModes.Edit,
            reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Delayed,
          }}
          onCancelOpening={() => undefined}
          onClose={() => undefined}
          onSubmit={() => undefined}
          onValuesChange={() => undefined}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )

      expect(screen.queryByRole("dialog")).toBeNull()
      act(() => vi.advanceTimersByTime(149))
      expect(screen.queryByRole("dialog")).toBeNull()
      act(() => vi.advanceTimersByTime(1))

      expect(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor),
      ).toHaveClass("max-w-2xl")
      expect(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading),
      ).toBeVisible()
      expect(
        screen.getAllByText("keyManagement:native.editor.title.edit"),
      ).not.toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it("opens a fast editor directly without flashing the delayed skeleton", () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(
        <AccountKeyResourceEditorDialog
          editor={null}
          opening={{
            attemptId: 1,
            status: "loading",
            mode: editorModes.Edit,
            reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Delayed,
          }}
          onCancelOpening={() => undefined}
          onClose={() => undefined}
          onSubmit={() => undefined}
          onValuesChange={() => undefined}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )

      expect(screen.queryByRole("dialog")).toBeNull()
      rerender(
        <AccountKeyResourceEditorDialog
          editor={editor(editorModes.Edit)}
          opening={{ attemptId: 1, status: "idle" }}
          onClose={() => undefined}
          onSubmit={() => undefined}
          onValuesChange={() => undefined}
        />,
      )

      expect(screen.getByRole("dialog")).toBeVisible()
      expect(
        screen.queryByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading),
      ).toBeNull()
      act(() => vi.advanceTimersByTime(150))
      expect(
        screen.queryByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading),
      ).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("lets the user dismiss loading and failed launches while preserving retry", async () => {
    const retry = vi.fn()
    const cancel = vi.fn()
    const openingProps = {
      opening: {
        attemptId: 4,
        status: "failure",
        mode: editorModes.Create,
        failure: { code: "unavailable" },
      },
      onRetryOpening: retry,
      onCancelOpening: cancel,
    } satisfies Pick<
      AccountKeyResourceEditorDialogProps,
      "opening" | "onRetryOpening" | "onCancelOpening"
    >
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={null}
        {...openingProps}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "keyManagement:native.editor.opening.failed",
    )
    fireEvent.click(
      screen
        .getAllByRole("button", { name: "common:actions.close" })
        .find((button) => button.textContent === "common:actions.close")!,
    )
    expect(cancel).toHaveBeenCalledWith(4)
    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.opening.retry",
      }),
    )
    expect(retry).toHaveBeenCalledWith(4)

    rerender(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 5,
          status: "loading",
          mode: editorModes.Create,
          reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
        }}
        onCancelOpening={cancel}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    expect(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: "common:actions.cancel",
      }),
    )
    expect(cancel).toHaveBeenLastCalledWith(5)

    rerender(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 6,
          status: "loading",
          mode: editorModes.Create,
          reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
        }}
        onCancelOpening={cancel}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(cancel).toHaveBeenLastCalledWith(6)

    rerender(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 7,
          status: "failure",
          mode: editorModes.Create,
          failure: { code: "unavailable" },
        }}
        onCancelOpening={cancel}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    fireEvent.click(document.querySelector('[data-slot="modal-overlay"]')!)
    expect(cancel).toHaveBeenLastCalledWith(7)
  })

  it("uses fixed single-column sections and only reveals limited spending controls when needed", () => {
    render(
      <AccountKeyResourceEditorDialog
        editor={editor()}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen
        .getAllByRole("group", {
          name: /^keyManagement:(openRouter\.editor\.sections\.|dialog\.lifecycle)/,
        })
        .map(
          (section) =>
            section.getAttribute("aria-label") ??
            section.querySelector("legend")?.textContent,
        ),
    ).toEqual([
      "keyManagement:openRouter.editor.sections.basic",
      "keyManagement:openRouter.editor.sections.spending",
      "keyManagement:dialog.lifecycle",
    ])
    expect(
      screen.getByRole("button", {
        name: "keyManagement:openRouter.editor.sections.advanced",
      }),
    ).toHaveAttribute("aria-expanded", "false")
    expect(
      screen.queryByLabelText(
        "keyManagement:openRouter.editor.fields.limit.label",
      ),
    ).toBeNull()
    fireEvent.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.limitMode\.label/,
      }),
    )
    fireEvent.click(
      screen.getByRole("option", {
        name: "keyManagement:openRouter.editor.options.limitMode.limited",
      }),
    )
    expect(
      screen.getByLabelText(
        "keyManagement:openRouter.editor.fields.limit.label",
      ),
    ).toHaveValue(null)
    expect(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.limitReset\.label/,
      }),
    ).toBeVisible()
    expect(
      screen.getByText("keyManagement:openRouter.editor.summary"),
    ).toBeVisible()
    const cancel = screen.getByRole("button", {
      name: "common:actions.cancel",
    })
    const save = screen.getByRole("button", {
      name: "keyManagement:native.editor.actions.save",
    })
    expect(cancel.parentElement).toBe(save.parentElement)
    expect(cancel.parentElement).toHaveClass("flex-wrap")
    const footer = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.nativeEditorFooter,
    )
    expect(footer).toBeVisible()
    expect(footer).toContainElement(cancel)
    expect(footer).toContainElement(save)
  })

  it("keeps edit-only workspace, creator, and expiry fields read-only and associates field issues", () => {
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(editorModes.Edit),
          feedback: {
            code: "validation_failed" as const,
            fieldIssues: [{ fieldId: field.Name, code: "required" as const }],
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.workspace\.label/,
      }),
    ).toBeDisabled()
    expect(
      screen.getByLabelText(
        "keyManagement:openRouter.editor.fields.creator.label",
      ),
    ).toBeDisabled()
    expect(
      screen.getByRole("status", {
        name: "keyManagement:openRouter.editor.fields.expiresAt.label",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("textbox", {
        name: /keyManagement:openRouter\.editor\.fields\.name\.label/,
      }),
    ).toHaveAttribute("aria-invalid", "true")
    expect(
      screen.getByText("keyManagement:native.editor.issues.required"),
    ).toHaveAttribute("role", "alert")
  })

  it("delegates member loading and clears the creator in its local projection after the workspace changes", async () => {
    const onLoadOptions = vi.fn()
    const onValuesChange = vi.fn()
    render(
      <AccountKeyResourceEditorDialog
        editor={editor()}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={onValuesChange}
        onLoadOptions={onLoadOptions}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(1))
    fireEvent.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.workspace\.label/,
      }),
    )
    fireEvent.click(screen.getByRole("option", { name: "Next team" }))
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(2))
    expect(onValuesChange).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({
        [field.Workspace]: "workspace-next",
        [field.Creator]: null,
      }),
    )
  })

  it("clears a required dependent selection when its parent changes", async () => {
    const onValuesChange = vi.fn()
    const original = editor()
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...original,
          fields: original.fields.map((descriptor) =>
            descriptor.fieldId === field.LimitMode &&
            descriptor.type === "select"
              ? {
                  ...descriptor,
                  optionLoader: { dependsOn: [field.Workspace] },
                }
              : descriptor,
          ),
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={onValuesChange}
        onLoadOptions={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    fireEvent.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.workspace\.label/,
      }),
    )
    fireEvent.click(screen.getByRole("option", { name: "Next team" }))
    expect(onValuesChange).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({
        [field.Workspace]: "workspace-next",
        [field.LimitMode]: "",
      }),
    )
  })

  it("waits for an explicit request before loading manual options and preserves the selection on dependency changes", async () => {
    const onLoadOptions = vi.fn()
    const onValuesChange = vi.fn()
    const originalEditor: AccountKeyResourceEditorDialogState = editor()
    const manualEditor: AccountKeyResourceEditorDialogState = {
      ...originalEditor,
      fields: originalEditor.fields.map((descriptor) =>
        descriptor.fieldId === field.Creator && descriptor.type === "select"
          ? {
              ...descriptor,
              optionLoader: {
                dependsOn: [field.Workspace],
                trigger: RESOURCE_FIELD_OPTION_LOAD_TRIGGERS.Manual,
              },
            }
          : descriptor,
      ),
    }
    render(
      <AccountKeyResourceEditorDialog
        editor={manualEditor}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={onValuesChange}
        onLoadOptions={onLoadOptions}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(onLoadOptions).not.toHaveBeenCalled()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "common:actions.refreshField",
      }),
    )
    expect(onLoadOptions).toHaveBeenCalledWith(
      1,
      field.Creator,
      expect.objectContaining({ [field.Creator]: "member-example" }),
    )

    fireEvent.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.workspace\.label/,
      }),
    )
    fireEvent.click(screen.getByRole("option", { name: "Next team" }))
    expect(onValuesChange).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({
        [field.Workspace]: "workspace-next",
        [field.Creator]: "member-example",
      }),
    )
    expect(onLoadOptions).toHaveBeenCalledTimes(1)
  })

  it("starts each editor session with its own projection before loading dependent options", async () => {
    const onLoadOptions = vi.fn()
    const SessionHarness = () => {
      const [session, setSession] =
        useState<AccountKeyResourceEditorDialogState | null>(null)
      const open = (editorId: number, workspace: string) =>
        setSession({
          ...editor(),
          editorId,
          initialValues: {
            ...editor().initialValues,
            [field.Workspace]: workspace,
          },
          values: { ...editor().values, [field.Workspace]: workspace },
        })
      return (
        <>
          <button type="button" onClick={() => open(1, "workspace-example")}>
            Open first session
          </button>
          <button type="button" onClick={() => open(2, "workspace-next")}>
            Open next session
          </button>
          <AccountKeyResourceEditorDialog
            editor={session}
            onClose={() => undefined}
            onSubmit={() => undefined}
            onValuesChange={(_, values) =>
              setSession((current) =>
                current ? { ...current, values } : current,
              )
            }
            onLoadOptions={onLoadOptions}
          />
        </>
      )
    }
    const user = userEvent.setup()
    render(<SessionHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(screen.getByRole("button", { name: "Open first session" }))
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(1))
    expect(onLoadOptions).toHaveBeenLastCalledWith(
      1,
      field.Creator,
      expect.objectContaining({ [field.Workspace]: "workspace-example" }),
    )

    onLoadOptions.mockClear()
    await user.click(screen.getByRole("button", { name: "Open next session" }))
    await waitFor(() => expect(onLoadOptions).toHaveBeenCalledTimes(1))
    expect(onLoadOptions).toHaveBeenLastCalledWith(
      2,
      field.Creator,
      expect.objectContaining({ [field.Workspace]: "workspace-next" }),
    )
  })

  it("keeps typed values through controller rehydration and submits its latest corrected creator", async () => {
    const submit = vi.fn()
    const user = userEvent.setup()
    const ControllerDialogHarness = () => {
      const [controllerEditor, setControllerEditor] =
        useState<AccountKeyResourceEditorDialogState>(editor())
      return (
        <>
          <button
            type="button"
            onClick={() =>
              setControllerEditor((current) => ({
                ...current,
                initialValues: {
                  ...current.initialValues,
                  [field.Workspace]: "workspace-next",
                  [field.Creator]: null,
                },
                values: {
                  ...current.values,
                  [field.Workspace]: "workspace-next",
                  [field.Creator]: null,
                },
              }))
            }
          >
            Rehydrate workspace
          </button>
          <AccountKeyResourceEditorDialog
            editor={controllerEditor}
            onClose={() => undefined}
            onSubmit={submit}
            onValuesChange={(_, values) =>
              setControllerEditor((current) => ({ ...current, values }))
            }
          />
        </>
      )
    }
    render(<ControllerDialogHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const name = screen.getByRole("textbox", {
      name: /keyManagement:openRouter\.editor\.fields\.name\.label/,
    })
    await user.clear(name)
    await user.type(name, "Typed key")
    await user.click(
      screen.getByRole("button", { name: "Rehydrate workspace" }),
    )

    expect(name).toHaveValue("Typed key")
    expect(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.workspace\.label/,
      }),
    ).toHaveTextContent("Next team")
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    expect(submit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        [field.Name]: "Typed key",
        [field.Workspace]: "workspace-next",
        [field.Creator]: null,
      }),
    )
  })

  it("keeps an optional creator unavailable while allowing a null creator submission", async () => {
    const retry = vi.fn()
    const submit = vi.fn()
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          values: { ...editor().values, [field.Creator]: null },
          loadingFieldIds: [field.Creator],
        }}
        onClose={() => undefined}
        onSubmit={submit}
        onLoadOptions={retry}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1))
    const creator = screen.getByRole("combobox", {
      name: /keyManagement:openRouter\.editor\.fields\.creator\.label/,
    })
    expect(creator).toHaveAttribute("aria-busy", "true")
    expect(creator).toBeDisabled()
    const save = screen.getByRole("button", {
      name: "keyManagement:native.editor.actions.save",
    })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    expect(submit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ [field.Creator]: null }),
    )
    await waitFor(() => expect(save).toBeEnabled())

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          values: { ...editor().values, [field.Creator]: null },
          optionsByField: { [field.Creator]: [] },
          optionFailuresByField: {
            [field.Creator]: {
              code: "permission_denied",
              message: "safe sentinel permission detail",
              upstreamCode: "safe_sentinel_permission_code",
            },
          },
        }}
        onClose={() => undefined}
        onSubmit={submit}
        onLoadOptions={retry}
        onValuesChange={() => undefined}
      />,
    )
    const unavailable = screen.getByText(
      "keyManagement:openRouter.editor.options.creator.unavailable",
    )
    expect(unavailable).toBeVisible()
    expect(unavailable.closest("[role=status]")).toHaveAttribute(
      "aria-live",
      "polite",
    )
    expect(
      screen.queryByText(
        "keyManagement:native.editor.feedback.permissionDenied",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("safe sentinel permission detail"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("safe_sentinel_permission_code"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.creator\.label/,
      }),
    ).toBeDisabled()
    expect(save).toBeEnabled()
    expect(
      screen.queryByRole("button", { name: /common:actions\.retry/ }),
    ).not.toBeInTheDocument()
    submit.mockClear()
    fireEvent.click(save)
    expect(submit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ [field.Creator]: null }),
    )
    await waitFor(() => expect(save).toBeEnabled())

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          values: { ...editor().values, [field.Creator]: null },
          optionsByField: { [field.Creator]: [] },
          optionFailuresByField: {
            [field.Creator]: { code: "unavailable" },
          },
        }}
        onClose={() => undefined}
        onSubmit={submit}
        onLoadOptions={retry}
        onValuesChange={() => undefined}
      />,
    )
    expect(
      screen.getByText("keyManagement:native.editor.feedback.unavailable"),
    ).toHaveAttribute("role", "alert")
    const loadCallCountBeforeRetry = retry.mock.calls.length
    fireEvent.click(
      screen.getByRole("button", { name: /common:actions\.retry/ }),
    )
    expect(retry).toHaveBeenCalledTimes(loadCallCountBeforeRetry + 1)
    expect(retry).toHaveBeenLastCalledWith(1, field.Creator, expect.any(Object))

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          values: { ...editor().values, [field.Creator]: null },
          optionsByField: { [field.Creator]: [] },
        }}
        onClose={() => undefined}
        onSubmit={submit}
        onLoadOptions={retry}
        onValuesChange={() => undefined}
      />,
    )
    expect(
      screen.getByText("keyManagement:openRouter.editor.options.creator.empty"),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    ).toBeEnabled()
  })

  it("lets a selected optional creator be cleared before submitting", async () => {
    const submit = vi.fn()
    const user = userEvent.setup()
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          optionsByField: {
            [field.Creator]: [
              { value: "member-example", displayLabel: "Example member" },
            ],
          },
        }}
        onClose={() => undefined}
        onSubmit={submit}
        onValuesChange={() => undefined}
        onLoadOptions={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.creator\.label/,
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:openRouter.editor.options.creator.none",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    expect(submit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ [field.Creator]: null }),
    )
  })

  it("keeps a raw creator identifier out of the rendered select state", async () => {
    const rawCreatorId = "raw-member-id-example"
    const user = userEvent.setup()
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          initialValues: {
            ...editor().initialValues,
            [field.Creator]: rawCreatorId,
          },
          values: {
            ...editor().values,
            [field.Creator]: rawCreatorId,
          },
          optionsByField: {
            [field.Creator]: [
              {
                value: "creator-option-1",
                displayLabel: "Unknown member",
              },
            ],
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.creator\.label/,
      }),
    )
    expect(
      screen.getByRole("option", {
        name: "keyManagement:openRouter.editor.options.creator.unknown",
      }),
    ).toBeVisible()
    expect(document.body.innerHTML).not.toContain(rawCreatorId)
  })

  it("keeps focus in the stable dialog when opening controls are replaced", async () => {
    const cancel = vi.fn()
    const close = vi.fn()
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 1,
          status: "failure",
          mode: editorModes.Create,
          failure: { code: "unavailable" },
        }}
        onRetryOpening={() => undefined}
        onCancelOpening={cancel}
        onClose={close}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const retry = screen.getByRole("button", {
      name: "keyManagement:native.editor.opening.retry",
    })
    retry.focus()
    rerender(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 1,
          status: "loading",
          mode: editorModes.Create,
          reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
        }}
        onCancelOpening={cancel}
        onClose={close}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    const dialog = screen.getByRole("dialog")
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(cancel).toHaveBeenCalledWith(1)

    const loadingCancel = screen.getByRole("button", {
      name: "common:actions.cancel",
    })
    loadingCancel.focus()
    rerender(
      <AccountKeyResourceEditorDialog
        editor={editor()}
        onClose={close}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(close).toHaveBeenCalledWith(1)
  })

  it("renders private opening detail beneath the localized recovery message", () => {
    render(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={{
          attemptId: 1,
          status: "failure",
          mode: editorModes.Edit,
          failure: {
            code: "permission_denied",
            message: "Workspace policy blocks this key.",
            upstreamCode: "workspace_policy",
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(
      "keyManagement:native.editor.feedback.permissionDenied",
    )
    expect(alert).toHaveTextContent("Workspace policy blocks this key.")
    expect(alert).toHaveTextContent("workspace_policy")
  })

  it("settles a terminal editor close through Modal before removing its shell", async () => {
    const user = userEvent.setup()
    const FocusHarness = () => {
      const [activeEditor, setActiveEditor] =
        useState<AccountKeyResourceEditorDialogState | null>(null)
      return (
        <>
          <button type="button" onClick={() => setActiveEditor(editor())}>
            Open terminal editor
          </button>
          <AccountKeyResourceEditorDialog
            editor={activeEditor}
            onClose={() => setActiveEditor(null)}
            onSubmit={() =>
              setActiveEditor((current) =>
                current ? { ...current, terminalClose: true } : current,
              )
            }
            onValuesChange={() => undefined}
          />
        </>
      )
    }
    render(<FocusHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const trigger = screen.getByRole("button", {
      name: "Open terminal editor",
    })
    await user.click(trigger)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it("settles a terminal close while its original submit promise is still pending", async () => {
    let resolveSubmit!: () => void
    const pendingSubmit = new Promise<void>((resolve) => {
      resolveSubmit = resolve
    })
    const user = userEvent.setup()
    const FocusHarness = () => {
      const [activeEditor, setActiveEditor] =
        useState<AccountKeyResourceEditorDialogState | null>(null)
      return (
        <>
          <button type="button" onClick={() => setActiveEditor(editor())}>
            Open deferred terminal editor
          </button>
          <AccountKeyResourceEditorDialog
            editor={activeEditor}
            onClose={() => setActiveEditor(null)}
            onSubmit={() => {
              setActiveEditor((current) =>
                current ? { ...current, terminalClose: true } : current,
              )
              return pendingSubmit
            }}
            onValuesChange={() => undefined}
          />
        </>
      )
    }
    render(<FocusHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const trigger = screen.getByRole("button", {
      name: "Open deferred terminal editor",
    })
    await user.click(trigger)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(trigger).toHaveFocus()
    resolveSubmit()
  })

  it("keeps one focus workflow through an editor create into final secret close", async () => {
    let resolveCreate!: () => void
    const create = new Promise<void>((resolve) => {
      resolveCreate = resolve
    })
    const user = userEvent.setup()
    const FocusHarness = () => {
      const [editorPhase, setEditorPhase] = useState<
        "idle" | "editor" | "terminal"
      >("idle")
      const [hasSecret, setHasSecret] = useState(false)
      const focusWorkflowId = "editor-secret-workflow"
      return (
        <>
          <button type="button" onClick={() => setEditorPhase("editor")}>
            Launch native key editor
          </button>
          <AccountKeyResourceEditorDialog
            editor={
              editorPhase === "idle"
                ? null
                : {
                    ...editor(),
                    ...(editorPhase === "terminal"
                      ? { terminalClose: true }
                      : {}),
                  }
            }
            onClose={() => setEditorPhase("idle")}
            onSubmit={async () => {
              await create
              setEditorPhase("terminal")
              setHasSecret(true)
            }}
            onValuesChange={() => undefined}
            focusWorkflowId={focusWorkflowId}
          />
          <OneTimeSecretDialog
            isOpen={hasSecret}
            result={
              hasSecret
                ? {
                    displayName: "Example key",
                    secret: "one-time-secret-example",
                  }
                : null
            }
            onClose={() => {
              setHasSecret(false)
              setEditorPhase("idle")
            }}
            autoCopy={false}
            focusWorkflowId={focusWorkflowId}
          />
        </>
      )
    }
    render(<FocusHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const launcher = screen.getByRole("button", {
      name: "Launch native key editor",
    })
    await user.click(launcher)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    await act(async () => resolveCreate())
    await screen.findByDisplayValue("one-time-secret-example")
    await user.click(
      screen.getByTestId("key-management-one-time-key-close-button"),
    )
    await user.click(
      screen.getByTestId("key-management-one-time-key-confirm-close-button"),
    )
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(launcher).toHaveFocus()
  })

  it("displays canonical UTC edit expiry values in the local time zone", () => {
    const expiresAt = "2030-01-01T00:00:00Z"
    const expected = new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(expiresAt))

    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(editorModes.Edit),
          initialValues: {
            ...editor(editorModes.Edit).initialValues,
            [field.ExpiresAt]: expiresAt,
          },
          values: {
            ...editor(editorModes.Edit).values,
            [field.ExpiresAt]: expiresAt,
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByRole("status", {
        name: "keyManagement:openRouter.editor.fields.expiresAt.label",
      }),
    ).toHaveTextContent(expected)
  })

  it("summarizes the live spending, BYOK, and expiry rules and discloses non-default BYOK settings", () => {
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          initialValues: {
            ...editor().initialValues,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: 0,
            [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Daily,
            [field.IncludeByokInLimit]: true,
          },
          values: {
            ...editor().values,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: 0,
            [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Daily,
            [field.IncludeByokInLimit]: true,
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByText("keyManagement:openRouter.editor.summaryRules.limit", {
        exact: false,
      }),
    ).toBeVisible()
    expect(
      screen.getByLabelText(
        "keyManagement:openRouter.editor.fields.limit.label",
      ),
    ).toHaveValue(0)
    expect(
      screen.getByText(
        "keyManagement:openRouter.editor.summaryRules.byok.included",
        {
          exact: false,
        },
      ),
    ).toBeVisible()
    expect(
      screen.getByText(
        "keyManagement:openRouter.editor.summaryRules.expiresAt",
        {
          exact: false,
        },
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:openRouter.editor.sections.advanced",
      }),
    ).toHaveAttribute("aria-expanded", "true")
  })

  it("only summarizes reset cadence for limited spending and keeps BYOK disclosure user-controlled", async () => {
    const user = userEvent.setup()
    const initialEditor = {
      ...editor(),
      initialValues: {
        ...editor().initialValues,
        [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Daily,
        [field.IncludeByokInLimit]: true,
      },
      values: {
        ...editor().values,
        [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Daily,
        [field.IncludeByokInLimit]: true,
      },
    }
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={initialEditor}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const summary = screen.getByRole("status")
    expect(summary).not.toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.reset.daily",
    )
    const advanced = screen.getByRole("button", {
      name: "keyManagement:openRouter.editor.sections.advanced",
    })
    await user.click(advanced)
    expect(advanced).toHaveAttribute("aria-expanded", "false")

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{ ...initialEditor, feedback: { code: "unavailable" } }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    expect(advanced).toHaveAttribute("aria-expanded", "false")

    await user.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.limitMode\.label/,
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:openRouter.editor.options.limitMode.limited",
      }),
    )
    expect(summary).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.reset.daily",
    )
  })

  it("maps authentication and uncertain feedback with weekly and monthly reset summaries", () => {
    const weeklyEditor: AccountKeyResourceEditorDialogState = {
      ...editor(),
      feedback: { code: "authentication_failed" },
      values: {
        ...editor().values,
        [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
        [field.Limit]: 10,
        [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Weekly,
      },
    }
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={weeklyEditor}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "keyManagement:native.editor.feedback.authenticationFailed",
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.reset.weekly",
    )

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...weeklyEditor,
          feedback: { code: "mutation_state_uncertain" },
          values: {
            ...weeklyEditor.values,
            [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.Monthly,
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "keyManagement:native.editor.feedback.uncertain",
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.reset.monthly",
    )
  })

  it("distinguishes unset limited spending limits from zero USD", () => {
    const { rerender } = render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          initialValues: {
            ...editor().initialValues,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: null,
          },
          values: {
            ...editor().values,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: null,
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.limitUnset",
    )
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.limit ·",
    )

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          initialValues: {
            ...editor().initialValues,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: "",
          },
          values: {
            ...editor().values,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: "",
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.limitUnset",
    )

    rerender(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          initialValues: {
            ...editor().initialValues,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: 0,
          },
          values: {
            ...editor().values,
            [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Limited,
            [field.Limit]: 0,
          },
        }}
        onClose={() => undefined}
        onSubmit={() => undefined}
        onValuesChange={() => undefined}
      />,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.limit ·",
    )
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "keyManagement:openRouter.editor.summaryRules.limitUnset",
    )
  })

  it("prevents double submission and confirms unsaved close", async () => {
    const submit = vi.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    )
    const close = vi.fn()
    render(
      <AccountKeyResourceEditorDialog
        editor={editor()}
        onClose={close}
        onSubmit={submit}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    expect(submit).toHaveBeenCalledOnce()
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "keyManagement:native.editor.actions.save",
        }),
      ).not.toBeDisabled(),
    )
    fireEvent.change(
      screen.getByRole("textbox", {
        name: /keyManagement:openRouter\.editor\.fields\.name\.label/,
      }),
      { target: { value: "Changed key" } },
    )
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    expect(
      screen.getByText("keyManagement:native.editor.unsaved.title"),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.unsaved.keepEditing",
      }),
    )
    expect(
      screen.queryByText("keyManagement:native.editor.unsaved.title"),
    ).not.toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.unsaved.discard",
      }),
    )
    expect(close).toHaveBeenCalledOnce()
  })

  it("binds commands and sanitized private failure detail to the editor session", async () => {
    const submit = vi.fn()
    const close = vi.fn()
    render(
      <AccountKeyResourceEditorDialog
        editor={{
          ...editor(),
          feedback: {
            code: "upstream_rejected",
            message: "The selected workspace cannot create this key.",
            upstreamCode: "workspace_policy",
          },
        }}
        onClose={close}
        onSubmit={submit}
        onValuesChange={() => undefined}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const feedback = screen.getByRole("alert")
    expect(feedback).toHaveTextContent(
      "keyManagement:native.editor.feedback.error",
    )
    expect(feedback).toHaveTextContent(
      "The selected workspace cannot create this key.",
    )
    expect(feedback).toHaveTextContent("workspace_policy")

    fireEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    expect(submit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ [field.Workspace]: "workspace-example" }),
    )
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "keyManagement:native.editor.actions.save",
        }),
      ).not.toBeDisabled(),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    expect(close).toHaveBeenCalledWith(1)
  })

  it("moves focus into its mounted modal and returns it to the trigger after Escape closes it", async () => {
    const user = userEvent.setup()
    const FocusHarness = () => {
      const [isOpen, setIsOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setIsOpen(true)}>
            Open editor
          </button>
          {isOpen ? (
            <AccountKeyResourceEditorDialog
              editor={editor()}
              onClose={() => setIsOpen(false)}
              onSubmit={() => undefined}
              onValuesChange={() => undefined}
            />
          ) : null}
        </>
      )
    }
    render(<FocusHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const trigger = screen.getByRole("button", { name: "Open editor" })
    await user.click(trigger)
    const dialog = await screen.findByRole("dialog")
    expect(dialog.contains(document.activeElement)).toBe(true)

    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it("preserves the original launcher focus through opening and a keyed editor rehydration", async () => {
    const user = userEvent.setup()
    const FocusHarness = () => {
      const [phase, setPhase] = useState<"idle" | "opening" | "editor">("idle")
      const [editorId, setEditorId] = useState(1)
      return (
        <>
          <button type="button" onClick={() => setPhase("opening")}>
            Open editor
          </button>
          <button type="button" onClick={() => setPhase("editor")}>
            Resolve editor
          </button>
          <button type="button" onClick={() => setEditorId(2)}>
            Rehydrate editor
          </button>
          <AccountKeyResourceEditorDialog
            editor={phase === "editor" ? { ...editor(), editorId } : null}
            opening={
              phase === "opening"
                ? {
                    attemptId: 1,
                    status: "loading",
                    mode: editorModes.Create,
                    reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
                  }
                : { attemptId: 1, status: "idle" }
            }
            onCancelOpening={() => setPhase("idle")}
            onClose={() => setPhase("idle")}
            onSubmit={() => undefined}
            onValuesChange={() => undefined}
          />
        </>
      )
    }
    render(
      <StrictMode>
        <FocusHarness />
      </StrictMode>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const trigger = screen.getByRole("button", { name: "Open editor" })
    await user.click(trigger)
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByRole("button", { name: "Resolve editor" }))
    fireEvent.click(screen.getByRole("button", { name: "Rehydrate editor" }))
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(trigger).toHaveFocus()
  })
})

it("fills the group name when labels arrive and stops following after a manual name edit", async () => {
  const user = userEvent.setup()
  const definition = createFoxCodeKeyEditor(async () => [])
  const values = { ...definition.initialValues, channelKey: "primary" }
  const state = {
    editorId: 99,
    siteType: SITE_TYPES.FOXCODE,
    mode: editorModes.Create,
    fields: definition.fields,
    initialValues: values,
    values,
  }
  const props = {
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    onValuesChange: vi.fn(),
    onLoadOptions: vi.fn(),
  }
  const { rerender } = render(
    <AccountKeyResourceEditorDialog editor={state} {...props} />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const name = screen.getByRole("textbox", {
    name: /keyManagement:dialog.tokenName/,
  })
  expect(name).toHaveValue("default key (auto)")
  const optionsByField = {
    channelKey: [
      { value: "primary", displayLabel: "Priority" },
      { value: "backup", displayLabel: "Backup" },
    ],
  }
  rerender(
    <AccountKeyResourceEditorDialog
      editor={{ ...state, optionsByField }}
      {...props}
    />,
  )
  await waitFor(() => expect(name).toHaveValue("Priority group (auto)"))
  await user.clear(name)
  await user.type(name, "Priority group (auto)")
  await user.click(
    screen.getByRole("combobox", {
      name: /keyManagement:native.editor.channel/,
    }),
  )
  await user.click(await screen.findByRole("option", { name: "Backup" }))
  expect(name).toHaveValue("Priority group (auto)")
})

it("confirms key rotation explicitly without unrelated editable fields", async () => {
  const user = userEvent.setup()
  const onSubmit = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 901,
        siteType: SITE_TYPES.RELAYFOR,
        mode: editorModes.Edit,
        action: "rotate",
        fields: [],
        initialValues: {},
        values: {},
      }}
      onSubmit={onSubmit}
      onClose={vi.fn()}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "keyManagement:native.lifecycle.rotateDescription",
  )
  expect(
    screen.getByRole("button", { name: "keyManagement:native.actions.rotate" }),
  ).toHaveAttribute("data-variant", "destructive")
  expect(screen.queryByRole("textbox")).toBeNull()
  expect(
    screen.queryByText("keyManagement:serviceCredential.rotate"),
  ).toBeNull()
  await user.click(
    screen.getByRole("button", { name: "keyManagement:native.actions.rotate" }),
  )
  expect(onSubmit).toHaveBeenCalledWith(901, {})
})

it("keeps failed rotation feedback visible with the destructive confirmation", async () => {
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 902,
        siteType: SITE_TYPES.RELAYFOR,
        mode: editorModes.Edit,
        action: "rotate",
        fields: [],
        initialValues: {},
        values: {},
        feedback: { code: "mutation_state_uncertain" },
      }}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "keyManagement:native.editor.feedback.uncertain",
  )
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "keyManagement:native.lifecycle.rotateDescription",
  )
})

it("cancels rotation without submitting or showing an unsaved-edits prompt", async () => {
  const user = userEvent.setup()
  const onSubmit = vi.fn()
  const onClose = vi.fn()
  render(
    <AccountKeyResourceEditorDialog
      editor={{
        editorId: 902,
        siteType: SITE_TYPES.RELAYFOR,
        mode: editorModes.Edit,
        action: "rotate",
        fields: [],
        initialValues: {},
        values: {},
      }}
      onSubmit={onSubmit}
      onClose={onClose}
      onValuesChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    screen.getByRole("button", { name: "common:actions.cancel" }),
  )
  await waitFor(() => expect(onClose).toHaveBeenCalledWith(902))
  expect(onSubmit).not.toHaveBeenCalled()
  expect(
    screen.queryByText("keyManagement:native.editor.unsaved.title"),
  ).toBeNull()
})

it.each(["loading", "failure"] as const)(
  "keeps rotation-specific confirmation during %s preparation",
  async (status) => {
    const user = userEvent.setup()
    const cancel = vi.fn()
    const retry = vi.fn()
    render(
      <AccountKeyResourceEditorDialog
        editor={null}
        opening={
          status === "loading"
            ? {
                attemptId: 11,
                mode: editorModes.Edit,
                action: "rotate",
                status: "loading",
                reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
              }
            : {
                attemptId: 11,
                mode: editorModes.Edit,
                action: "rotate",
                status: "failure",
                failure: { code: "permission_denied" },
              }
        }
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        onValuesChange={vi.fn()}
        onCancelOpening={cancel}
        onRetryOpening={retry}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      await screen.findByRole("dialog", {
        name: "keyManagement:native.actions.rotate",
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading),
    ).toBeNull()
    expect(
      screen.queryByText("keyManagement:native.editor.title.edit"),
    ).toBeNull()
    expect(
      screen.getByText("keyManagement:native.lifecycle.rotateDescription"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("keyManagement:native.editor.opening.loading"),
    ).toBeNull()
    expect(
      screen.queryByText("keyManagement:native.editor.opening.failed"),
    ).toBeNull()
    if (status === "loading") {
      expect(
        screen.getByRole("button", {
          name: "keyManagement:native.actions.rotate",
        }),
      ).toBeDisabled()
    } else {
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:native.editor.opening.retry",
        }),
      )
      expect(retry).toHaveBeenCalledWith(11)
    }
    await user.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(11))
  },
)
