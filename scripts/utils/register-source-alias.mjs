import { existsSync } from "node:fs"
import { registerHooks } from "node:module"

const sourceRoot = new URL("../../src/", import.meta.url)

// Node strips TypeScript syntax, but the extension's source alias belongs to WXT.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith("~/")) return nextResolve(specifier, context)

    const source = new URL(specifier.slice(2), sourceRoot)
    const moduleUrl = [
      new URL(`${source.href}.ts`),
      new URL(`${source.href}/index.ts`),
    ].find((candidate) => existsSync(candidate))
    return nextResolve(moduleUrl?.href ?? specifier, context)
  },
})
