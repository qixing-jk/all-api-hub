import fs from "node:fs/promises"
import path from "node:path"
import ts from "typescript"
import { beforeAll, describe, expect, it } from "vitest"

import {
  SUPPORTED_UI_LANGUAGES,
  type SupportedUiLanguage,
} from "~/constants/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const REPO_ROOT = process.cwd()
const LOCALES_DIR = path.join(REPO_ROOT, "src", "locales")
const MANIFEST_LOCALES_DIR = path.join(REPO_ROOT, "src", "public", "_locales")
const MANIFEST_DESCRIPTION_MAX_LENGTH = 132
const SRC_DIR = path.join(REPO_ROOT, "src")
const PLURAL_CATEGORIES_BY_LANGUAGE = Object.fromEntries(
  SUPPORTED_UI_LANGUAGES.map((language) => [
    language,
    new Intl.PluralRules(language).resolvedOptions().pluralCategories,
  ]),
) as Record<SupportedUiLanguage, string[]>
const ALL_CARDINAL_SUFFIXES = [
  ...new Set(Object.values(PLURAL_CATEGORIES_BY_LANGUAGE).flat()),
].sort()

type LocaleMap = Record<string, Set<string>>

/**
 * Flattens nested locale objects into dotted translation keys.
 */
function flattenLocaleKeys(
  value: Record<string, unknown>,
  prefix = "",
): string[] {
  const keys: string[] = []

  for (const [key, child] of Object.entries(value)) {
    const nextKey = prefix ? `${prefix}.${key}` : key

    if (child && typeof child === "object" && !Array.isArray(child)) {
      keys.push(...flattenLocaleKeys(child as Record<string, unknown>, nextKey))
      continue
    }

    keys.push(nextKey)
  }

  return keys
}

/**
 * Flattens nested locale objects while retaining their leaf values.
 */
function flattenLocaleEntries(
  value: Record<string, unknown>,
  prefix = "",
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) => {
      const nextKey = prefix ? `${prefix}.${key}` : key
      return child && typeof child === "object" && !Array.isArray(child)
        ? Object.entries(
            flattenLocaleEntries(child as Record<string, unknown>, nextKey),
          )
        : [[nextKey, child]]
    }),
  )
}

/**
 * Loads one language's locale bundles keyed by namespace.
 */
async function readLocaleMap(language: SupportedUiLanguage) {
  const languageDir = path.join(LOCALES_DIR, language)
  const files = (await fs.readdir(languageDir))
    .filter((name) => name.endsWith(".json"))
    .sort()
  const localeMap: LocaleMap = {}

  for (const file of files) {
    const namespace = path.basename(file, ".json")
    const content = JSON.parse(
      await fs.readFile(path.join(languageDir, file), "utf8"),
    ) as Record<string, unknown>
    localeMap[namespace] = new Set(flattenLocaleKeys(content))
  }

  return localeMap
}

/**
 * Normalizes locale keys for cross-language comparison by collapsing plural
 * variants (e.g. `items_one`, `items_other`) back to their base key.
 */
function normalizeLocaleKey(key: string) {
  for (const suffix of ALL_CARDINAL_SUFFIXES) {
    const token = `_${suffix}`
    if (key.endsWith(token)) {
      return key.slice(0, -token.length)
    }
  }

  return key
}

/**
 * Converts a locale key set into normalized base-key families.
 */
function normalizeLocaleKeySet(keys: Set<string>) {
  return [...new Set([...keys].map(normalizeLocaleKey))].sort()
}

/**
 * Recursively finds TypeScript source files under the given directory.
 */
async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(fullPath)))
      continue
    }

    if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath)
    }
  }

  return files
}

/**
 * Reads a static string literal or template literal with no expressions.
 */
function readStaticString(node: ts.Expression | undefined) {
  if (!node) return undefined

  if (
    ts.isStringLiteralLike(node) ||
    ts.isNoSubstitutionTemplateLiteral(node)
  ) {
    return node.text
  }

  return undefined
}

/**
 * Extracts an explicit `ns` option from a translation call.
 */
function readNamespaceOption(node: ts.Expression | undefined) {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined

  for (const property of node.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      ((ts.isIdentifier(property.name) && property.name.text === "ns") ||
        (ts.isStringLiteral(property.name) && property.name.text === "ns"))
    ) {
      return readStaticString(property.initializer)
    }
  }

  return undefined
}

/**
 * Returns true when an object literal contains a specific property name.
 */
