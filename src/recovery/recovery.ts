import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { sha256Hex } from '../export/artifact'
import { isolateProject } from '../model/project'
import { openIconProject, saveIconProject, type ProjectOpenResult } from '../project-file/icon-project'
import type { ProjectDocument } from '../model/types'
import type { SafeSvgDecoder } from '../import/safe-svg'

const RECORD_ID = 'current-project'
const DATABASE_NAME = 'icon-recovery'
const STORE_NAME = 'snapshots'
const PERSISTENT_UNAVAILABLE_MESSAGE = 'Persistent recovery is unavailable.'
const CHECKPOINT_WRITE_FAILED_MESSAGE = 'The recovery checkpoint could not be written.'
const CHECKPOINT_READBACK_FAILED_MESSAGE = 'The recovery checkpoint could not be verified.'

export type RecoveryRecord = Readonly<{
  id: typeof RECORD_ID
  formatVersion: 1
  updatedAt: number
  byteLength: number
  sha256: string
  bytes: Uint8Array
}>

export type RecoveryBackend = Readonly<{
  get(id: string): Promise<RecoveryRecord | undefined>
  put(record: RecoveryRecord): Promise<void>
  delete(id: string): Promise<void>
}>

export type RecoveryOutcome = Readonly<{
  mode: 'indexeddb' | 'memory'
  warning?: string
}>

export type RecoveryLoadOutcome = RecoveryOutcome & Readonly<{
  project?: ProjectOpenResult
}>

export type RecoveryCheckpointResult = Readonly<
  | { ok: true; mode: 'indexeddb'; sha256: string }
  | {
    ok: false
    reason: 'persistent-unavailable' | 'write-failed' | 'readback-mismatch'
    message: string
  }
>

export function createMemoryRecoveryBackend(): RecoveryBackend {
  const records = new Map<string, RecoveryRecord>()
  return Object.freeze({
    async get(id) {
      const record = records.get(id)
      return record ? { ...record, bytes: record.bytes.slice() } : undefined
    },
    async put(record) {
      records.set(record.id, { ...record, bytes: record.bytes.slice() })
    },
    async delete(id) {
      records.delete(id)
    },
  })
}

export function createIndexedDbRecoveryBackend(factory: IDBFactory): RecoveryBackend {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = factory.open(DATABASE_NAME, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'))
    })
  }

  async function request<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode)
        const databaseRequest = operation(transaction.objectStore(STORE_NAME))
        let requestSucceeded = false
        let result: T
        let requestError: DOMException | Error | undefined
        databaseRequest.onsuccess = () => {
          requestSucceeded = true
          result = databaseRequest.result
        }
        databaseRequest.onerror = () => {
          requestError = databaseRequest.error ?? new Error('IndexedDB request failed.')
        }
        transaction.onerror = () => {
          requestError ??= transaction.error ?? new Error('IndexedDB transaction failed.')
        }
        transaction.onabort = () => reject(
          transaction.error ?? requestError ?? new Error('IndexedDB transaction was aborted.'),
        )
        transaction.oncomplete = () => {
          if (requestSucceeded) resolve(result)
          else reject(requestError ?? new Error('IndexedDB transaction completed without a successful request.'))
        }
      })
    } finally {
      database.close()
    }
  }

  return Object.freeze({
    async get(id) {
      const value = await request<RecoveryRecord | undefined>('readonly', (store) => store.get(id))
      return value ? { ...value, bytes: Uint8Array.from(value.bytes) } : undefined
    },
    async put(record) {
      await request<IDBValidKey>('readwrite', (store) => store.put({ ...record, bytes: record.bytes.slice() }))
    },
    async delete(id) {
      await request<undefined>('readwrite', (store) => store.delete(id))
    },
  })
}

function defaultPrimaryBackend(): RecoveryBackend | undefined {
  return typeof globalThis.indexedDB === 'undefined' ? undefined : createIndexedDbRecoveryBackend(globalThis.indexedDB)
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (ArrayBuffer.isView(left) || ArrayBuffer.isView(right)) {
    if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right) || left.constructor !== right.constructor) return false
    return sameBytes(
      new Uint8Array(left.buffer, left.byteOffset, left.byteLength),
      new Uint8Array(right.buffer, right.byteOffset, right.byteLength),
    )
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((value, index) => sameValue(value, right[index]))
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  const leftRecord = left as Readonly<Record<string, unknown>>
  const rightRecord = right as Readonly<Record<string, unknown>>
  const leftKeys = Object.keys(leftRecord)
  const rightKeys = Object.keys(rightRecord)
  return leftKeys.length === rightKeys.length && leftKeys.every((key) => (
    Object.prototype.hasOwnProperty.call(rightRecord, key) && sameValue(leftRecord[key], rightRecord[key])
  ))
}

function sameRecord(left: RecoveryRecord, right: RecoveryRecord): boolean {
  return (
    left.id === right.id &&
    left.formatVersion === right.formatVersion &&
    left.updatedAt === right.updatedAt &&
    left.byteLength === right.byteLength &&
    left.sha256 === right.sha256 &&
    sameBytes(left.bytes, right.bytes)
  )
}

type RecoveryDependencies = Readonly<{
  safeSvgRenderer?: SafeSvgDecoder
}>

