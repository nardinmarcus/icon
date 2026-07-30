import { describe, expect, it, vi } from 'vitest'
import { createDefaultProject, snapshotProject } from '../model/project'
import { importPathOnlySvg } from '../import/svg'
import { normalizeSafeSvg, type SafeSvgDecoder } from '../import/safe-svg'
import type { ImportedCatalog, SourceOrigin } from '../model/types'
import { encodeRgbaPng } from '../export/png'
import { sha256Hex, textBytes } from '../export/artifact'
import { packageZip, unpackZip } from '../export/zip'
import {
  createMemoryRecoveryBackend,
  createIndexedDbRecoveryBackend,
  createRecoveryService,
  type RecoveryBackend,
  type RecoveryRecord,
} from './recovery'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>'
const catalogRgba = () => new Uint8ClampedArray([
  11, 107, 211, 255,
  255, 255, 255, 255,
  11, 107, 211, 255,
  255, 255, 255, 255,
])
const catalogSafeSvgRenderer: SafeSvgDecoder = async (_source, width, height) => ({
  width,
  height,
  rgba: catalogRgba(),
})

async function project() {
  return createDefaultProject(await importPathOnlySvg({ name: 'Recovery.svg', text: svg, byteLength: svg.length }))
}

async function sampleProject() {
  const source = await importPathOnlySvg({ name: 'Recovery sample.svg', text: svg, byteLength: svg.length })
  const origin: SourceOrigin = {
    kind: 'sample',
    sampleId: 'recovery-sample',
    sampleName: 'Recovery Sample',
    registryId: 'source-examples',
    registryVersion: '1.0.0',
    registryHash: `sha256-${'f'.repeat(64)}`,
    assetSha256: source.sha256,
    license: 'Icon project original sample',
  }
  return createDefaultProject(source, origin)
}

async function catalogProject() {
  const rawSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2">',
    '<rect width="1" height="2" fill="#0b6bd3"/>',
    '<rect x="1" width="1" height="2" fill="#ffffff"/>',
    '</svg>',
  ].join('')
  const normalized = normalizeSafeSvg({
    name: 'Offline palette.svg',
    text: rawSvg,
    byteLength: textBytes(rawSvg).byteLength,
  })
  const rgba = catalogRgba()
  const normalizedPng = encodeRgbaPng(2, 2, rgba)
  const normalizedAssetSha256 = await sha256Hex(textBytes(normalized.normalizedSource))
  const source: ImportedCatalog = {
    kind: 'catalog',
    name: 'Offline palette',
    intent: {
      provider: 'offline-test',
      collectionId: 'emoji-test',
      iconId: 'blue-white-square',
      variant: 'color',
      colorMode: 'preserve-palette',
    },
    provenance: {
      collectionName: 'Offline Emoji Test',
      nativeVariants: ['color'],
      registryId: 'offline-emoji-test',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'a'.repeat(64)}`,
      resolverId: 'safe-svg-test-resolver',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'b'.repeat(64)}`,
      rawAssetSha256: await sha256Hex(textBytes(rawSvg)),
      normalizedAssetSha256,
      author: 'Icon test fixtures',
      license: {
        status: 'known',
        spdxId: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        text: {
          status: 'included',
          corpusId: 'icon-source-licenses',
          corpusVersion: '1.0.0',
          corpusHash: `sha256-${'c'.repeat(64)}`,
          textId: 'cc-by-4.0',
          archivePath: 'LICENSES/CC-BY-4.0.txt',
          textSha256: 'd'.repeat(64),
        },
      },
      sourceUrl: 'https://example.test/offline-emoji',
      attribution: 'Offline Emoji Test by Icon test fixtures.',
      brand: false,
    },
    canonicalAsset: {
      kind: 'safe-svg',
      name: normalized.name,
      byteLength: textBytes(rawSvg).byteLength,
      viewBox: normalized.viewBox,
      elementCount: normalized.elementCount,
      width: 2,
      height: 2,
      normalizedSource: normalized.normalizedSource,
      rgba,
      alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 },
      normalizedPng,
      sha256: normalizedAssetSha256,
    },
    sha256: normalizedAssetSha256,
  }
  return createDefaultProject(source, { kind: 'catalog' })
}

