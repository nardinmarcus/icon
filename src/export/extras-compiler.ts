import { canonicalJson } from '../core/canonical-json'
import { deepFreeze } from '../core/freeze'
import { IconError } from '../core/IconError'
import { isolateProject } from '../model/project'
import type { ProjectDocument } from '../model/types'
import { createRenderProject, type RenderProject } from '../render/plan'
import { renderProjectPixels } from '../render/raster'
import { sha256Hex, textBytes, type CompilerDependencyDeclaration } from './artifact'
import { pngEncoderDeclaration, webpEncoderDeclaration, zipEncoderDeclaration } from './compiler-dependencies'
import { createDeliveryProjectIdentity } from './delivery-manifest'
import {
  extrasSvgEligibilityDeclaration,
  extrasSvgSerializerDeclaration,
  resolveExtrasSvgEligibility,
  serializeExtrasSvg,
  type ExtrasSvgArtifact,
  type ExtrasSvgSerializationPlan,
} from './extras-svg'
import { encodeRgbaPng, inspectPng, type PngInspection } from './png'
import { createWebpEncoderSession } from './webp'
import { packageZip, unpackZip } from './zip'

const MINIMUM_SIZE = 16
const MAXIMUM_SIZE = 4096
// Accepted #121 numeric envelope: the archive policy is a fail-closed CEILING
// (60 assets + 2 metadata = 62 entries), not a quota. Under the merged single
// canonical SVG shape the maximum expressible combined request is
// 20 sizes × (PNG+WebP) + 1 SVG = 41 assets + 2 metadata = 43 entries.
const MAXIMUM_ASSETS = 60
const MAXIMUM_ENTRIES = 62
const MAXIMUM_SIZES = 20
const MAXIMUM_PIXEL_BUDGET = 20_000_000
const MAXIMUM_SINGLE_ENTRY_BYTES = 83_886_080
const MAXIMUM_ARCHIVE_BYTES = 201_326_592
const MAXIMUM_METADATA_BYTES = 1_048_576
const MAXIMUM_OWNED_LIVE_BYTES = 536_870_912
const INVENTORY_PATH = 'extras-inventory.json'
const PROVENANCE_PATH = 'extras-provenance.json'
const SVG_ASSET_PATH = 'svg/icon.svg'
const SVG_OUTPUT_SIZE = 512
const SVG_SERIALIZED_PREFIX = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
const svgDecoder = new TextDecoder()

const extrasCompilerDeclaration: CompilerDependencyDeclaration = Object.freeze({
  id: 'icon-extras-compiler',
  version: '4.0.0',
  contract: 'immutable-project-snapshot:png-webp-svg:canonical-metadata:serial-assets:zip-reopen-v4:bounded-envelope-v1',
})

const extrasProvenanceDeclaration: CompilerDependencyDeclaration = Object.freeze({
  id: 'icon-extras-provenance',
  version: '4.0.0',
  contract: 'non-platform-extras:project-request-compiler-encoder-source-identities-v4',
})

const extrasRendererDeclaration: CompilerDependencyDeclaration = Object.freeze({
  id: 'icon-canonical-icon-project-renderer',
  version: '1.0.0',
  contract: 'isolated-project:create-render-project:render-plan-v5:rgba8-srgb',
})

export type ExtrasOutputRequest = Readonly<{
  format: string
  width: number
  height: number
}>

export type ExtrasRequest = Readonly<{
  outputs: readonly ExtrasOutputRequest[]
  svg?: boolean
}>

export type ExtrasFormat = 'png' | 'webp' | 'svg'

export type ExtrasWebpEncoderSession = Readonly<{
  encode(width: number, height: number, pixels: Uint8Array | Uint8ClampedArray): Promise<Uint8Array>
  close(): void
}>

export type ExtrasDependencyIdentity = Readonly<{
  id: string
  version: string
  hash: string
}>

export type ExtrasInventoryEntry = Readonly<{
  path: string
  format: ExtrasFormat
  width: number
  height: number
  byteLength: number
  sha256: string
  encoderIdentity: ExtrasDependencyIdentity
}>

