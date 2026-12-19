export const COMMAND_FORMAT = {
  Git: "Git",
  Pnpm: "pnpm",
  Node: "node",
  PowerShell: "PowerShell",
  Bash: "Bash",
  Mcp: "MCP",
  Agent: "Agent JSON",
} as const

export const PASSWORD_SNIPPETS = {
  [COMMAND_FORMAT.PowerShell]:
    '$env:AAH_DEV_BRIDGE_TOKEN = Read-Host "Bridge password" -MaskInput',
  [COMMAND_FORMAT.Bash]:
    'IFS= read -rs -p "Bridge password: " AAH_DEV_BRIDGE_TOKEN\nexport AAH_DEV_BRIDGE_TOKEN',
  [COMMAND_FORMAT.Mcp]: JSON.stringify(
    { env: { AAH_DEV_BRIDGE_TOKEN: "<your-bridge-password>" } },
    null,
    2,
  ),
}

/** Build both shell commands and the agent summary from the same single reference. */
export function readAccountCommands(summary: {
  installationId: string
  accountRef: number
  grantId: string
  expiresAt: number | null
  siteType?: string
}) {
  const invocation = `node scripts/dev-bridge/verify-account.mjs --installation-id ${summary.installationId} --account-ref ${summary.accountRef} --grant-id ${summary.grantId}`
  return {
    [COMMAND_FORMAT.PowerShell]: `${PASSWORD_SNIPPETS.PowerShell}\ntry { ${invocation} } finally { Remove-Item Env:AAH_DEV_BRIDGE_TOKEN }`,
    [COMMAND_FORMAT.Bash]: `${PASSWORD_SNIPPETS.Bash}\n${invocation}\nunset AAH_DEV_BRIDGE_TOKEN`,
    [COMMAND_FORMAT.Agent]: JSON.stringify(summary, null, 2),
  }
}
