import { afterEach, expect, it, vi } from "vitest"

import { runRouterParkCheckIn } from "~~/scripts/suites/routerpark/checkin.mjs"

type CheckInRunnerOptions = Parameters<typeof runRouterParkCheckIn>[0]

const { openExtensionPage } = vi.hoisted(() => ({
  openExtensionPage: vi
    .fn()
    .mockRejectedValue(new Error("unexpected UI access")),
}))
vi.mock("~~/scripts/cdp/ui-driver.mjs", () => ({
  openExtensionPage,
  dismissModals: vi.fn(),
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  [
    403,
    { success: true, data: { hasCheckedInToday: false, totalCheckIns: 2 } },
  ],
  [200, { success: true, data: { totalCheckIns: 2 } }],
  [
    200,
    { success: true, data: { hasCheckedInToday: false, totalCheckIns: -1 } },
  ],
  [
    200,
    { success: false, data: { hasCheckedInToday: false, totalCheckIns: 2 } },
  ],
] as const)(
  "rejects invalid console status before any check-in UI work (%s %j)",
  async (status, body) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body, { status })),
    )
    await expect(
      runRouterParkCheckIn({
        config: { execute: true },
        context: {},
        extensionId: "fixture-extension",
        serviceWorker: {},
        accountId: "owned-account",
        site: { evaluate: (read: () => Promise<unknown>) => read() },
        capture: undefined,
      } as unknown as CheckInRunnerOptions),
    ).rejects.toThrow("Invalid Router Park check-in status")
    expect(openExtensionPage).not.toHaveBeenCalled()
  },
)

it("uses the owned row after a fresh status read and confirms its USD award", async () => {
  const ownedRow = "account-management-account-list-item-owned-account"
  const clicks: string[] = []
  const node = (path: string): object => ({
    getByTestId: (id: string) => node(`${path}/${id}`),
    getByRole: () => node(path),
    filter: () => node(path),
    first: () => node(path),
    waitFor: async () => {},
    scrollIntoViewIfNeeded: async () => {},
    hover: async () => {},
    click: async () => {
      clicks.push(path)
    },
  })
  openExtensionPage.mockResolvedValue({
    getByTestId: (id: string) => node(id),
    reload: async () => {},
    close: async () => {},
    keyboard: { press: async () => {} },
  })
  const site = {
    evaluate: vi
      .fn()
      .mockResolvedValueOnce({ totalCheckIns: 2, hasCheckedInToday: false })
      .mockResolvedValueOnce({ totalCheckIns: 2, hasCheckedInToday: false })
      .mockResolvedValueOnce({ totalCheckIns: 3, hasCheckedInToday: true }),
  }
  const serviceWorker = {
    evaluate: vi
      .fn()
      .mockResolvedValueOnce({
        accounts: [
          {
            id: "owned-account",
            checkIn: {
              selection: { methodId: "routerpark:daily-checkin" },
              methodKnowledge: {
                methods: {
                  "routerpark:daily-checkin": {
                    detection: { outcome: "matched" },
                    status: {
                      outcome: "known",
                      availability: "enabled",
                      today: "not_checked",
                    },
                  },
                },
              },
            },
          },
        ],
      })
      .mockResolvedValueOnce({ timestamp: 1 })
      .mockResolvedValueOnce({
        status: "success",
        timestamp: 2,
        awards: [
          {
            id: "reward",
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "5" },
          },
        ],
      }),
  }
  await expect(
    runRouterParkCheckIn({
      config: { execute: true },
      context: {},
      extensionId: "fixture-extension",
      serviceWorker,
      accountId: "owned-account",
      site,
      capture: undefined,
    } as unknown as CheckInRunnerOptions),
  ).resolves.toMatchObject({
    "checkin.grant": "passed",
    "checkin.grant.reward": "passed",
    "checkin.grant.readback": "passed",
  })
  expect(clicks.slice(-2)).toEqual([
    `${ownedRow}/account-management-row-more-actions-button`,
    "account-management-row-quick-checkin-menu-item",
  ])
})
