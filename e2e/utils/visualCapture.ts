import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import type { Locator, Page } from "@playwright/test"

/** Capture an already asserted workflow checkpoint without opening image previews. */
async function captureVisualCheckpoint({
  page,
  ready,
  captureTarget,
  directory,
  id,
  extensionDir,
  animations = "disabled",
  isContext = false,
  waitForAnimationFrames = true,
  preserveHover = false,
}: {
  page: Page
  ready: Locator
  captureTarget?: Locator
  directory: string
  id: string
  extensionDir: string
  animations?: "disabled" | "allow"
  isContext?: boolean
  waitForAnimationFrames?: boolean
  preserveHover?: boolean
}) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(id))
    throw new Error("Visual checkpoint ID must be a safe filename")
  await ready.waitFor({ state: "visible" })
  await ready.scrollIntoViewIfNeeded()
  if (!preserveHover) await page.mouse.move(0, 0)
  await page.evaluate(async (waitForAnimationFrames) => {
    await document.fonts.ready
    if (waitForAnimationFrames)
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      )
  }, waitForAnimationFrames)
  const environment = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    deviceScaleFactor: devicePixelRatio,
    language: document.documentElement.lang || navigator.language,
    density: document.documentElement.dataset.themeDensity ?? "default",
    theme: document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
  }))
  const source = JSON.parse(
    await readFile(path.join(extensionDir, ".aah-e2e-build.json"), "utf8"),
  )
  await mkdir(directory, { recursive: true })
  // Dots are reserved for generated artifacts and cannot occur in caller IDs.
  const artifactId = isContext ? `${id}.context` : id
  const image = `${artifactId}.png`
  const bytes = await (captureTarget ?? page).screenshot({
    animations,
    caret: "hide",
    scale: "css",
  })
  // A broad grep must not silently overwrite another test's checkpoint.
  await writeFile(path.join(directory, image), bytes, { flag: "wx" })
  await writeFile(
    path.join(directory, `${artifactId}.json`),
    JSON.stringify(
      {
        id: artifactId,
        image,
        capturedAt: new Date().toISOString(),
        source,
        capture: captureTarget ? "element" : "viewport",
        environment: {
          ...environment,
          browser: page.context().browser()?.version() ?? "unknown",
        },
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
      null,
      2,
    ),
    { flag: "wx" },
  )
  if (captureTarget && process.env.AAH_VISUAL_CAPTURE_CONTEXT === "1") {
    await captureVisualCheckpoint({
      page,
      ready,
      directory,
      id,
      isContext: true,
      extensionDir,
      animations,
      waitForAnimationFrames,
      preserveHover,
    })
  }
}

type VisualView = {
  id: string
  width: number
  height: number
  theme: "light" | "dark"
}

/** Capture both themes at the same viewport with stable checkpoint suffixes. */
export function lightAndDarkViews(width: number, height: number): VisualView[] {
  return (["light", "dark"] as const).map((theme) => ({
    id: theme,
    theme,
    width,
    height,
  }))
}

/** Check requested views in ordinary runs and optionally save screenshots. */
export async function captureVisualViews({
  page,
  ready,
  captureTarget,
  id,
  extensionDir,
  directory = process.env.AAH_VISUAL_CAPTURE_DIR,
  views,
  useConfiguredViews = true,
  assertView,
  beforeCapture,
  animations = "disabled",
  waitForAnimationFrames = true,
  preserveHover = false,
}: {
  page: Page
  ready: Locator
  /** Focus an asserted panel while retaining the same build and environment evidence. */
  captureTarget?: Locator
  id: string
  extensionDir: string
  directory?: string
  views?: VisualView[]
  /** Allow a checkpoint to use its own viewport while a capture run has global views. */
  useConfiguredViews?: boolean
  /** Runs at each viewport even when screenshots are disabled. */
  assertView?: () => Promise<void>
  beforeCapture?: () => Promise<void>
  animations?: "disabled" | "allow"
  /** Skip the frame wait when the test is holding the page clock paused. */
  waitForAnimationFrames?: boolean
  /** Keep hover-triggered UI visible while capturing its target. */
  preserveHover?: boolean
}) {
  if (!directory && !assertView) return
  const checkAndCapture = async (checkpointId: string) => {
    await assertView?.()
    if (!directory) return
    await beforeCapture?.()
    await captureVisualCheckpoint({
      page,
      ready,
      captureTarget,
      directory,
      id: checkpointId,
      extensionDir,
      animations,
      waitForAnimationFrames,
      preserveHover,
    })
  }
  const configured =
    directory && useConfiguredViews && process.env.AAH_VISUAL_CAPTURE_VIEWS
  const selected = configured
    ? ((JSON.parse(configured) as VisualView[] | null) ?? views)
    : views
  if (!selected) return checkAndCapture(id)
  if (
    !selected.length ||
    new Set(selected.map((view) => view.id)).size !== selected.length ||
    selected.some(
      (view) =>
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(view.id) ||
        !Number.isSafeInteger(view.width) ||
        view.width <= 0 ||
        !Number.isSafeInteger(view.height) ||
        view.height <= 0 ||
        !["light", "dark"].includes(view.theme),
    )
  )
    throw new Error(
      "Visual views require unique safe IDs, positive integer dimensions and light/dark themes",
    )
  const originalViewport = page.viewportSize()
  const originalTheme = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  )
  try {
    for (const view of selected) {
      await page.setViewportSize({ width: view.width, height: view.height })
      await page.evaluate(
        (dark) => document.documentElement.classList.toggle("dark", dark),
        view.theme === "dark",
      )
      await checkAndCapture(`${id}-${view.id}`)
    }
  } finally {
    if (originalViewport) await page.setViewportSize(originalViewport)
    await page.evaluate(
      (dark) => document.documentElement.classList.toggle("dark", dark),
      originalTheme,
    )
  }
}
