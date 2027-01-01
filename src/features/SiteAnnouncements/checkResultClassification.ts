import { t } from "~/utils/i18n/core"

const persistedExpiredRefreshTokenPhrases = [
  ["refresh token", ["no longer renew", "expired", "invalid"]],
  ["aktualisierungstoken", ["nicht mehr erneuern"]],
  ["token de renovación", ["ya no puede renovar"]],
  ["リフレッシュトークン", ["更新できません"]],
  ["token de renovação", ["não pode mais renovar"]],
  ["токен обновления", ["больше не может возобновлять"]],
  ["mã làm mới", ["không còn gia hạn được"]],
] as const
const persistedExpiredRefreshTokenExactMessages = [
  "刷新令牌已无法续期",
  "更新權杖已無法續期",
]
const persistedIndependentSessionPhrases = [
  ["signing key", ["unavailable"]],
  ["signaturschlüssel", ["nicht verfügbar"]],
  ["clave de firma", ["no está disponible"]],
  ["chave de assinatura", ["não está disponível"]],
  ["ключ подписи", ["недоступен"]],
  ["khóa ký", ["không có"]],
] as const
const persistedIndependentSessionExactMessages = [
  "署名鍵を利用できません",
  "không có khóa ký",
  "签名密钥不可用",
  "簽署金鑰無法使用",
]

type PersistedPhrasePattern = readonly [string, readonly string[]]

/** Preserve legacy phrase order while avoiding unbounded regex backtracking. */
function hasPersistedPhrase(
  message: string,
  exactMessages: readonly string[],
  phrases: readonly PersistedPhrasePattern[],
) {
  const normalized = message.toLowerCase()
  return (
    exactMessages.some((phrase) => normalized.includes(phrase)) ||
    phrases.some(([prefix, suffixes]) => {
      const prefixStart = normalized.indexOf(prefix)
      if (prefixStart < 0) return false
      const suffixStart = prefixStart + prefix.length
      return suffixes.some(
        (suffix) => normalized.indexOf(suffix, suffixStart) >= 0,
      )
    })
  )
}
const persistedLoginRequiredMessage =
  /sign in to the sub2api website|melde dich auf der sub2api-website an|inicia sesión en el sitio de sub2api|sub2api のウェブサイトにログイン|entre no site do sub2api|войдите на веб-сайт sub2api|đăng nhập trên trang web sub2api|请登录 sub2api 网站|請登入 sub2api 網站/i
const persistedBrowserProofLoginRequiredMessage =
  /the extension could not sign this request with the current website session|die erweiterung konnte diese anfrage nicht mit der aktuellen website-sitzung signieren|la extensión no pudo firmar esta solicitud con la sesión actual del sitio|現在のサイトセッションを使ってリクエストに署名できませんでした|a extensão não conseguiu assinar esta solicitação com a sessão atual do site|расширению не удалось подписать запрос с текущим сеансом сайта|tiện ích không thể ký yêu cầu này bằng phiên hiện tại trên trang web|扩展无法用当前网站会话完成请求签名|擴充功能無法使用目前的網站工作階段完成請求簽章/i
const localizedRequestFailedStatusMessage =
  /^(?:request failed|anfrage fehlgeschlagen|la solicitud falló|リクエストに失敗しました|requisição falhou|запрос не выполнен|yêu cầu thất bại|请求失败|請求失敗)[:：]\s*(\d{3})$/i
const httpStatus401Message =
  /\b(?:http(?:\s+status(?:\s+code)?)?\s*(?:[:#-]\s*)?401|(?:request|response|server|upstream)\s+(?:failed|returned|responded(?:\s+with)?)\s*(?:[:#-]\s*)?(?:status(?:\s+code)?\s*)?401)\b/i
const httpGatewayStatusMessage =
  /\b(?:http\s*(?:[:#-]\s*)?(?:52\d|530)|(?:request|response|server|upstream)\s+(?:failed|returned|responded(?:\s+with)?)\s*(?:[:#-]\s*)?(?:status(?:\s+code)?\s*)?(?:52\d|530))\b/i

/** Old checks only stored display text. Keep unrecognized errors out of smart retry. */
export function announcementFailureReason(message = "") {
  const error = message.trim()
  const localizedRequestStatus =
    localizedRequestFailedStatusMessage.exec(error)?.[1]
  if (
    error === t("messages:sub2api.refreshTokenInvalid") ||
    hasPersistedPhrase(
      error,
      persistedExpiredRefreshTokenExactMessages,
      persistedExpiredRefreshTokenPhrases,
    ) ||
    /刷新令牌已无法续期|refresh token (?:can no longer renew|expired|invalid)|invalid refresh token/i.test(
      error,
    )
  )
    return "expired"
  if (
    error === t("messages:sub2api.loginRequired") ||
    error === t("messages:errors.api.browserProofLoginRequired") ||
    error === t("messages:sub2api.independentSessionRequired") ||
    persistedBrowserProofLoginRequiredMessage.test(error) ||
    persistedLoginRequiredMessage.test(error) ||
    hasPersistedPhrase(
      error,
      persistedIndependentSessionExactMessages,
      persistedIndependentSessionPhrases,
    ) ||
    httpStatus401Message.test(error) ||
    localizedRequestStatus === "401" ||
    /请登录 Sub2API|sign in to the Sub2API website|not logged in|\bunauthorized\b/i.test(
      error,
    )
  )
    return "login"
  if (/token refresh failed|failed to refresh token/i.test(error))
    return "refresh"
  if (
    httpGatewayStatusMessage.test(error) ||
    (localizedRequestStatus !== undefined &&
      (/^52\d$/.test(localizedRequestStatus) ||
        localizedRequestStatus === "530"))
  )
    return "gateway"
  return "unknown"
}

/** Only known transient failures qualify for the one-click action. */
export function classifyAnnouncementCheckFailure(message?: string) {
  const reason = announcementFailureReason(message)
  if (reason === "expired" || reason === "login") return "auth"
  return reason === "unknown" ? "unknown" : "retry"
}