function objectLiteralHasProperty(
  node: ts.ObjectLiteralExpression,
  propertyName: string,
) {
  for (const property of node.properties) {
    if (ts.isShorthandPropertyAssignment(property)) {
      if (property.name.text === propertyName) {
        return true
      }
      continue
    }

    if (!ts.isPropertyAssignment(property)) continue

    const name =
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text

    if (name === propertyName) {
      return true
    }
  }

  return false
}

/**
 * Detects whether a translation options object enables cardinal plurals.
 */
function hasCountOption(node: ts.Expression | undefined) {
  return Boolean(
    node &&
    ts.isObjectLiteralExpression(node) &&
    objectLiteralHasProperty(node, "count"),
  )
}

/**
 * Resolves the default namespace list passed to `useTranslation(...)`.
 */
function readUseTranslationNamespaces(call: ts.CallExpression) {
  const firstArg = call.arguments[0]

  if (!firstArg) return []

  if (ts.isArrayLiteralExpression(firstArg)) {
    return firstArg.elements
      .map((element) => readStaticString(element as ts.Expression))
      .filter((value): value is string => Boolean(value))
  }

  const namespace = readStaticString(firstArg)
  return namespace ? [namespace] : []
}

/**
 * Converts a translation call into a normalized `namespace:key` string.
 */
function normalizeTranslationKey(params: {
  text: string
  defaultNamespaces: string[] | null
  optionsNode?: ts.Expression
}) {
  if (params.text.includes(":")) {
    return params.text
  }

  const explicitNamespace = readNamespaceOption(params.optionsNode)
  const namespace = explicitNamespace || params.defaultNamespaces?.[0]

  return namespace ? `${namespace}:${params.text}` : null
}

/**
 * Formats repo-relative file paths for stable test failure output.
 */
function getRelativePath(filePath: string) {
  return path.relative(REPO_ROOT, filePath).replaceAll("\\", "/")
}

/**
 * Detects whether a Trans component passes `count` for plural resolution.
 */
function jsxElementUsesPluralCount(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
) {
  for (const property of node.attributes.properties) {
    if (!ts.isJsxAttribute(property) || !ts.isIdentifier(property.name)) {
      continue
    }

    if (property.name.text === "count") {
      return true
    }

    if (property.name.text !== "values") {
      continue
    }

    const expression =
      property.initializer && ts.isJsxExpression(property.initializer)
        ? property.initializer.expression
        : undefined

    if (expression && ts.isObjectLiteralExpression(expression)) {
      return objectLiteralHasProperty(expression, "count")
    }
  }

  return false
}

/**
 * Avoids building a TypeScript AST for files that cannot contain a static
 * translation reference recognized by this validator.
 */
function mayContainStaticTranslationReference(sourceText: string) {
  return (
    sourceText.includes("useTranslation") ||
    sourceText.includes("react-i18next") ||
    sourceText.includes("~/utils/i18n/core") ||
    sourceText.includes('from "i18next"') ||
    sourceText.includes("from 'i18next'") ||
    sourceText.includes(".t(") ||
    sourceText.includes("i18nKey")
  )
}

// Bound each validation case as the repository grows, rather than putting the
// entire source tree under one test timeout on shared CI workers.
const sourceFiles = await listSourceFiles(SRC_DIR)
const SOURCE_BATCH_SIZE = 100
const sourceBatches = Array.from(
  { length: Math.ceil(sourceFiles.length / SOURCE_BATCH_SIZE) },
  (_, index) => ({
    batch: index + 1,
    files: sourceFiles.slice(
      index * SOURCE_BATCH_SIZE,
      (index + 1) * SOURCE_BATCH_SIZE,
    ),
  }),
)

