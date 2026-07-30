import { describe, expect, it, vi } from 'vitest'
import type { ProjectDocument } from '../model/types'
import { sha256Hex } from './artifact'
import type { PngInspection } from './png'
import { packageZip, unpackZip } from './zip'
import {
  createExtrasCompiler,
  type ExtrasCompilerOverrides,
  type ExtrasRequest,
} from './extras-compiler'

function project(name = 'Extras fixture'): ProjectDocument {
  return {
    schemaVersion: 10,
    name,
    enabledTargets: ['android', 'ios', 'web'],
    source: {
      kind: 'raster',
      name: 'source.png',
      byteLength: 4,
      originalMediaType: 'image/png',
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([12, 34, 56, 255]),
      alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedPng: new Uint8Array([1, 2, 3, 4]),
      sha256: 'a'.repeat(64),
    },
    sourceOrigin: { kind: 'upload' },
    recipe: {
      background: { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

function request(...sizes: number[]): ExtrasRequest {
  return { outputs: sizes.map((size) => ({ format: 'png', width: size, height: size })) }
}

function encodedSize(size: number): Uint8Array {
  return new Uint8Array([size >>> 8, size & 0xff, 0x50, 0x4e, 0x47])
}

function inspectedSize(bytes: Uint8Array): PngInspection {
  const size = (bytes[0] << 8) | bytes[1]
  return { width: size, height: size, bitDepth: 8, colorType: 6, chunks: ['IHDR', 'sRGB', 'IDAT', 'IEND'] }
}

function boundedOverrides(overrides: ExtrasCompilerOverrides = {}): ExtrasCompilerOverrides {
  return {
    renderPixels: async () => new Uint8ClampedArray([0, 0, 0, 255]),
    encodePng: (width) => encodedSize(width),
    inspectPng: inspectedSize,
    ...overrides,
  }
}

function solidPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let index = 0; index < pixels.length; index += 4) {
    pixels.set([12, 34, 56, 255], index)
  }
  return pixels
}

describe('Extras Compiler request contract', () => {
  it.each([
    ['empty request', { outputs: [] }, 'extras.request-count'],
    ['more than twenty outputs', request(...Array.from({ length: 21 }, (_, index) => 16 + index)), 'extras.request-count'],
    ['duplicate square', request(32, 32), 'extras.request-duplicate'],
    ['rectangle', { outputs: [{ format: 'png', width: 32, height: 64 }] }, 'extras.request-square'],
    ['non-integer', { outputs: [{ format: 'png', width: 32.5, height: 32.5 }] }, 'extras.request-size'],
    ['below range', request(15), 'extras.request-range'],
    ['above range', request(4097), 'extras.request-range'],
    ['unsupported format', { outputs: [{ format: 'webp', width: 32, height: 32 }] }, 'extras.request-format'],
  ])('rejects $0 before rendering', async (_label, invalid, code) => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray())
    const compiler = createExtrasCompiler({ renderPixels })

    await expect(compiler.createAttempt(project(), invalid)).rejects.toMatchObject({ code })
    expect(renderPixels).not.toHaveBeenCalled()
  })
})

