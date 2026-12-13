import { http, HttpResponse } from "msw"

import { server } from "~~/tests/msw/server"

import { mockBank } from "./mockFingerprints"

/** Serve synthetic banks without contacting GitHub. */
export function serveFingerprintDownloads() {
  const reads: string[] = []
  server.use(
    http.get(
      "https://raw.githubusercontent.com/*/HEAD/data/:name",
      ({ params }) => {
        const name =
          params.name === "shared_detector.bin"
            ? "dubias.bin"
            : "modeltrace.json"
        reads.push(name)
        return HttpResponse.arrayBuffer(mockBank(name))
      },
    ),
  )
  return reads
}
