import { readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const base = path.dirname(fileURLToPath(import.meta.url))
const { values } = parseArgs({
  options: {
    artifacts: { type: "string", default: path.join(base, "artifacts") },
    output: {
      type: "string",
      default: path.join(base, "measurements-rerun.json"),
    },
    revision: { type: "string" },
    "package-version": { type: "string" },
  },
})
const artifactDir = path.resolve(values.artifacts)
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
for (const file of await walk(artifactDir)) {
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
    artifact: path.relative(artifactDir, file).replaceAll("\\", "/"),
  })
}
const jsonl = async (file) =>
  (await readFile(path.join(artifactDir, file), "utf8"))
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
  revision: values.revision ?? null,
  packageVersion: values["package-version"] ?? null,
  units:
    "timing marks, request spans, service timings and virtual-clock results are milliseconds; cpu.* TaskDuration, ScriptDuration and LayoutDuration are seconds; cpu.* Nodes are counts",
  ui,
  service,
  virtualClock: await jsonl("simulation.jsonl"),
}
await writeFile(
  path.resolve(values.output),
  JSON.stringify(result, null, 2) + "\n",
)
