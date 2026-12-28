/** Preserve literal details, including edits containing Markdown closing fences. */
export function formatDiagnosticSection(label: string, value: string): string {
  if (!value.trim()) return ""
  const summary = label
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
  let length = 3
  for (const run of value.matchAll(/`+/g))
    length = Math.max(length, run[0].length + 1)
  const fence = "`".repeat(length)
  return `<details>\n<summary>${summary}</summary>\n\n${fence}text\n${value}\n${fence}\n\n</details>`
}
