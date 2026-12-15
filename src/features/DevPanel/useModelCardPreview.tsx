import {
  Coins,
  FileText,
  FlaskConical,
  LayoutGrid,
  Route,
  X,
} from "lucide-react"
import { lazy, Suspense, useMemo, useState } from "react"

import { RootErrorBoundary } from "~/components/RootErrorBoundary"
import { Alert, Button } from "~/components/ui"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { useDevUnlocked } from "~/utils/core/devMode"

import { useRegisterDevPanelSection } from "./DevPanelSectionsContext"
import {
  modelCardScenarios,
  type ModelCardScenario,
} from "./modelCardScenarios"
import type { DevPanelSection } from "./types"

const ModelCardSamples = lazy(() => import("./ModelCardSamples"))
const icons = {
  routes: Route,
  details: FileText,
  tokens: Coins,
  mixed: LayoutGrid,
}

/** Keep sample selection local to the open Models page. */
export function useModelCardPreview() {
  const unlocked = useDevUnlocked()
  const [scenario, setScenario] = useState<ModelCardScenario>()
  const section = useMemo<DevPanelSection>(
    () => ({
      id: "model-card-preview",
      title: "Model card preview",
      category: "preview",
      icon: FlaskConical,
      pages: [MENU_ITEM_IDS.MODELS],
      surfaces: ["options"],
      order: -1,
      description: "MOCK · Simulated responses in production model cards.",
      actions: [
        ...modelCardScenarios.map((item) => ({
          id: item.id,
          label: `MOCK · ${item.label}`,
          icon: icons[item.id],
          disabled: scenario === item,
          run: () => setScenario(item),
        })),
        {
          id: "exit",
          label: "Dev: Exit preview",
          icon: X,
          disabled: !scenario,
          run: () => setScenario(undefined),
        },
      ],
    }),
    [scenario],
  )
  useRegisterDevPanelSection(unlocked ? section : null)

  if (!unlocked || !scenario) return null
  return (
    <section
      aria-label={section.title}
      className="space-y-density-4 px-4 py-density-4 sm:px-6 sm:py-density-6"
    >
      <Alert
        title="MOCK · Simulated responses in production cards"
        action={
          <Button
            size="sm"
            variant="outline"
            onClick={() => setScenario(undefined)}
          >
            Exit preview
          </Button>
        }
      >
        Prices and access are illustrative. Saves stay in memory. Copy, links,
        verification, keys and CLI actions are disabled.
      </Alert>
      <RootErrorBoundary
        key={scenario.id}
        fallback={
          <p role="alert">
            Could not load mock responses. Exit preview to return to your
            models.
          </p>
        }
      >
        <Suspense fallback={<p role="status">Loading mock responses…</p>}>
          <ModelCardSamples samples={scenario.samples} />
        </Suspense>
      </RootErrorBoundary>
    </section>
  )
}
