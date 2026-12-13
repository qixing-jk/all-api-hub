import { ContextCapacityPanel } from "./ContextCapacityPanel"
import { IdentityPanel } from "./IdentityPanel"
import { NeedlePanel } from "./NeedlePanel"
import { PelicanPanel } from "./PelicanPanel"
import type { SanitizedPelicanSvg } from "./pelicanSvgSanitizer"
import { QuestionAnswerPanel } from "./QuestionAnswerPanel"
import type { VerificationToolsController } from "./useVerificationTools"

export type VerificationToolsPanelProps = {
  controller: VerificationToolsController
  showPelicanPreview?: boolean
  sanitizePelicanSvg?: (svg: string) => Promise<SanitizedPelicanSvg | null>
}

/** Compose the shared tests for account, profile and webpage workspaces. */
export function VerificationToolsPanel({
  controller,
  showPelicanPreview = true,
  sanitizePelicanSvg,
}: VerificationToolsPanelProps) {
  return (
    <>
      {controller.questionAnswer ? (
        <QuestionAnswerPanel controller={controller.questionAnswer} />
      ) : null}
      {controller.identity ? (
        <IdentityPanel controller={controller.identity} />
      ) : null}
      <PelicanPanel
        controller={controller}
        showPreview={showPelicanPreview}
        sanitizeSvg={sanitizePelicanSvg}
      />
      {controller.needle && controller.contextCapacity ? (
        <NeedlePanel
          controller={controller.needle}
          runCapacity={
            controller.contextCapacity.running
              ? controller.contextCapacity.stop
              : controller.contextCapacity.run
          }
          canRunCapacity={controller.contextCapacity.canRun}
          capacityRunning={controller.contextCapacity.running}
        />
      ) : null}
      {controller.contextCapacity ? (
        <ContextCapacityPanel controller={controller.contextCapacity} />
      ) : null}
    </>
  )
}
