import { z } from 'zod'

const DATABASE_NAME = 'icon-update-policy'
const DATABASE_VERSION = 1
const STORE_NAME = 'policy'
const CRITICAL_UPDATE_KEY = 'critical-update'

const stableSemverSchema = z.string().regex(
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
  'Expected a stable semantic version in x.y.z form.',
)

export const updateMetadataSchema = z.object({
  version: stableSemverSchema,
  severity: z.enum(['normal', 'critical']),
}).strict()

export const criticalUpdateRecordSchema = z.object({
  schemaVersion: z.literal(1),
  blockedAppVersion: stableSemverSchema,
  targetVersion: stableSemverSchema,
  severity: z.literal('critical'),
  discoveredAt: z.number().int().nonnegative(),
}).strict()

export type UpdateMetadata = Readonly<z.infer<typeof updateMetadataSchema>>
export type CriticalUpdateRecord = Readonly<z.infer<typeof criticalUpdateRecordSchema>>

export type UpdatePolicy = Readonly<
  | { state: 'hydrating' }
  | { state: 'clear' }
  | {
    state: 'blocked'
    reason: 'critical'
    persistence: 'stored' | 'failed'
    record: CriticalUpdateRecord
  }
  | {
    state: 'blocked'
    reason: 'storage-error'
    persistence: 'failed'
  }
>

export type UpdatePolicyStore = Readonly<{
  read(): Promise<unknown | undefined>
  write(record: CriticalUpdateRecord): Promise<void>
  clear(): Promise<void>
}>

export function parseUpdateMetadata(value: unknown): UpdateMetadata {
  return Object.freeze(updateMetadataSchema.parse(value))
}

export function parseCriticalUpdateRecord(value: unknown): CriticalUpdateRecord {
  return Object.freeze(criticalUpdateRecordSchema.parse(value))
}

function semverParts(value: string): readonly [bigint, bigint, bigint] {
  const parsed = stableSemverSchema.parse(value)
  const parts = parsed.split('.')
  return [BigInt(parts[0]), BigInt(parts[1]), BigInt(parts[2])]
}

export function compareStableSemver(left: string, right: string): -1 | 0 | 1 {
  const leftParts = semverParts(left)
  const rightParts = semverParts(right)
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] < rightParts[index]) return -1
    if (leftParts[index] > rightParts[index]) return 1
  }
  return 0
}

export function createMemoryUpdatePolicyStore(initialRecord?: unknown): UpdatePolicyStore {
  let stored = initialRecord
  return Object.freeze({
    async read() {
      return stored === undefined ? undefined : structuredClone(stored)
    },
    async write(record) {
      stored = structuredClone(parseCriticalUpdateRecord(record))
    },
    async clear() {
      stored = undefined
    },
  })
}

export function createIndexedDbUpdatePolicyStore(factory?: IDBFactory): UpdatePolicyStore {
  function open(): Promise<IDBDatabase> {
    const selectedFactory = factory ?? (
      typeof globalThis.indexedDB === 'undefined' ? undefined : globalThis.indexedDB
    )
    if (!selectedFactory) return Promise.reject(new Error('Update policy storage is unavailable.'))
    return new Promise((resolve, reject) => {
      const request = selectedFactory.open(DATABASE_NAME, DATABASE_VERSION)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Update policy storage could not be opened.'))
    })
  }

  async function request<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode)
        const databaseRequest = operation(transaction.objectStore(STORE_NAME))
        let succeeded = false
        let result: T
        let failure: DOMException | Error | undefined

        databaseRequest.onsuccess = () => {
          succeeded = true
          result = databaseRequest.result
        }
        databaseRequest.onerror = () => {
          failure = databaseRequest.error ?? new Error('Update policy storage request failed.')
        }
        transaction.onerror = () => {
          failure ??= transaction.error ?? new Error('Update policy storage transaction failed.')
        }
        transaction.onabort = () => reject(
          transaction.error ?? failure ?? new Error('Update policy storage transaction was aborted.'),
        )
        transaction.oncomplete = () => {
          if (succeeded) resolve(result)
          else reject(failure ?? new Error('Update policy storage transaction completed without a successful request.'))
        }
      })
    } finally {
      database.close()
    }
  }

  return Object.freeze({
    async read() {
      return request<unknown | undefined>('readonly', (store) => store.get(CRITICAL_UPDATE_KEY))
    },
    async write(record) {
      const captured = parseCriticalUpdateRecord(record)
      await request<IDBValidKey>('readwrite', (store) => store.put(captured, CRITICAL_UPDATE_KEY))
    },
    async clear() {
      await request<undefined>('readwrite', (store) => store.delete(CRITICAL_UPDATE_KEY))
    },
  })
}

const clearPolicy: UpdatePolicy = Object.freeze({ state: 'clear' })
const storageErrorPolicy: UpdatePolicy = Object.freeze({
  state: 'blocked',
  reason: 'storage-error',
  persistence: 'failed',
})

function criticalPolicy(
  record: CriticalUpdateRecord,
  persistence: 'stored' | 'failed',
): UpdatePolicy {
  return Object.freeze({
    state: 'blocked',
    reason: 'critical',
    persistence,
    record: parseCriticalUpdateRecord(record),
  })
}

export async function hydrateUpdatePolicy(
  currentVersion: string,
  store: UpdatePolicyStore,
): Promise<UpdatePolicy> {
  compareStableSemver(currentVersion, currentVersion)

  let stored: unknown
  try {
    stored = await store.read()
  } catch {
    return storageErrorPolicy
  }
  if (stored === undefined) return clearPolicy

  let record: CriticalUpdateRecord
  try {
    record = parseCriticalUpdateRecord(stored)
  } catch {
    return storageErrorPolicy
  }

  if (compareStableSemver(currentVersion, record.targetVersion) < 0) return criticalPolicy(record, 'stored')

  try {
    await store.clear()
  } catch {
    // This runtime already satisfies the target. Deletion is cleanup, not a safety gate.
  }
  return clearPolicy
}

export async function applyUpdateMetadata(
  currentPolicy: UpdatePolicy,
  currentVersion: string,
  metadata: unknown,
  store: UpdatePolicyStore,
  now: () => number = Date.now,
): Promise<UpdatePolicy> {
  compareStableSemver(currentVersion, currentVersion)
  const parsed = parseUpdateMetadata(metadata)
  if (parsed.severity === 'normal' || compareStableSemver(parsed.version, currentVersion) <= 0) {
    return currentPolicy
  }
  if (
    currentPolicy.state === 'blocked'
    && currentPolicy.reason === 'critical'
    && compareStableSemver(currentPolicy.record.targetVersion, parsed.version) >= 0
  ) return currentPolicy

  const record = parseCriticalUpdateRecord({
    schemaVersion: 1,
    blockedAppVersion: currentVersion,
    targetVersion: parsed.version,
    severity: 'critical',
    discoveredAt: now(),
  })
  try {
    await store.write(record)
    return criticalPolicy(record, 'stored')
  } catch {
    return criticalPolicy(record, 'failed')
  }
}
