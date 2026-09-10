import { describe, expect, it, vi } from 'vitest'
import { IconError } from '../core/IconError'
import { importPathOnlySvg } from '../import/svg'
import type { ImportedRaster, ImportedSafeSvg, ImportedSvg, ImportedText, ProjectDocument } from '../model/types'
import { sha256Hex, type CompilerDependencyDeclaration } from './artifact'
import type { PngInspection } from './png'
import { encodeRgbaPng } from './png'
import { packageZip, unpackZip } from './zip'
import { pngEncoderDeclaration } from './compiler-dependencies'
import {
  createExtrasCompiler,
  type ExtrasCompilerDependencyBundle,
  type ExtrasCompilerOverrides,
  type ExtrasRequest,
} from './extras-compiler'

function project(name = 'Extras fixture'): ProjectDocument {
  return {
    schemaVersion: 11,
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
      sha256: `sha256-${'a'.repeat(64)}`,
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

function webpRequest(...sizes: number[]): ExtrasRequest {
  return { outputs: sizes.map((size) => ({ format: 'webp', width: size, height: size })) }
}

function encodedSize(size: number): Uint8Array {
  return new Uint8Array([size >>> 8, size & 0xff, 0x50, 0x4e, 0x47])
}

function inspectedSize(bytes: Uint8Array): PngInspection {
  const size = (bytes[0] << 8) | bytes[1]
  return { width: size, height: size, bitDepth: 8, colorType: 6, chunks: ['IHDR', 'sRGB', 'IDAT', 'IEND'] }
}

function dependencyDeclaration(id: string, version = '1.0.0'): CompilerDependencyDeclaration {
  return Object.freeze({ id, version, contract: `${id}:${version}:test` })
}

function fakeDependencies(suffix = 'default') {
  return Object.freeze({
    renderer: dependencyDeclaration(`test-extras-renderer-${suffix}`),
    pngEncoder: dependencyDeclaration(`test-extras-png-${suffix}`),
    zipPackager: dependencyDeclaration(`test-extras-zip-${suffix}`),
    webpEncoder: dependencyDeclaration(`test-extras-webp-${suffix}`),
  })
}

type BoundedDependencyOverrides = Readonly<{
  dependencies?: ReturnType<typeof fakeDependencies>
  renderPixels?: NonNullable<ExtrasCompilerDependencyBundle['renderer']>['renderPixels']
  encodePng?: NonNullable<ExtrasCompilerDependencyBundle['png']>['encode']
  inspectPng?: NonNullable<ExtrasCompilerDependencyBundle['png']>['inspect']
  package?: NonNullable<ExtrasCompilerDependencyBundle['zip']>['package']
  unpack?: NonNullable<ExtrasCompilerDependencyBundle['zip']>['unpack']
  createWebpSession?: NonNullable<ExtrasCompilerDependencyBundle['webp']>['createSession']
}>

function boundedOverrides(overrides: BoundedDependencyOverrides = {}): ExtrasCompilerOverrides {
  const declarations = overrides.dependencies ?? fakeDependencies()
  return {
    dependencies: {
      renderer: {
        declaration: declarations.renderer,
        renderPixels: overrides.renderPixels ?? (async () => new Uint8ClampedArray([0, 0, 0, 255])),
      },
      png: {
        declaration: declarations.pngEncoder,
        encode: overrides.encodePng ?? ((width) => encodedSize(width)),
        inspect: overrides.inspectPng ?? inspectedSize,
      },
      zip: {
        declaration: declarations.zipPackager,
        package: overrides.package ?? packageZip,
        unpack: overrides.unpack ?? unpackZip,
      },
      webp: {
        declaration: declarations.webpEncoder,
        createSession: overrides.createWebpSession ?? (() => ({
          encode: async (width: number) => webpEncodedSize(width),
          close: () => undefined,
        })),
      },
    },
  }
}

function webpEncodedSize(size: number): Uint8Array {
  return new Uint8Array([size >>> 8, size & 0xff, 0x57, 0x45, 0x42])
}

async function settleWithin<T>(promise: Promise<T>, milliseconds = 100): Promise<Readonly<{
  status: 'fulfilled'
  value: T
} | {
  status: 'rejected'
  reason: unknown
} | {
  status: 'timeout'
}>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ status: 'timeout' }), milliseconds)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve({ status: 'fulfilled', value })
      },
      (reason: unknown) => {
        clearTimeout(timer)
        resolve({ status: 'rejected', reason })
      },
    )
  })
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
    ['more than sixty outputs', { outputs: Array.from({ length: 61 }, (_, index) => ({ format: index % 2 === 0 ? 'png' : 'webp', width: 16 + (index % 20), height: 16 + (index % 20) })) }, 'extras.request-count'],
    ['duplicate square', request(32, 32), 'extras.request-duplicate'],
    ['rectangle', { outputs: [{ format: 'png', width: 32, height: 64 }] }, 'extras.request-square'],
    ['non-integer', { outputs: [{ format: 'png', width: 32.5, height: 32.5 }] }, 'extras.request-size'],
    ['below range', request(15), 'extras.request-range'],
    ['above range', request(4097), 'extras.request-range'],
    ['unsupported format', { outputs: [{ format: 'gif', width: 32, height: 32 }] }, 'extras.request-format'],
  ])('rejects $0 before rendering', async (_label, invalid, code) => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray())
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect(compiler.createAttempt(project(), invalid)).rejects.toMatchObject({ code })
    expect(renderPixels).not.toHaveBeenCalled()
  })
})