export type ExtrasInventory = Readonly<{
  schemaVersion: 2
  identity: string
  platformValidated: false
  semantics: 'non-platform-extras'
  projectIdentity: string
  requestIdentity: string
  compilerIdentity: ExtrasDependencyIdentity
  provenanceContractIdentity: ExtrasDependencyIdentity
  rendererIdentity: ExtrasDependencyIdentity
  encoderIdentities: readonly ExtrasDependencyIdentity[]
  provenanceIdentity: string
  archivePolicy: Readonly<{
    maximumAssets: 60
    metadataEntries: 2
    maximumEntries: 62
    inventoryPath: 'extras-inventory.json'
    provenancePath: 'extras-provenance.json'
  }>
  entries: readonly ExtrasInventoryEntry[]
}>

export type ExtrasProvenance = Readonly<{
  schemaVersion: 2
  identity: string
  platformValidated: false
  semantics: 'non-platform-extras'
  projectIdentity: string
  requestIdentity: string
  compilerIdentity: ExtrasDependencyIdentity
  provenanceContractIdentity: ExtrasDependencyIdentity
  rendererIdentity: ExtrasDependencyIdentity
  encoderIdentities: readonly ExtrasDependencyIdentity[]
  source: Readonly<{
    kind: ProjectDocument['source']['kind']
    sha256: string
    origin: ProjectDocument['sourceOrigin']['kind']
  }>
}>

export type ExtrasBundle = Readonly<{
  filename: string
  bytes: Uint8Array
  inventory: ExtrasInventory
  provenance: ExtrasProvenance
}>

export type ExtrasCompileProgress = Readonly<{ completedAssets: number; totalAssets: number }>

export type ExtrasCompilationAttempt = Readonly<{
  attemptId: string
  projectIdentity: string
  requestIdentity: string
  compile(): Promise<ExtrasBundle>
  cancel(reason?: unknown): void
}>

export type ExtrasCompilerDependencyBundle = Readonly<{
  renderer?: Readonly<{
    declaration: CompilerDependencyDeclaration
    renderPixels(
      project: RenderProject,
      size: number,
      signal: AbortSignal,
    ): Uint8ClampedArray | Promise<Uint8ClampedArray>
  }>
  png?: Readonly<{
    declaration: CompilerDependencyDeclaration
    encode(
      width: number,
      height: number,
      pixels: Uint8Array | Uint8ClampedArray,
      signal: AbortSignal,
    ): Uint8Array | Promise<Uint8Array>
    inspect(bytes: Uint8Array): PngInspection
  }>
  zip?: Readonly<{
    declaration: CompilerDependencyDeclaration
    package(entries: Readonly<Record<string, Uint8Array>>): Uint8Array
    unpack(bytes: Uint8Array): Readonly<Record<string, Uint8Array>>
  }>
  webp?: Readonly<{
    declaration: CompilerDependencyDeclaration
    createSession(attemptId: string, signal: AbortSignal): ExtrasWebpEncoderSession
  }>
}>

export type ExtrasCompilerOverrides = Readonly<{ dependencies?: ExtrasCompilerDependencyBundle }>

type NormalizedOutput = Readonly<{ format: ExtrasFormat; width: number; height: number }>

type NormalizedRequest = Readonly<{ outputs: readonly NormalizedOutput[]; svg: boolean }>

type ExtrasSvgContext = Readonly<{
  plan: ExtrasSvgSerializationPlan
  eligibilityIdentity: ExtrasDependencyIdentity
  serializerIdentity: ExtrasDependencyIdentity
}>

function abortError(reason: unknown, fallback: string): DOMException {
  return new DOMException(typeof reason === 'string' ? reason : fallback, 'AbortError')
}

function normalizeSourceIdentity(value: string): string {
  // The path-only SVG importer publishes bare hex digests while every other
  // importer emits the sha256-prefixed form; the Extras boundary accepts both
  // spellings of the same identity and canonicalizes to the prefixed form.
  const digest = /^sha256-([a-f0-9]{64})$/.exec(value) ?? /^([a-f0-9]{64})$/.exec(value)
  if (!digest) {
    throw new IconError('extras.source-identity', 'Extras requires a canonical lowercase SHA-256 source identity.')
  }
  return `sha256-${digest[1]}`
}

