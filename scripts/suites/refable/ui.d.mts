export interface RefableUiSuiteOptions {
  context: unknown
  extensionId: string
  serviceWorker: unknown
  identity: string
  evidenceDir: string
}

export function runRefableReadOnlyUi(
  options: RefableUiSuiteOptions,
): Promise<{ ok: true; screenshots: string[] }>

export function runRefableKeyLifecycle(
  options: RefableUiSuiteOptions & { groupId?: string },
): Promise<{ ok: true; screenshots: string[] }>
