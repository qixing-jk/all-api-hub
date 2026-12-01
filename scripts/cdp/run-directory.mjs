import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const checkout = fileURLToPath(new URL("../../", import.meta.url))

/**
 * Reserve an independent directory for a CDP run. Existing overrides can
 * select either an exact output directory or a parent for generated runs.
 */
export async function createCdpRunDirectory(
  feature,
  scenario,
  { parent, directory } = {},
) {
  if (directory) {
    const output = path.resolve(directory)
    await fs.mkdir(output, { recursive: true, mode: 0o700 })
    return output
  }

  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
  if (!parent && !slug.test(feature ?? ""))
    throw new Error("Expected a scratch feature slug or a CDP output parent")
  if (!slug.test(scenario ?? ""))
    throw new Error("Expected a CDP scenario slug")

  const root = path.resolve(
    parent || path.join(checkout, ".scratch", feature, "artifacts"),
  )
  await fs.mkdir(root, { recursive: true, mode: 0o700 })
  const timestamp = new Date().toISOString().replace(/[-:]|\.\d{3}/gu, "")
  const output = path.join(root, `${timestamp}-${scenario}`)
  try {
    await fs.mkdir(output, { mode: 0o700 })
    return output
  } catch (error) {
    if (error.code !== "EEXIST") throw error
    return fs.mkdtemp(`${output}-`)
  }
}
