# cc-switch-export Specification

## Purpose
Define requirements for exporting an All API Hub account token or API credential profile into CC Switch, including per-app API-format selection, deeplink payloads, compatibility guidance, and protocol-aware endpoint defaults.

## Requirements
### Requirement: CC Switch export exposes all supported target apps

The system SHALL present a shared CC Switch export dialog for account-token and API-credential-profile exports that allows selecting any supported CC Switch provider app identifier.

Supported target apps MUST include `claude`, `claude-desktop`, `codex`, `gemini`, `agy`, `pi`, `mcode`, `kimi`, `dsh`, `omp`, `grokbuild`, `hermes`, `opencode`, and `openclaw`.

#### Scenario: Key Management export shows the full app list
- **WHEN** the user opens the CC Switch export dialog from a Key Management token action
- **THEN** the app selector shows every supported CC Switch target app

#### Scenario: API credential profile export reuses the same app list
- **WHEN** the user opens the CC Switch export dialog from API Credential Profiles
- **THEN** the app selector shows the same supported app list as the Key Management export flow

### Requirement: CC Switch export selects a supported API format

The export dialog MUST show only API formats supported by the selected target app and preselect that app's CC Switch default. Apps supporting one format MUST show the fixed format without a selector. Each selectable format option MUST identify its protocol family, whether it is the app default, and whether it connects directly, uses local routing, or creates a model-mapping card. The format selector MUST keep the selected format name readable in compact dialog widths and visually distinguish protocol families.

When the app changes, the selected format MUST remain selected if the new app supports it, otherwise it MUST change to the new app default. Opening the dialog or changing its credential source MUST restore the default app and format.

#### Scenario: Default formats are selected per target app
- **WHEN** the user opens the dialog or selects another target app
- **THEN** the app's CC Switch default format is selected unless the previous format is also supported by that app

#### Scenario: Single-format app displays its fixed format
- **WHEN** the user selects Gemini CLI or Antigravity
- **THEN** the dialog displays Gemini Native without a format selector

### Requirement: CC Switch export includes the selected format in its deeplink

When the user confirms a CC Switch export, the system MUST generate a `ccswitch://v1/import` provider deeplink that includes the selected supported app identifier together with the resolved provider name, homepage, endpoint, and API key.

The deeplink MUST include the selected format as `apiFormat`, including when it matches the app default. Calls that omit an API format MUST preserve the previous deeplink shape. Optional model and notes fields MAY be included when the user provides them.

If the selected app identifier or app-format combination is unsupported, the system MUST reject the export instead of opening a deeplink.

The service MUST require a model for Pi, MiniMax Code, Kimi Code, DeepSeek Harness, and Oh My Pi, and for Claude Desktop when its format is not Anthropic.

#### Scenario: Export includes the selected API format
- **WHEN** the user selects an app and API format and submits the export
- **THEN** the deeplink includes the selected `app` and URL-encoded `apiFormat`
- **AND** the deeplink includes the resolved provider name, homepage, endpoint, and API key fields

#### Scenario: Calls without a format preserve the old payload
- **WHEN** an existing caller submits an export without `apiFormat`
- **THEN** the generated deeplink omits `apiFormat`

#### Scenario: Invalid app-format combination is rejected
- **WHEN** a caller supplies a format unsupported by the selected app
- **THEN** the export shows actionable feedback and does not open a deeplink

### Requirement: CC Switch compatibility guidance reflects the selected format

The dialog MUST describe the selected format's import result, local-routing requirement, model requirement, and minimum CC Switch version where applicable. Non-default formats MUST state that CC Switch v4.0.10 or later is required and older versions import using the app default. Claude Desktop non-Anthropic formats MUST describe the model-mapping card and require a model. Hermes name normalization MUST be explained beside the name field. The dialog MUST NOT state that OpenCode or OpenClaw cannot receive API formats through external import.

#### Scenario: Non-native Claude Code format requires routing
- **WHEN** the user selects a non-Anthropic format for Claude Code
- **THEN** the dialog explains that local routing is required and shows the compatible CC Switch version floor

#### Scenario: Claude Desktop non-Anthropic format requires a model
- **WHEN** the user selects a non-Anthropic format for Claude Desktop
- **THEN** export remains disabled until a model is entered and the dialog explains the mapping card and local routing

#### Scenario: Hermes name guidance appears beside the name
- **WHEN** the user selects Hermes
- **THEN** the name field explains that the imported name is normalized to lowercase letters, numbers, and hyphens

### Requirement: CC Switch export derives endpoint defaults from app and format

The system SHALL derive the default endpoint field from the selected API format and account or profile protocol URLs.

Anthropic formats MUST use an Anthropic protocol root, preferring the source's Anthropic base URL; OpenCode MUST use a versioned Anthropic endpoint. OpenAI Chat Completions and Responses MUST use a versioned OpenAI-compatible endpoint. Gemini Native MUST use a Google protocol root for Gemini CLI and Antigravity and a versioned Google endpoint for other apps.

Once the user manually edits the endpoint field, the system MUST preserve that custom endpoint during later app or format changes in the same dialog session. The dialog MUST provide an action that restores the recommended endpoint.

#### Scenario: Format changes update an automatic endpoint
- **WHEN** the user changes the selected API format and has not manually edited the endpoint
- **THEN** the endpoint changes to the recommended root or versioned mount for the selected app and format

#### Scenario: Custom endpoint survives later changes
- **WHEN** the user manually edits the endpoint and changes the app or format
- **THEN** the custom endpoint value is preserved

#### Scenario: User restores the recommended endpoint
- **WHEN** the user chooses to use the recommended endpoint after a manual edit
- **THEN** the endpoint is restored for the currently selected app and format
