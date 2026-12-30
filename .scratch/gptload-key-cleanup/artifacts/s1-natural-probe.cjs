const { spawn } = require("child_process")
const { mkdtemp, rm } = require("fs/promises")
const os = require("os"),
  path = require("path"),
  fs = require("fs")
;(async () => {
  const started = new Date().toISOString(),
    home = await mkdtemp(path.join(os.tmpdir(), "aah-gptload-natural-")),
    port = 39631,
    key = "probe-" + Date.now(),
    bin = path.join(
      process.cwd(),
      ".scratch/gptload-key-cleanup/artifacts/gpt-load-v1.4.14.exe",
    )
  const p = spawn(bin, [], {
    cwd: home,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      AUTH_KEY: key,
      HOST: "127.0.0.1",
      PORT: "" + port,
      DATA_DIR: home,
      TEMP: home,
      TMP: home,
      USERPROFILE: home,
    },
  })
  const childExit = new Promise((resolve) => {
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    p.once("error", (error) => finish({ error }))
    p.once("exit", (code, signal) => finish({ code, signal }))
  })
  async function stopChild() {
    if (p.exitCode === null && p.signalCode === null && !p.killed) {
      try {
        p.kill()
      } catch {}
    }
    return childExit
  }
  const base = "http://127.0.0.1:" + port
  let ready = false
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(base + "/health")).ok) {
        ready = true
        break
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const h = {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    rows = []
  async function call(method, url, body) {
    const r = await fetch(base + url, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      text = await r.text()
    const rec = {
      at: new Date().toISOString(),
      method,
      url,
      status: r.status,
      body: text,
    }
    rows.push(rec)
    return { r, text }
  }
  let artifact
  let workspaceRemoved = false
  let childResult
  try {
    if (ready) {
      await call("GET", "/api/modern/groups")
      await call("GET", "/api/groups")
      const created = await call("POST", "/api/groups", {
        name: "natural-proof-disposable",
        group_type: "standard",
        channel_type: "openai",
        test_model: "gpt-4o",
        validation_endpoint: "/v1/models",
        upstreams: [{ url: "https://openrouter.ai/api", weight: 1 }],
      })
      const id = JSON.parse(created.text).data.id
      await call("GET", "/api/modern/groups")
      await call("GET", "/api/groups")
      await call("DELETE", "/api/groups/" + id, {})
      await call("GET", "/api/groups")
    }
    const stoppedAt = new Date().toISOString()
    childResult = await stopChild()
    artifact = {
      version: "v1.4.14",
      release: "https://github.com/tbphp/gpt-load/releases/tag/v1.4.14",
      workspace: home,
      configDir: home,
      start: started,
      stopped: stoppedAt,
      pid: p.pid,
      port,
      ready,
      rows,
    }
    fs.writeFileSync(
      path.join(
        process.cwd(),
        ".scratch/gptload-key-cleanup/artifacts/s1-natural-probe.json",
      ),
      JSON.stringify(artifact, null, 2),
    )
  } finally {
    childResult ??= await stopChild()
    await rm(home, { recursive: true, force: true })
    workspaceRemoved = true
  }
  if (childResult?.error) throw childResult.error
  if (
    childResult?.code !== null &&
    childResult?.code !== undefined &&
    childResult.code !== 0
  )
    throw new Error(
      `gpt-load exited before probe completion with code ${childResult.code}`,
    )
  if (!artifact?.ready)
    throw new Error("gpt-load did not become ready before the probe deadline")
  console.log(JSON.stringify({ ...artifact, workspaceRemoved }, null, 2))
})()
