import fs from "node:fs"
import ts from "typescript"
import { expect, it } from "vitest"

// These workflows have a different credential owner. A draft, an explicit
// browser session or an inference key must not silently become a saved login.
const independentRequests = new Set([
  "services/accounts/editing/accountCreation.ts",
  "services/accounts/editing/accountUpdate.ts",
  "services/apiAdapters/newApi/account/authenticatedSession.ts",
  "services/apiAdapters/kimiOpenPlatform/providerModelCatalog.ts",
  "services/apiAdapters/midcode/modelCatalog.ts",
  "services/apiService/openrouter/personalizedModelCatalog.ts",
  "services/integrations/ldohSiteLookup/background.ts",
  "services/modelList/accountSources/runtimeKeyFallback.ts",
])

// Public metadata, the dialect probe and PAT issuance do not recover.
const excludedEndpoints = new Set([
  "/api/status",
  "/api/notice",
  "/api/user/token",
  "NEW_API_SCOPED_ACCESS_TOKENS_ENDPOINT",
])

function property(node: ts.Node | undefined, key: string) {
  if (!node || !ts.isObjectLiteralExpression(node)) return
  const field = node.properties.find((p) => p.name?.getText() === key)
  if (field && ts.isPropertyAssignment(field)) return field.initializer
  return field
}

function isConsoleRead(path: string, options: ts.ObjectLiteralExpression) {
  const endpoint = property(options, "endpoint")
  if (!endpoint) return false
  const route = ts.isStringLiteralLike(endpoint)
    ? endpoint.text
    : endpoint.getText()
  if (
    !path.startsWith("services/apiService/newApiFamily/default/") &&
    !route.includes("/api/log/self")
  )
    return false
  const method = property(property(options, "options"), "method")
  return (
    !excludedEndpoints.has(route) &&
    (!method ||
      (ts.isStringLiteralLike(method) && method.text.toUpperCase() === "GET"))
  )
}

/** Check direct object literals. Spreads, aliases and provider policy still need review. */
it("keeps saved account requests bound and classifies New API console reads", () => {
  const bound = new Set<string>()
  const unbound: string[] = []
  const unclassified: string[] = []
  for (const file of fs.globSync("**/*.{ts,tsx}", { cwd: "src" })) {
    const path = file.replaceAll("\\", "/")
    // Check-in and managed sites own separate login and replay policies.
    if (/^services\/(checkin|managedSites)\//.test(path)) continue
    const text = fs.readFileSync(`src/${file}`, "utf8")
    if (!text.includes("accountId") && !text.includes("newApiFamilyRequests"))
      continue
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const visit = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const parent = node.parent
        const callee = ts.isCallExpression(parent)
          ? parent.expression.getText()
          : ""
        const location = () =>
          `${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
        if (
          property(node, "accountId") &&
          property(node, "baseUrl") &&
          property(node, "auth")
        ) {
          if (callee === "bindSavedAccountRequest") bound.add(path)
          else if (!independentRequests.has(path)) unbound.push(location())
        }
        if (
          callee.startsWith("newApiFamilyRequests.") &&
          isConsoleRead(path, node) &&
          !property(node, "credentialRecovery")
            ?.getText()
            .includes("ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read")
        ) {
          unclassified.push(location())
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  expect({ unbound, unclassified }).toEqual({ unbound: [], unclassified: [] })
  expect(bound).toEqual(
    new Set([
      "services/accounts/refresh/refreshStoredAccount.ts",
      "services/accounts/utils/apiServiceRequest.ts",
      "services/modelCatalog/accountRequest.ts",
    ]),
  )
})
