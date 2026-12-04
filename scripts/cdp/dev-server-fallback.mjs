/** Find a fallback WXT server whose emitted extension output targets it. */
export async function findReadyFallbackDevServer({
  ports,
  isAlive,
  isOutputReady,
}) {
  for (const port of ports) {
    const url = `http://127.0.0.1:${port}`
    if (!(await isAlive(url)) || !(await isOutputReady(url))) continue
    return { url, port, origin: url }
  }
  return null
}