describe('Extras Compiler attempt', () => {
  it('binds every output-producing seam to explicit renderer, PNG, and ZIP identities', async () => {
    const firstCompiler = createExtrasCompiler(boundedOverrides({
      dependencies: fakeDependencies('first'),
      encodePng: (width) => new Uint8Array([...encodedSize(width), 1]),
    }))
    const secondCompiler = createExtrasCompiler(boundedOverrides({
      dependencies: fakeDependencies('second'),
      encodePng: (width) => new Uint8Array([...encodedSize(width), 2]),
    }))
    const firstAttempt = await firstCompiler.createAttempt(project(), request(16))
    const secondAttempt = await secondCompiler.createAttempt(project(), request(16))
    const [first, second] = await Promise.all([firstAttempt.compile(), secondAttempt.compile()])

    expect(firstAttempt.attemptId).not.toBe(secondAttempt.attemptId)
    expect(first.bytes).not.toEqual(second.bytes)
    expect(first.provenance.rendererIdentity.id).toBe('test-extras-renderer-first')
    expect(first.provenance.encoderIdentities.map(({ id }) => id)).toEqual([
      'test-extras-png-first',
      'test-extras-webp-first',
      'test-extras-zip-first',
    ])
  })

  it('rejects an injected output seam without its explicit dependency declaration', () => {
    expect(() => createExtrasCompiler({ dependencies: {
      renderer: {
        renderPixels: async () => new Uint8ClampedArray([0, 0, 0, 255]),
      },
    } } as unknown as ExtrasCompilerOverrides))
      .toThrowError(expect.objectContaining({ code: 'extras.dependency-declaration' }))
  })

  it('rejects an injected seam that copies a governed production declaration', () => {
    expect(() => createExtrasCompiler({ dependencies: {
      png: {
        declaration: { ...pngEncoderDeclaration },
        encode: (width) => encodedSize(width),
        inspect: inspectedSize,
      },
    } })).toThrowError(expect.objectContaining({ code: 'extras.dependency-declaration' }))
  })

  it.each([
    'sha256-invalid',
    `sha256-${'A'.repeat(64)}`,
    `sha256-${'a'.repeat(63)}`,
    `sha256-${'a'.repeat(65)}`,
  ])('rejects malformed source identity %s before rendering', async (sha256) => {
    const input = project()
    const invalidProject = { ...input, source: { ...input.source, sha256 } } as ProjectDocument
    const renderPixels = vi.fn(async () => new Uint8ClampedArray([0, 0, 0, 255]))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect(compiler.createAttempt(invalidProject, request(16)))
      .rejects.toMatchObject({ code: 'extras.source-identity' })
    expect(renderPixels).not.toHaveBeenCalled()
  })

  it('normalizes order and returns deterministic PNG, metadata, and ZIP bytes', async () => {
    const compiler = createExtrasCompiler({
      dependencies: { renderer: {
        declaration: dependencyDeclaration('test-solid-renderer'),
        renderPixels: (_project, size) => solidPixels(size),
      } },
    })
    const first = await (await compiler.createAttempt(project(), request(32, 16))).compile()
    const second = await (await compiler.createAttempt(project(), request(16, 32))).compile()

    expect(first).toEqual(second)
    expect(first.inventory.entries.map(({ path }) => path)).toEqual([
      'png/icon-16x16.png',
      'png/icon-32x32.png',
    ])
    expect(first.inventory).toMatchObject({
      schemaVersion: 2,
      platformValidated: false,
      semantics: 'non-platform-extras',
      projectIdentity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
      requestIdentity: expect.stringMatching(/^sha256-[a-f0-9]{64}$/),
      compilerIdentity: { id: 'icon-extras-compiler', version: '4.0.0', hash: expect.stringMatching(/^sha256-/) },
      archivePolicy: { maximumAssets: 60, metadataEntries: 2, maximumEntries: 62 },
    })
    expect(first.provenance).toMatchObject({
      schemaVersion: 2,
      platformValidated: false,
      semantics: 'non-platform-extras',
      source: { kind: 'raster', sha256: `sha256-${'a'.repeat(64)}`, origin: 'upload' },
    })
    expect(first.inventory.encoderIdentities.map(({ id }) => id)).toEqual([
      'icon-canonical-rgba-png-encoder',
      'icon-deterministic-zip-encoder',
      'icon-repo-libwebp-webp-encoder',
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

  it('settles cancellation promptly and suppresses a renderer result that arrives late', async () => {
    let release: ((pixels: Uint8ClampedArray) => void) | undefined
    const renderPixels = vi.fn(() => new Promise<Uint8ClampedArray>((resolve) => { release = resolve }))
    const encodePng = vi.fn((width: number) => encodedSize(width))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels, encodePng }))
    const attempt = await compiler.createAttempt(project(), request(16))
    const compiling = attempt.compile()
    await vi.waitFor(() => expect(renderPixels).toHaveBeenCalledOnce())

    attempt.cancel('never-settling renderer cancelled')

    expect(await settleWithin(compiling)).toMatchObject({
      status: 'rejected',
      reason: { name: 'AbortError' },
    })
    release?.(new Uint8ClampedArray([0, 0, 0, 255]))
    await Promise.resolve()
    expect(encodePng).not.toHaveBeenCalled()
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
    const oldRejection = expect(oldCompilation).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(calls).toBe(1))
    const currentAttempt = await compiler.createAttempt(project('current'), request(16))
    release?.(new Uint8ClampedArray([0, 0, 0, 255]))

    await oldRejection
    await expect(currentAttempt.compile()).resolves.toMatchObject({ inventory: { entries: [{ width: 16 }] } })
  })

  it('supersedes an active generation before rejecting a newer invalid request', async () => {
    const renderPixels = vi.fn(() => new Promise<Uint8ClampedArray>(() => undefined))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))
    const oldAttempt = await compiler.createAttempt(project('old'), request(16))
    const oldCompilation = oldAttempt.compile()
    const oldSettlement = settleWithin(oldCompilation)
    await vi.waitFor(() => expect(renderPixels).toHaveBeenCalledOnce())

    await expect(compiler.createAttempt(project('invalid replacement'), { outputs: [] }))
      .rejects.toMatchObject({ code: 'extras.request-count' })

    expect(await oldSettlement).toMatchObject({
      status: 'rejected',
      reason: { name: 'AbortError' },
    })
  })

  it('does not retain or abort the latest attempt after terminal completion', async () => {
    let completedSignal: AbortSignal | undefined
    const compiler = createExtrasCompiler(boundedOverrides({
      renderPixels(_project, _size, signal) {
        completedSignal = signal
        return new Uint8ClampedArray([0, 0, 0, 255])
      },
    }))
    const completedAttempt = await compiler.createAttempt(project('completed'), request(16))
    await completedAttempt.compile()
    expect(completedSignal?.aborted).toBe(false)

    const nextAttempt = await compiler.createAttempt(project('next'), request(16))

    expect(completedSignal?.aborted).toBe(false)
    nextAttempt.cancel('test cleanup')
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

function webpAwareOverrides(overrides: BoundedDependencyOverrides = {}): ExtrasCompilerOverrides {
  const base = boundedOverrides(overrides)
  return {
    ...base,
    dependencies: {
      ...base.dependencies!,
      webp: {
        declaration: (overrides.dependencies ?? fakeDependencies()).webpEncoder,
        createSession: overrides.createWebpSession ?? (() => ({
          encode: async (width: number) => webpEncodedSize(width),
          close: () => undefined,
        })),
      },
    },
  }
}

describe('Extras Compiler WebP format contract', () => {

  it.each([
    ['duplicate same-format same-size', { outputs: [{ format: 'webp', width: 32, height: 32 }, { format: 'webp', width: 32, height: 32 }] }],
    ['duplicate cross-format png collision', { outputs: [{ format: 'png', width: 32, height: 32 }, { format: 'png', width: 32, height: 32 }] }],
  ])('rejects $0 before rendering', async (_label, invalid) => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray())
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect(compiler.createAttempt(project(), invalid as ExtrasRequest)).rejects.toMatchObject({ code: 'extras.request-duplicate' })
    expect(renderPixels).not.toHaveBeenCalled()
  })

  it('accepts the same size once as PNG and once as WebP and sorts size ascending, png before webp', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const bundle = await (await compiler.createAttempt(
      project(),
      { outputs: [
        { format: 'webp', width: 32, height: 32 },
        { format: 'webp', width: 16, height: 16 },
        { format: 'png', width: 32, height: 32 },
        { format: 'png', width: 16, height: 16 },
      ] },
    )).compile()

    expect(bundle.inventory.entries.map(({ path }) => path)).toEqual([
      'png/icon-16x16.png',
      'webp/icon-16x16.webp',
      'png/icon-32x32.png',
      'webp/icon-32x32.webp',
    ])
  })

  it('renders canonical pixels exactly once per distinct size for mixed-format requests', async () => {
    const renderPixels = vi.fn(async (_renderProject: unknown, size: number) => solidPixels(size))
    const compiler = createExtrasCompiler(webpAwareOverrides({ renderPixels }))

    await (await compiler.createAttempt(
      project(),
      { outputs: [
        { format: 'png', width: 16, height: 16 },
        { format: 'webp', width: 16, height: 16 },
        { format: 'webp', width: 32, height: 32 },
      ] },
    )).compile()

    expect(renderPixels.mock.calls.map(([, size]) => size)).toEqual([16, 32])
  })

  it('binds per-entry encoder identities and closes the reopened WebP bytes', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const bundle = await (await compiler.createAttempt(
      project(),
      { outputs: [{ format: 'png', width: 16, height: 16 }, { format: 'webp', width: 16, height: 16 }] },
    )).compile()
    const reopened = unpackZip(bundle.bytes)

    const byFormat = new Map(bundle.inventory.entries.map((entry) => [entry.format, entry]))
    expect(byFormat.get('png')?.encoderIdentity.id).toBe('test-extras-png-default')
    expect(byFormat.get('webp')?.encoderIdentity.id).toBe('test-extras-webp-default')
    for (const entry of bundle.inventory.entries) {
      expect(reopened[entry.path]).toHaveLength(entry.byteLength)
      expect(`sha256-${await sha256Hex(reopened[entry.path])}`).toBe(entry.sha256)
    }
  })

  it('rejects more than twenty unique sizes and declares the sixty-asset envelope archive policy', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    await expect(compiler.createAttempt(project(), request(...Array.from({ length: 21 }, (_, index) => 16 + index))))
      .rejects.toMatchObject({ code: 'extras.request-size-count' })

    const sizes = [...Array.from({ length: 20 }, (_, index) => 16 + index)]
    const bundle = await (await compiler.createAttempt(
      project(),
      { outputs: sizes.flatMap((size) => [{ format: 'png', width: size, height: size }, { format: 'webp', width: size, height: size }]) },
    )).compile()

    expect(bundle.inventory.entries).toHaveLength(40)
    expect(bundle.inventory.archivePolicy).toMatchObject({ maximumAssets: 60, metadataEntries: 2, maximumEntries: 62 })
    expect(Object.keys(unpackZip(bundle.bytes))).toHaveLength(42)
  })

  it('fails closed without an archive when the WebP session rejects', async () => {
    const webpFailure = new IconError('webp.encode-failed', 'injected webp failure')
    const compiler = createExtrasCompiler(webpAwareOverrides({
      createWebpSession: () => ({
        encode: () => Promise.reject(webpFailure),
        close: () => undefined,
      }),
    }))
    const attempt = await compiler.createAttempt(
      project(),
      { outputs: [{ format: 'webp', width: 16, height: 16 }] },
    )

    await expect(attempt.compile()).rejects.toBe(webpFailure)
    expect(attempt.compile()).toBeInstanceOf(Promise)
  })

  it('propagates the encoder identity closure into provenance for webp-only requests', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const bundle = await (await compiler.createAttempt(project(), webpRequest(16))).compile()

    expect(bundle.provenance.encoderIdentities.map(({ id }) => id)).toContain('test-extras-webp-default')
    expect(bundle.inventory.provenanceIdentity).toBe(bundle.provenance.identity)
  })
})