async function recoveryRecord(
  project: ProjectDocument,
  dependencies: RecoveryDependencies,
): Promise<RecoveryRecord> {
  const saved = await saveIconProject(project, {
    verifyRoundTrip: false,
    ...(dependencies.safeSvgRenderer ? { safeSvgRenderer: dependencies.safeSvgRenderer } : {}),
  })
  const bytes = saved.bytes.slice()
  return {
    id: RECORD_ID,
    formatVersion: 1,
    updatedAt: Date.now(),
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    bytes,
  }
}

async function verifiedCheckpointReadback(
  expected: RecoveryRecord,
  readback: RecoveryRecord | undefined,
  project: ProjectDocument,
  dependencies: RecoveryDependencies,
): Promise<boolean> {
  if (!readback || !(readback.bytes instanceof Uint8Array)) return false
  try {
    if (
      !sameRecord(expected, readback) ||
      readback.byteLength !== readback.bytes.byteLength ||
      readback.sha256 !== await sha256Hex(readback.bytes)
    ) return false
    const reopened = await openIconProject(readback.bytes, dependencies.safeSvgRenderer
      ? { safeSvgRenderer: dependencies.safeSvgRenderer }
      : {})
    return reopened.mode === 'editable' && sameValue(reopened.project, project)
  } catch {
    return false
  }
}

export function createRecoveryService(
  primary: RecoveryBackend | undefined = defaultPrimaryBackend(),
  dependencies: RecoveryDependencies = {},
) {
  const memory = createMemoryRecoveryBackend()
  let operationTail: Promise<void> = Promise.resolve()

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = operationTail.then(operation)
    operationTail = result.then(() => undefined, () => undefined)
    return result
  }

  async function validatedLoad(backend: RecoveryBackend, mode: RecoveryOutcome['mode']): Promise<RecoveryLoadOutcome> {
    const record = await backend.get(RECORD_ID)
    if (!record) return { mode }
    if (
      record.formatVersion !== 1 ||
      record.byteLength !== record.bytes.byteLength ||
      record.sha256 !== await sha256Hex(record.bytes)
    ) {
      await backend.delete(RECORD_ID)
      return { mode, warning: 'A damaged recovery snapshot was discarded.' }
    }
    try {
      return deepFreeze({
        mode,
        project: await openIconProject(record.bytes, dependencies.safeSvgRenderer
          ? { safeSvgRenderer: dependencies.safeSvgRenderer }
          : {}),
      })
    } catch {
      await backend.delete(RECORD_ID)
      return { mode, warning: 'An unreadable recovery snapshot was discarded.' }
    }
  }

  return Object.freeze({
    async save(project: ProjectDocument): Promise<RecoveryOutcome> {
      const captured = isolateProject(project)
      return serialize(async () => {
        const record = await recoveryRecord(captured, dependencies)
        if (primary) {
          try {
            await primary.put(record)
            return { mode: 'indexeddb' }
          } catch {
            // The in-memory fallback preserves this session without claiming persistence.
          }
        }
        await memory.put(record)
        return { mode: 'memory', warning: 'Automatic recovery is unavailable after refresh; save a project file to keep your work.' }
      })
    },

    async checkpoint(project: ProjectDocument): Promise<RecoveryCheckpointResult> {
      const captured = isolateProject(project)
      return serialize(async () => {
        let record: RecoveryRecord
        try {
          record = await recoveryRecord(captured, dependencies)
        } catch {
          return { ok: false, reason: 'write-failed', message: CHECKPOINT_WRITE_FAILED_MESSAGE }
        }
        if (!primary) {
          await memory.put(record)
          return { ok: false, reason: 'persistent-unavailable', message: PERSISTENT_UNAVAILABLE_MESSAGE }
        }
        try {
          await primary.put(record)
        } catch {
          await memory.put(record)
          return { ok: false, reason: 'write-failed', message: CHECKPOINT_WRITE_FAILED_MESSAGE }
        }
        let readback: RecoveryRecord | undefined
        try {
          readback = await primary.get(RECORD_ID)
        } catch {
          await memory.put(record)
          return { ok: false, reason: 'readback-mismatch', message: CHECKPOINT_READBACK_FAILED_MESSAGE }
        }
        if (!await verifiedCheckpointReadback(record, readback, captured, dependencies)) {
          await memory.put(record)
          try {
            await primary.delete(RECORD_ID)
          } catch {
            // A mismatched primary must never be accepted just because cleanup also failed.
          }
          return { ok: false, reason: 'readback-mismatch', message: CHECKPOINT_READBACK_FAILED_MESSAGE }
        }
        return { ok: true, mode: 'indexeddb', sha256: record.sha256 }
      })
    },

    async load(): Promise<RecoveryLoadOutcome> {
      return serialize(async () => {
        if (primary) {
          try {
            const indexed = await validatedLoad(primary, 'indexeddb')
            if (indexed.project || indexed.warning) return indexed
            const fallback = await validatedLoad(memory, 'memory')
            return fallback.project || fallback.warning ? fallback : indexed
          } catch {
            // A failing IndexedDB backend is handled by the in-memory fallback below.
          }
        }
        const fallback = await validatedLoad(memory, 'memory')
        return fallback.project || fallback.warning
          ? fallback
          : { mode: 'memory', warning: 'Automatic recovery is unavailable after refresh; save a project file to keep your work.' }
      })
    },

    async clear(): Promise<void> {
      return serialize(async () => {
        if (primary) {
          try {
            await primary.delete(RECORD_ID)
          } catch {
            throw new IconError('recovery.clear-failed', 'The recovery snapshot could not be cleared.')
          }
        }
        await memory.delete(RECORD_ID)
      })
    },
  })
}

export const recoveryService = createRecoveryService()
