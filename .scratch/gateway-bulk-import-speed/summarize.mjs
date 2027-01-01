import { readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const base = path.dirname(fileURLToPath(import.meta.url))
async function walk(dir) {
  const out = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walk(p)))
    else if (e.name === "events.json") out.push(p)
  }
  return out
}
const ui = []
for (const file of await walk(path.join(base, "artifacts"))) {
  const data = JSON.parse(await readFile(file, "utf8"))
  const spans = {}
  for (const phase of ["preview", "execute"]) {
    const rows = data.events.filter((e) => e[1] === phase),
      done = rows.filter((e) => typeof e[6] === "number")
    spans[phase] = {
      firstRequest: rows[0]?.[0],
      lastRequest: rows.at(-1)?.[0],
      lastFinished:
        done.length === rows.length ? Math.max(...done.map((e) => e[6])) : null,
      requests: rows.length,
    }
  }
  const { events, ...summary } = data
  ui.push({
    ...summary,
    transport: events.some((e) => e[2] === "gateway.local")
      ? "loopback-http"
      : "playwright-interception",
    spans,
    artifact: path.relative(base, file).replaceAll("\\", "/"),
  })
}
const jsonl = async (file) =>
  (await readFile(path.join(base, "artifacts", file), "utf8"))
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s))
const all = await jsonl("service.jsonl"),
  service = all.filter(
    (s) =>
      s.n === 1782 && !(s.provider && s.reveal && s.counts.reveal !== 1782),
  )
const result = {
  revision: "8f22594cb51a4e320c728cc6387bcfe493128205",
  packageVersion: "4.17.0",
  units: "milliseconds unless explicitly marked",
  ui,
  service,
  virtualClock: await jsonl("simulation.jsonl"),
}
await writeFile(
  path.join(base, "measurements.json"),
  JSON.stringify(result, null, 2) + "\n",
)
