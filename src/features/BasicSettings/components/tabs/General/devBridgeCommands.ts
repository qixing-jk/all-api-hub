export const DEFAULT_COMMAND_FORMAT = "PowerShell"

export const PASSWORD_SNIPPETS = {
  [DEFAULT_COMMAND_FORMAT]:
    '$env:AAH_DEV_BRIDGE_TOKEN = Read-Host "Bridge password" -MaskInput',
  Bash: 'read -rs -p "Bridge password: " AAH_DEV_BRIDGE_TOKEN\nexport AAH_DEV_BRIDGE_TOKEN',
  MCP: JSON.stringify(
    { env: { AAH_DEV_BRIDGE_TOKEN: "<your-bridge-password>" } },
    null,
    2,
  ),
}