async function awaitWithAbort<T>(operation: T | PromiseLike<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw abortError(signal.reason, 'Extras compilation was cancelled.')
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const finish = (callback: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      callback()
    }
    const onAbort = () => finish(() => reject(abortError(signal.reason, 'Extras compilation was cancelled.')))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(operation).then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    )
  })
}

function normalizeRequest(request: ExtrasRequest): NormalizedRequest {
  const svgSelection = request?.svg
  if (svgSelection !== undefined && typeof svgSelection !== 'boolean') {
    throw new IconError('extras.request-format', 'The Extras SVG selection must be true or false.')
  }
  const svg = svgSelection === true
  const rasterOutputs = request?.outputs
  const rasterCount = Array.isArray(rasterOutputs) ? rasterOutputs.length : 0
  if (!Array.isArray(rasterOutputs) || rasterCount + (svg ? 1 : 0) < 1 || rasterCount + (svg ? 1 : 0) > MAXIMUM_ASSETS) {
    throw new IconError('extras.request-count', 'Extras requests must contain between one and sixty outputs.')
  }

  const seenFormats = new Set<string>()
  const seenSizes = new Set<number>()
  let squarePixelSum = 0
  const outputs = rasterOutputs.map((output) => {
    if ((output?.format !== 'png' && output?.format !== 'webp')) {
      throw new IconError('extras.request-format', 'Extras size outputs must use PNG or WebP format.')
    }
    if (!Number.isInteger(output.width) || !Number.isInteger(output.height)) {
      throw new IconError('extras.request-size', 'Extras output dimensions must be integers.')
    }
    if (output.width !== output.height) {
      throw new IconError('extras.request-square', 'Extras outputs must be square.')
    }
    if (output.width < MINIMUM_SIZE || output.width > MAXIMUM_SIZE) {
      throw new IconError('extras.request-range', 'Extras sizes must be between 16 and 4096 pixels.')
    }
    const formatKey = `${output.format}:${output.width}`
    if (seenFormats.has(formatKey)) {
      throw new IconError('extras.request-duplicate', `Extras ${output.format} size ${output.width} was requested more than once.`)
    }
    seenFormats.add(formatKey)
    if (!seenSizes.has(output.width)) {
      if (seenSizes.size >= MAXIMUM_SIZES) {
        throw new IconError('extras.request-size-count', 'Extras requests may contain at most twenty unique square sizes.')
      }
      seenSizes.add(output.width)
      squarePixelSum += output.width * output.width
    }
    return Object.freeze({ format: output.format as ExtrasFormat, width: output.width, height: output.height })
  })
  if (squarePixelSum > MAXIMUM_PIXEL_BUDGET) {
    throw new IconError(
      'extras.request-pixel-budget',
      'Extras unique sizes exceed the 20,000,000 square-pixel request budget.',
    )
  }

  return Object.freeze({
    outputs: Object.freeze(outputs.sort((left, right) =>
      left.width - right.width || (left.format === right.format ? 0 : left.format === 'png' ? -1 : 1))),
    svg,
  })
}

async function canonicalHash(value: unknown): Promise<string> {
  return `sha256-${await sha256Hex(textBytes(canonicalJson(value)))}`
}

async function declaredIdentity(
  declaration: CompilerDependencyDeclaration,
  binding: 'production' | 'injected' = 'production',
): Promise<ExtrasDependencyIdentity> {
  return Object.freeze({
    id: declaration.id,
    version: declaration.version,
    hash: await canonicalHash(binding === 'production'
      ? declaration
      : { binding: 'injected-seam-v1', declaration }),
  })
}

