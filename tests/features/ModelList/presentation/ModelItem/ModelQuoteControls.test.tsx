import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useCopyQuoteId } from "~/features/ModelList/presentation/ModelItem/ModelQuoteControls"
import toast from "~/lib/notify"

vi.mock("~/lib/notify", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

describe("copying a quote ID", () => {
  it.each([true, false])(
    "keeps mobile bottom controls clear after clipboard success=%s",
    async (success) => {
      const writeText = vi.fn()
      if (success) writeText.mockResolvedValue(undefined)
      else writeText.mockRejectedValue(new Error("denied"))
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
      const matchMedia = vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList)
      try {
        const { result } = renderHook(() => useCopyQuoteId())
        await act(async () =>
          expect(await result.current("request-id", true)).toBe(success),
        )
        expect(writeText).toHaveBeenCalledWith("request-id")
        expect(success ? toast.success : toast.error).toHaveBeenCalledWith(
          expect.any(String),
          { position: "top-center" },
        )
      } finally {
        matchMedia.mockRestore()
        vi.unstubAllGlobals()
      }
    },
  )
})
