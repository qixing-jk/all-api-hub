import { FlaskConical, LayoutGrid, Route, TriangleAlert, X } from "lucide-react"
import { lazy, Suspense, useMemo, useState } from "react"

import { RootErrorBoundary } from "~/components/RootErrorBoundary"
import { Alert, Button } from "~/components/ui"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { useDevUnlocked } from "~/utils/core/devMode"

import { useRegisterDevPanelSection } from "./DevPanelSectionsContext"
import {
  MODEL_CARD_SCENARIO_IDS,
  modelCardPresets,
  type ModelCardScenario,
} from "./modelCardScenarios"
import { DEV_PANEL_EFFECTS, type DevPanelSection } from "./types"

const ModelCardSamples = lazy(() => import("./ModelCardSamples"))
const icons = {
  [MODEL_CARD_SCENARIO_IDS.CHANNELS]: Route,
  [MODEL_CARD_SCENARIO_IDS.BOUNDARIES]: TriangleAlert,
  [MODEL_CARD_SCENARIO_IDS.MIXED]: LayoutGrid,
}

/** Keep sample selection local to the open Models page. */
export function useModelCardPreview() {
  const unlocked = useDevUnlocked()
  const [visit, setVisit] = useState(0)
  const [scenario, setScenario] = useState<ModelCardScenario>()
  const section = useMemo<DevPanelSection>(
    () => ({
      id: "model-card-preview",
      title: "Model card workbench",
      category: "preview",
      effect: DEV_PANEL_EFFECTS.MOCK,
      icon: FlaskConical,
      pages: [MENU_ITEM_IDS.MODELS],
      surfaces: ["options"],
      order: -1,
      description:
        "Open production cards with local fixtures. No requests or saved changes.",
      actions: [
        ...modelCardPresets.map((item) => ({
          id: item.id,
          label: item.label,
          description: item.description,
          closePanel: true,
          icon: icons[item.id],
          run: () => {
            setScenario(item)
            setVisit((value) => value + 1)
          },
        })),
        {
          id: "exit",
          label: "Dev: Exit preview",
          closePanel: true,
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
      aria-label="Model card preview"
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
        Prices and access are illustrative. Saves stay in memory. Card copy,
        links, verification, keys and CLI actions are disabled.
      </Alert>
      <RootErrorBoundary
        key={visit}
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