const svgDecoder = new TextDecoder()
const svgTestEncoder = new TextEncoder()
const svgSourceText = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 2 3 H 22 V 21 H 2 Z" fill="#112233" fill-rule="nonzero" opacity="1"/></svg>'

async function svgSource(text = svgSourceText): Promise<ImportedSvg> {
  return importPathOnlySvg({ name: 'vector source.svg', text, byteLength: svgTestEncoder.encode(text).byteLength })
}

async function svgRasterAsset(name = 'Background image'): Promise<ImportedRaster> {
  const rgba = new Uint8ClampedArray([17, 34, 51, 255])
  const normalizedPng = encodeRgbaPng(1, 1, rgba)
  return {
    kind: 'raster',
    name,
    byteLength: normalizedPng.byteLength,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng,
    sha256: await sha256Hex(normalizedPng),
  }
}

async function svgSafeSource(): Promise<ImportedSafeSvg> {
  const normalizedSource = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g><path d="M 0 0 H 1 V 1 Z"/></g></svg>'
  const rgba = new Uint8ClampedArray([17, 34, 51, 255])
  return {
    kind: 'safe-svg',
    name: 'Safe SVG source',
    byteLength: svgTestEncoder.encode(normalizedSource).byteLength,
    viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
    elementCount: 3,
    width: 1,
    height: 1,
    normalizedSource,
    rgba,
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: encodeRgbaPng(1, 1, rgba),
    sha256: await sha256Hex(svgTestEncoder.encode(normalizedSource)),
  }
}

