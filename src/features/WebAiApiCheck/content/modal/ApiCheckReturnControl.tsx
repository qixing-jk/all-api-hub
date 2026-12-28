import { LoaderCircle } from "lucide-react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button } from "~/components/ui"

import type {
  ApiCheckModalActions,
  ApiCheckModalViewModel,
} from "./apiCheckModalTypes"

/** The page-facing controls never display the selection, credentials or test output. */
export function ApiCheckReturnControl({
  view,
  actions,
}: {
  view: ApiCheckModalViewModel
  actions: ApiCheckModalActions
}) {
  const { t } = useTranslation("webAiApiCheck")
  const running = !view.canClose
  return (
    <div className="pointer-events-auto fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-2147483647 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      {view.hasConflict && (
        <div
          role="group"
          aria-labelledby="api-check-conflict"
          className="w-80 max-w-full rounded-xl border border-border bg-background p-4 shadow-lg"
        >
          <p
            id="api-check-conflict"
            role="status"
            className="text-sm text-foreground"
          >
            {t("modal.session.conflict")}
          </p>
          {running && (
            <p
              id="api-check-replace-hint"
              className="mt-1 text-xs text-muted-foreground"
            >
              {t("modal.session.replaceHint")}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={actions.restore}>
              {t("modal.session.continue")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={running}
              aria-describedby={running ? "api-check-replace-hint" : undefined}
              onClick={actions.useSelection}
            >
              {t("modal.session.replace")}
            </Button>
          </div>
        </div>
      )}
      <div className="flex max-w-full items-center rounded-full border border-border bg-background p-1 shadow-lg">
        <Button
          variant="ghost"
          className="h-auto min-w-0 rounded-full py-2 whitespace-normal"
          onClick={actions.restore}
        >
          {running ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin" />
          ) : (
            <WorkflowTransitionIcon className="size-4 shrink-0 text-primary" />
          )}
          <span>{t("modal.session.restore")}</span>
          {view.isRunningAll && (
            <span className="shrink-0 text-xs tabular-nums" role="status">
              {view.batchCompleted}/{view.batchTotal}
            </span>
          )}
        </Button>
        {running && (
          <Button
            className="h-auto shrink-0 rounded-full py-2"
            size="sm"
            variant="outline"
            disabled={view.isStoppingRunAll}
            onClick={actions.stopActiveTests}
          >
            {view.isStoppingRunAll
              ? t("modal.actions.stopping")
              : t("modal.session.stop")}
          </Button>
        )}
      </div>
    </div>
  )
}
