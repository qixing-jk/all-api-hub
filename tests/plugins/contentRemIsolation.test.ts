import path from "node:path"
import postcss from "postcss"
import { describe, expect, it } from "vitest"

import { contentRemIsolation } from "~~/plugins/content-rem-isolation.mjs"

describe("content stylesheet isolation", () => {
  const css = `
    @media (min-width: 40rem) {
      .control { --gap: .25rem; font-size: 1.25rem; margin: calc(-.5rem + 1em); content: "1rem"; background: url(/1rem.png); }
    }
    @container (min-width:52rem) and (max-width: 71.999rem) {
      .verification-workspace { width: 18rem }
    }
  `

  async function processStyles(entry: string) {
    const result = await postcss([contentRemIsolation()]).process(css, {
      from: path.resolve("src/styles", entry),
    })
    return result.css
  }

  it("converts declaration dimensions, including variables, without rewriting media queries or strings", async () => {
    const content = await processStyles("content.css")
    expect(content).toContain("--gap: 4px")
    expect(content).toContain("font-size: 20px")
    expect(content).toContain("calc(-8px + 1em)")
    expect(content).toContain("(min-width: 40rem)")
    expect(content).toContain('content: "1rem"')
    expect(content).toContain("url(/1rem.png)")
  })

  it("isolates both container breakpoints and the pane width in content styles", async () => {
    const content = await processStyles("content.css")
    expect(content).toContain("(min-width:832px) and (max-width: 1151.984px)")
    expect(content).toContain("width: 288px")
  })

  it("leaves extension document styles unchanged", async () => {
    expect(await processStyles("style.css")).toBe(css)
  })
})
