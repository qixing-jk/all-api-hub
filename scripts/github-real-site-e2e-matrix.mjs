#!/usr/bin/env node
import { appendFileSync } from "node:fs"

import { filterRealSiteE2eMatrix } from "./real-site-e2e-matrix.mjs"

const category = process.argv[2] ?? "all"
const target = process.argv[3] ?? "all"
const entries = filterRealSiteE2eMatrix(category, target)
// CTFile terms §2.7 prohibit WebDAV backups. Keep the scheduled job off the live service.
const include =
  process.env.GITHUB_EVENT_NAME === "schedule"
    ? entries.filter((entry) => entry.id !== "ctfile-webdav")
    : entries
const matrix = JSON.stringify({ include })
const outputFile = process.env.GITHUB_OUTPUT

if (outputFile) {
  appendFileSync(outputFile, `matrix=${matrix}\n`, "utf8")
} else {
  console.log(matrix)
}