async function svgTextSource(): Promise<ImportedText> {
  const canonicalAsset = await svgRasterAsset('Rendered text')
  return {
    kind: 'text',
    name: 'A',
    intent: {
      text: 'A',
      letterSpacing: 0,
      font: { id: 'abeezee-regular', version: '1.003', fingerprint: `sha256-${'a'.repeat(64)}` },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

async function svgProject(input: Readonly<{
  source?: ImportedSvg | ImportedRaster | ImportedText | ImportedSafeSvg
  sourceKind?: 'path-only-svg' | 'raster' | 'text' | 'safe-svg'
  trim?: boolean
  effect?: ProjectDocument['recipe']['foreground']['effect']
  background?: ProjectDocument['recipe']['background']
}> = {}): Promise<ProjectDocument> {
  const sourceKind = input.sourceKind ?? 'path-only-svg'
  const source = input.source ?? (sourceKind === 'path-only-svg'
    ? await svgSource()
    : sourceKind === 'raster'
      ? await svgRasterAsset('Raster source')
      : sourceKind === 'text'
        ? await svgTextSource()
        : await svgSafeSource())
  return {
    schemaVersion: 11,
    name: 'Extras svg fixture',
    enabledTargets: ['android', 'ios', 'web'],
    source,
    sourceOrigin: sourceKind === 'text' ? { kind: 'text' } : { kind: 'upload' },
    recipe: {
      background: input.background ?? { kind: 'solid', color: { red: 1, green: 2, blue: 3, alpha: 255 } },
      foreground: {
        scale: 1,
        positionX: 0,
        positionY: 0,
        padding: 0,
        trim: input.trim ?? false,
        effect: input.effect ?? 'none',
      },
    },
    overrides: {},
  }
}

describe('Extras Compiler SVG format contract', () => {
  const trimSvgSourceText = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M 4 5 H 20 V 19 H 4 Z" fill="#112233" fill-rule="nonzero" opacity="1"/></svg>'


  function svgRequest(outputs: ExtrasRequest['outputs'] = []): ExtrasRequest {
    return { outputs, svg: true }
  }

  type IneligibleSvgFlags = Readonly<{
    sourceKind?: 'raster' | 'text' | 'safe-svg'
    background?: ProjectDocument['recipe']['background'] | 'image-placeholder'
    effect?: ProjectDocument['recipe']['foreground']['effect']
  }>

  const ineligibleSvgCases: ReadonlyArray<readonly [string, string, IneligibleSvgFlags]> = [
    ['raster source', 'extras.svg.source-raster', { sourceKind: 'raster' }],
    ['text source', 'extras.svg.source-text-raster', { sourceKind: 'text' }],
    ['safe-svg source', 'extras.svg.source-safe-svg-unproven', { sourceKind: 'safe-svg' }],
    ['image background', 'extras.svg.background-image', { background: 'image-placeholder' }],
    ['gradient background', 'extras.svg.background-gradient-unproven', { background: { kind: 'linear-gradient', startColor: { red: 1, green: 2, blue: 3, alpha: 255 }, endColor: { red: 4, green: 5, blue: 6, alpha: 255 }, angleDegrees: 90 } }],
    ['foreground effect', 'extras.svg.foreground-effect', { effect: 'drop-shadow' }],
  ]

  it.each(ineligibleSvgCases)('rejects an ineligible svg request ($0) with the typed core reason before rendering', async (_label, code, flags) => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray())
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))
    const background = flags.background === 'image-placeholder'
      ? { kind: 'image' as const, image: await svgRasterAsset(), fit: 'cover' as const, positionX: 0, positionY: 0 }
      : flags.background
    const ineligibleProject = await svgProject({ ...flags, background })

    await expect(compiler.createAttempt(ineligibleProject, svgRequest()))
      .rejects.toMatchObject({ code })
    expect(renderPixels).not.toHaveBeenCalled()
  })

  it('fails closed on an ineligible svg request and leaves the immediate png-only regeneration intact', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const rasterProject = await svgProject({ sourceKind: 'raster' })

    await expect(compiler.createAttempt(rasterProject, { outputs: [{ format: 'png', width: 16, height: 16 }], svg: true }))
      .rejects.toMatchObject({ code: 'extras.svg.source-raster' })

    const recovery = await compiler.createAttempt(rasterProject, request(16))
    const bundle = await recovery.compile()
    expect(bundle.inventory.entries.map(({ format }) => format)).toEqual(['png'])
  })

  it('canonicalizes bare-hex path-only source identities into the provenance closure', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(await svgProject(), svgRequest())).compile()

    expect(bundle.provenance.source.sha256).toMatch(/^sha256-[a-f0-9]{64}$/)
    expect(bundle.provenance.source.kind).toBe('path-only-svg')
  })

  it('accepts an svg-only request on an eligible project and closes the svg inventory entry', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(await svgProject(), svgRequest())).compile()

    expect(bundle.inventory.entries.map(({ path }) => path)).toEqual(['svg/icon.svg'])
    const entry = bundle.inventory.entries[0]!
    expect(entry.format).toBe('svg')
    expect(entry.width).toBe(512)
    expect(entry.height).toBe(512)
    expect(entry.encoderIdentity.id).toBe('icon-extras-svg-serializer')
    const reopened = unpackZip(bundle.bytes)
    const svgBytes = reopened['svg/icon.svg']!
    expect(svgBytes.byteLength).toBe(entry.byteLength)
    expect(`sha256-${await sha256Hex(svgBytes)}`).toBe(entry.sha256)
    expect(svgDecoder.decode(svgBytes)).toContain('viewBox="0 0 512 512"')
    expect(bundle.provenance.encoderIdentities.map(({ id }) => id)).toEqual([
      'icon-extras-svg-eligibility',
      'icon-extras-svg-serializer',
      'test-extras-png-default',
      'test-extras-webp-default',
      'test-extras-zip-default',
    ])
    expect(bundle.inventory.provenanceIdentity).toBe(bundle.provenance.identity)
  })

  it('compiles a mixed png and svg request into raster entries followed by exactly one svg entry', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(
      await svgProject(),
      { outputs: [{ format: 'webp', width: 32, height: 32 }, { format: 'png', width: 16, height: 16 }], svg: true },
    )).compile()

    expect(bundle.inventory.entries.map(({ path }) => path)).toEqual([
      'png/icon-16x16.png',
      'webp/icon-32x32.webp',
      'svg/icon.svg',
    ])
    expect(bundle.inventory.encoderIdentities.map(({ id }) => id)).toEqual([
      'icon-extras-svg-eligibility',
      'icon-extras-svg-serializer',
      'test-extras-png-default',
      'test-extras-webp-default',
      'test-extras-zip-default',
    ])
  })

  it('serializes a bounded-trim eligible project through the opaque-plan seam', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(
      await svgProject({ source: await svgSource(trimSvgSourceText), trim: true }),
      svgRequest(),
    )).compile()

    const reopened = unpackZip(bundle.bytes)
    expect(svgDecoder.decode(reopened['svg/icon.svg']!)).toContain('clip-path="url(#extras-svg-source-viewport-v1)"')
  })

  it('derives a distinct deterministic attempt identity for svg requests', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const eligible = await svgProject()
    const sized = [{ format: 'png' as const, width: 16, height: 16 }]
    const svgAttempt = await compiler.createAttempt(eligible, { outputs: sized, svg: true })
    const pngAttempt = await compiler.createAttempt(eligible, { outputs: sized })
    const svgAgain = await compiler.createAttempt(eligible, { outputs: sized, svg: true })

    expect(svgAttempt.attemptId).not.toBe(pngAttempt.attemptId)
    expect(svgAttempt.attemptId).toBe(svgAgain.attemptId)
  })

  it('keeps png-only requests free of svg identities on ineligible projects', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(await svgProject({ sourceKind: 'raster' }), request(16))).compile()

    expect(bundle.inventory.entries.map(({ format }) => format)).toEqual(['png'])
    expect(bundle.inventory.encoderIdentities.map(({ id }) => id)).not.toContain('icon-extras-svg-serializer')
  })

  it.each([
    ['non-boolean svg selection', { outputs: [{ format: 'png', width: 16, height: 16 }], svg: 'yes' }, 'extras.request-format'],
    ['svg inside size outputs', { outputs: [{ format: 'svg', width: 16, height: 16 }] }, 'extras.request-format'],
    ['nothing requested', { outputs: [], svg: false }, 'extras.request-count'],
  ] as const)('rejects $0 before rendering', async (_label, invalid, code) => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray())
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect(compiler.createAttempt(await svgProject(), invalid as ExtrasRequest))
      .rejects.toMatchObject({ code })
    expect(renderPixels).not.toHaveBeenCalled()
  })

  it('fails closed without an archive when an injected seam rejects during a mixed request', async () => {
    let packageCalls = 0
    const compiler = createExtrasCompiler(boundedOverrides({
      package: () => {
        packageCalls += 1
        throw new IconError('zip.test-failure', 'injected zip failure')
      },
    }))
    const attempt = await compiler.createAttempt(
      await svgProject(),
      { outputs: [{ format: 'png', width: 16, height: 16 }], svg: true },
    )

    await expect(attempt.compile()).rejects.toMatchObject({ code: 'zip.test-failure' })
    expect(packageCalls).toBe(1)
  })
})

