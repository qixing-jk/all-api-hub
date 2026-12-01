export const directorySite = {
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
}

export const directoryFlags = () => ({
  schemaVersion: "1",
  updatedAt: new Date().toISOString(),
  ttlSeconds: 300,
  minExtensionVersion: null,
  notice: null,
  directoryImportEnabled: true,
  directoryWebBridgeEnabled: true,
  observationContributionEnabled: false,
})
