import { z } from "zod"

import { defineExtensionMessaging } from "~/services/runtimeMessaging/extensionMessaging"

import { directorySiteSchema } from "./contracts"

export const directoryBridgeRequestSchema = z
  .object({
    type: z.literal("ALL_API_HUB_DIRECTORY_IMPORT_REQUEST"),
    requestId: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-zA-Z0-9_-]+$/),
    schemaVersion: z.literal("1"),
    site: directorySiteSchema,
  })
  .strict()

export type DirectoryBridgeResult = { status: "accepted" | "rejected" }
interface DirectoryProtocol {
  "aiApiDirectory:import"(request: unknown): DirectoryBridgeResult
}
export const directoryMessaging = defineExtensionMessaging<DirectoryProtocol>()