describe('Extras Compiler maximum combined envelope (#121)', () => {
  const CANONICAL_20_SIZES = [16, 20, 24, 32, 40, 48, 57, 60, 64, 72, 76, 96, 120, 128, 144, 152, 180, 192, 512, 4096]

  function combinedRequest(): ExtrasRequest {
    return {
      outputs: CANONICAL_20_SIZES.flatMap((size) => [
        { format: 'png' as const, width: size, height: size },
        { format: 'webp' as const, width: size, height: size },
      ]),
      svg: true,
    }
  }

  it('rejects a request whose unique sizes exceed the 20,000,000 square-pixel budget before any work', async () => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray([0, 0, 0, 255]))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect(compiler.createAttempt(project(), request(4096, 4095)))
      .rejects.toMatchObject({ code: 'extras.request-pixel-budget' })
    expect(renderPixels).not.toHaveBeenCalled()
  })

  it('accepts the canonical twenty-size vector inside the square-pixel budget', async () => {
    const renderPixels = vi.fn(async () => new Uint8ClampedArray(4))
    const compiler = createExtrasCompiler(boundedOverrides({ renderPixels }))

    await expect((await compiler.createAttempt(project(), request(...CANONICAL_20_SIZES))).compile())
      .resolves.toMatchObject({ inventory: { entries: { length: 20 } } })
    expect(renderPixels).toHaveBeenCalledTimes(20)
  })

  it('bumps the compiler and provenance declarations to the bounded-envelope v4 contract', async () => {
    const compiler = createExtrasCompiler(boundedOverrides())
    const bundle = await (await compiler.createAttempt(project(), request(16))).compile()

    expect(bundle.inventory.compilerIdentity).toMatchObject({ id: 'icon-extras-compiler', version: '4.0.0' })
    expect(bundle.inventory.provenanceContractIdentity).toMatchObject({ id: 'icon-extras-provenance', version: '4.0.0' })
  })

  it('compiles the maximum combined request into 41 assets plus 2 metadata entries under the 62-entry ceiling', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const bundle = await (await compiler.createAttempt(await svgProject(), combinedRequest())).compile()

    expect(bundle.inventory.entries).toHaveLength(41)
    expect(Object.keys(unpackZip(bundle.bytes))).toHaveLength(43)
    expect(bundle.inventory.archivePolicy).toEqual({
      maximumAssets: 60,
      metadataEntries: 2,
      maximumEntries: 62,
      inventoryPath: 'extras-inventory.json',
      provenancePath: 'extras-provenance.json',
    })
    expect(bundle.inventory.entries.map(({ path }) => path)).toEqual([
      ...CANONICAL_20_SIZES.flatMap((size) => [`png/icon-${size}x${size}.png`, `webp/icon-${size}x${size}.webp`]),
      'svg/icon.svg',
    ])
  })

  it('produces byte-identical archives for different permutations of the maximum combined request', async () => {
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const firstAttempt = await compiler.createAttempt(await svgProject(), combinedRequest())
    const first = await firstAttempt.compile()
    const reversedOutputs = [...combinedRequest().outputs].reverse()
    const secondAttempt = await compiler.createAttempt(await svgProject(), { outputs: reversedOutputs, svg: true })
    const second = await secondAttempt.compile()

    expect(secondAttempt.requestIdentity).toBe(firstAttempt.requestIdentity)
    expect(second.inventory.identity).toBe(first.inventory.identity)
    expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(true)
  })

  it('renders each canonical size exactly once and keeps exactly one WebP session for the maximum combined request', async () => {
    const renderPixels = vi.fn(async (_project: unknown, size: number) => {
      void _project
      return new Uint8ClampedArray(4).fill(size % 255)
    })
    const createWebpSession = vi.fn(() => ({
      encode: async (width: number) => webpEncodedSize(width),
      close: () => undefined,
    }))
    const compiler = createExtrasCompiler(webpAwareOverrides({ renderPixels, createWebpSession }))

    await (await compiler.createAttempt(await svgProject(), combinedRequest())).compile()

    expect(renderPixels.mock.calls.map(([, size]) => size)).toEqual([...CANONICAL_20_SIZES].sort((left, right) => left - right))
    expect(createWebpSession).toHaveBeenCalledTimes(1)
  })

  it('enforces the 83,886,080-byte single-entry ceiling fail-closed', async () => {
    let inspectedWidth = 16
    const compiler = createExtrasCompiler(boundedOverrides({
      encodePng: async () => new Uint8Array(83_886_081),
      inspectPng: () => ({ width: inspectedWidth, height: inspectedWidth, bitDepth: 8, colorType: 6, chunks: ['IHDR', 'sRGB', 'IDAT', 'IEND'] }),
    }))
    const attempt = await compiler.createAttempt(project(), request((inspectedWidth = 16)))

    await expect(attempt.compile()).rejects.toMatchObject({ code: 'extras.entry-capacity' })
  })

  it('enforces the 201,326,592-byte cumulative asset ceiling fail-closed', async () => {
    const chunk = new Uint8Array(70_000_000)
    let inspectedWidth = 16
    const compiler = createExtrasCompiler(boundedOverrides({
      encodePng: async (width: number) => {
        inspectedWidth = width
        return chunk
      },
      inspectPng: () => ({ width: inspectedWidth, height: inspectedWidth, bitDepth: 8, colorType: 6, chunks: ['IHDR', 'sRGB', 'IDAT', 'IEND'] }),
    }))
    const attempt = await compiler.createAttempt(project(), request(16, 17, 18))

    await expect(attempt.compile()).rejects.toMatchObject({ code: 'extras.archive-capacity' })
  })

  it('enforces the 201,326,592-byte packaged archive ceiling fail-closed', async () => {
    const compiler = createExtrasCompiler(boundedOverrides({ package: () => new Uint8Array(201_326_593) }))
    const attempt = await compiler.createAttempt(project(), request(16))

    await expect(attempt.compile()).rejects.toMatchObject({ code: 'extras.archive-capacity' })
  })

  it('enforces the 536,870,912-byte compiler-owned peak ceiling fail-closed', async () => {
    const oversizedRender = new Uint8ClampedArray(540_000_000)
    const compiler = createExtrasCompiler(boundedOverrides({
      renderPixels: async () => oversizedRender,
      encodePng: async () => new Uint8Array(4),
    }))
    const attempt = await compiler.createAttempt(project(), request(16))

    await expect(attempt.compile()).rejects.toMatchObject({ code: 'extras.memory-ceiling' })
  })

  it('reports per-asset progress facts at the attempt options seam', async () => {
    const onProgress = vi.fn()
    const compiler = createExtrasCompiler(webpAwareOverrides())
    const attempt = await compiler.createAttempt(
      await svgProject(),
      { outputs: [{ format: 'png', width: 16, height: 16 }, { format: 'webp', width: 32, height: 32 }], svg: true },
      { onProgress },
    )
    await attempt.compile()

    expect(onProgress).toHaveBeenCalledTimes(3)
    expect(onProgress).toHaveBeenNthCalledWith(1, { completedAssets: 1, totalAssets: 3 })
    expect(onProgress).toHaveBeenNthCalledWith(3, { completedAssets: 3, totalAssets: 3 })
  })
})
