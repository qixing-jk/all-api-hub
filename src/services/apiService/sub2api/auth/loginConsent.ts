import { GENIUS_PROGRAMMER_CONSOLE_ORIGIN } from "~/constants/deploymentApiOrigins"
import {
  findPasswordLoginForm,
  isVisiblePasswordControl,
} from "~/services/accountLogin/passwordForm"
import { sleep } from "~/utils/core/async"

const REGION_PROMPT_SELECTOR =
  '[role="dialog"][aria-labelledby="service-region-restriction-title"]'

/** Use the console's native controls once and let Vue commit the declaration. */
export async function acceptGeniusProgrammerRegionPrompt(): Promise<boolean> {
  if (
    location.origin !== GENIUS_PROGRAMMER_CONSOLE_ORIGIN ||
    !/^\/login\/?$/.test(location.pathname)
  )
    return true

  const deadline = Date.now() + 2_000
  let checked = false
  let submitted = false
  while (Date.now() < deadline) {
    const dialog = document.querySelector<HTMLElement>(REGION_PROMPT_SELECTOR)
    if (!dialog || !isVisiblePasswordControl(dialog)) {
      // The console may disable the form before mounting its prompt.
      const fields = findPasswordLoginForm()
      if (
        submitted ||
        (fields && !fields.password.disabled && !fields.identity.disabled)
      )
        return true
    } else if (!submitted) {
      const checkbox = dialog.querySelector<HTMLInputElement>(
        'input[type="checkbox"][data-testid="service-region-restriction-checkbox"]',
      )
      const confirm = dialog.querySelector<HTMLButtonElement>(
        'button[type="button"][data-testid="service-region-restriction-confirm"]',
      )
      if (!checkbox || !confirm) return false
      if (!checkbox.checked && !checkbox.disabled && !checked) {
        checkbox.click()
        checked = true
      } else if (checkbox.checked && !confirm.disabled) {
        confirm.click()
        submitted = true
      }
    }
    await sleep(50)
  }
  return !document.querySelector(REGION_PROMPT_SELECTOR)
}
