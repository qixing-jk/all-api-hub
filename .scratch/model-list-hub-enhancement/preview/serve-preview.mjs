import { readFile } from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.dirname(fileURLToPath(import.meta.url))
const allowed = new Set([
  "prototype.html",
  "baseline/fork-favorites.png",
  "baseline/fork-catalog.png",
  "baseline/fork-testing.png",
])
const port = Number(process.argv[2] || 4317)
http
  .createServer(async (req, res) => {
    const name =
      new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "prototype.html"
    if (!allowed.has(name)) {
      res.writeHead(404)
      res.end()
      return
    }
    try {
      const body = await readFile(path.join(root, name))
      res.writeHead(200, {
        "Content-Type": name.endsWith(".png")
          ? "image/png"
          : "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      })
      res.end(body)
    } catch {
      res.writeHead(404)
      res.end("Preview file missing")
    }
  })
  .listen(port, "127.0.0.1", () =>
    console.log(`Preview: http://127.0.0.1:${port}/?variant=table`),
  )