describe("i18n locale validation", () => {
  it("keeps partial inventory copy available without partial visible-count copy", async () => {
    const requiredPluralFamilies = ["knownTotalKeys"]
    const removedCountFamilies = [
      "accountSummary.keysUnavailable",
      "accountSummary.knownKeys",
      "totalKeysPartial",
      "totalKeysUnavailable",
      "enabledCountPartial",
      "enabledCountUnavailable",
      "showingCountPartial",
      "showingCountUnavailable",
    ]

    for (const language of SUPPORTED_UI_LANGUAGES) {
      const resource = JSON.parse(
        await fs.readFile(
          path.join(LOCALES_DIR, language, "keyManagement.json"),
          "utf8",
        ),
      ) as Record<string, unknown>
      const flat = flattenLocaleEntries(resource)

      for (const family of requiredPluralFamilies) {
        expect(
          Object.entries(flat).some(
            ([key, value]) =>
              (key === family || key.startsWith(`${family}_`)) &&
              typeof value === "string" &&
              value.trim().length > 0,
          ),
          `${language}:${family}`,
        ).toBe(true)
      }
      for (const family of removedCountFamilies) {
        expect(
          Object.keys(flat).some(
            (key) => key === family || key.startsWith(`${family}_`),
          ),
          `${language}:${family}`,
        ).toBe(false)
      }
      expect(flat.allAccountsProgress, language).toContain("{{completed}}")
      expect(flat.allAccountsProgress, language).not.toContain("{{loaded}}")
    }
  })

  it("keeps batch eligibility copy provider-neutral and user-facing in every locale", async () => {
    const requiredKeys = [
      "accountUnavailableReason",
      "eligibilityHint",
      "helpLabel",
      "unavailableReason",
    ] as const

    for (const language of SUPPORTED_UI_LANGUAGES) {
      const resource = JSON.parse(
        await fs.readFile(
          path.join(LOCALES_DIR, language, "keyManagement.json"),
          "utf8",
        ),
      )
      const batchSelection = resource.batchSelection as Record<string, unknown>
      for (const key of requiredKeys) {
        const value = batchSelection[key]
        expect(
          typeof value === "string" && value.trim().length > 0,
          `${language}:${key}`,
        ).toBe(true)
        // A locale that never translated the key leaves its path as the value.
        expect(value, `${language}:${key}`).not.toBe(
          `keyManagement:batchSelection.${key}`,
        )
        expect(
          typeof value === "string" && /OpenRouter|AIHubMix/i.test(value),
          `${language}:${key}`,
        ).toBe(false)
      }
    }
  })

  it("keeps locale namespaces and normalized key families aligned", async () => {
    const [baseLanguage, ...otherLanguages] = SUPPORTED_UI_LANGUAGES
    const baseLocaleMap = await readLocaleMap(baseLanguage)
    const baseNamespaces = Object.keys(baseLocaleMap).sort()

    for (const language of otherLanguages) {
      const localeMap = await readLocaleMap(language)
      const namespaces = Object.keys(localeMap).sort()

      expect(namespaces, `${language} namespaces`).toEqual(baseNamespaces)

      for (const namespace of baseNamespaces) {
        expect(
          normalizeLocaleKeySet(atIndex(localeMap, namespace)),
          `${language}:${namespace} keys`,
        ).toEqual(normalizeLocaleKeySet(atIndex(baseLocaleMap, namespace)))
      }
    }
  })

  it("keeps Brazilian Portuguese many plurals aligned with other plurals", async () => {
    const languageDir = path.join(LOCALES_DIR, "pt-BR")
    const files = (await fs.readdir(languageDir)).filter((name) =>
      name.endsWith(".json"),
    )
    const mismatches: string[] = []

    const visit = (value: Record<string, unknown>, prefix: string) => {
      for (const [key, child] of Object.entries(value)) {
        if (child && typeof child === "object" && !Array.isArray(child)) {
          visit(child as Record<string, unknown>, `${prefix}${key}.`)
          continue
        }

        if (!key.endsWith("_many") || typeof child !== "string") continue

        const otherKey = `${key.slice(0, -"_many".length)}_other`
        if (value[otherKey] !== child) {
          mismatches.push(`${prefix}${key}`)
        }
      }
    }

    for (const file of files) {
      const content = JSON.parse(
        await fs.readFile(path.join(languageDir, file), "utf8"),
      ) as Record<string, unknown>
      visit(content, `${path.basename(file, ".json")}:`)
    }

    expect(mismatches).toEqual([])
  })

  describe("static source translations", () => {
    let localeMapsByLanguage: Record<SupportedUiLanguage, LocaleMap>

    beforeAll(async () => {
      localeMapsByLanguage = Object.fromEntries(
        await Promise.all(
          SUPPORTED_UI_LANGUAGES.map(async (language) => [
            language,
            await readLocaleMap(language),
          ]),
        ),
      ) as Record<SupportedUiLanguage, LocaleMap>
    })

    it.each(sourceBatches)(
      "resolves static translation keys in source batch $batch",
      async ({ files }) => {
        const missingKeys: string[] = []

        for (const file of files) {
          const sourceText = await fs.readFile(file, "utf8")
          if (!mayContainStaticTranslationReference(sourceText)) continue

          const sourceFile = ts.createSourceFile(
            file,
            sourceText,
            ts.ScriptTarget.Latest,
            true,
            file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
          )
          const translationBindings = new Map<string, string[] | null>()
          const transComponentBindings = new Set<string>()

          const verifyKey = (
            key: string,
            line: number,
            options?: { usesPlural?: boolean },
          ) => {
            const match = key.match(/^([^:]+):(.+)$/)
            if (!match) return

            const namespace = atIndex(match, 1)
            const localeKey = atIndex(match, 2)

            if (options?.usesPlural) {
              for (const language of SUPPORTED_UI_LANGUAGES) {
                const localeKeys = localeMapsByLanguage[language][namespace]
                const pluralCategories = PLURAL_CATEGORIES_BY_LANGUAGE[language]

                if (
                  pluralCategories.length === 1 &&
                  pluralCategories[0] === "other"
                ) {
                  if (
                    !localeKeys?.has(localeKey) &&
                    !localeKeys?.has(`${localeKey}_other`)
                  ) {
                    missingKeys.push(
                      `${getRelativePath(file)}:${line} ${language} ${key} (${localeKey} or ${localeKey}_other)`,
                    )
                  }
                  continue
                }

                const missingPluralKeys = pluralCategories.filter(
                  (suffix) => !localeKeys?.has(`${localeKey}_${suffix}`),
                )

                if (missingPluralKeys.length > 0) {
                  missingKeys.push(
                    `${getRelativePath(file)}:${line} ${language} ${key} (${missingPluralKeys
                      .map((suffix) => `${localeKey}_${suffix}`)
                      .join(", ")})`,
                  )
                }
              }

              return
            }

            for (const language of SUPPORTED_UI_LANGUAGES) {
              const localeKeys = localeMapsByLanguage[language][namespace]
              if (!localeKeys?.has(localeKey)) {
                missingKeys.push(
                  `${getRelativePath(file)}:${line} ${language} ${key}`,
                )
              }
            }
          }

          const visit = (node: ts.Node) => {
            if (
              ts.isImportDeclaration(node) &&
              ts.isStringLiteral(node.moduleSpecifier)
            ) {
              const moduleName = node.moduleSpecifier.text
              const namedBindings = node.importClause?.namedBindings

              if (namedBindings && ts.isNamedImports(namedBindings)) {
                for (const element of namedBindings.elements) {
                  const importedName =
                    element.propertyName?.text || element.name.text
                  const localName = element.name.text

                  if (
                    moduleName === "react-i18next" &&
                    importedName === "Trans"
                  ) {
                    transComponentBindings.add(localName)
                  }

                  if (
                    (moduleName === "~/utils/i18n/core" ||
                      moduleName === "i18next") &&
                    importedName === "t"
                  ) {
                    translationBindings.set(localName, null)
                  }
                }
              }
            }

            if (
              ts.isVariableDeclaration(node) &&
              node.initializer &&
              ts.isCallExpression(node.initializer) &&
              ts.isIdentifier(node.initializer.expression) &&
              node.initializer.expression.text === "useTranslation" &&
              ts.isObjectBindingPattern(node.name)
            ) {
              const namespaces = readUseTranslationNamespaces(node.initializer)

              for (const element of node.name.elements) {
                if (!ts.isIdentifier(element.name)) continue

                const propertyName =
                  element.propertyName && ts.isIdentifier(element.propertyName)
                    ? element.propertyName.text
                    : element.name.text

                if (propertyName === "t") {
                  translationBindings.set(element.name.text, namespaces)
                }
              }
            }

            if (ts.isCallExpression(node)) {
              const firstArg = node.arguments[0]
              const secondArg = node.arguments[1]
              const keyText = readStaticString(firstArg)
              let defaultNamespaces: string[] | null | undefined

              if (
                ts.isIdentifier(node.expression) &&
                translationBindings.has(node.expression.text)
              ) {
                defaultNamespaces = translationBindings.get(
                  node.expression.text,
                )
              } else if (
                ts.isPropertyAccessExpression(node.expression) &&
                node.expression.name.text === "t"
              ) {
                defaultNamespaces = null
              }

              if (defaultNamespaces !== undefined && keyText) {
                const normalizedKey = normalizeTranslationKey({
                  text: keyText,
                  defaultNamespaces,
                  optionsNode: secondArg,
                })

                if (normalizedKey) {
                  const line =
                    sourceFile.getLineAndCharacterOfPosition(node.getStart())
                      .line + 1
                  verifyKey(normalizedKey, line, {
                    usesPlural: hasCountOption(secondArg),
                  })
                }
              }
            }

            if (
              ts.isJsxOpeningElement(node) ||
              ts.isJsxSelfClosingElement(node)
            ) {
              const tagName = node.tagName

              if (
                ts.isIdentifier(tagName) &&
                transComponentBindings.has(tagName.text)
              ) {
                const usesPlural = jsxElementUsesPluralCount(node)

                for (const property of node.attributes.properties) {
                  if (
                    ts.isJsxAttribute(property) &&
                    ts.isIdentifier(property.name) &&
                    property.name.text === "i18nKey" &&
                    property.initializer &&
                    ts.isStringLiteral(property.initializer)
                  ) {
                    const line =
                      sourceFile.getLineAndCharacterOfPosition(
                        property.getStart(),
                      ).line + 1
                    verifyKey(property.initializer.text, line, { usesPlural })
                  }
                }
              }
            }

            ts.forEachChild(node, visit)
          }

          visit(sourceFile)
        }

        expect(missingKeys).toEqual([])
      },
    )
  })

  it("keeps the generic Spanish manifest locale aligned with Latin American Spanish", async () => {
    const genericSpanishManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "es", "messages.json"),
        "utf8",
      ),
    )
    const latinAmericanSpanishManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "es_419", "messages.json"),
        "utf8",
      ),
    )

    expect(genericSpanishManifest).toEqual(latinAmericanSpanishManifest)
  })

  it("provides a complete Brazilian Portuguese manifest locale", async () => {
    const englishManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "en", "messages.json"),
        "utf8",
      ),
    ) as Record<string, { message: string }>
    const brazilianPortugueseManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "pt_BR", "messages.json"),
        "utf8",
      ),
    ) as Record<string, { message: string }>

    expect(Object.keys(brazilianPortugueseManifest).sort()).toEqual(
      Object.keys(englishManifest).sort(),
    )
    expect(
      Object.values(brazilianPortugueseManifest).every(
        ({ message }) => message.trim().length > 0,
      ),
    ).toBe(true)
    expect(
      atIndex(brazilianPortugueseManifest, "manifest_description").message
        .length,
    ).toBeLessThanOrEqual(MANIFEST_DESCRIPTION_MAX_LENGTH)
  })

  it("provides distinct Portugal Portuguese manifest copy", async () => {
    const brazilianPortugueseManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "pt_BR", "messages.json"),
        "utf8",
      ),
    ) as Record<string, { message: string }>
    const portugalPortugueseManifest = JSON.parse(
      await fs.readFile(
        path.join(MANIFEST_LOCALES_DIR, "pt_PT", "messages.json"),
        "utf8",
      ),
    ) as Record<string, { message: string }>

    expect(Object.keys(portugalPortugueseManifest).sort()).toEqual(
      Object.keys(brazilianPortugueseManifest).sort(),
    )
    expect(
      Object.values(portugalPortugueseManifest).every(
        ({ message }) => message.trim().length > 0,
      ),
    ).toBe(true)
    expect(
      atIndex(portugalPortugueseManifest, "manifest_description").message
        .length,
    ).toBeLessThanOrEqual(MANIFEST_DESCRIPTION_MAX_LENGTH)
    expect(portugalPortugueseManifest).not.toEqual(brazilianPortugueseManifest)
  })

  it.each(["de", "en", "es", "es_419", "ja", "ru", "vi", "zh_CN", "zh_TW"])(
    "provides a complete %s manifest locale",
    async (language) => {
      const englishManifest = JSON.parse(
        await fs.readFile(
          path.join(MANIFEST_LOCALES_DIR, "en", "messages.json"),
          "utf8",
        ),
      ) as Record<string, { message: string }>
      const localizedManifest = JSON.parse(
        await fs.readFile(
          path.join(MANIFEST_LOCALES_DIR, language, "messages.json"),
          "utf8",
        ),
      ) as Record<string, { message: string }>

      expect(Object.keys(localizedManifest).sort()).toEqual(
        Object.keys(englishManifest).sort(),
      )
      expect(
        Object.values(localizedManifest).every(
          ({ message }) => message.trim().length > 0,
        ),
      ).toBe(true)
      expect(
        atIndex(localizedManifest, "manifest_description").message.length,
      ).toBeLessThanOrEqual(MANIFEST_DESCRIPTION_MAX_LENGTH)
    },
  )
})
