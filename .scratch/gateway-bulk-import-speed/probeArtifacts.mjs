import { appendFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const defaultDirectory = fileURLToPath(new URL("./artifacts/", import.meta.url))

/** @param {string} file @param {unknown} value @param {string} [directory] */
export function appendProbeRecord(
  file,
  value,
  directory = process.env.S0_ARTIFACTS_DIR || defaultDirectory,
) {
  mkdirSync(directory, { recursive: true })
  appendFileSync(path.join(directory, file), JSON.stringify(value) + "\n")
}
