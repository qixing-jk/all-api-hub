import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { appendProbeRecord } from "../../.scratch/gateway-bulk-import-speed/probeArtifacts.mjs"

const script = fileURLToPath(
  new URL(
    "../../.scratch/gateway-bulk-import-speed/summarize.mjs",
    import.meta.url,
  ),
)

test("service and budget probes append only to the selected run", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gateway-probes-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const run = path.join(root, "fresh-run")
  const oldServiceLog = path.join(root, "service.jsonl")
  await writeFile(oldServiceLog, '{"elapsed":100}\n')
  appendProbeRecord("service.jsonl", { elapsed: 10 }, run)
  appendProbeRecord("service.jsonl", { elapsed: 20 }, run)
  appendProbeRecord("simulation.jsonl", { elapsed: 30 }, run)
  assert.equal(
    await readFile(path.join(run, "service.jsonl"), "utf8"),
    '{"elapsed":10}\n{"elapsed":20}\n',
  )
  assert.equal(
    await readFile(path.join(run, "simulation.jsonl"), "utf8"),
    '{"elapsed":30}\n',
  )
  assert.equal(await readFile(oldServiceLog, "utf8"), '{"elapsed":100}\n')
})

test("measurement summaries retain explicit run provenance, units and historical output", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gateway-summary-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const artifacts = path.join(root, "artifacts")
  await mkdir(artifacts)
  await writeFile(
    path.join(artifacts, "events.json"),
    JSON.stringify({
      cpu: { afterPreview: { TaskDuration: 29.163932, Nodes: 100 } },
      events: [
        [10, "preview", "source.example.invalid", "GET", "/v1/models", 200, 20],
      ],
    }),
  )
  await writeFile(
    path.join(artifacts, "service.jsonl"),
    JSON.stringify({ n: 1782, elapsed: 30 }) + "\n",
  )
  await writeFile(
    path.join(artifacts, "simulation.jsonl"),
    JSON.stringify({ elapsed: 40 }) + "\n",
  )
  const historical = path.join(root, "measurements.json")
  await writeFile(historical, "historical results")
  const isolatedScript = path.join(root, "summarize.mjs")
  await writeFile(isolatedScript, await readFile(script))
  const output = path.join(root, "rerun.json")
  execFileSync(
    process.execPath,
    [
      isolatedScript,
      "--artifacts",
      artifacts,
      "--output",
      output,
      "--revision",
      "test-revision",
      "--package-version",
      "test-version",
    ],
    { windowsHide: true },
  )
  const result = JSON.parse(await readFile(output, "utf8"))
  assert.equal(result.revision, "test-revision")
  assert.equal(result.packageVersion, "test-version")
  assert.match(result.units, /TaskDuration.*seconds/)
  assert.equal(result.ui[0].cpu.afterPreview.TaskDuration, 29.163932)
  assert.equal(result.ui[0].spans.preview.lastFinished, 20)
  assert.equal(await readFile(historical, "utf8"), "historical results")

  execFileSync(process.execPath, [isolatedScript, "--artifacts", artifacts], {
    windowsHide: true,
  })
  const unattributed = JSON.parse(
    await readFile(path.join(root, "measurements-rerun.json"), "utf8"),
  )
  assert.equal(unattributed.revision, null)
  assert.equal(unattributed.packageVersion, null)
  assert.equal(await readFile(historical, "utf8"), "historical results")
})
