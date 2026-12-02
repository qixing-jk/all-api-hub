import { getExtensionResourceUrl } from "~/utils/browser/extensionResourceUrl"

export type SanitizedPelicanSvg = {
  svg: string
  removedContent: boolean
}

type SvgPurifier = typeof import("dompurify").default
type SvgPurifierLoader = () => Promise<{ default: SvgPurifier }>

/** Restore the SVG and XLink namespaces that the image parser requires. */
function ensureSvgNamespaces(svg: string): string {
  const needsXlinkNamespace = /\bxlink:/i.test(svg)
  return svg.replace(/^\s*<svg\b([^>]*)>/i, (_root, attributes: string) => {
    let updatedAttributes = attributes
    if (/\bxmlns\s*=/.test(updatedAttributes)) {
      updatedAttributes = updatedAttributes.replace(
        /\bxmlns\s*=\s*(["'])[^"']*\1/i,
        'xmlns="http://www.w3.org/2000/svg"',
      )
    } else {
      updatedAttributes += ' xmlns="http://www.w3.org/2000/svg"'
    }
    if (needsXlinkNamespace && !/\bxmlns:xlink\s*=/.test(updatedAttributes)) {
      updatedAttributes += ' xmlns:xlink="http://www.w3.org/1999/xlink"'
    }
    return `<svg${updatedAttributes}>`
  })
}

/** Confirm the serialized sanitizer output is well-formed SVG XML. */
function isValidSvg(svg: string): boolean {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml")
  return (
    parsed.documentElement.localName === "svg" &&
    parsed.documentElement.namespaceURI === "http://www.w3.org/2000/svg" &&
    parsed.getElementsByTagName("parsererror").length === 0
  )
}

/** Identify sanitizer removals that indicate unsafe markup was present. */
function removedUnsafeContent(removed: unknown[]): boolean {
  return removed.some((entry) => {
    if (!entry || typeof entry !== "object") return false
    if ("attribute" in entry) return true
    if (!("element" in entry)) return false
    const element = entry.element
    if (!element || typeof element !== "object") return false
    return !("nodeName" in element && element.nodeName === "BODY")
  })
}

/** Load the packaged sanitizer only when a drawing preview is displayed. */
export async function sanitizePelicanSvg(
  svg: string,
  loadPurifier: SvgPurifierLoader = async () => {
    // Chromium gives web-accessible modules a dynamic host. Extension pages
    // must import from their own origin to satisfy their script policy.
    const asset = "dompurify.es.mjs"
    const extensionRoot = getExtensionResourceUrl("/")
    const sanitizerUrl = location.href.startsWith(extensionRoot)
      ? new URL(asset, extensionRoot).href
      : getExtensionResourceUrl(asset)
    return (await import(/* @vite-ignore */ sanitizerUrl)) as {
      default: SvgPurifier
    }
  },
): Promise<SanitizedPelicanSvg | null> {
  const purifierModule = await loadPurifier()
  const purifier = purifierModule.default
  if (!purifier.isSupported) return null

  purifier.removed.length = 0
  const cleanSvg = purifier.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
  })
  const namespacedSvg = ensureSvgNamespaces(cleanSvg)
  if (!/^\s*<svg\b/i.test(namespacedSvg) || !isValidSvg(namespacedSvg)) {
    return null
  }

  return {
    svg: namespacedSvg,
    removedContent: removedUnsafeContent(purifier.removed),
  }
}
