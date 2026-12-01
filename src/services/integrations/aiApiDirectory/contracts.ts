import { z } from "zod"

import { isDirectoryHttpsUrl } from "./publicUrl"

const publicUrl = z.string().max(2048).refine(isDirectoryHttpsUrl, "httpsUrl")

/** Public directory v1 DTO. Unknown fields are rejected, including credentials. */
export const directorySiteSchema = z
  .object({
    slug: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().trim().min(1).max(200),
    summary: z.string().trim().min(1).max(2000),
    siteCategory: z.enum([
      "model_provider",
      "inference_platform",
      "api_aggregator",
      "api_gateway",
    ]),
    homepageUrl: publicUrl,
    consoleUrl: publicUrl,
    apiBaseUrl: publicUrl.optional(),
    verificationStatus: z.enum([
      "unverified",
      "official_docs",
      "connectivity_tested",
    ]),
    updatedAt: z.iso.datetime(),
    allApiHub: z
      .object({
        siteType: z
          .string()
          .max(100)
          .regex(/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/),
        supportStatus: z.enum([
          "full_account",
          "bookmark_only",
          "managed_site",
          "unknown",
        ]),
        defaultAuthType: z.enum(["access_token", "cookie", "none"]),
      })
      .strict(),
  })
  .strict()

export type DirectorySite = z.infer<typeof directorySiteSchema>

export const directoryExportSchema = z
  .object({
    schemaVersion: z.literal("1"),
    generatedAt: z.iso.datetime(),
    sites: z.array(directorySiteSchema).max(500),
  })
  .strict()
  .refine(
    (data) =>
      new Set(data.sites.map((site) => site.slug)).size === data.sites.length,
    "duplicateSlug",
  )
