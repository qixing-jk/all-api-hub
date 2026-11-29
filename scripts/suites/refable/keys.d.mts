export interface RefableConsoleKey {
  id: number
  name: string
  [key: string]: unknown
}

export function readRefableKeys(
  request: (path: string) => Promise<unknown>,
): Promise<RefableConsoleKey[]>
export function refableConsoleRequest(
  page: import("@playwright/test").Page,
  identity: string,
): (path: string, method?: string) => Promise<unknown>

export function withDisposableRefableKey<T>(
  options: {
    name: string
    renamedName: string
    readKeys: () => Promise<RefableConsoleKey[]>
    deleteKey: (id: number) => Promise<unknown>
  },
  work: (owner: {
    markCreateAttempted: () => void
    readCreated: () => Promise<RefableConsoleKey>
  }) => Promise<T>,
): Promise<T>
