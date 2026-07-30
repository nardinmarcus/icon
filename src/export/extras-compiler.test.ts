import { describe, expect, it, vi } from 'vitest'
import type { ProjectDocument } from '../model/types'
import { sha256Hex, type CompilerDependencyDeclaration } from './artifact'
import type { PngInspection } from './png'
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
  })
}

type BoundedDependencyOverrides = Readonly<{
  dependencies?: ReturnType<typeof fakeDependencies>
  renderPixels?: NonNullable<ExtrasCompilerDependencyBundle['renderer']>['renderPixels']
  encodePng?: NonNullable<ExtrasCompilerDependencyBundle['png']>['encode']
  inspectPng?: NonNullable<ExtrasCompilerDependencyBundle['png']>['inspect']
  package?: NonNullable<ExtrasCompilerDependencyBundle['zip']>['package']
  unpack?: NonNullable<ExtrasCompilerDependencyBundle['zip']>['unpack']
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
    },
  }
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
    ['more than twenty outputs', request(...Array.from({ length: 21 }, (_, index) => 16 + index)), 'extras.request-count'],
    ['duplicate square', request(32, 32), 'extras.request-duplicate'],
    ['rectangle', { outputs: [{ format: 'png', width: 32, height: 64 }] }, 'extras.request-square'],
    ['non-integer', { outputs: [{ format: 'png', width: 32.5, height: 32.5 }] }, 'extras.request-size'],
    ['below range', request(15), 'extras.request-range'],
    ['above range', request(4097), 'extras.request-range'],
    ['unsupported format', { outputs: [{ format: 'webp', width: 32, height: 32 }] }, 'extras.request-format'],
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
    'a'.repeat(64),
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
