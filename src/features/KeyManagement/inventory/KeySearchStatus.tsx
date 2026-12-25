import { useTranslation } from "react-i18next"

import { InlineMessage, NoticeActionButton } from "~/components/ui"

/** Never echo the search text, secret or provider errors. */
export function KeySearchStatus({
  pending,
  incomplete,
  canSearchAll,
  searchAll,
}: {
  pending: boolean
  incomplete: boolean
  canSearchAll: boolean
  searchAll: () => void
}) {
  const { t } = useTranslation("keyManagement")
  if (!pending && !incomplete) return null
  return (
    <InlineMessage
      role="status"
      tone={pending ? "info" : "warning"}
      className="mb-density-2"
    >
      <span>
        {pending ? t("searchChecking") : t("searchIncomplete")}{" "}
        {incomplete && canSearchAll && !pending ? (
          <NoticeActionButton onClick={searchAll}>
            {t("searchRetryUnchecked")}
          </NoticeActionButton>
        ) : null}
      </span>
    </InlineMessage>
  )
}
