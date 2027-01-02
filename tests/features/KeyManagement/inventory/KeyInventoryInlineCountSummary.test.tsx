import { screen } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import { KeyInventoryInlineCountSummary } from "~/features/KeyManagement/inventory/KeyInventoryCountSummary"
import type { KeyManagementAggregateCounts } from "~/features/KeyManagement/types"
import en from "~/locales/en/keyManagement.json"
import es419 from "~/locales/es-419/keyManagement.json"
import zhCN from "~/locales/zh-CN/keyManagement.json"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render as appRender } from "~~/tests/test-utils/render"

const render = (ui: Parameters<typeof appRender>[0]) =>
  appRender(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

const loaded: KeyManagementAggregateCounts = {
  total: 3,
  enabled: 2,
  showing: 1,
  knownTotal: 3,
  knownEnabled: 2,
  knownShowing: 1,
}

async function renderCounts({
  counts = loaded,
  searching = false,
  native = false,
}: {
  counts?: KeyManagementAggregateCounts
  searching?: boolean
  native?: boolean
} = {}) {
  const i18n = await createResourceTestI18n(
    { "zh-CN": { keyManagement: zhCN } },
    "zh-CN",
  )
  return render(
    <I18nextProvider i18n={i18n}>
      <KeyInventoryInlineCountSummary
        counts={counts}
        searching={searching}
        native={native}
      />
    </I18nextProvider>,
  )
}

describe("compact account inventory counts", () => {
  it("uses singular wording when a filtered service inventory has one key", async () => {
    const i18n = await createResourceTestI18n(
      { en: { keyManagement: en } },
      "en",
    )
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <KeyInventoryInlineCountSummary
          counts={{
            total: 1,
            enabled: 1,
            showing: 1,
            knownTotal: 1,
            knownEnabled: 1,
            knownShowing: 1,
          }}
          searching
          native={false}
        />
      </I18nextProvider>,
    )
    expect(container).toHaveTextContent("Showing 1 of 1 key · Enabled 1")
  })

  it("keeps Spanish singular wording grammatical with no matching results", async () => {
    const i18n = await createResourceTestI18n(
      { "es-419": { keyManagement: es419 } },
      "es-419",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <KeyInventoryInlineCountSummary
          counts={{
            total: 1,
            enabled: 1,
            showing: 0,
            knownTotal: 1,
            knownEnabled: 1,
            knownShowing: 0,
          }}
          searching
          native={false}
        />
      </I18nextProvider>,
    )
    expect(
      screen.getByText("Mostrando 0 de 1 clave · 1 habilitada", {
        exact: true,
      }),
    ).toBeVisible()
  })

  it.each([3, 1_000_000])(
    "keeps Spanish wording grammatical when one of %s service keys matches",
    async (total) => {
      const i18n = await createResourceTestI18n(
        { "es-419": { keyManagement: es419 } },
        "es-419",
      )
      render(
        <I18nextProvider i18n={i18n}>
          <KeyInventoryInlineCountSummary
            counts={{
              total,
              enabled: null,
              showing: 1,
              knownTotal: total,
              knownEnabled: 0,
              knownShowing: 1,
            }}
            searching
            native={false}
          />
        </I18nextProvider>,
      )
      expect(
        screen.getByText(`Mostrando 1 de ${total} claves`, { exact: true }),
      ).toBeVisible()
    },
  )

  it.each([
    [false, "共 3 个密钥 · 启用 2 个"],
    [true, "显示 1 个 / 共 3 个密钥 · 启用 2 个"],
  ])(
    "retains the full and enabled totals with searching %s",
    async (searching, label) => {
      await renderCounts({ searching })
      expect(screen.getByText(label, { exact: true })).toBeVisible()
    },
  )

  it.each([false, true])(
    "omits an unknown enabled count for a complete total with searching %s",
    async (searching) => {
      const { container } = await renderCounts({
        counts: { ...loaded, enabled: null },
        searching,
      })
      expect(container).not.toHaveTextContent("启用")
      expect(container).toHaveTextContent("共 3 个密钥")
    },
  )

  it.each([false, true])(
    "omits complete totals when nothing is known with native %s",
    async (native) => {
      const { container } = await renderCounts({
        counts: {
          total: null,
          enabled: null,
          showing: null,
          knownTotal: 0,
          knownEnabled: 0,
          knownShowing: 0,
        },
        native,
        searching: native,
      })
      expect(container).toBeEmptyDOMElement()
    },
  )

  it.each([false, true])(
    "calls a partial snapshot read keys with native %s",
    async (native) => {
      const { container } = await renderCounts({
        counts: { ...loaded, total: null, enabled: null, showing: null },
        native,
        searching: native,
      })
      expect(screen.getByText("已读取 3 个密钥", { exact: true })).toBeVisible()
      expect(container).not.toHaveTextContent("共")
      expect(container).not.toHaveTextContent("启用")
    },
  )

  it("omits the search denominator and enabled count for an unknown service inventory", async () => {
    const { container } = await renderCounts({
      counts: { ...loaded, total: null, enabled: null, showing: null },
      searching: true,
    })
    expect(screen.getByText("显示 1 个", { exact: true })).toBeVisible()
    expect(container).not.toHaveTextContent("共")
    expect(container).not.toHaveTextContent("启用")
  })

  it("leaves native default totals to the status chips", async () => {
    const { container } = await renderCounts({ native: true })
    expect(container).toBeEmptyDOMElement()
  })
})
