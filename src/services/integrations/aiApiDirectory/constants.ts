export const DIRECTORY_SECTION_ID = "ai-api-directory"

/** Public sample for the advanced editor; never used as a fallback remote catalog. */
export const DIRECTORY_JSON_EXAMPLE = {
  slug: "groq",
  name: "Groq",
  summary: "Public inference platform",
  siteCategory: "inference_platform",
  homepageUrl: "https://groq.com",
  consoleUrl: "https://console.groq.com",
  apiBaseUrl: "https://api.groq.com/openai/v1",
  verificationStatus: "official_docs",
  updatedAt: "2026-12-01T00:00:00Z",
  allApiHub: {
    siteType: "unknown",
    supportStatus: "bookmark_only",
    defaultAuthType: "none",
  },
} as const
