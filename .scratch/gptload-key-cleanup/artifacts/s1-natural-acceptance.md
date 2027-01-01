# S1 natural fallback probe

- Official release: [GPT Load v1.4.14](https://github.com/tbphp/gpt-load/releases/tag/v1.4.14)
- Binary: `gpt-load-v1.4.14.exe`, SHA-256 `015E043A66D58FF8018108C2D646D66615BE410BB088DC9DF0CFEBE8D612EF26`
- Probe artifact: [s1-natural-probe.json](s1-natural-probe.json)

## Real endpoint result

The isolated official binary was started at 2026-12-30 04:43:08Z with PID 357956 on `127.0.0.1:39631`. Its workspace and configuration directory were `G:\DevSpace\Temp\aah-gptload-natural-PdfKuF`. With the real management entry and no route injection, `GET /api/modern/groups` returned HTTP 404 `{"error":"Not Found"}` and the next `GET /api/groups` returned HTTP 200 with the classic array shape. A disposable group was created and deleted through the same real API, confirming the classic response shape with a populated group and clean readback after deletion.

## Acceptance boundary

This is a genuine natural fallback at an official published version. The release does not expose the credential endpoints used by the candidate adapter (`/api/groups/:id/credentials`, reveal and row delete). Its router exposes `/api/keys` instead. Therefore the candidate cannot reach the requested matching-key cleanup and retry flow on this release, so no claim is made that preserve-or-pending plus retry completed there. Treat v1.4.14 as an incompatible legacy release, not as full S1 acceptance evidence.

The process was stopped normally, the temporary workspace was removed, and the recorded PID had exited. No product code or user data changed.
