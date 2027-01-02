import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_SITE_TITLE_RULES, SITE_TYPES } from "~/constants/siteType"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import * as siteLimiter from "~/services/apiTransport/siteRequestLimiter"
import {
  fetchSiteOriginalTitle,
  getAccountSiteType,
} from "~/services/siteDetection/detectSiteType"
import { server } from "~~/tests/msw/server"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

vi.mock("~/utils/browser/tempWindowFetch", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/tempWindowFetch")>()

  return {
    ...actual,
    canUseTempWindowFetch: vi.fn().mockResolvedValue(false),
    tempWindowFetch: vi.fn(),
  }
})

describe("detectSiteType", () => {
  const addDefaultUnsupportedProtectedProbeHandlers = () => {
    server.use(
      http.get(/\/api\/health$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get(/\/api\/user\/info$/, () => {
        return HttpResponse.json({ message: "not found" }, { status: 404 })
      }),
      http.get(/\/api\/v1\/auth\/me$/, () => {
        return HttpResponse.json({ message: "not found" }, { status: 404 })
      }),
      http.get(/\/api\/status$/, () => {
        return HttpResponse.json({ message: "not found" }, { status: 404 })
      }),
    )
  }

  beforeEach(() => {
    server.resetHandlers()
    addDefaultUnsupportedProtectedProbeHandlers()
  })

  describe("fetchSiteOriginalTitle", () => {
    it("should extract title from HTML", async () => {
      const mockHTML =
        "<html><head><title>Test Site Title</title></head></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("Test Site Title")
    })

    it("should handle title tag with different case", async () => {
      const mockHTML =
        "<HTML><HEAD><TITLE>UPPERCASE TITLE</TITLE></HEAD></HTML>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("UPPERCASE TITLE")
    })

    it("should handle mixed case title tag", async () => {
      const mockHTML = "<html><Title>Mixed Case</Title></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("Mixed Case")
    })

    it("should return '' when title tag is missing", async () => {
      const mockHTML = "<html><head></head><body>No title</body></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("")
    })

    it("should extract title with special characters", async () => {
      const mockHTML =
        "<html><title>Site & Title - Special 'Chars' (2024)</title></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("Site & Title - Special 'Chars' (2024)")
    })

    it("should handle empty title tag", async () => {
      const mockHTML = "<html><title></title></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("")
    })

    it("should extract title with whitespace", async () => {
      const mockHTML = "<html><title>  Title with spaces  </title></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("  Title with spaces  ")
    })

    it("should handle Chinese title", async () => {
      const mockHTML = "<html><title>中文标题</title></html>"
      server.use(
        http.get("https://example.com", () => {
          return new HttpResponse(mockHTML, {
            headers: { "Content-Type": "text/html" },
          })
        }),
      )

      const title = await fetchSiteOriginalTitle("https://example.com")

      expect(title).toBe("中文标题")
    })
  })

  describe("getAccountSiteType", () => {
    it.each([
      ["https://anyrouter.top", SITE_TYPES.NEW_API],
      ["https://legacy-anyrouter.example.invalid", SITE_TYPES.ANYROUTER],
    ])("resolves an Any Router title at %s to %s", async (origin, siteType) => {
      server.use(
        http.get(origin + "/", () =>
          HttpResponse.html(
            "<html><head><title>Any Router</title></head></html>",
          ),
        ),
      )

      await expect(getAccountSiteType(origin)).resolves.toBe(siteType)
    })

    describe("Domain-based detection", () => {
      it.each([
        "https://gptgod.chat/profile/profile",
        "https://GPTGOD.CHAT/profile/profile?tab=account#details",
        "https://gptgod.online/profile/profile",
      ])("detects the GPT-GOD console at %s without probes", async (url) => {
        const probe = vi.fn(() =>
          HttpResponse.html("<html><body><div id='root'></div></body></html>"),
        )
        server.use(http.get(`${new URL(url).origin}/*`, probe))

        await expect(getAccountSiteType(url)).resolves.toBe(SITE_TYPES.GPTGOD)
        expect(probe).not.toHaveBeenCalled()
      })

      it.each([
        "api.gptgod.chat",
        "www.gptgod.chat",
        "gptgod.chat.example.com",
        "not-gptgod.chat",
        "api.gptgod.online",
      ])(
        "does not identify the unregistered GPT-GOD hostname %s",
        async (host) => {
          server.use(
            http.get(`https://${host}/*`, () =>
              HttpResponse.html(
                "<html><body><div id='root'></div></body></html>",
              ),
            ),
          )

          await expect(
            getAccountSiteType(`https://${host}/profile/profile`),
          ).resolves.toBe(SITE_TYPES.UNKNOWN)
        },
      )

      it("detects the Qulink account type without probing its unbranded title", async () => {
        let titleFetched = false
        server.use(
          http.get("https://qulink.cyou", () => {
            titleFetched = true
            return new HttpResponse("<html><title>AI Platform</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://qulink.cyou/account"),
        ).resolves.toBe("qulink")
        expect(titleFetched).toBe(false)
      })

      it("detects the canonical ModelFlare deployment without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://modelflare.dev", () => {
            titleFetched = true
            return new HttpResponse(
              "<html><title>Unbranded Console</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
        )

        await expect(
          getAccountSiteType("https://modelflare.dev/dashboard/overview"),
        ).resolves.toBe(SITE_TYPES.MODELFLARE)
        expect(titleFetched).toBe(false)
      })

      it("detects TeamoRouter from both alias consoles without a title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://teamorouter.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://teamorouter.com/dashboard?tab=api-keys"),
        ).resolves.toBe(SITE_TYPES.TEAMO_ROUTER)
        await expect(
          getAccountSiteType("https://teamorouter.cn/dashboard"),
        ).resolves.toBe(SITE_TYPES.TEAMO_ROUTER)
        expect(titleFetched).toBe(false)
      })

      it("detects AIHubMix from the canonical root domain without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://aihubmix.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(getAccountSiteType("https://aihubmix.com/")).resolves.toBe(
          SITE_TYPES.AIHUBMIX,
        )
        expect(titleFetched).toBe(false)
      })

      it("detects AIHubMix from www.aihubmix.com paths", async () => {
        await expect(
          getAccountSiteType("https://www.aihubmix.com/some/path"),
        ).resolves.toBe(SITE_TYPES.AIHUBMIX)
      })

      it("detects AIHubMix hostnames case-insensitively", async () => {
        await expect(
          getAccountSiteType("https://Console.AIHubMix.com/dashboard"),
        ).resolves.toBe(SITE_TYPES.AIHUBMIX)
      })

      it("uses domain detection before a conflicting title signal", async () => {
        let titleFetched = false
        server.use(
          http.get("https://www.aihubmix.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>one-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://www.aihubmix.com"),
        ).resolves.toBe(SITE_TYPES.AIHUBMIX)
        expect(titleFetched).toBe(false)
      })

      it("detects SharedChat from the exact target hostname without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://new.sharedchat.cc", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://new.sharedchat.cc/list/#/vibe-code"),
        ).resolves.toBe(SITE_TYPES.SHAREDCHAT)
        expect(titleFetched).toBe(false)
      })

      it("detects OpenRouter from the canonical hostname without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://openrouter.ai", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://openrouter.ai/settings/management-keys"),
        ).resolves.toBe(SITE_TYPES.OPENROUTER)
        expect(titleFetched).toBe(false)
      })

      it("detects RightCode from the console hostname without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://www.right.codes", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://www.right.codes/dashboard"),
        ).resolves.toBe(SITE_TYPES.RIGHT_CODE)
        expect(titleFetched).toBe(false)
      })

      it("detects RightCode on every equivalent delivery domain", async () => {
        await expect(getAccountSiteType("https://right.codes/")).resolves.toBe(
          SITE_TYPES.RIGHT_CODE,
        )
        await expect(
          getAccountSiteType("https://rightapi.ai/api-keys"),
        ).resolves.toBe(SITE_TYPES.RIGHT_CODE)
      })

      it("does not generalize RightCode detection to sibling hostnames", async () => {
        server.use(
          http.get("https://api.right.codes", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://api.right.codes/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
          http.get("https://api.right.codes/api/v1/auth/me", () => {
            return HttpResponse.json({ message: "not found" }, { status: 404 })
          }),
        )

        await expect(
          getAccountSiteType("https://api.right.codes"),
        ).resolves.toBe(SITE_TYPES.UNKNOWN)
      })

      it("detects RelayFor from the console hostname without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://relayfor.xyz", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://relayfor.xyz/console/"),
        ).resolves.toBe(SITE_TYPES.RELAYFOR)
        expect(titleFetched).toBe(false)
      })

      it("detects RelayFor from HTML title on self-hosted or other domains", async () => {
        server.use(
          http.get("https://custom-relayfor.example.com", () => {
            return new HttpResponse(
              "<html><title>RelayFor 公益站</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
        )

        await expect(
          getAccountSiteType("https://custom-relayfor.example.com"),
        ).resolves.toBe(SITE_TYPES.RELAYFOR)
      })

      it("detects Grsai from the console hostname without title fetch", async () => {
        let titleFetched = false
        server.use(
          http.get("https://grsai.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>new-api</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://grsai.com/dashboard/api-keys"),
        ).resolves.toBe(SITE_TYPES.GRSAI)
        expect(titleFetched).toBe(false)
      })

      it("detects EMRank from its hostname without any probe request", async () => {
        let requested = false
        server.use(
          http.get("https://emrank.tech/**", () => {
            requested = true
            return HttpResponse.json({ unexpected: true }, { status: 500 })
          }),
        )

        await expect(
          getAccountSiteType("https://emrank.tech/account"),
        ).resolves.toBe(SITE_TYPES.EMRANK)
        expect(requested).toBe(false)
      })

      it("detects Grsai on its second console domain", async () => {
        await expect(
          getAccountSiteType("https://grsai.ai/dashboard"),
        ).resolves.toBe(SITE_TYPES.GRSAI)
      })

      it("does not generalize Grsai detection to sibling hostnames", async () => {
        server.use(
          http.get("https://api.grsai.com", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://api.grsai.com/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
          http.get("https://api.grsai.com/api/v1/auth/me", () => {
            return HttpResponse.json({ message: "not found" }, { status: 404 })
          }),
        )

        await expect(getAccountSiteType("https://api.grsai.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })

      it("does not generalize SharedChat detection to sibling hostnames", async () => {
        server.use(
          http.get("https://api.sharedchat.cc", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://api.sharedchat.cc/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
          http.get("https://api.sharedchat.cc/api/v1/auth/me", () => {
            return HttpResponse.json({ message: "not found" }, { status: 404 })
          }),
        )

        await expect(
          getAccountSiteType("https://api.sharedchat.cc"),
        ).resolves.toBe(SITE_TYPES.UNKNOWN)
      })
      it("detects AI-ROUTER from the browser origin without probe or title fetch", async () => {
        let probed = false
        server.use(
          http.get("https://ai-router.dev", () => {
            probed = true
            return new HttpResponse(
              "<html><title>AI-ROUTER - AI API Gateway</title></html>",
              { headers: { "Content-Type": "text/html" } },
            )
          }),
          http.get("https://ai-router.dev/api/user/self", () => {
            probed = true
            return new HttpResponse("not found", { status: 404 })
          }),
          http.get("https://api.ai-router.dev/api/v1/auth/me", () => {
            probed = true
            return HttpResponse.json(
              {
                code: "UNAUTHORIZED",
                message: "Authorization header is required",
              },
              { status: 401 },
            )
          }),
        )

        await expect(
          getAccountSiteType("https://ai-router.dev/dashboard"),
        ).resolves.toBe(SITE_TYPES.SUB2API)
        expect(probed).toBe(false)
      })

      it("detects AI-ROUTER hostnames case-insensitively, including www", async () => {
        await expect(
          getAccountSiteType("https://www.ai-router.dev/keys"),
        ).resolves.toBe(SITE_TYPES.SUB2API)
        await expect(
          getAccountSiteType("https://AI-ROUTER.DEV/"),
        ).resolves.toBe(SITE_TYPES.SUB2API)
      })

      it("does not generalize AI-ROUTER detection to unregistered sibling hostnames", async () => {
        server.use(
          http.get("https://vip.ai-router.dev", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              { headers: { "Content-Type": "text/html" } },
            )
          }),
          http.get("https://vip.ai-router.dev/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
          http.get("https://vip.ai-router.dev/api/v1/auth/me", () => {
            return HttpResponse.json({ message: "not found" }, { status: 404 })
          }),
        )

        await expect(
          getAccountSiteType("https://vip.ai-router.dev"),
        ).resolves.toBe(SITE_TYPES.UNKNOWN)
      })
    })

    describe("Title-based detection", () => {
      it("should detect site type from title when match found", async () => {
        // Find a real rule from ACCOUNT_SITE_TITLE_RULES
        const firstRule = atIndex(ACCOUNT_SITE_TITLE_RULES, 0)
        const matchingTitle = firstRule.name // This should match the regex

        const mockHTML = `<html><title>${matchingTitle}</title></html>`
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(firstRule.name)
      })

      it("should detect one-api from title", async () => {
        const mockHTML = "<html><title>One API</title></html>"
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.ONE_API,
        )
      })

      it("detects ModelFlare from a branded title on a custom origin", async () => {
        server.use(
          http.get("https://portal.example.invalid", () => {
            return new HttpResponse("<html><title>Model Flare</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://portal.example.invalid"),
        ).resolves.toBe(SITE_TYPES.MODELFLARE)
      })

      it("should not classify managed-only titles as account site types", async () => {
        const managedOnlyTitles = [
          ["Octopus", SITE_TYPES.OCTOPUS],
          ["AxonHub", SITE_TYPES.AXON_HUB],
          ["Claude Code Hub", SITE_TYPES.CLAUDE_CODE_HUB],
        ] as const

        for (const [title] of managedOnlyTitles) {
          server.resetHandlers()
          addDefaultUnsupportedProtectedProbeHandlers()
          server.use(
            http.get("https://example.com", () => {
              return new HttpResponse(`<html><title>${title}</title></html>`, {
                headers: { "Content-Type": "text/html" },
              })
            }),
            http.get("https://example.com/api/user/self", () => {
              return HttpResponse.json(
                {
                  success: false,
                  message: "error: completely unmatched identifier",
                },
                { status: 400 },
              )
            }),
            http.get("https://example.com/api/v1/auth/me", () => {
              return HttpResponse.json(
                { message: "not found" },
                { status: 404 },
              )
            }),
          )

          await expect(getAccountSiteType("https://example.com")).resolves.toBe(
            SITE_TYPES.UNKNOWN,
          )
        }
      })

      it("keeps AIHubMix title matching as a secondary fallback for non-canonical URLs", async () => {
        server.use(
          http.get("https://mirror.example.com", () => {
            return new HttpResponse("<html><title>AIHubMix</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(
          getAccountSiteType("https://mirror.example.com"),
        ).resolves.toBe(SITE_TYPES.AIHUBMIX)
      })
    })

    describe("Public site status name detection", () => {
      const serveShellTitle = (origin: string, title: string) =>
        http.get(origin, () => {
          return new HttpResponse(`<html><title>${title}</title></html>`, {
            headers: { "Content-Type": "text/html" },
          })
        })

      const serveStatusData = (data: Record<string, unknown>) =>
        http.get("https://example.com/api/status", () => {
          return HttpResponse.json({ success: true, message: "", data })
        })

      it("detects the branded site type from the public status name behind a stock shell title", async () => {
        server.use(
          // The title probe joins the base URL with "/", so a pasted path keeps
          // that path instead of collapsing to the origin.
          http.get("https://example.com/console/", () => {
            return new HttpResponse("<html><title>New API</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
          serveStatusData({ system_name: "Veloera", checkin_enabled: true }),
        )

        await expect(
          getAccountSiteType("https://example.com/console"),
        ).resolves.toBe(SITE_TYPES.VELOERA)
      })

      it("prefers the public status name over a conflicting HTML title", async () => {
        server.use(
          serveShellTitle("https://example.com", "One API"),
          serveStatusData({ system_name: "Veloera" }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.VELOERA,
        )
      })

      it("keeps title detection when the public status endpoint is unavailable", async () => {
        server.use(
          serveShellTitle("https://example.com", "One API"),
          http.get("https://example.com/api/status", () => {
            return HttpResponse.text("not found", {
              status: 404,
              headers: { "Content-Type": "text/plain" },
            })
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.ONE_API,
        )
      })

      it("ignores a public status response that is not the status envelope", async () => {
        server.use(
          serveShellTitle("https://example.com", "New API"),
          http.get("https://example.com/api/status", () => {
            return new HttpResponse("<html><title>Veloera</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("ignores a blank public status name", async () => {
        server.use(
          serveShellTitle("https://example.com", "New API"),
          serveStatusData({ system_name: "   " }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("does not widen the ruleset to managed-only site names", async () => {
        server.use(
          serveShellTitle("https://example.com", "White Label Dashboard"),
          serveStatusData({ system_name: "Octopus" }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })
    })

    describe("New API consoles without a version header", () => {
      const consoleSettings = {
        HeaderNavModules: '{"home":true,"console":true}',
        SidebarModulesAdmin: '{"console":{"enabled":true}}',
        quota_display_type: "USD",
        checkin_enabled: true,
      }

      it("recognizes SheApi without a version header or a user-id hint", async () => {
        const origin = "https://yt.sheapi.top"
        const headers = { "X-Oneapi-Request-Id": "request-id" }
        server.use(
          http.get(origin, () => HttpResponse.html("<title>SheApi</title>")),
          http.get(origin + "/api/status", () =>
            HttpResponse.json(
              {
                success: true,
                data: {
                  system_name: "SheApi",
                  version: "",
                  ...consoleSettings,
                  checkin_captcha_enabled: true,
                },
              },
              { headers },
            ),
          ),
          http.get(origin + "/api/user/self", () =>
            HttpResponse.json(
              {
                success: false,
                code: "AUTH_UNAUTHORIZED",
                message: "Unauthorized, invalid access token",
              },
              { status: 401, headers },
            ),
          ),
        )
        await expect(getAccountSiteType(origin)).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      const portal = "https://example.com"
      const servePortal = (title = "Portal", userError?: string) => [
        http.get(portal, () => HttpResponse.html(`<title>${title}</title>`)),
        http.get(portal + "/api/user/self", () =>
          userError
            ? HttpResponse.json(
                { success: false, message: userError },
                { status: 401 },
              )
            : HttpResponse.json({ success: true, data: { id: 7 } }),
        ),
      ]
      const serveConsoleStatus = (overrides: Record<string, unknown> = {}) =>
        http.get(portal + "/api/status", () =>
          HttpResponse.json({
            success: true,
            data: { ...consoleSettings, ...overrides },
          }),
        )

      it.each([
        ["disabled check-in", { checkin_enabled: false }, SITE_TYPES.NEW_API],
        ["invalid navigation", { HeaderNavModules: {} }, SITE_TYPES.UNKNOWN],
        [
          "missing sidebar",
          { SidebarModulesAdmin: undefined },
          SITE_TYPES.UNKNOWN,
        ],
        [
          "missing quota display",
          { quota_display_type: undefined },
          SITE_TYPES.UNKNOWN,
        ],
        ["invalid switch", { checkin_enabled: "true" }, SITE_TYPES.UNKNOWN],
        ["explicit One API", { system_name: "One API" }, SITE_TYPES.ONE_API],
        ["known fork", { rix_version_message: "6.5.17" }, SITE_TYPES.RIX_API],
      ] as const)(
        "handles %s on another console",
        async (_, overrides, expected) => {
          server.use(...servePortal(), serveConsoleStatus(overrides))
          await expect(getAccountSiteType(portal)).resolves.toBe(expected)
        },
      )

      it("prefers an explicit HTML title over console settings", async () => {
        server.use(...servePortal("One API"), serveConsoleStatus())
        await expect(getAccountSiteType(portal)).resolves.toBe(
          SITE_TYPES.ONE_API,
        )
      })

      it("prefers a specific user header hint over console settings", async () => {
        server.use(
          ...servePortal("Portal", "Missing X-ModelFlare-User"),
          serveConsoleStatus(),
        )
        await expect(getAccountSiteType(portal)).resolves.toBe(
          SITE_TYPES.MODELFLARE,
        )
      })

      it.each([
        [200, false],
        [503, true],
      ] as const)(
        "ignores settings on HTTP %i with success %s",
        async (status, success) => {
          server.use(
            ...servePortal(),
            http.get(portal + "/api/status", () =>
              HttpResponse.json({ success, data: consoleSettings }, { status }),
            ),
          )
          await expect(getAccountSiteType(portal)).resolves.toBe(
            SITE_TYPES.UNKNOWN,
          )
        },
      )

      it("ignores console settings from a redirected origin", async () => {
        server.use(
          ...servePortal(),
          http.get(portal + "/api/status", () =>
            HttpResponse.redirect("https://other.example.com/status"),
          ),
          http.get("https://other.example.com/status", () =>
            HttpResponse.json({ success: true, data: consoleSettings }),
          ),
        )
        await expect(getAccountSiteType(portal)).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })
    })

    describe("Fallback to API detection", () => {
      it.each([
        [200, "auth.not_logged_in", SITE_TYPES.NEW_API],
        [401, "auth.not_logged_in", SITE_TYPES.NEW_API],
        [401, "Missing X-ModelFlare-User", SITE_TYPES.MODELFLARE],
      ] as const)(
        "retains a signed status failure (%i) behind the identity hint %s",
        async (status, message, expected) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.html("<title>Portal</title>"),
            ),
            http.get("https://example.com/api/status", () =>
              HttpResponse.json(
                { success: false, message: "auth.not_logged_in" },
                { status, headers: { "X-New-Api-Version": "v1" } },
              ),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.json({ success: false, message }, { status: 401 }),
            ),
          )
          await expect(getAccountSiteType("https://example.com")).resolves.toBe(
            expected,
          )
        },
      )

      it.each(["/api/user/info", "/api/v1/auth/me"])(
        "skips later probes when the draft changes during %s",
        async (path) => {
          let current = true
          const late: string[] = []
          server.use(
            ...["/api/user/info", "/api/v1/auth/me", "/", "/api/user/self"].map(
              (endpoint) =>
                http.get(`https://example.com${endpoint}`, () => {
                  if (!current) late.push(endpoint)
                  if (endpoint === path) current = false
                  return HttpResponse.json({}, { status: 404 })
                }),
            ),
          )
          await expect(
            getAccountSiteType("https://example.com", undefined, () => current),
          ).resolves.toBe(SITE_TYPES.UNKNOWN)
          expect(current).toBe(false)
          expect(late).toEqual([])
        },
      )

      it("does not treat a versioned status display name as evidence for a different adapter when the title fails", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.json(
              { success: true, data: { system_name: "One API" } },
              { headers: { "X-New-Api-Version": "v1" } },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { success: false, message: "Missing X-ModelFlare-User" },
              { status: 401 },
            ),
          ),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.MODELFLARE,
        )
      })

      it.each(["missing", "empty", "branded"])(
        "retains generic evidence while deferring to browser assistance (title: %s)",
        async (title) => {
          const identity = vi.fn(() => HttpResponse.error())
          server.use(
            http.get("https://example.com", () =>
              title === "missing"
                ? HttpResponse.error()
                : HttpResponse.html(
                    title === "empty" ? "" : "<title>Portal</title>",
                  ),
            ),
            http.get("https://example.com/api/status", () =>
              HttpResponse.json(
                { success: true, data: { system_name: "Portal" } },
                { headers: { "X-New-Api-Version": "v1" } },
              ),
            ),
            http.get("https://example.com/api/user/self", identity),
          )
          const deferNewApi = vi.fn()
          await expect(
            getAccountSiteType("https://example.com", undefined, undefined, {
              deferNewApi,
            }),
          ).resolves.toBe(SITE_TYPES.UNKNOWN)
          expect(deferNewApi).toHaveBeenCalledOnce()
          expect(identity).toHaveBeenCalledTimes(title === "missing" ? 0 : 1)
        },
      )

      it.each([
        ["unavailable", undefined, SITE_TYPES.NEW_API],
        ["specific", "Missing X-ModelFlare-User", SITE_TYPES.MODELFLARE],
        ["conflicting", undefined, SITE_TYPES.UNKNOWN],
      ] as const)(
        "uses a prior signature only as fallback when retry evidence is %s",
        async (scenario, message, expected) => {
          server.use(
            http.get("https://example.com", () => HttpResponse.error()),
            http.get("https://example.com/api/status", () =>
              scenario === "conflicting"
                ? HttpResponse.json({
                    success: true,
                    data: {
                      ShellApiLogOptimizerEnabled: true,
                      rix_version_message: "6.5.17",
                    },
                  })
                : HttpResponse.error(),
            ),
            http.get("https://example.com/api/user/self", () =>
              message
                ? HttpResponse.json(
                    { success: false, message },
                    { status: 401 },
                  )
                : HttpResponse.error(),
            ),
          )
          await expect(
            getAccountSiteType("https://example.com", undefined, undefined, {
              priorNewApiSignature: true,
            }),
          ).resolves.toBe(expected)
        },
      )

      it("keeps recovery pending without retaining evidence when neither status nor title responds", async () => {
        const deferNewApi = vi.fn()
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.error(),
          ),
        )
        await expect(
          getAccountSiteType("https://example.com", undefined, undefined, {
            deferNewApi,
          }),
        ).resolves.toBe(SITE_TYPES.UNKNOWN)
        expect(deferNewApi).not.toHaveBeenCalled()
      })

      it("does not select a failed-title adapter from an unsigned name before a signed identity", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.json({
              success: true,
              data: { system_name: "One API" },
            }),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { success: false, message: "auth.not_logged_in" },
              { status: 401, headers: { "X-New-Api-Version": "v1" } },
            ),
          ),
        )
        await expect(
          getAccountSiteType("https://example.com", undefined, () => true),
        ).resolves.toBe(SITE_TYPES.NEW_API)
      })

      it("stops an anonymous identity probe superseded between admission and dispatch", async () => {
        let current = true
        const identity = vi.fn(() => HttpResponse.error())
        server.use(
          http.get("https://example.com", () =>
            HttpResponse.text("unavailable", { status: 503 }),
          ),
          http.get("https://example.com/api/user/self", identity),
        )
        const data = newApiFamilyRequests.data
        const admitted = vi
          .spyOn(newApiFamilyRequests, "data")
          .mockImplementationOnce((request, options) => {
            current = false
            return data(request, options)
          })
        try {
          await expect(
            getAccountSiteType("https://example.com", undefined, () => current),
          ).rejects.toMatchObject({ statusCode: 503 })
          expect(admitted).toHaveBeenCalledOnce()
          expect(identity).not.toHaveBeenCalled()
        } finally {
          admitted.mockRestore()
        }
      })

      it.each(["anonymous identity", "existing tab retry", "superseded retry"])(
        "bounds %s admission without bypassing a 429 cooldown",
        async (scenario) => {
          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
          const limit = siteLimiter.createSiteRequestLeaseLimiter({
            maxConcurrentPerSite: 4,
            requestsPerMinute: 600,
            burst: 10,
          })
          const lease = vi
            .spyOn(siteLimiter, "withSiteApiRequestLease")
            .mockImplementation(limit)
          const pause = vi
            .spyOn(siteLimiter, "reportSiteRateLimit")
            .mockImplementation(limit.pause)
          const identity = vi.fn(() => HttpResponse.error())
          const title = vi.fn(() =>
            HttpResponse.text("slow down", {
              status: 429,
              headers: { "Retry-After": "3600" },
            }),
          )
          const status = vi.fn(() => HttpResponse.error())
          server.use(
            http.get("https://example.com", title),
            http.get("https://example.com/api/status", status),
            http.get("https://example.com/api/user/self", identity),
          )
          try {
            const retry = scenario !== "anonymous identity"
            let current = true
            if (retry) {
              limit.pause(
                siteLimiter.resolveSiteRequestLimitKey("https://example.com"),
                "3600",
              )
            }
            const result = getAccountSiteType(
              "https://example.com",
              undefined,
              () => current,
              { priorNewApiSignature: retry },
            ).catch((error) => error)
            // A known cooldown now resolves immediately. Supersede before settlement.
            if (scenario === "superseded retry") current = false
            await vi.advanceTimersByTimeAsync(0)
            if (!retry)
              expect(pause).toHaveBeenCalledWith(expect.any(String), "3600")
            await vi.advanceTimersByTimeAsync(5001)
            const outcome = await Promise.race([
              result,
              Promise.resolve("pending"),
            ])
            if (!current) expect(outcome).toBe(SITE_TYPES.UNKNOWN)
            else if (retry) expect(outcome).toBe(SITE_TYPES.NEW_API)
            else expect(outcome).toMatchObject({ statusCode: 429 })
            await vi.advanceTimersByTimeAsync(3_600_000)
            expect(identity).not.toHaveBeenCalled()
            expect(title).toHaveBeenCalledTimes(retry ? 0 : 1)
            expect(status).toHaveBeenCalledTimes(retry ? 0 : 1)
          } finally {
            lease.mockRestore()
            pause.mockRestore()
            vi.useRealTimers()
          }
        },
      )

      it.each([
        ["Rix", { rix_version_message: "6.5.17" }, SITE_TYPES.RIX_API],
        ["Shell", { ShellApiLogOptimizerEnabled: true }, SITE_TYPES.SHELL_API],
        [
          "conflicting",
          { ShellApiLogOptimizerEnabled: true, rix_version_message: "6.5.17" },
          SITE_TYPES.UNKNOWN,
        ],
        ["title", undefined, SITE_TYPES.MODELFLARE],
        ["generic", { system_name: "Portal" }, SITE_TYPES.NEW_API],
      ] as const)(
        "keeps completed %s evidence when the other retry probe times out",
        async (_, data, expected) => {
          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
          let release!: () => void
          const stalled = new Promise<void>((resolve) => {
            release = resolve
          })
          const identity = vi.fn(() => HttpResponse.error())
          server.use(
            http.get("https://example.com", async () => {
              if (data) await stalled
              return HttpResponse.html("<title>Model Flare</title>")
            }),
            http.get("https://example.com/api/status", async () => {
              if (!data) await stalled
              return HttpResponse.json({ success: true, data })
            }),
            http.get("https://example.com/api/user/self", identity),
          )
          try {
            const result = getAccountSiteType(
              "https://example.com",
              undefined,
              undefined,
              {
                priorNewApiSignature: true,
              },
            )
            await vi.advanceTimersByTimeAsync(5001)
            expect(
              await Promise.race([result, Promise.resolve("pending")]),
            ).toBe(expected)
            expect(identity).not.toHaveBeenCalled()
          } finally {
            release()
            vi.useRealTimers()
          }
        },
      )

      it("does not turn a failed retry guard into a timeout match", async () => {
        const failure = new Error("Attempt context unavailable")
        await expect(
          getAccountSiteType(
            "https://example.com",
            undefined,
            () => {
              throw failure
            },
            { priorNewApiSignature: true },
          ),
        ).rejects.toBe(failure)
      })

      it.each([true, false])(
        "bounds an unfinished anonymous body with UI signal %s",
        async (withSignal) => {
          let finish!: () => void
          let started!: () => void
          const reading = new Promise<void>((resolve) => {
            started = resolve
          })
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.text("unavailable", { status: 503 }),
            ),
            http.get(
              "https://example.com/api/user/self",
              () =>
                new HttpResponse(
                  new ReadableStream({
                    start(controller) {
                      controller.enqueue(new TextEncoder().encode("{"))
                      finish = () => controller.close()
                      started()
                    },
                  }),
                  { headers: { "Content-Type": "application/json" } },
                ),
            ),
          )
          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
          try {
            const result = getAccountSiteType(
              "https://example.com",
              undefined,
              withSignal
                ? Object.assign(() => true, {
                    probeSignal: new AbortController().signal,
                  })
                : undefined,
            ).catch((error) => error)
            await reading
            await vi.advanceTimersByTimeAsync(5001)
            expect(
              await Promise.race([result, Promise.resolve("pending")]),
            ).toMatchObject({ statusCode: 503 })
          } finally {
            vi.useRealTimers()
            finish?.()
          }
        },
      )

      it("uses an anonymous identity probe when the title fails and status is unavailable", async () => {
        const credentials: RequestCredentials[] = []
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/user/self", ({ request }) => {
            credentials.push(request.credentials)
            return HttpResponse.json(
              { success: false, message: "auth.not_logged_in" },
              { status: 401, headers: { "X-New-Api-Version": "v1" } },
            )
          }),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
        expect(credentials).toEqual(["omit"])
      })

      it.each(["/api/status", "/api/user/self"])(
        "ignores a different origin's version signature after a redirect from %s",
        async (endpoint) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.text("unavailable", { status: 503 }),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.error(),
            ),
            http.get("https://other.example.com/identity", () =>
              HttpResponse.json(
                { success: false, message: "auth.not_logged_in" },
                { status: 401, headers: { "X-New-Api-Version": "v1" } },
              ),
            ),
          )
          server.use(
            http.get(`https://example.com${endpoint}`, () =>
              HttpResponse.redirect("https://other.example.com/identity"),
            ),
          )
          await expect(
            getAccountSiteType("https://example.com"),
          ).rejects.toMatchObject({
            statusCode: 503,
          })
        },
      )

      it.each([{ system_name: "One API" }, { rix_version_message: "6.5.17" }])(
        "does not recover a failed title with redirected status data %o",
        async (data) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.text("unavailable", { status: 503 }),
            ),
            http.get("https://example.com/api/status", () =>
              HttpResponse.redirect("https://other.example.com/status"),
            ),
            http.get("https://other.example.com/status", () =>
              HttpResponse.json({ success: true, data }),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.error(),
            ),
          )
          await expect(
            getAccountSiteType("https://example.com"),
          ).rejects.toMatchObject({
            statusCode: 503,
          })
        },
      )

      it.each([200, 503])(
        "does not start an identity request when the draft changes during title lookup (%i)",
        async (status) => {
          let current = true
          const identity = vi.fn(() => HttpResponse.error())
          server.use(
            http.get("https://example.com", () => {
              current = false
              return HttpResponse.html("<title>Portal</title>", { status })
            }),
            http.get("https://example.com/api/user/self", identity),
          )
          await expect(
            getAccountSiteType("https://example.com", undefined, () => current),
          ).resolves.toBe(SITE_TYPES.UNKNOWN)
          expect(current).toBe(false)
          expect(identity).not.toHaveBeenCalled()
        },
      )

      it("accepts the anonymous signature after a same-origin redirect", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.redirect("https://example.com/identity"),
          ),
          http.get("https://example.com/identity", () =>
            HttpResponse.json(
              { success: false, message: "auth.not_logged_in" },
              { status: 401, headers: { "X-New-Api-Version": "v1" } },
            ),
          ),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it.each(["unsigned", "message-only", "unreachable"])(
        "preserves the title failure when identity is %s",
        async (identity) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.text("unavailable", { status: 503 }),
            ),
            http.get("https://example.com/api/user/self", () =>
              identity === "unreachable"
                ? HttpResponse.error()
                : HttpResponse.json({
                    success: false,
                    message:
                      identity === "message-only"
                        ? "Unauthorized, New-Api-User header not provided"
                        : "auth.not_logged_in",
                  }),
            ),
          )
          await expect(
            getAccountSiteType("https://example.com"),
          ).rejects.toMatchObject({ statusCode: 503 })
        },
      )

      it("does not let a different origin override a signed status on anonymous detection", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.json(
              { success: true, data: { system_name: "Portal" } },
              { headers: { "X-New-Api-Version": "v1" } },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.redirect("https://other.example.com/identity"),
          ),
          http.get("https://other.example.com/identity", () =>
            HttpResponse.json(
              { success: false, message: "Missing X-ModelFlare-User" },
              { status: 401 },
            ),
          ),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it.each([
        ["Please sign in to One API", SITE_TYPES.NEW_API],
        ["Missing X-ModelFlare-User", SITE_TYPES.MODELFLARE],
      ])(
        "allows only protocol-specific anonymous errors to override a signed status (%s)",
        async (message, expected) => {
          server.use(
            http.get("https://example.com", () => HttpResponse.error()),
            http.get("https://example.com/api/status", () =>
              HttpResponse.json(
                { success: true, data: { system_name: "Portal" } },
                { headers: { "X-New-Api-Version": "v1" } },
              ),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.json({ success: false, message }, { status: 401 }),
            ),
          )
          await expect(getAccountSiteType("https://example.com")).resolves.toBe(
            expected,
          )
        },
      )

      it("ignores a proxy message when a failed title leaves only a signed status", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.json(
              { success: true, data: { system_name: "Portal" } },
              { headers: { "X-New-Api-Version": "v1" } },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { error: "Missing X-ModelFlare-User" },
              { status: 403 },
            ),
          ),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("uses the public version header when the title and identity probes fail", async () => {
        server.use(
          http.get("https://example.com", () => HttpResponse.error()),
          http.get("https://example.com/api/status", () =>
            HttpResponse.json(
              { success: true, data: { system_name: "Portal" } },
              { headers: { "X-New-Api-Version": "v2.6.1208-u16375" } },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.error(),
          ),
        )
        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it.each([
        ["branded console", "Portal", "auth.not_logged_in", SITE_TYPES.NEW_API],
        ["known fork", "Veloera", "auth.not_logged_in", SITE_TYPES.VELOERA],
        [
          "specific user header",
          "Portal",
          "Missing X-ModelFlare-User",
          SITE_TYPES.MODELFLARE,
        ],
      ] as const)(
        "uses the public New API header as a fallback for %s",
        async (_, name, message, expected) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.html("<title>Portal</title>"),
            ),
            http.get("https://example.com/api/status", () =>
              HttpResponse.json(
                { success: true, data: { system_name: name } },
                { headers: { "X-New-Api-Version": "v2.6.1208-u16375" } },
              ),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.json({ success: false, message }, { status: 401 }),
            ),
          )
          await expect(getAccountSiteType("https://example.com")).resolves.toBe(
            expected,
          )
        },
      )

      it.each([
        [" ", { success: false, message: "auth.not_logged_in" }],
        ["v1.0.0", { message: "Unauthorized" }],
      ] as const)(
        "ignores an incomplete New API signature (%s)",
        async (version, body) => {
          server.use(
            http.get("https://example.com", () =>
              HttpResponse.html("<title>Portal</title>"),
            ),
            http.get("https://example.com/api/user/self", () =>
              HttpResponse.json(body, {
                status: 401,
                headers: { "X-New-Api-Version": version },
              }),
            ),
          )
          await expect(getAccountSiteType("https://example.com")).resolves.toBe(
            SITE_TYPES.UNKNOWN,
          )
        },
      )

      it.each([
        ["https://camel.kr777.top", 401],
        ["https://api.camel-hub.com", 200],
        ["https://white-label.example", 401],
      ] as const)(
        "recognizes a branded New API console on %s with self status %i",
        async (origin, status) => {
          const credentials: RequestCredentials[] = []
          server.use(
            http.get(origin, () =>
              HttpResponse.html("<title>CaMeL AI</title>"),
            ),
            http.get(origin + "/api/status", () =>
              HttpResponse.json({
                success: true,
                data: { system_name: "CaMeL AI" },
              }),
            ),
            http.get(origin + "/api/user/self", ({ request }) => {
              credentials.push(request.credentials)
              return HttpResponse.json(
                status === 401
                  ? { success: false, message: "auth.not_logged_in" }
                  : { success: true, data: { id: 7 } },
                {
                  status,
                  headers: { "X-New-Api-Version": "v2.6.1208-u16375" },
                },
              )
            }),
          )
          await expect(getAccountSiteType(origin)).resolves.toBe(
            SITE_TYPES.NEW_API,
          )
          expect(credentials).toEqual(["include"])
        },
      )

      it("does not classify a generic protected endpoint auth error as VoAPI v2", async () => {
        let titleFetched = false
        server.use(
          http.get("https://example.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>Custom Portal</title></html>")
          }),
          http.get("https://example.com/api/user/info", () =>
            HttpResponse.json(
              { code: 401, data: null, msg: "Unauthorized", rid: "request-id" },
              { status: 401 },
            ),
          ),
          http.get("https://example.com/api/v1/auth/me", () =>
            HttpResponse.json(
              { code: 404, message: "not found" },
              { status: 404 },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { success: false, message: "unmatched response" },
              { status: 400 },
            ),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
        expect(titleFetched).toBe(true)
      })

      it("detects VoAPI v2 from a successful account-info envelope", async () => {
        let titleFetched = false
        server.use(
          http.get("https://example.com", () => {
            titleFetched = true
            return new HttpResponse("<html><title>Custom Portal</title></html>")
          }),
          http.get("https://example.com/api/user/info", () =>
            HttpResponse.json({
              code: 0,
              data: {
                id: 7,
                basicBalance: "1",
              },
            }),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.VO_API_V2,
        )
        expect(titleFetched).toBe(false)
      })

      it("falls back when the VoAPI v2 probe returns non-object JSON", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse("<html><title>New API</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/info", () =>
            HttpResponse.json(["not", "an", "envelope"]),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("keeps old VoAPI title-only detection on the old site type", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse("<html><title>VoAPI</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/info", () =>
            HttpResponse.text("not voapi v2", {
              status: 404,
              headers: { "Content-Type": "text/plain" },
            }),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.VO_API,
        )
      })

      it("falls back when the VoAPI v2 probe is inconclusive", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse("<html><title>New API</title></html>", {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/info", () =>
            HttpResponse.json({ ok: false }, { status: 404 }),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("detects Sub2API from its exact unauthenticated JWT middleware response", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://example.com/api/v1/auth/me", () => {
            return HttpResponse.json(
              {
                code: "UNAUTHORIZED",
                message: "Authorization header is required",
              },
              { status: 401 },
            )
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.SUB2API,
        )
      })

      it("does not treat a generic string UNAUTHORIZED error as Sub2API", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              { headers: { "Content-Type": "text/html" } },
            )
          }),
          http.get("https://example.com/api/v1/auth/me", () =>
            HttpResponse.json(
              { code: "UNAUTHORIZED", message: "Authorization required" },
              { status: 401 },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { success: false, message: "unmatched response" },
              { status: 400 },
            ),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })

      it("does not treat an arbitrary numeric 401 envelope as Sub2API", async () => {
        server.use(
          http.get(
            "https://example.com",
            () =>
              new HttpResponse(
                "<html><title>White Label Dashboard</title></html>",
                {
                  headers: { "Content-Type": "text/html" },
                },
              ),
          ),
          http.get("https://example.com/api/v1/auth/me", () =>
            HttpResponse.json(
              { code: 401, message: "Unauthorized", data: null },
              { status: 401 },
            ),
          ),
          http.get("https://example.com/api/user/self", () =>
            HttpResponse.json(
              { success: false, message: "unmatched response" },
              { status: 400 },
            ),
          ),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })

      it("does not detect Sub2API when the auth endpoint returns non-JSON fallback content", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://example.com/api/v1/auth/me", () => {
            return new HttpResponse("<html><title>App</title></html>", {
              status: 200,
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "error: completely unmatched identifier",
              },
              { status: 400 },
            )
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })

      it("falls through to New API-family detection when the Sub2API auth endpoint probe fails", async () => {
        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(
              "<html><title>White Label Dashboard</title></html>",
              {
                headers: { "Content-Type": "text/html" },
              },
            )
          }),
          http.get("https://example.com/api/v1/auth/me", () => {
            return HttpResponse.error()
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(
              {
                success: false,
                message: "Unauthorized, New-Api-User header not provided",
              },
              { status: 401 },
            )
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.NEW_API,
        )
      })

      it("should fallback to API detection when title doesn't match", async () => {
        const mockHTML = "<html><title>Unknown Site</title></html>"
        const mockApiResponse = {
          success: false,
          message: "error: invalid user unknown-api-identifier",
        }

        server.use(
          // First call: fetch HTML title
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          // Second call: fetch API for user ID type
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 400 })
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })

      it("should return SITE_TYPES.UNKNOWN when no match found", async () => {
        const mockHTML = "<html><title>Unrecognized Title</title></html>"
        const mockApiResponse = {
          success: false,
          message: "error: completely unmatched identifier",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 400 })
          }),
        )

        await expect(getAccountSiteType("https://example.com")).resolves.toBe(
          SITE_TYPES.UNKNOWN,
        )
      })
    })

    describe("API response parsing", () => {
      it("should extract user ID type from API error message", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "error: invalid user new-api",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 400 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.NEW_API)
      })

      it("should detect site type from any token in the API error message", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "new-api invalid user identifier changed",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 400 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.NEW_API)
      })

      it("should detect SITE_TYPES.NEW_API from the upstream English New-Api-User header error", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "Unauthorized, New-Api-User header not provided",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 401 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.NEW_API)
      })

      it("should detect SITE_TYPES.NEW_API from the localized Chinese New-Api-User header error", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "无权进行此操作，未提供 New-Api-User",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 401 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.NEW_API)
      })

      it("should detect SITE_TYPES.MODELFLARE from the X-ModelFlare-User header error", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "Unauthorized, X-ModelFlare-User header not provided",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 401 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.MODELFLARE)
      })

      it("should detect SITE_TYPES.V_API from the X-Api-User header error", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "Unauthorized, X-Api-User header not provided",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 401 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.V_API)
      })

      it("should not infer a site type from the generic User-id header error alone", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = {
          success: false,
          message: "Unauthorized, User-id header not provided",
        }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse, { status: 401 })
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.UNKNOWN)
      })

      it("should handle API response without message", async () => {
        const mockHTML = "<html><title>No Match</title></html>"
        const mockApiResponse = { success: true }

        server.use(
          http.get("https://example.com", () => {
            return new HttpResponse(mockHTML, {
              headers: { "Content-Type": "text/html" },
            })
          }),
          http.get("https://example.com/api/user/self", () => {
            return HttpResponse.json(mockApiResponse)
          }),
        )

        const siteType = await getAccountSiteType("https://example.com")

        expect(siteType).toBe(SITE_TYPES.UNKNOWN)
      })
    })

    describe("Error handling", () => {
      it("should handle fetch failure gracefully", async () => {
        server.use(
          http.get("https://example.com", () => {
            return HttpResponse.error()
          }),
        )

        await expect(
          getAccountSiteType("https://example.com"),
        ).rejects.toThrow()
      })
    })
  })
})
