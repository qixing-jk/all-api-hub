import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

// The first 20-offer group alone is taller than the lab viewport.
for (const run of process.argv.slice(2)) {
  const dir = path.join(import.meta.dirname, "artifacts", run)
  let checked = 0
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, "data.json")
    if (!fs.existsSync(file)) continue
    const { N, M, steps, success, t } = JSON.parse(fs.readFileSync(file))
    assert.ok(success, name)
    const change = steps.find((step) => step.name === "compare")
    if (N !== 20 || M !== 200 || !change) continue
    const mounted = t.timeline
      .filter(([time]) => time >= change.start && time <= change.end)
      .map((row) => row[3])
    const peak = Math.max(...mounted)
    console.log(run, name, { peak, settled: change.mounted })
    assert.equal(change.mounted, N)
    assert.equal(
      peak,
      N,
      "Opening comparison mounted more than the first tall group",
    )
    checked++
  }
  assert.ok(checked, "Missing 20x200 comparison run")
}