async function projectWithOverrideImage() {
  const base = await project()
  const rgba = new Uint8ClampedArray([20, 40, 60, 255])
  const normalizedPng = encodeRgbaPng(1, 1, rgba)
  const sha256 = await sha256Hex(normalizedPng)
  return snapshotProject({
    ...base,
    overrides: {
      web: {
        subconfigs: {
          maskable: {
            recipe: {
              background: {
                kind: 'image',
                image: {
                  kind: 'raster',
                  name: 'Recovery override',
                  byteLength: normalizedPng.byteLength,
                  originalMediaType: 'image/png',
                  width: 1,
                  height: 1,
                  rgba,
                  alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
                  normalizedPng,
                  sha256,
                },
                fit: 'cover',
                positionX: 0,
                positionY: 0,
              },
            },
          },
        },
      },
    },
  })
}

function copyRecord(record: RecoveryRecord): RecoveryRecord {
  return { ...record, bytes: record.bytes.slice() }
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

type ControlledTransaction = Readonly<{
  requestSucceeded: Promise<void>
  complete(): void
  abort(): void
}>

function controlledIndexedDb() {
  type Request<T> = {
    result: T
    error: DOMException | null
    onsuccess: ((event: Event) => void) | null
    onerror: ((event: Event) => void) | null
  }
  type Transaction = {
    error: DOMException | null
    oncomplete: ((event: Event) => void) | null
    onabort: ((event: Event) => void) | null
    onerror: ((event: Event) => void) | null
  }

  const records = new Map<string, RecoveryRecord>()
  const transactions: ControlledTransaction[] = []
  let closeCount = 0

  const database = {
    objectStoreNames: { contains: () => true },
    close() { closeCount += 1 },
    transaction() {
      const succeeded = deferred()
      const transaction: Transaction = {
        error: null,
        oncomplete: null,
        onabort: null,
        onerror: null,
      }
      const store = {
        get(id: string) {
          const request: Request<RecoveryRecord | undefined> = {
            result: undefined,
            error: null,
            onsuccess: null,
            onerror: null,
          }
          queueMicrotask(() => {
            const stored = records.get(id)
            request.result = stored ? copyRecord(stored) : undefined
            request.onsuccess?.(new Event('success'))
            succeeded.resolve()
          })
          return request as unknown as IDBRequest<RecoveryRecord | undefined>
        },
        put(record: RecoveryRecord) {
          const request: Request<IDBValidKey> = {
            result: record.id,
            error: null,
            onsuccess: null,
            onerror: null,
          }
          queueMicrotask(() => {
            records.set(record.id, copyRecord(record))
            request.onsuccess?.(new Event('success'))
            succeeded.resolve()
          })
          return request as unknown as IDBRequest<IDBValidKey>
        },
        delete(id: string) {
          const request: Request<undefined> = {
            result: undefined,
            error: null,
            onsuccess: null,
            onerror: null,
          }
          queueMicrotask(() => {
            records.delete(id)
            request.onsuccess?.(new Event('success'))
            succeeded.resolve()
          })
          return request as unknown as IDBRequest<undefined>
        },
      }
      transactions.push({
        requestSucceeded: succeeded.promise,
        complete() { transaction.oncomplete?.(new Event('complete')) },
        abort() {
          transaction.error = new DOMException('The transaction was aborted.', 'AbortError')
          transaction.onabort?.(new Event('abort'))
        },
      })
      return {
        ...transaction,
        objectStore: () => store,
        get oncomplete() { return transaction.oncomplete },
        set oncomplete(handler) { transaction.oncomplete = handler },
        get onabort() { return transaction.onabort },
        set onabort(handler) { transaction.onabort = handler },
        get onerror() { return transaction.onerror },
        set onerror(handler) { transaction.onerror = handler },
        get error() { return transaction.error },
      } as unknown as IDBTransaction
    },
  } as unknown as IDBDatabase

  const factory = {
    open() {
      const request: Request<IDBDatabase> = {
        result: database,
        error: null,
        onsuccess: null,
        onerror: null,
      }
      queueMicrotask(() => request.onsuccess?.(new Event('success')))
      return request as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory

  return {
    factory,
    transactions,
    get closeCount() { return closeCount },
  }
}

describe('recovery snapshots', () => {
  it('resolves IndexedDB reads and writes only after their transactions complete', async () => {
    const controlled = controlledIndexedDb()
    const backend = createIndexedDbRecoveryBackend(controlled.factory)
    const record: RecoveryRecord = {
      id: 'current-project',
      formatVersion: 1,
      updatedAt: 1,
      byteLength: 3,
      sha256: 'test-hash',
      bytes: Uint8Array.from([1, 2, 3]),
    }

    let putSettled = false
    const put = backend.put(record).then(() => { putSettled = true })
    await vi.waitFor(() => expect(controlled.transactions).toHaveLength(1))
    await controlled.transactions[0].requestSucceeded
    expect(putSettled).toBe(false)
    expect(controlled.closeCount).toBe(0)
    controlled.transactions[0].complete()
    await put
    expect(controlled.closeCount).toBe(1)

    let getSettled = false
    const get = backend.get(record.id).then((value) => {
      getSettled = true
      return value
    })
    await vi.waitFor(() => expect(controlled.transactions).toHaveLength(2))
    await controlled.transactions[1].requestSucceeded
    expect(getSettled).toBe(false)
    expect(controlled.closeCount).toBe(1)
    controlled.transactions[1].complete()
    await expect(get).resolves.toEqual(record)
    expect(controlled.closeCount).toBe(2)
  })

  it('rejects an IndexedDB request when its transaction aborts after request success', async () => {
    const controlled = controlledIndexedDb()
    const backend = createIndexedDbRecoveryBackend(controlled.factory)
    const write = backend.put({
      id: 'current-project',
      formatVersion: 1,
      updatedAt: 1,
      byteLength: 1,
      sha256: 'test-hash',
      bytes: Uint8Array.of(1),
    })

    await vi.waitFor(() => expect(controlled.transactions).toHaveLength(1))
    await controlled.transactions[0].requestSucceeded
    controlled.transactions[0].abort()
    await expect(write).rejects.toThrow('aborted')
    expect(controlled.closeCount).toBe(1)
  })

  it('round-trips the current project through the persistent backend', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend)
    expect(await service.save(await project())).toEqual({ mode: 'indexeddb' })
    const loaded = await service.load()
    expect(loaded.mode).toBe('indexeddb')
    expect(loaded.project?.mode).toBe('editable')
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable recovery project.')
    expect(loaded.project.project).toEqual(await project())
  })

  it('round-trips schema 10 governed targets and Recipe Preset provenance through recovery', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend)
    const base = await project()
    const input = snapshotProject({
      ...base,
      enabledTargets: ['web', 'macos', 'windows-win32'],
      overrides: {
        ...base.overrides,
        macos: { recipe: { foreground: { scale: 0.72 } } },
        'windows-win32': { recipe: { foreground: { scale: 0.64, positionY: 0.1 } } },
      },
      appliedRecipePreset: {
        presetId: 'soft-depth',
        presetVersion: '1.2.0',
        presetFingerprint: 'a'.repeat(64),
      },
    })

    expect(await service.save(input)).toEqual({ mode: 'indexeddb' })
    const loaded = await service.load()
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable schema 10 recovery project.')
    expect(loaded.project.project).toEqual(input)
    expect(loaded.project.project.enabledTargets).toEqual(['web', 'macos', 'windows-win32'])
    expect(loaded.project.project.overrides['windows-win32']).toEqual(input.overrides['windows-win32'])
    expect(loaded.project.project.overrides['windows-win32']).not.toBe(input.overrides['windows-win32'])
    expect(loaded.project.project.appliedRecipePreset).not.toBe(input.appliedRecipePreset)
  })

  it('verifies a persistent checkpoint only after exact readback and editable reopen', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend)
    const input = await projectWithOverrideImage()

    const result = await service.checkpoint(input)
    expect(result).toMatchObject({ ok: true, mode: 'indexeddb' })
    if (!result.ok) throw new Error('Expected verified recovery checkpoint.')
    const stored = await backend.get('current-project')
    expect(result.sha256).toBe(stored?.sha256)
    expect(stored?.sha256).toBe(await sha256Hex(stored?.bytes ?? Uint8Array.of()))
    const loaded = await service.load()
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable checkpoint recovery project.')
    expect(loaded.project.project).toEqual(input)
  })

  it('preserves sample identity through the persistent project snapshot', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend)
    const input = await sampleProject()

    expect(await service.save(input)).toEqual({ mode: 'indexeddb' })
    const loaded = await service.load()
    expect(loaded.project?.mode).toBe('editable')
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable sample recovery project.')
    expect(loaded.project.project).toEqual(input)
    expect(loaded.project.project.sourceOrigin).toMatchObject({ kind: 'sample', sampleId: 'recovery-sample' })
  })

  it('recovers an exact self-contained Catalog Source without catalog, cache, or network resolution', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend, { safeSvgRenderer: catalogSafeSvgRenderer })
    const input = await catalogProject()
    const fetchMock = vi.fn(async () => { throw new Error('Network access is forbidden during recovery.') })
    const cacheOpen = vi.fn(async () => { throw new Error('Cache access is forbidden during recovery.') })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('caches', { open: cacheOpen, match: cacheOpen })

    try {
      expect(await service.save(input)).toEqual({ mode: 'indexeddb' })
      const loaded = await service.load()
      if (loaded.project?.mode !== 'editable') throw new Error('Expected editable Catalog recovery project.')
      const recovered = loaded.project.project
      if (input.source.kind !== 'catalog' || recovered.source.kind !== 'catalog') {
        throw new Error('Expected Catalog Sources.')
      }
      if (input.source.canonicalAsset.kind !== 'safe-svg' || recovered.source.canonicalAsset.kind !== 'safe-svg') {
        throw new Error('Expected embedded Catalog safe SVG assets.')
      }

      expect(recovered).toEqual(input)
      expect(recovered.source.intent).toEqual(input.source.intent)
      expect(recovered.source.provenance).toEqual(input.source.provenance)
      expect(recovered.source.canonicalAsset.rgba).not.toBe(input.source.canonicalAsset.rgba)
      expect(recovered.source.canonicalAsset.normalizedPng).not.toBe(input.source.canonicalAsset.normalizedPng)
      expect(Array.from(recovered.source.canonicalAsset.rgba)).toEqual(Array.from(input.source.canonicalAsset.rgba))
      expect(Array.from(recovered.source.canonicalAsset.normalizedPng))
        .toEqual(Array.from(input.source.canonicalAsset.normalizedPng))
      expect(fetchMock).not.toHaveBeenCalled()
      expect(cacheOpen).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    {
      label: 'source/origin mismatch',
      mutate(document: Record<string, unknown>) {
        document.sourceOrigin = { kind: 'upload' }
      },
    },
    {
      label: 'canonical hash mismatch',
      mutate(document: Record<string, unknown>) {
        const source = document.source as { sha256: string }
        source.sha256 = '0'.repeat(64)
      },
    },
  ])('discards a Catalog recovery snapshot with $label', async ({ mutate }) => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend, { safeSvgRenderer: catalogSafeSvgRenderer })
    await service.save(await catalogProject())
    const stored = await backend.get('current-project')
    if (!stored) throw new Error('Expected a stored Catalog recovery snapshot.')
    const entries = unpackZip(stored.bytes)
    const document = JSON.parse(new TextDecoder().decode(entries['project.json'])) as Record<string, unknown>
    mutate(document)
    const bytes = packageZip({ ...entries, 'project.json': textBytes(JSON.stringify(document)) })
    await backend.put({
      ...stored,
      bytes,
      byteLength: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    })

    await expect(service.load()).resolves.toEqual({
      mode: 'indexeddb',
      warning: 'An unreadable recovery snapshot was discarded.',
    })
    await expect(backend.get('current-project')).resolves.toBeUndefined()
  })

  it('round-trips target override images through recovery without sharing their buffers', async () => {
    const backend = createMemoryRecoveryBackend()
    const service = createRecoveryService(backend)
    const input = await projectWithOverrideImage()

    expect(await service.save(input)).toEqual({ mode: 'indexeddb' })
    const loaded = await service.load()
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable recovery project.')
    const original = input.overrides.web?.subconfigs?.maskable?.recipe.background
    const recovered = loaded.project.project.overrides.web?.subconfigs?.maskable?.recipe.background
    if (original?.kind !== 'image' || recovered?.kind !== 'image') throw new Error('Expected override image backgrounds.')
    expect(recovered).toEqual(original)
    expect(recovered.image.normalizedPng).not.toBe(original.image.normalizedPng)
    expect(recovered.image.rgba).not.toBe(original.image.rgba)
  })

  it('discards a snapshot whose container hash changed', async () => {
    let stored: RecoveryRecord | undefined
    const backend: RecoveryBackend = {
      async get() { return stored },
      async put(record) { stored = { ...record, bytes: record.bytes.slice() } },
      async delete() { stored = undefined },
    }
    const service = createRecoveryService(backend)
    await service.save(await project())
    if (!stored) throw new Error('Expected stored record.')
    stored = { ...stored, bytes: Uint8Array.from([1, 2, 3]) }
    expect(await service.load()).toEqual({ mode: 'indexeddb', warning: 'A damaged recovery snapshot was discarded.' })
    expect(stored).toBeUndefined()
  })

  it('falls back to memory and reports that refresh recovery is unavailable', async () => {
    const failing: RecoveryBackend = {
      async get() { throw new Error('blocked') },
      async put() { throw new Error('blocked') },
      async delete() { throw new Error('blocked') },
    }
    const service = createRecoveryService(failing)
    const saved = await service.save(await project())
    expect(saved).toEqual({
      mode: 'memory',
      warning: 'Automatic recovery is unavailable after refresh; save a project file to keep your work.',
    })
    const loaded = await service.load()
    expect(loaded.mode).toBe('memory')
    expect(loaded.project?.mode).toBe('editable')
  })

  it('reports a healthy persistent backend when both recovery stores are empty', async () => {
    const primary = createMemoryRecoveryBackend()
    const service = createRecoveryService(primary)

    await expect(service.load()).resolves.toEqual({ mode: 'indexeddb' })
  })

  it('keeps the memory fallback when persistent recovery deletion fails', async () => {
    const failing: RecoveryBackend = {
      async get() { throw new Error('blocked') },
      async put() { throw new Error('blocked') },
      async delete() { throw new Error('blocked') },
    }
    const service = createRecoveryService(failing)
    const input = await project()
    await expect(service.save(input)).resolves.toMatchObject({ mode: 'memory' })

    await expect(service.clear()).rejects.toMatchObject({ code: 'recovery.clear-failed' })
    const loaded = await service.load()
    expect(loaded.mode).toBe('memory')
    if (loaded.project?.mode !== 'editable') throw new Error('Expected retained memory recovery project.')
    expect(loaded.project.project).toEqual(input)
  })

  it('returns persistent-unavailable when a checkpoint can only use memory', async () => {
    vi.stubGlobal('indexedDB', undefined)
    try {
      const service = createRecoveryService()
      expect(await service.checkpoint(await project())).toEqual({
        ok: false,
        reason: 'persistent-unavailable',
        message: 'Persistent recovery is unavailable.',
      })
      const loaded = await service.load()
      expect(loaded.mode).toBe('memory')
      expect(loaded.project?.mode).toBe('editable')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('deletes another valid project returned by primary readback and loads the captured memory fallback', async () => {
    const wrongStore = createMemoryRecoveryBackend()
    await createRecoveryService(wrongStore).save(snapshotProject({ ...await project(), name: 'Wrong project' }))
    const wrongRecord = await wrongStore.get('current-project')
    if (!wrongRecord) throw new Error('Expected wrong project recovery record.')
    let stored: RecoveryRecord | undefined
    let deleted = false
    const backend: RecoveryBackend = {
      async get() { return deleted ? undefined : copyRecord(wrongRecord) },
      async put(record) { stored = copyRecord(record) },
      async delete() {
        deleted = true
        stored = undefined
      },
    }
    const service = createRecoveryService(backend)
    const input = await projectWithOverrideImage()

    await expect(service.checkpoint(input)).resolves.toEqual({
      ok: false,
      reason: 'readback-mismatch',
      message: 'The recovery checkpoint could not be verified.',
    })
    expect(deleted).toBe(true)
    expect(stored).toBeUndefined()
    const loaded = await service.load()
    expect(loaded.mode).toBe('memory')
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable memory checkpoint project.')
    expect(loaded.project.project).toEqual(input)
  })

  it('rejects a checkpoint whose exact readback payload is corrupt', async () => {
    let stored: RecoveryRecord | undefined
    const backend: RecoveryBackend = {
      async get() {
        if (!stored) return undefined
        const bytes = stored.bytes.slice()
        bytes[0] ^= 0xff
        return { ...stored, bytes }
      },
      async put(record) { stored = copyRecord(record) },
      async delete() { throw new Error('delete blocked') },
    }
    const service = createRecoveryService(backend)

    await expect(service.checkpoint(await project())).resolves.toMatchObject({
      ok: false,
      reason: 'readback-mismatch',
    })
  })

  it('returns write-failed when the primary checkpoint transaction aborts', async () => {
    const backend: RecoveryBackend = {
      async get() { return undefined },
      async put() { throw new DOMException('The transaction was aborted.', 'AbortError') },
      async delete() {},
    }
    const service = createRecoveryService(backend)

    await expect(service.checkpoint(await project())).resolves.toEqual({
      ok: false,
      reason: 'write-failed',
      message: 'The recovery checkpoint could not be written.',
    })
    expect((await service.load()).mode).toBe('memory')
  })

  it('does not let a delayed older autosave overwrite a completed checkpoint', async () => {
    let stored: RecoveryRecord | undefined
    let puts = 0
    const firstPutStarted = deferred()
    const releaseFirstPut = deferred()
    const backend: RecoveryBackend = {
      async get() { return stored ? copyRecord(stored) : undefined },
      async put(record) {
        puts += 1
        if (puts === 1) {
          firstPutStarted.resolve()
          await releaseFirstPut.promise
        }
        stored = copyRecord(record)
      },
      async delete() { stored = undefined },
    }
    const service = createRecoveryService(backend)
    const oldProject = snapshotProject({ ...await project(), name: 'Older autosave' })
    const checkpointProject = snapshotProject({ ...await project(), name: 'Verified checkpoint' })

    const oldSave = service.save(oldProject)
    await firstPutStarted.promise
    let checkpointSettled = false
    const checkpoint = service.checkpoint(checkpointProject).then((result) => {
      checkpointSettled = true
      return result
    })
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(puts).toBe(1)
    expect(checkpointSettled).toBe(false)

    releaseFirstPut.resolve()
    await oldSave
    await expect(checkpoint).resolves.toMatchObject({ ok: true, mode: 'indexeddb' })
    const loaded = await service.load()
    if (loaded.project?.mode !== 'editable') throw new Error('Expected editable checkpoint recovery project.')
    expect(loaded.project.project).toEqual(checkpointProject)
  })
})
