import { ChevronDown, ChevronUp } from "lucide-react"
import React from "react"
import { useTranslation } from "react-i18next"

import { IconButton } from "~/components/ui"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import type { ProductAnalyticsScopedActionConfig } from "~/services/productAnalytics/actionConfig"

interface ModelItemExpandButtonProps {
  isExpanded: boolean
  onToggleExpand: () => void
  analyticsAction?: ProductAnalyticsScopedActionConfig
}

export const ModelItemExpandButton: React.FC<ModelItemExpandButtonProps> = ({
  isExpanded,
  onToggleExpand,
  analyticsAction,
}) => {
  const { t } = useTranslation("modelList")
  return (
    <IconButton
      variant="ghost"
      size="sm"
      className="ms-auto"
      onClick={onToggleExpand}
      title={isExpanded ? t("collapseDetails") : t("expandDetails")}
      aria-label={isExpanded ? t("collapseDetails") : t("expandDetails")}
      aria-expanded={isExpanded}
      data-testid={MODEL_LIST_TEST_IDS.modelExpandButton}
      analyticsAction={analyticsAction}
    >
      {isExpanded ? (
        <ChevronUp className="h-4 w-4" />
      ) : (
        <ChevronDown className="h-4 w-4" />
      )}
    </IconButton>
  )
}
