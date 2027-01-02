# Duplicate channel confirmation

## Goal

When importing an API credential that matches an existing managed-site channel, show the possible duplicate clearly and let the user inspect useful available channel details before deciding to cancel or continue adding.

## Considered approaches and owner choice

- **A, right-side details drawer.** Keep the warning visible and open a separate read-only details surface for the matching channel.
- **B, inline expansion.** Expand the warning to show channel details in place.
- **C, side-by-side comparison.** Compare the imported credential with the existing channel in a denser dialog.

The owner selected **A**. The drawer should make useful channel information available and may reuse the managed-channel detail presentation.

## Scope and boundaries

- Keep duplicate detection and the existing cancel, continue, and create behavior.
- Show the shared managed-channel detail fields and safe model mappings where available.
- Keep gateway navigation and accessible names.
- Do not display API keys, secrets, override values, or raw JSON.
- Keep the flow read-only until the user continues to the existing create form.
