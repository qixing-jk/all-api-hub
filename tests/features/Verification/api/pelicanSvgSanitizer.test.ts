// @vitest-environment jsdom
import DOMPurify from "dompurify"
import { describe, expect, it, vi } from "vitest"

import { sanitizePelicanSvg } from "~/features/Verification/api/pelicanSvgSanitizer"

const loadPurifier = async () => ({ default: DOMPurify })

describe("sanitizePelicanSvg", () => {
  it("preserves internal gradient references and validates the SVG namespace", async () => {
    const result = await sanitizePelicanSvg(
      '<svg><defs><linearGradient id="sky"/></defs><rect fill="url(#sky)"/></svg>',
      loadPurifier,
    )

    expect(result?.removedContent).toBe(false)
    expect(result?.svg).toContain('fill="url(#sky)"')
    expect(result?.svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    const parsed = new DOMParser().parseFromString(result!.svg, "image/svg+xml")
    expect(parsed.documentElement.localName).toBe("svg")
    expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0)
  })

  it.each([
    "<svg><script>alert(1)</script></svg>",
    '<svg onload="alert(1)"/>',
    "<svg><foreignObject><div/></foreignObject></svg>",
    '<svg><image href="https://example.com/x.png"/></svg>',
    '<svg><use href="https://example.com/x.svg#id"/></svg>',
    '<svg><rect fill="url(https://example.com/fill.svg#paint)"/></svg>',
    "<svg><style>rect{fill:url(https://example.com/fill.svg#paint)}</style></svg>",
  ])("reports removed unsafe markup from %s", async (svg) => {
    DOMPurify.removed.length = 0
    const result = await sanitizePelicanSvg(svg, loadPurifier)

    expect(result?.removedContent).toBe(true)
  })

  it("preserves local xlink references and declares the xlink namespace", async () => {
    const result = await sanitizePelicanSvg(
      '<svg><defs><linearGradient id="sky"/></defs><rect xlink:href="#sky"/></svg>',
      loadPurifier,
    )

    expect(result?.removedContent).toBe(false)
    expect(result?.svg).toContain('xlink:href="#sky"')
    expect(result?.svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"')
  })

  it("preserves fragment references in inline SVG styles", async () => {
    const result = await sanitizePelicanSvg(
      "<svg><style>rect{fill:url(#sky)}</style><rect/></svg>",
      loadPurifier,
    )

    expect(result?.removedContent).toBe(false)
    expect(result?.svg).toContain("url(#sky)")
  })

  it("rejects the preview when the packaged sanitizer resource cannot load", async () => {
    const blockedLoader = vi.fn().mockRejectedValue(new Error("blocked"))

    await expect(sanitizePelicanSvg("<svg/>", blockedLoader)).rejects.toThrow(
      "blocked",
    )
  })
})