describe('Extras Compiler attempt', () => {
  it('normalizes order and returns deterministic PNG, metadata, and ZIP bytes', async () => {
    const compiler = createExtrasCompiler({ renderPixels: (_project, size) => solidPixels(size) })
    const first = await (await compiler.createAttempt(project(), request(32, 16))).compile()
    const second = await (await compiler.createAttempt(project(), request(16, 32))).compile()

    expect(first).toEqual(second)
    expect(first.inventory.entries.map(({ path }) => path)).toEqual([
      'png/icon-16x16.png',
      'png/icon-32x32.png',
    ])
    expect(first.inventory).toMatchObject({
      schemaVersion: 1,
      platformValidated: false,
      semantics: 'non-platform-extras',
      projectIdentity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
      requestIdentity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
      compilerIdentity: { id: 'icon-extras-compiler', version: '1.0.0', hash: expect.stringMatching(/^sha256-/) },
      archivePolicy: { maximumAssets: 20, metadataEntries: 2, maximumEntries: 22 },
    })
    expect(first.provenance).toMatchObject({
      platformValidated: false,
      semantics: 'non-platform-extras',
      source: { kind: 'raster', sha256: `sha256-${'a'.repeat(64)}`, origin: 'upload' },
    })
    expect(first.inventory.encoderIdentities.map(({ id }) => id)).toEqual([
      'icon-canonical-rgba-png-encoder',
      'icon-deterministic-zip-encoder',
    ])
  })

  it('captures one immutable project snapshot and reuses it for every serial output', async () => {
    const input = project()
    const seenProjects: unknown[] = []
    const seenSourcePixels: number[][] = []
    const compiler = createExtrasCompiler(boundedOverrides({
      async renderPixels(renderProject) {
        seenProjects.push(renderProject)
        if (renderProject.source.kind !== 'raster') throw new Error('Expected raster fixture.')
        seenSourcePixels.push(Array.from(renderProject.source.rgba))
        return new Uint8ClampedArray([0, 0, 0, 255])
      },
    }))
    const attempt = await compiler.createAttempt(input, request(64, 16, 32))
    if (input.source.kind !== 'raster') throw new Error('Expected raster fixture.')
    input.source.rgba.fill(0)
    input.source.normalizedPng.fill(0)

    const bundle = await attempt.compile()

    expect(new Set(seenProjects).size).toBe(1)
    expect(seenSourcePixels).toEqual(Array.from({ length: 3 }, () => [12, 34, 56, 255]))
    expect(bundle.inventory.entries.map(({ width }) => width)).toEqual([16, 32, 64])
  })

  it('renders and encodes normalized outputs strictly serially', async () => {
    let active = 0
    let maximumActive = 0
    const events: string[] = []
    const compiler = createExtrasCompiler(boundedOverrides({
      async renderPixels(_project, size) {
        active += 1
        maximumActive = Math.max(maximumActive, active)
        events.push(`render:${size}:start`)
        await Promise.resolve()
        events.push(`render:${size}:end`)
        active -= 1
        return new Uint8ClampedArray([0, 0, 0, 255])
      },
      encodePng(width) {
        events.push(`encode:${width}`)
        return encodedSize(width)
      },
    }))

    await (await compiler.createAttempt(project(), request(64, 16, 32))).compile()

    expect(maximumActive).toBe(1)
    expect(events).toEqual([
      'render:16:start', 'render:16:end', 'encode:16',
      'render:32:start', 'render:32:end', 'encode:32',
      'render:64:start', 'render:64:end', 'encode:64',
    ])
  })

  it('cancels without publishing a partial bundle', async () => {
    let release: ((pixels: Uint8ClampedArray) => void) | undefined
    const renderPixels = vi.fn(() => new Promise<Uint8ClampedArray>((resolve) => { release = resolve }))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))
    const attempt = await compiler.createAttempt(project(), request(16, 32))
    const compiling = attempt.compile()
    await vi.waitFor(() => expect(renderPixels).toHaveBeenCalledTimes(1))

    attempt.cancel('cancelled by test')
    release?.(new Uint8ClampedArray([0, 0, 0, 255]))

    await expect(compiling).rejects.toMatchObject({ name: 'AbortError' })
    expect(renderPixels).toHaveBeenCalledTimes(1)
  })

  it('releases the external cancellation listener even when cancelled before compile', async () => {
    const external = new AbortController()
    const removeEventListener = vi.spyOn(external.signal, 'removeEventListener')
    const attempt = await createExtrasCompiler(boundedOverrides()).createAttempt(
      project(),
      request(16),
      { signal: external.signal },
    )

    attempt.cancel('cancelled before compile')

    expect(removeEventListener).toHaveBeenCalledWith('abort', expect.any(Function))
    await expect(attempt.compile()).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('suppresses a stale attempt after a newer generation starts', async () => {
    let release: ((pixels: Uint8ClampedArray) => void) | undefined
    let calls = 0
    const compiler = createExtrasCompiler(boundedOverrides({
      renderPixels() {
        calls += 1
        if (calls === 1) return new Promise<Uint8ClampedArray>((resolve) => { release = resolve })
        return new Uint8ClampedArray([0, 0, 0, 255])
      },
    }))
    const oldAttempt = await compiler.createAttempt(project('old'), request(16))
    const oldCompilation = oldAttempt.compile()
    await vi.waitFor(() => expect(calls).toBe(1))
    const currentAttempt = await compiler.createAttempt(project('current'), request(16))
    release?.(new Uint8ClampedArray([0, 0, 0, 255]))

    await expect(oldCompilation).rejects.toMatchObject({ name: 'AbortError' })
    await expect(currentAttempt.compile()).resolves.toMatchObject({ inventory: { entries: [{ width: 16 }] } })
  })

  it.each([
    ['missing asset', (entries: Record<string, Uint8Array>) => { delete entries['png/icon-16x16.png'] }, 'extras.archive-paths'],
    ['extra entry', (entries: Record<string, Uint8Array>) => { entries['extra.txt'] = new Uint8Array([1]) }, 'extras.archive-paths'],
    ['mutated asset', (entries: Record<string, Uint8Array>) => { entries['png/icon-16x16.png'] = new Uint8Array([9]) }, 'extras.archive-bytes'],
    ['mutated inventory', (entries: Record<string, Uint8Array>) => { entries['extras-inventory.json'] = new Uint8Array([9]) }, 'extras.archive-metadata'],
  ])('fails closed when the reopened archive has a $0', async (_label, mutate, code) => {
    const compiler = createExtrasCompiler(boundedOverrides({
      unpack(bytes) {
        const entries = { ...unpackZip(bytes) }
        mutate(entries)
        return entries
      },
    }))

    await expect((await compiler.createAttempt(project(), request(16))).compile())
      .rejects.toMatchObject({ code })
  })

  it.each(['render', 'encode', 'package'] as const)('fails closed on a %s error', async (stage) => {
    const failure = new Error(`${stage} failed`)
    const encodePng = vi.fn((width: number) => encodedSize(width))
    const packageEntries = vi.fn(packageZip)
    const compiler = createExtrasCompiler(boundedOverrides({
      renderPixels: stage === 'render'
        ? () => { throw failure }
        : async () => new Uint8ClampedArray([0, 0, 0, 255]),
      encodePng: stage === 'encode'
        ? () => { throw failure }
        : encodePng,
      package: stage === 'package'
        ? () => { throw failure }
        : packageEntries,
    }))

    await expect((await compiler.createAttempt(project(), request(16))).compile()).rejects.toBe(failure)
    if (stage === 'render') expect(encodePng).not.toHaveBeenCalled()
    if (stage !== 'package') expect(packageEntries).not.toHaveBeenCalled()
  })

  it('proves every reopened asset byte length and SHA-256 close against inventory', async () => {
    const bundle = await (await createExtrasCompiler(boundedOverrides())
      .createAttempt(project(), request(16, 32))).compile()
    const reopened = unpackZip(bundle.bytes)

    for (const entry of bundle.inventory.entries) {
      expect(reopened[entry.path]).toHaveLength(entry.byteLength)
      expect(`sha256-${await sha256Hex(reopened[entry.path])}`).toBe(entry.sha256)
    }
  })

  it('accepts twenty unique sizes including 4096 through bounded deterministic seams', async () => {
    const sizes = [...Array.from({ length: 19 }, (_, index) => 16 + index), 4096]
    const renderPixels = vi.fn(async (renderProject: unknown, size: number) => {
      void renderProject
      void size
      return new Uint8ClampedArray([0, 0, 0, 255])
    })
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    const bundle = await (await compiler.createAttempt(project(), request(...sizes.reverse()))).compile()
    const archive = unpackZip(bundle.bytes)

    expect(renderPixels.mock.calls.map(([, size]) => size)).toEqual([...sizes].sort((left, right) => left - right))
    expect(bundle.inventory.entries).toHaveLength(20)
    expect(bundle.inventory.entries.at(-1)).toMatchObject({ width: 4096, height: 4096 })
    expect(Object.keys(archive)).toHaveLength(22)
  })

  it('keeps platform delivery authority and persisted project intent out of the API and result', async () => {
    const input = project()
    const enabledTargets = [...input.enabledTargets]
    const attempt = await createExtrasCompiler(boundedOverrides()).createAttempt(input, request(16))
    const bundle = await attempt.compile()

    expect(Object.keys(attempt).sort()).toEqual(['attemptId', 'cancel', 'compile', 'projectIdentity', 'requestIdentity'])
    expect(Object.keys(bundle).sort()).toEqual(['bytes', 'filename', 'inventory', 'provenance'])
    expect(input.enabledTargets).toEqual(enabledTargets)
    expect(JSON.stringify({ inventory: bundle.inventory, provenance: bundle.provenance }))
      .not.toMatch(/DeliveryManifest|Artifact Gallery|Icon Doctor|enabledTargets|recovery|history/i)
  })
})
