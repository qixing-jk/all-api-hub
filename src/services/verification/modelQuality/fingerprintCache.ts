import { FINGERPRINT_DATABASE_NAME } from "~/services/core/storageKeys"

const STORE = "banks"

export interface FingerprintSnapshot {
  bytes: ArrayBuffer
  fetchedAt: number
}

/** An extension-origin database shared by the worker, options page and popup. */
async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(FINGERPRINT_DATABASE_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** The key is a fixed public file URL, never the requested model or API endpoint. */
export async function readFingerprint(
  url: string,
): Promise<FingerprintSnapshot | undefined> {
  const db = await openDatabase()
  try {
    return await new Promise<FingerprintSnapshot | undefined>(
      (resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(url)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      },
    )
  } finally {
    db.close()
  }
}

/** Compare within the same IndexedDB transaction so a slower download cannot overwrite a newer one. */
export async function saveFingerprint(
  url: string,
  snapshot: FingerprintSnapshot,
) {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite")
      const store = tx.objectStore(STORE)
      const read = store.get(url)
      read.onsuccess = () => {
        const previous = read.result?.fetchedAt
        if (!(previous > snapshot.fetchedAt && previous <= Date.now())) {
          store.put(snapshot, url)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
