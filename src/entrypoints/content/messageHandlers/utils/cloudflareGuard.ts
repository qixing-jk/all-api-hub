import { relayContentLog } from "~/utils/browser/contentLogRelay"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("CloudflareGuard")

const BACKGROUND_SCRIPT_PATHS = {
  Precursor: "/cdn-cgi/challenge-platform/scripts/precursor/main.js",
  JavaScriptDetection: "/cdn-cgi/challenge-platform/scripts/jsd/api.js",
} as const

/**
 * Log Cloudflare guard events to console and extension background
 */
export function logCloudflareGuard(
  event: string,
  details?: Record<string, unknown>,
) {
  const message = (event || "").trim() || "event"
  if (/error|fail/i.test(message)) {
    logger.error(message, details)
  } else {
    logger.debug(message, details)
  }

  relayContentLog(event, details)
}

type CloudflareChallengeDetection = {
  isChallenge: boolean
  score: number
  reasons: string[]
  title: string
  url: string | null
}

/**
 * Detect if the current page is a Cloudflare challenge page
 * @returns Object containing detection results and confidence score
 */
export function detectCloudflareChallengePage(): CloudflareChallengeDetection {
  const reasons: string[] = []
  let score = 0

  const title = String(document.title ?? "")
  const titleLower = title.toLowerCase()

  const currentUrl = (() => {
    try {
      return window.location.href
    } catch {
      return null
    }
  })()

  const parsedUrl = (() => {
    try {
      return currentUrl ? new URL(currentUrl) : null
    } catch {
      return null
    }
  })()

  const urlPathIsCdnCgi = Boolean(parsedUrl?.pathname?.startsWith("/cdn-cgi/"))
  const urlHasCfChlQuery = (() => {
    try {
      if (!parsedUrl) return false
      for (const key of parsedUrl.searchParams.keys()) {
        if (key.startsWith("__cf_chl")) return true
      }
      return false
    } catch {
      return false
    }
  })()

  const hasCfChlOpt = (() => {
    try {
      const page = window as Window & { _cf_chl_opt?: unknown }
      return typeof page._cf_chl_opt === "object" && page._cf_chl_opt !== null
    } catch {
      return false
    }
  })()

  const hasLegacyTraceJsch = (() => {
    try {
      return Boolean(
        document.querySelector('script[src*="/cdn-cgi/images/trace/jsch/"]'),
      )
    } catch {
      return false
    }
  })()

  const hasChallengeForm = (() => {
    try {
      return Boolean(
        document.querySelector(
          'form.challenge-form, form#challenge-form, form[action*="__cf_chl_f_tk"]',
        ),
      )
    } catch {
      return false
    }
  })()

  const hasCfContent = (() => {
    try {
      return Boolean(document.querySelector("#cf-content"))
    } catch {
      return false
    }
  })()

  const hasCfWrapper = (() => {
    try {
      return Boolean(document.querySelector("#cf-wrapper"))
    } catch {
      return false
    }
  })()

  const hasCfErrorCode1020 = (() => {
    try {
      const el = document.querySelector(".cf-error-code")
      return Boolean(el?.textContent && el.textContent.includes("1020"))
    } catch {
      return false
    }
  })()

  const titleLooksLikeInterstitial =
    titleLower.includes("just a moment") ||
    titleLower.includes("checking your browser") ||
    titleLower.includes("attention required") ||
    title.includes("请稍候")

  const hasTurnstile = (() => {
    try {
      return Boolean(
        document.querySelector(
          'script[src*="challenges.cloudflare.com/turnstile"], iframe[src*="challenges.cloudflare.com"]',
        ),
      )
    } catch {
      return false
    }
  })()

  const hasSupportMarker =
    hasCfContent ||
    hasCfWrapper ||
    hasCfErrorCode1020 ||
    urlPathIsCdnCgi ||
    urlHasCfChlQuery ||
    titleLooksLikeInterstitial

  const hasChallengePlatformScript = (() => {
    try {
      return Array.from(
        document.querySelectorAll<HTMLScriptElement>(
          'script[src*="/cdn-cgi/challenge-platform/"]',
        ),
      ).some((script) => {
        // This background script also appears on fully loaded application pages.
        // It does not establish that a challenge interstitial is being shown.
        const path = new URL(script.src, window.location.href).pathname
        if (path === BACKGROUND_SCRIPT_PATHS.Precursor) return false
        // Background JavaScript Detections and inert data blocks can appear on
        // normal pages. Keep checking independent signs of an interstitial.
        if (
          path === BACKGROUND_SCRIPT_PATHS.JavaScriptDetection ||
          script.type === "application/json"
        )
          return hasSupportMarker
        return true
      })
    } catch {
      return false
    }
  })()

  if (hasCfChlOpt) {
    score += 3
    reasons.push("_cf_chl_opt")
  }
  if (hasChallengePlatformScript) {
    score += 3
    reasons.push("challenge-platform")
  }
  if (hasLegacyTraceJsch) {
    score += 3
    reasons.push("trace-jsch")
  }
  if (hasChallengeForm) {
    score += 3
    reasons.push("challenge-form")
  }
  if (hasCfContent) {
    score += 2
    reasons.push("cf-content")
  }
  if (hasCfWrapper) {
    score += 2
    reasons.push("cf-wrapper")
  }
  if (hasCfErrorCode1020) {
    score += 2
    reasons.push("cf-error-1020")
  }
  if (urlPathIsCdnCgi || urlHasCfChlQuery) {
    score += 2
    reasons.push("cf-url")
  }
  if (titleLooksLikeInterstitial) {
    score += 1
    reasons.push("title")
  }
  if (hasTurnstile) {
    score += 1
    reasons.push("turnstile")
  }

  const hasStrongMarker =
    hasCfChlOpt ||
    hasChallengePlatformScript ||
    hasLegacyTraceJsch ||
    hasChallengeForm

  const isChallenge = Boolean(
    hasStrongMarker || (score >= 3 && hasSupportMarker),
  )

  return {
    isChallenge,
    score,
    reasons,
    title,
    url: currentUrl,
  }
}