function sameDeclaration(
  left: CompilerDependencyDeclaration,
  right: CompilerDependencyDeclaration,
): boolean {
  return left.id === right.id && left.version === right.version && left.contract === right.contract
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

function equalPaths(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((path, index) => path === right[index])
}

function safeFilename(name: string): string {
  const stem = name.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'icon'
  return `${stem.slice(0, 64)}-extras.zip`
}

async function verifyArchive(input: Readonly<{
  bytes: Uint8Array
  assets: ReadonlyMap<string, Uint8Array>
  inventory: ExtrasInventory
  provenance: ExtrasProvenance
  unpack(bytes: Uint8Array): Readonly<Record<string, Uint8Array>>
  ensureCurrent(): void
}>): Promise<void> {
  input.ensureCurrent()
  const reopened = input.unpack(input.bytes)
  input.ensureCurrent()
  const expectedPaths = [...input.assets.keys(), INVENTORY_PATH, PROVENANCE_PATH].sort()
  const actualPaths = Object.keys(reopened).sort()
  if (actualPaths.length > MAXIMUM_ENTRIES || !equalPaths(actualPaths, expectedPaths)) {
    throw new IconError('extras.archive-paths', 'Extras archive paths do not match the bounded inventory closure.')
  }

  for (const entry of input.inventory.entries) {
    input.ensureCurrent()
    const reopenedBytes = reopened[entry.path]
    const expectedBytes = input.assets.get(entry.path)
    if (!reopenedBytes || !expectedBytes || !equalBytes(reopenedBytes, expectedBytes)) {
      throw new IconError('extras.archive-bytes', `Extras archive bytes changed for ${entry.path}.`)
    }
    if (
      reopenedBytes.byteLength !== entry.byteLength
      || `sha256-${await sha256Hex(reopenedBytes)}` !== entry.sha256
    ) {
      throw new IconError('extras.archive-hash', `Extras archive metadata changed for ${entry.path}.`)
    }
  }

  const inventoryBytes = textBytes(canonicalJson(input.inventory))
  const provenanceBytes = textBytes(canonicalJson(input.provenance))
  if (
    !reopened[INVENTORY_PATH]
    || !equalBytes(reopened[INVENTORY_PATH], inventoryBytes)
    || !reopened[PROVENANCE_PATH]
    || !equalBytes(reopened[PROVENANCE_PATH], provenanceBytes)
  ) {
    throw new IconError('extras.archive-metadata', 'Extras archive metadata is not canonical or was changed.')
  }

  const { identity: inventoryIdentity, ...inventoryContent } = input.inventory
  const { identity: provenanceIdentity, ...provenanceContent } = input.provenance
  if (
    await canonicalHash(inventoryContent) !== inventoryIdentity
    || await canonicalHash(provenanceContent) !== provenanceIdentity
    || input.inventory.provenanceIdentity !== provenanceIdentity
  ) {
    throw new IconError('extras.archive-identity', 'Extras archive metadata identities do not close.')
  }
  input.ensureCurrent()
}

function inspectSvgArtifact(
  artifact: ExtrasSvgArtifact,
  bytes: Uint8Array,
  sha256: string,
  context: ExtrasSvgContext,
): void {
  const text = svgDecoder.decode(bytes)
  if (!text.startsWith(SVG_SERIALIZED_PREFIX) || !text.endsWith('>\n')) {
    throw new IconError('extras.svg-contract', 'Serialized SVG does not match the pinned canonical serializer contract.')
  }
  if (
    artifact.byteLength !== bytes.byteLength
    || artifact.sha256 !== sha256
    || artifact.eligibilityIdentity.id !== context.eligibilityIdentity.id
    || artifact.eligibilityIdentity.version !== context.eligibilityIdentity.version
    || artifact.eligibilityIdentity.hash !== context.eligibilityIdentity.hash
    || artifact.serializerIdentity.id !== context.serializerIdentity.id
    || artifact.serializerIdentity.version !== context.serializerIdentity.version
    || artifact.serializerIdentity.hash !== context.serializerIdentity.hash
  ) {
    throw new IconError('extras.svg-contract', 'Serialized SVG does not close against its declared Extras SVG identities.')
  }
}

export function createExtrasCompiler(overrides: ExtrasCompilerOverrides = {}): Readonly<{
  createAttempt(
    project: ProjectDocument,
    request: ExtrasRequest,
    options?: Readonly<{ signal?: AbortSignal; onProgress?: (progress: ExtrasCompileProgress) => void }>,
  ): Promise<ExtrasCompilationAttempt>
}> {
  const dependencyOverrides = overrides.dependencies ?? {}
  const injectedRenderer = dependencyOverrides.renderer
  const injectedPng = dependencyOverrides.png
  const injectedZip = dependencyOverrides.zip
  const injectedWebp = dependencyOverrides.webp
  if (
    (injectedRenderer && (
      !injectedRenderer.declaration
      || typeof injectedRenderer.renderPixels !== 'function'
      || sameDeclaration(injectedRenderer.declaration, extrasRendererDeclaration)
    ))
    || (injectedPng && (
      !injectedPng.declaration
      || typeof injectedPng.encode !== 'function'
      || typeof injectedPng.inspect !== 'function'
      || sameDeclaration(injectedPng.declaration, pngEncoderDeclaration)
    ))
    || (injectedZip && (
      !injectedZip.declaration
      || typeof injectedZip.package !== 'function'
      || typeof injectedZip.unpack !== 'function'
      || sameDeclaration(injectedZip.declaration, zipEncoderDeclaration)
    ))
    || (injectedWebp && (
      !injectedWebp.declaration
      || typeof injectedWebp.createSession !== 'function'
      || sameDeclaration(injectedWebp.declaration, webpEncoderDeclaration)
    ))
  ) {
    throw new IconError(
      'extras.dependency-declaration',
      'Injected Extras dependencies require complete groups with non-production declarations.',
    )
  }
  const renderPixels = injectedRenderer?.renderPixels ?? ((project, size, signal) => {
    if (signal.aborted) throw abortError(signal.reason, 'Extras compilation was cancelled.')
    const pixels = renderProjectPixels(project, { size, safeZoneRatio: 1 })
    if (signal.aborted) throw abortError(signal.reason, 'Extras compilation was cancelled.')
    return pixels
  })
  const encodePng = injectedPng?.encode ?? ((width, height, pixels, signal) => {
    if (signal.aborted) throw abortError(signal.reason, 'Extras compilation was cancelled.')
    const bytes = encodeRgbaPng(width, height, pixels)
    if (signal.aborted) throw abortError(signal.reason, 'Extras compilation was cancelled.')
    return bytes
  })
  const inspect = injectedPng?.inspect ?? inspectPng
  const packageEntries = injectedZip?.package ?? packageZip
  const unpack = injectedZip?.unpack ?? unpackZip
  const createWebpAttemptSession = injectedWebp?.createSession
    ?? ((attemptId: string, signal: AbortSignal): ExtrasWebpEncoderSession => createWebpEncoderSession({ attemptId, signal }))
  const rendererDeclaration = injectedRenderer?.declaration ?? extrasRendererDeclaration
  const activePngEncoderDeclaration = injectedPng?.declaration ?? pngEncoderDeclaration
  const activeZipPackagerDeclaration = injectedZip?.declaration ?? zipEncoderDeclaration
  const activeWebpEncoderDeclaration = injectedWebp?.declaration ?? webpEncoderDeclaration
  let generation = 0
  let currentAttempt: Readonly<{ generation: number; cancel(reason: unknown): void }> | undefined

  return Object.freeze({
    async createAttempt(project, request, options = {}) {
      const previousAttempt = currentAttempt
      currentAttempt = undefined
      const attemptGeneration = ++generation
      previousAttempt?.cancel('project-superseded')
      const normalized = normalizeRequest(request)
      const outputs = normalized.outputs
      const svgRequested = normalized.svg
      const sourceIdentity = normalizeSourceIdentity(project.source.sha256)
      const controller = new AbortController()
      let snapshotReference: ProjectDocument | undefined
      let renderProjectReference: RenderProject | undefined
      let svgContext: ExtrasSvgContext | undefined
      const releaseTransientReferences = () => {
        snapshotReference = undefined
        renderProjectReference = undefined
        svgContext = undefined
        options.signal?.removeEventListener('abort', cancelFromExternalSignal)
        if (currentAttempt?.generation === attemptGeneration) currentAttempt = undefined
      }
      const cancelAttempt = (reason: unknown) => {
        controller.abort(reason)
        releaseTransientReferences()
      }
      const cancelFromExternalSignal = () => cancelAttempt(options.signal?.reason)
      currentAttempt = Object.freeze({ generation: attemptGeneration, cancel: cancelAttempt })
      if (options.signal?.aborted) cancelFromExternalSignal()
      else options.signal?.addEventListener('abort', cancelFromExternalSignal, { once: true })

      const ensureCurrent = () => {
        if (attemptGeneration !== generation) {
          throw abortError('project-superseded', 'A newer Extras attempt superseded this attempt.')
        }
        if (controller.signal.aborted) {
          throw abortError(controller.signal.reason, 'Extras compilation was cancelled.')
        }
      }

      let projectIdentity: string
      let requestIdentity: string
      let compilerIdentity: ExtrasDependencyIdentity
      let provenanceContractIdentity: ExtrasDependencyIdentity
      let rendererIdentity: ExtrasDependencyIdentity
      let pngEncoderIdentity: ExtrasDependencyIdentity
      let zipEncoderIdentity: ExtrasDependencyIdentity
      let webpEncoderIdentity: ExtrasDependencyIdentity
      let encoderIdentities: readonly ExtrasDependencyIdentity[]
      let attemptId: string
      try {
        ensureCurrent()
        snapshotReference = isolateProject(project)
        renderProjectReference = createRenderProject(snapshotReference.source, snapshotReference.recipe)
        if (svgRequested) {
          ensureCurrent()
          const eligibility = await resolveExtrasSvgEligibility(snapshotReference)
          ensureCurrent()
          if (eligibility.status !== 'eligible') {
            throw new IconError(eligibility.reason.code, eligibility.reason.message)
          }
          const [svgEligibilityIdentity, svgSerializerIdentity] = await Promise.all([
            declaredIdentity(extrasSvgEligibilityDeclaration),
            declaredIdentity(extrasSvgSerializerDeclaration),
          ])
          ensureCurrent()
          svgContext = Object.freeze({
            plan: eligibility.plan,
            eligibilityIdentity: svgEligibilityIdentity,
            serializerIdentity: svgSerializerIdentity,
          })
        }
        const normalizedRequest = Object.freeze({ outputs, svg: svgRequested })
        ;([
          projectIdentity,
          requestIdentity,
          compilerIdentity,
          provenanceContractIdentity,
          rendererIdentity,
          pngEncoderIdentity,
          zipEncoderIdentity,
          webpEncoderIdentity,
        ] = await Promise.all([
          createDeliveryProjectIdentity(snapshotReference),
          canonicalHash(normalizedRequest),
          declaredIdentity(extrasCompilerDeclaration),
          declaredIdentity(extrasProvenanceDeclaration),
          declaredIdentity(rendererDeclaration, injectedRenderer ? 'injected' : 'production'),
          declaredIdentity(activePngEncoderDeclaration, injectedPng ? 'injected' : 'production'),
          declaredIdentity(activeZipPackagerDeclaration, injectedZip ? 'injected' : 'production'),
          declaredIdentity(activeWebpEncoderDeclaration, injectedWebp ? 'injected' : 'production'),
        ]))
        ensureCurrent()
        encoderIdentities = Object.freeze(
          [pngEncoderIdentity, zipEncoderIdentity, webpEncoderIdentity]
            .concat(svgContext ? [svgContext.eligibilityIdentity, svgContext.serializerIdentity] : [])
            .slice()
            .sort((left, right) => left.id.localeCompare(right.id) || left.version.localeCompare(right.version) || left.hash.localeCompare(right.hash))
            .filter((identity, index, all) => index === 0
              || identity.id !== all[index - 1].id
              || identity.version !== all[index - 1].version
              || identity.hash !== all[index - 1].hash),
        )
        attemptId = `extras-attempt-${(await canonicalHash({
          projectIdentity,
          requestIdentity,
          compilerIdentity,
          provenanceContractIdentity,
          rendererIdentity,
          encoderIdentities,
        })).slice('sha256-'.length)}`
        ensureCurrent()
      } catch (error) {
        releaseTransientReferences()
        throw error
      }
      let compilation: Promise<ExtrasBundle> | undefined

      const compile = async (): Promise<ExtrasBundle> => {
        const assets = new Map<string, Uint8Array>()
        let webpSession: ExtrasWebpEncoderSession | undefined
        try {
          ensureCurrent()
          const snapshot = snapshotReference
          const renderProject = renderProjectReference
          if (!snapshot || !renderProject) {
            throw abortError(controller.signal.reason, 'Extras compilation references were released.')
          }
          const entries: ExtrasInventoryEntry[] = []
          const totalAssets = outputs.length + (svgRequested ? 1 : 0)
          let assetsBytes = 0
          let pixelsBytes = 0
          const ensureOwnedPeak = (additionalBytes = 0) => {
            if (pixelsBytes + assetsBytes + additionalBytes > MAXIMUM_OWNED_LIVE_BYTES) {
              throw new IconError(
                'extras.memory-ceiling',
                'Extras compilation exceeded its 536,870,912-byte compiler-owned peak ceiling.',
              )
            }
          }
          const acceptAsset = (bytes: Uint8Array, entry: ExtrasInventoryEntry) => {
            if (bytes.byteLength > MAXIMUM_SINGLE_ENTRY_BYTES) {
              throw new IconError(
                'extras.entry-capacity',
                'An Extras asset exceeded the 83,886,080-byte single-entry ceiling.',
              )
            }
            ensureOwnedPeak(bytes.byteLength)
            if (assetsBytes + bytes.byteLength > MAXIMUM_ARCHIVE_BYTES) {
              throw new IconError(
                'extras.archive-capacity',
                'Extras assets exceed the 201,326,592-byte archive ceiling.',
              )
            }
            assetsBytes += bytes.byteLength
            assets.set(entry.path, bytes)
            entries.push(Object.freeze(entry))
            options.onProgress?.({ completedAssets: entries.length, totalAssets })
          }
          let index = 0
          while (index < outputs.length) {
            const size = outputs[index].width
            ensureCurrent()
            const pixels = await awaitWithAbort(
              renderPixels(renderProject, size, controller.signal),
              controller.signal,
            )
            pixelsBytes = pixels.byteLength
            ensureOwnedPeak()
            while (index < outputs.length && outputs[index].width === size) {
              const output = outputs[index]
              index += 1
              ensureCurrent()
              let path: string
              let bytes: Uint8Array
              let encoderIdentity: ExtrasDependencyIdentity
              if (output.format === 'png') {
                const encoded = await awaitWithAbort(
                  encodePng(output.width, output.height, pixels, controller.signal),
                  controller.signal,
                )
                ensureCurrent()
                bytes = encoded.slice()
                const inspection = inspect(bytes)
                if (
                  inspection.width !== output.width
                  || inspection.height !== output.height
                  || inspection.bitDepth !== 8
                  || inspection.colorType !== 6
                ) {
                  throw new IconError('extras.png-contract', `Encoded PNG ${output.width} does not match the requested RGBA8 size.`)
                }
                path = `png/icon-${output.width}x${output.height}.png`
                encoderIdentity = pngEncoderIdentity
              } else {
                webpSession ??= createWebpAttemptSession(attemptId, controller.signal)
                const encoded = await awaitWithAbort(
                  webpSession.encode(output.width, output.height, pixels),
                  controller.signal,
                )
                ensureCurrent()
                bytes = encoded.slice()
                path = `webp/icon-${output.width}x${output.height}.webp`
                encoderIdentity = webpEncoderIdentity
              }
              const sha256 = `sha256-${await sha256Hex(bytes)}`
              ensureCurrent()
              acceptAsset(bytes, Object.freeze({
                path,
                format: output.format,
                width: output.width,
                height: output.height,
                byteLength: bytes.byteLength,
                sha256,
                encoderIdentity,
              }))
            }
            pixelsBytes = 0
          }

          if (svgContext) {
            ensureCurrent()
            const artifact = await awaitWithAbort(serializeExtrasSvg(svgContext.plan), controller.signal)
            ensureCurrent()
            const bytes = artifact.bytes.slice()
            const sha256 = `sha256-${await sha256Hex(bytes)}`
            inspectSvgArtifact(artifact, bytes, sha256, svgContext)
            ensureCurrent()
            acceptAsset(bytes, Object.freeze({
              path: SVG_ASSET_PATH,
              format: 'svg',
              width: SVG_OUTPUT_SIZE,
              height: SVG_OUTPUT_SIZE,
              byteLength: bytes.byteLength,
              sha256,
              encoderIdentity: svgContext.serializerIdentity,
            }))
          }

          const provenanceContent = {
            schemaVersion: 2 as const,
            platformValidated: false as const,
            semantics: 'non-platform-extras' as const,
            projectIdentity,
            requestIdentity,
            compilerIdentity,
            provenanceContractIdentity,
            rendererIdentity,
            encoderIdentities,
            source: Object.freeze({
              kind: snapshot.source.kind,
              sha256: sourceIdentity,
              origin: snapshot.sourceOrigin.kind,
            }),
          }
          const provenance = deepFreeze({
            ...provenanceContent,
            identity: await canonicalHash(provenanceContent),
          }) as ExtrasProvenance
          ensureCurrent()

          const inventoryContent = {
            schemaVersion: 2 as const,
            platformValidated: false as const,
            semantics: 'non-platform-extras' as const,
            projectIdentity,
            requestIdentity,
            compilerIdentity,
            provenanceContractIdentity,
            rendererIdentity,
            encoderIdentities,
            provenanceIdentity: provenance.identity,
            archivePolicy: Object.freeze({
              maximumAssets: 60 as const,
              metadataEntries: 2 as const,
              maximumEntries: 62 as const,
              inventoryPath: INVENTORY_PATH,
              provenancePath: PROVENANCE_PATH,
            }),
            entries: Object.freeze(entries),
          }
          const inventory = deepFreeze({
            ...inventoryContent,
            identity: await canonicalHash(inventoryContent),
          }) as ExtrasInventory
          ensureCurrent()

          const archiveEntries: Record<string, Uint8Array> = {}
          for (const [path, bytes] of assets) archiveEntries[path] = bytes
          const inventoryArchiveBytes = textBytes(canonicalJson(inventory))
          const provenanceArchiveBytes = textBytes(canonicalJson(provenance))
          if (inventoryArchiveBytes.byteLength > MAXIMUM_METADATA_BYTES || provenanceArchiveBytes.byteLength > MAXIMUM_METADATA_BYTES) {
            throw new IconError(
              'extras.metadata-capacity',
              'Extras metadata exceeds the 1,048,576-byte metadata ceiling.',
            )
          }
          archiveEntries[INVENTORY_PATH] = inventoryArchiveBytes
          archiveEntries[PROVENANCE_PATH] = provenanceArchiveBytes
          if (Object.keys(archiveEntries).length > MAXIMUM_ENTRIES) {
            throw new IconError('extras.archive-limit', 'Extras archive exceeds its sixty-two entry boundary.')
          }
          ensureCurrent()
          const archiveBytes = packageEntries(archiveEntries).slice()
          ensureCurrent()
          if (archiveBytes.byteLength > MAXIMUM_ARCHIVE_BYTES) {
            throw new IconError(
              'extras.archive-capacity',
              'The packaged Extras archive exceeds the 201,326,592-byte archive ceiling.',
            )
          }
          ensureOwnedPeak(archiveBytes.byteLength)
          ensureCurrent()
          await verifyArchive({ bytes: archiveBytes, assets, inventory, provenance, unpack, ensureCurrent })
          ensureCurrent()
          return Object.freeze({
            filename: safeFilename(snapshot.name),
            bytes: archiveBytes,
            inventory,
            provenance,
          })
        } finally {
          webpSession?.close()
          assets.clear()
          releaseTransientReferences()
        }
      }

      return Object.freeze({
        attemptId,
        projectIdentity,
        requestIdentity,
        compile() {
          compilation ??= compile()
          return compilation
        },
        cancel(reason?: unknown) {
          cancelAttempt(reason)
        },
      })
    },
  })
}
