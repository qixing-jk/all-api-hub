import { getExtensionResourceUrl } from "~/utils/browser/extensionResourceUrl"

export type SanitizedPelicanSvg = {
  svg: string
  removedContent: boolean
}

type SvgPurifier = typeof import("dompurify").default
type SvgPurifierLoader = () => Promise<{ default: SvgPurifier }>
let externalReferenceHookRegistered = false
let externalStyleRemoved = false

/** Remove links and style references that can reach resources outside the SVG. */
function rejectExternalReferences(purifier: SvgPurifier): void {
  if (externalReferenceHookRegistered) return
  purifier.addHook("uponSanitizeAttribute", (_node, data) => {
    const name = data.attrName.toLowerCase()
    const value = data.attrValue.trim()
    const externalHref =
      (name === "href" || name === "xlink:href") &&
      !value.startsWith("#") &&
      !/^data:/i.test(value)
    const externalUrl = /\burl\s*\(\s*["']?(?!#|data:)/i.test(value)
    if (externalHref || externalUrl) data.keepAttr = false
  })
  purifier.addHook("uponSanitizeElement", (node) => {
    if (
      node.nodeName.toLowerCase() === "style" &&
      /\burl\s*\(\s*["']?(?!#|data:)/i.test(node.textContent ?? "")
    ) {
      externalStyleRemoved = true
      node.parentNode?.removeChild(node)
    }
  })
  externalReferenceHookRegistered = true
}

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
    const sanitizerUrl = getExtensionResourceUrl("dompurify.es.mjs")
    return (await import(/* @vite-ignore */ sanitizerUrl)) as {
      default: SvgPurifier
    }
  },
): Promise<SanitizedPelicanSvg | null> {
  const purifierModule = await loadPurifier()
  const purifier = purifierModule.default
  if (!purifier.isSupported) return null

  rejectExternalReferences(purifier)
  externalStyleRemoved = false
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
    removedContent:
      externalStyleRemoved || removedUnsafeContent(purifier.removed),
  }
}
