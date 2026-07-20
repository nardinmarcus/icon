import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyUpdateMetadata,
  compareStableSemver,
  createIndexedDbUpdatePolicyStore,
  createMemoryUpdatePolicyStore,
  hydrateUpdatePolicy,
  parseCriticalUpdateRecord,
  parseUpdateMetadata,
  type CriticalUpdateRecord,
  type UpdatePolicy,
  type UpdatePolicyStore,
} from './update-policy'

const currentVersion = '1.2.3'
const clearPolicy: UpdatePolicy = { state: 'clear' }
const oldCritical: CriticalUpdateRecord = {
  schemaVersion: 1,
  blockedAppVersion: '1.0.0',
  targetVersion: '2.0.0',
  severity: 'critical',
  discoveredAt: 123,
}

function testStore(overrides: Partial<UpdatePolicyStore> = {}): UpdatePolicyStore {
  return {
    read: vi.fn(async () => undefined),
    write: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('update metadata boundaries', () => {
  it('accepts only canonical stable x.y.z semantic versions', () => {
    expect(compareStableSemver('1.2.3', '1.2.3')).toBe(0)
    expect(compareStableSemver('1.2.4', '1.2.3')).toBe(1)
    expect(compareStableSemver('1.10.0', '1.2.999')).toBe(1)
    expect(compareStableSemver('2.0.0', '10.0.0')).toBe(-1)
    expect(compareStableSemver('999999999999999999999.0.0', '999999999999999999998.999.999')).toBe(1)

    for (const invalid of ['1.2', '1.2.3.4', '01.2.3', '1.02.3', '1.2.03', '1.2.3-beta', 'v1.2.3']) {
      expect(() => compareStableSemver(invalid, currentVersion)).toThrow()
      expect(() => compareStableSemver(currentVersion, invalid)).toThrow()
    }
  })

  it('strictly parses update metadata without retaining caller objects', () => {
    const input = { version: '2.0.0', severity: 'critical' as const }
    const parsed = parseUpdateMetadata(input)
    expect(parsed).toEqual(input)
    expect(parsed).not.toBe(input)
    expect(Object.isFrozen(parsed)).toBe(true)

    expect(() => parseUpdateMetadata({ ...input, extra: true })).toThrow()
    expect(() => parseUpdateMetadata({ version: '2.0.0', severity: 'urgent' })).toThrow()
    expect(() => parseUpdateMetadata({ version: '2.0.0' })).toThrow()
  })

  it('strictly parses only critical persistence records', () => {
    expect(parseCriticalUpdateRecord(oldCritical)).toEqual(oldCritical)
    expect(() => parseCriticalUpdateRecord({ ...oldCritical, severity: 'normal' })).toThrow()
    expect(() => parseCriticalUpdateRecord({ ...oldCritical, targetVersion: '2.0.0-beta' })).toThrow()
    expect(() => parseCriticalUpdateRecord({ ...oldCritical, discoveredAt: -1 })).toThrow()
    expect(() => parseCriticalUpdateRecord({ ...oldCritical, observedAt: 123 })).toThrow()
  })
})

describe('memory update policy store', () => {
  it('round-trips isolated records and clears them', async () => {
    const store = createMemoryUpdatePolicyStore()
    await expect(store.read()).resolves.toBeUndefined()

    await store.write(oldCritical)
    const first = await store.read() as CriticalUpdateRecord
    expect(first).toEqual(oldCritical)
    ;(first as { targetVersion: string }).targetVersion = '9.0.0'
    await expect(store.read()).resolves.toEqual(oldCritical)

    await store.clear()
    await expect(store.read()).resolves.toBeUndefined()
  })
})

describe('hydrateUpdatePolicy', () => {
  it('clears hydration when no stored critical record exists', async () => {
    const store = testStore()
    await expect(hydrateUpdatePolicy(currentVersion, store)).resolves.toEqual({ state: 'clear' })
    expect(store.clear).not.toHaveBeenCalled()
  })

  it('restores a newer stored critical update without deleting it', async () => {
    const store = testStore({ read: vi.fn(async () => oldCritical) })
    await expect(hydrateUpdatePolicy(currentVersion, store)).resolves.toEqual({
      state: 'blocked',
      reason: 'critical',
      persistence: 'stored',
      record: oldCritical,
    })
    expect(store.clear).not.toHaveBeenCalled()
  })

  it.each(['2.0.0', '2.0.1'])(
    'clears a stored target only when the current runtime %s satisfies it',
    async (runtimeVersion) => {
      const store = testStore({ read: vi.fn(async () => oldCritical) })
      await expect(hydrateUpdatePolicy(runtimeVersion, store)).resolves.toEqual({ state: 'clear' })
      expect(store.clear).toHaveBeenCalledOnce()
    },
  )

  it('fails closed for damaged records without deleting evidence', async () => {
    const store = testStore({
      read: vi.fn(async () => ({ ...oldCritical, extra: true })),
    })
    await expect(hydrateUpdatePolicy(currentVersion, store)).resolves.toEqual({
      state: 'blocked',
      reason: 'storage-error',
      persistence: 'failed',
    })
    expect(store.clear).not.toHaveBeenCalled()
  })

  it('fails closed when reading persistent state fails', async () => {
    const readFailure = testStore({ read: vi.fn(async () => { throw new Error('read failed') }) })
    await expect(hydrateUpdatePolicy(currentVersion, readFailure)).resolves.toMatchObject({
      state: 'blocked',
      reason: 'storage-error',
    })
  })

  it('treats deletion as best-effort after the runtime itself satisfies the target', async () => {
    const clearFailure = testStore({
      read: vi.fn(async () => oldCritical),
      clear: vi.fn(async () => { throw new Error('clear failed') }),
    })
    await expect(hydrateUpdatePolicy('2.0.0', clearFailure)).resolves.toEqual({ state: 'clear' })
    expect(clearFailure.clear).toHaveBeenCalledOnce()
  })

  it('rejects an invalid current runtime version before consulting storage', async () => {
    const store = testStore()
    await expect(hydrateUpdatePolicy('1.2.3-beta', store)).rejects.toThrow()
    expect(store.read).not.toHaveBeenCalled()
  })
})

describe('applyUpdateMetadata', () => {
  it('does not let normal metadata clear an existing block', async () => {
    const blocked: UpdatePolicy = {
      state: 'blocked',
      reason: 'critical',
      persistence: 'stored',
      record: oldCritical,
    }
    const store = testStore()
    const result = await applyUpdateMetadata(
      blocked,
      currentVersion,
      { version: '3.0.0', severity: 'normal' },
      store,
    )
    expect(result).toBe(blocked)
    expect(store.write).not.toHaveBeenCalled()
    expect(store.clear).not.toHaveBeenCalled()
  })

  it.each(['1.2.3', '1.2.2'])(
    'ignores a critical target %s already satisfied by the current runtime',
    async (targetVersion) => {
      const store = testStore()
      const result = await applyUpdateMetadata(
        clearPolicy,
        currentVersion,
        { version: targetVersion, severity: 'critical' },
        store,
      )
      expect(result).toBe(clearPolicy)
      expect(store.write).not.toHaveBeenCalled()
    },
  )

  it('persists a newer critical target before publishing the block', async () => {
    let finishWrite: (() => void) | undefined
    const store = testStore({
      write: vi.fn(() => new Promise<void>((resolve) => { finishWrite = resolve })),
    })
    let settled = false
    const result = applyUpdateMetadata(
      clearPolicy,
      currentVersion,
      { version: '1.3.0', severity: 'critical' },
      store,
      () => 456,
    ).then((policy) => {
      settled = true
      return policy
    })

    await Promise.resolve()
    expect(store.write).toHaveBeenCalledWith({
      schemaVersion: 1,
      blockedAppVersion: currentVersion,
      targetVersion: '1.3.0',
      severity: 'critical',
      discoveredAt: 456,
    })
    expect(settled).toBe(false)
    finishWrite?.()
    await expect(result).resolves.toEqual({
      state: 'blocked',
      reason: 'critical',
      persistence: 'stored',
      record: {
        schemaVersion: 1,
        blockedAppVersion: currentVersion,
        targetVersion: '1.3.0',
        severity: 'critical',
        discoveredAt: 456,
      },
    })
  })

  it('does not downgrade an already known higher critical target', async () => {
    const blocked: UpdatePolicy = {
      state: 'blocked',
      reason: 'critical',
      persistence: 'stored',
      record: { ...oldCritical, targetVersion: '3.0.0' },
    }
    const store = testStore()
    const result = await applyUpdateMetadata(
      blocked,
      currentVersion,
      { version: '2.0.0', severity: 'critical' },
      store,
    )
    expect(result).toBe(blocked)
    expect(store.write).not.toHaveBeenCalled()
  })

  it('blocks the current session when a critical record cannot be persisted', async () => {
    const store = testStore({ write: vi.fn(async () => { throw new Error('quota') }) })
    await expect(applyUpdateMetadata(
      clearPolicy,
      currentVersion,
      { version: '1.3.0', severity: 'critical' },
      store,
      () => 789,
    )).resolves.toEqual({
      state: 'blocked',
      reason: 'critical',
      persistence: 'failed',
      record: {
        schemaVersion: 1,
        blockedAppVersion: currentVersion,
        targetVersion: '1.3.0',
        severity: 'critical',
        discoveredAt: 789,
      },
    })
  })

  it('rejects malformed metadata without touching persistence', async () => {
    const store = testStore()
    await expect(applyUpdateMetadata(
      clearPolicy,
      currentVersion,
      { version: '1.3.0', severity: 'critical', extra: true },
      store,
    )).rejects.toThrow()
    expect(store.write).not.toHaveBeenCalled()
    expect(store.clear).not.toHaveBeenCalled()
  })
})

type FakeIndexedDb = Readonly<{
  factory: IDBFactory
  databaseNames: string[]
  storeNames: string[]
  keys: IDBValidKey[]
  modes: IDBTransactionMode[]
  close: ReturnType<typeof vi.fn>
}>

function createFakeIndexedDb(): FakeIndexedDb {
  let created = false
  let stored: unknown
  const databaseNames: string[] = []
  const storeNames: string[] = []
  const keys: IDBValidKey[] = []
  const modes: IDBTransactionMode[] = []
  const close = vi.fn()

  const database = {
    objectStoreNames: { contains: (name: string) => created && name === 'policy' },
    createObjectStore(name: string) {
      created = true
      storeNames.push(name)
      return {} as IDBObjectStore
    },
    transaction(name: string, mode: IDBTransactionMode) {
      storeNames.push(name)
      modes.push(mode)
      const transaction: Partial<IDBTransaction> = { error: null }
      const finish = <T>(result: T): IDBRequest<T> => {
        const request: Partial<IDBRequest<T>> = { result, error: null }
        queueMicrotask(() => {
          request.onsuccess?.call(request as IDBRequest<T>, new Event('success'))
          transaction.oncomplete?.call(transaction as IDBTransaction, new Event('complete'))
        })
        return request as IDBRequest<T>
      }
      transaction.objectStore = () => ({
        get(key: IDBValidKey) {
          keys.push(key)
          return finish(stored)
        },
        put(value: unknown, key?: IDBValidKey) {
          if (key !== undefined) keys.push(key)
          stored = structuredClone(value)
          return finish(key ?? 1)
        },
        delete(key: IDBValidKey) {
          keys.push(key)
          stored = undefined
          return finish(undefined)
        },
      }) as IDBObjectStore
      return transaction as IDBTransaction
    },
    close,
  } as unknown as IDBDatabase

  const factory = {
    open(name: string, version?: number) {
      databaseNames.push(`${name}@${version ?? ''}`)
      const request: Partial<IDBOpenDBRequest> = { result: database, error: null }
      queueMicrotask(() => {
        if (!created) request.onupgradeneeded?.call(
          request as IDBOpenDBRequest,
          new Event('upgradeneeded') as IDBVersionChangeEvent,
        )
        request.onsuccess?.call(request as IDBOpenDBRequest, new Event('success'))
      })
      return request as IDBOpenDBRequest
    },
  } as unknown as IDBFactory

  return { factory, databaseNames, storeNames, keys, modes, close }
}

describe('IndexedDB update policy store', () => {
  it('uses the independent database, store, and critical-update key', async () => {
    const fake = createFakeIndexedDb()
    const store = createIndexedDbUpdatePolicyStore(fake.factory)

    await store.write(oldCritical)
    await expect(store.read()).resolves.toEqual(oldCritical)
    await store.clear()
    await expect(store.read()).resolves.toBeUndefined()

    expect(fake.databaseNames).toEqual(Array(4).fill('icon-update-policy@1'))
    expect(fake.storeNames).toEqual(['policy', 'policy', 'policy', 'policy', 'policy'])
    expect(fake.keys).toEqual(Array(4).fill('critical-update'))
    expect(fake.modes).toEqual(['readwrite', 'readonly', 'readwrite', 'readonly'])
    expect(fake.close).toHaveBeenCalledTimes(4)
  })

  it('can be created without a factory and reports unavailable storage on use', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const store = createIndexedDbUpdatePolicyStore()
    await expect(store.read()).rejects.toThrow('unavailable')
    await expect(store.write(oldCritical)).rejects.toThrow('unavailable')
    await expect(store.clear()).rejects.toThrow('unavailable')
  })
})
