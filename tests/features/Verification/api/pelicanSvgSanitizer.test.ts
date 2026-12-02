// @vitest-environment jsdom
import DOMPurify from "dompurify"
import { afterEach, describe, expect, it, vi } from "vitest"

import { sanitizePelicanSvg } from "~/features/Verification/api/pelicanSvgSanitizer"

const loadPurifier = async () => ({ default: DOMPurify })

describe("sanitizePelicanSvg", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("loads the packaged sanitizer through the runtime URL on a webpage", async () => {
    const getURL = vi.fn((path: string) =>
      path === "/" ? "chrome-extension://test/" : "dompurify",
    )
    vi.stubGlobal("browser", { runtime: { getURL } })

    const result = await sanitizePelicanSvg("<svg><circle/></svg>")

    expect(getURL).toHaveBeenCalledWith("dompurify.es.mjs")
    expect(result?.svg).toContain("<circle")
  })

  it("reports the same-origin module URL when the extension page's sanitizer is missing", async () => {
    const root = "chrome-extension://test/"
    const asset = root + "dompurify.es.mjs"
    vi.stubGlobal("location", new URL("options.html", root))
    vi.stubGlobal("browser", {
      runtime: {
        getURL: (path: string) =>
          path === "/" ? root : "chrome-extension://dynamic-host/" + path,
      },
    })
    await expect(sanitizePelicanSvg("<svg/>")).rejects.toThrow(asset)
  })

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
    ["<svg><script>alert(1)</script></svg>", "<script"],
    ['<svg onload="alert(1)"/>', "onload="],
    ["<svg><foreignObject><div/></foreignObject></svg>", "<foreignObject"],
    ['<svg><use href="https://example.com/x.svg#id"/></svg>', "<use"],
  ])(
    "reports markup removed by the SVG profile from %s",
    async (svg, removed) => {
      const result = await sanitizePelicanSvg(svg, loadPurifier)

      expect(result?.removedContent).toBe(true)
      expect(result?.svg).not.toContain(removed)
    },
  )

  it.each([
    '<image href="https://example.com/x.png"></image>',
    '<image xlink:href="https://example.com/x.png"></image>',
    '<rect fill="url(https://example.com/fill.svg#paint)"></rect>',
    "<style>rect{fill:url(https://example.com/fill.svg#paint)}</style>",
  ])(
    "preserves external references allowed by the SVG profile in %s",
    async (element) => {
      const result = await sanitizePelicanSvg(
        `<svg>${element}</svg>`,
        loadPurifier,
      )

      expect(result?.removedContent).toBe(false)
      expect(result?.svg).toContain(element)
    },
  )

  it("preserves local xlink references and declares the xlink namespace", async () => {
    const result = await sanitizePelicanSvg(
      '<svg><defs><linearGradient id="sky"/></defs><rect xlink:href="#sky"/></svg>',
      loadPurifier,
    )

    expect(result?.removedContent).toBe(false)
    expect(result?.svg).toContain('xlink:href="#sky"')
    expect(result?.svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"')
  })

  it("preserves quoted and spaced fragment references in attributes and styles", async () => {
    const result = await sanitizePelicanSvg(
      `<svg><style>rect{fill:url( '#sky' )}</style><rect fill="url( #sky)"/></svg>`,
      loadPurifier,
    )

    expect(result?.removedContent).toBe(false)
    expect(result?.svg).toContain("rect{fill:url( '#sky' )}")
    expect(result?.svg).toContain('fill="url( #sky)"')
  })

  it.each(["<div/>", "<svg/><svg/>"])(
    "rejects a result without one SVG root for %s",
    async (input) => {
      expect(await sanitizePelicanSvg(input, loadPurifier)).toBeNull()
    },
  )

  it("returns no preview when the runtime cannot sanitize SVGs", async () => {
    const unsupported = DOMPurify()
    unsupported.isSupported = false
    expect(
      await sanitizePelicanSvg("<svg/>", async () => ({
        default: unsupported,
      })),
    ).toBeNull()
  })

  it("rejects the preview when the packaged sanitizer resource cannot load", async () => {
    const blockedLoader = vi.fn().mockRejectedValue(new Error("blocked"))

    await expect(sanitizePelicanSvg("<svg/>", blockedLoader)).rejects.toThrow(
      "blocked",
    )
  })
})
