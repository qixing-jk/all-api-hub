import type { ReactElement } from "react"

import { render } from "~~/tests/test-utils/render"

/** Model list fixtures supply display settings and should not load extension preferences. */
export function renderModelList(ui: ReactElement) {
  return render(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
}
