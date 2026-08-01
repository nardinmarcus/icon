import { canonicalJson } from '../core/canonical-json'
import { IconError } from '../core/IconError'
import { validatePathData } from '../import/svg'
import { isolateProject } from '../model/project'
import { quantizePathAlpha } from '../model/path-paint'
import { canonicalSvgViewportEdges } from '../model/svg-viewport'
import type {
  Color,
  ImportedCatalog,
  ImportedPath,
  ImportedRaster,
  ImportedSafeSvg,
  ImportedSource,
  ImportedSvg,
  ImportedText,
  ProjectDocument,
  SharedRecipe,
  SourceOrigin,
  ViewBox,
} from '../model/types'
import { createRenderPlan, createRenderProject, type RenderTransform } from '../render/plan'
import { sha256Hex, type CompilerDependencyDeclaration } from './artifact'
import { createDeliveryProjectIdentity } from './delivery-manifest'

const OUTPUT_SIZE = 512
const OUTPUT_VIEW_BOX = '0 0 512 512'
const CLIP_ID = 'extras-svg-source-viewport-v1'
const encoder = new TextEncoder()

export const extrasSvgEligibilityDeclaration: CompilerDependencyDeclaration = Object.freeze({
  id: 'icon-extras-svg-eligibility',
  version: '1.0.0',
  contract: 'resolved-shared-project:path-only-or-catalog-path-only:solid-background:no-pixel-effects:bounded-trim:no-android-reuse-v1',
})

export const extrasSvgSerializerDeclaration: CompilerDependencyDeclaration = Object.freeze({
  id: 'icon-extras-svg-serializer',
  version: '1.0.0',
  contract: 'path-only-typed-plan:solid-background:canonical-viewport-clip:rgba8-alpha-quantized:fixed-viewbox:utf8:no-live-or-external-resources-v1',
})

export type ExtrasDependencyIdentity = Readonly<{
  id: string
  version: string
  hash: string
}>

export type ExtrasSvgIneligibilityCode =
  | 'extras.svg.source-raster'
  | 'extras.svg.source-text-raster'
  | 'extras.svg.source-safe-svg-unproven'
  | 'extras.svg.background-image'
  | 'extras.svg.background-gradient-unproven'
  | 'extras.svg.foreground-effect'

export type ExtrasSvgIneligibility = Readonly<{
  code: ExtrasSvgIneligibilityCode
  message: string
}>

const planBrand: unique symbol = Symbol('extras-svg-serialization-plan')

export type ExtrasSvgSerializationPlan = Readonly<{
  [planBrand]: true
}>

export type ExtrasSvgEligibility =
  | Readonly<{
      status: 'eligible'
      plan: ExtrasSvgSerializationPlan
    }>
  | Readonly<{
      status: 'ineligible'
      reason: ExtrasSvgIneligibility
    }>

export type ExtrasSvgProvenanceInputs = Readonly<{
  projectIdentity: string
  sourceKind: 'path-only-svg' | 'catalog-path-only-svg'
  sourceOrigin: ProjectDocument['sourceOrigin']['kind']
  sourceIdentity: string
  catalog?: Readonly<{
    provider: string
    collectionId: string
    iconId: string
    variant: string
    registryId: string
    registryVersion: string
    registryHash: string
    resolverId: string
    resolverVersion: string
    resolverHash: string
    rawAssetSha256: string
    normalizedAssetSha256: string
  }>
}>

export type ExtrasSvgArtifact = Readonly<{
  format: 'svg'
  mediaType: 'image/svg+xml'
  bytes: Uint8Array
  byteLength: number
  sha256: string
  artifactIdentity: string
  eligibilityIdentity: ExtrasDependencyIdentity
  serializerIdentity: ExtrasDependencyIdentity
  provenance: ExtrasSvgProvenanceInputs
}>

type InternalPlan = ExtrasSvgSerializationPlan & Readonly<{
  source: ImportedSvg
  background: Color
  transform: RenderTransform
  provenance: ExtrasSvgProvenanceInputs
  eligibilityIdentity: ExtrasDependencyIdentity
  serializerIdentity: ExtrasDependencyIdentity
}>

type ValidatedSource = Readonly<{
  vector: ImportedSvg | undefined
  sourceKind: ExtrasSvgProvenanceInputs['sourceKind'] | undefined
  sourceReason: ExtrasSvgIneligibilityCode | undefined
  catalog: ExtrasSvgProvenanceInputs['catalog'] | undefined
}>

const issuedPlans = new WeakSet<object>()

const reasonMessages: Readonly<Record<ExtrasSvgIneligibilityCode, string>> = Object.freeze({
  'extras.svg.source-raster': 'Raster sources cannot be represented by the Phase A Extras SVG contract.',
  'extras.svg.source-text-raster': 'Text sources currently resolve to raster work copies.',
  'extras.svg.source-safe-svg-unproven': 'Safe SVG semantics are outside the proven Phase A path-only subset.',
  'extras.svg.background-image': 'Image backgrounds embed raster content.',
  'extras.svg.background-gradient-unproven': 'Gradient serialization has no frozen Phase A byte contract.',
  'extras.svg.foreground-effect': 'Foreground effects currently require pixel rendering.',
})

function snapshotPathSource(source: ImportedSvg): ImportedSvg {
  return {
    ...source,
    viewBox: { ...source.viewBox },
    paths: source.paths.map((path) => ({ ...path, fill: { ...path.fill } })),
    filledBounds: source.filledBounds ? { ...source.filledBounds } : undefined,
  }
}

function prepareCatalogForIsolation(source: ImportedCatalog): ImportedCatalog {
  switch (source.canonicalAsset.kind) {
    case 'path-only-svg':
      return { ...source, canonicalAsset: snapshotPathSource(source.canonicalAsset) }
    case 'safe-svg':
      return source
    default:
      fail('extras.svg.contract', 'Catalog canonical asset kind is outside the Phase A Extras SVG contract.')
  }
}

function isolateExtrasProject(project: ProjectDocument): ProjectDocument {
  const source = project.source.kind === 'path-only-svg'
    ? snapshotPathSource(project.source)
    : project.source.kind === 'catalog'
      ? prepareCatalogForIsolation(project.source)
      : project.source
  return isolateProject({ ...project, source })
}

function fail(code: 'extras.svg.integrity' | 'extras.svg.contract' | 'extras.svg.plan', message: string): never {
  throw new IconError(code, message)
}

function wrapFailure(error: unknown, fallback: string): never {
  if (error instanceof IconError && error.code.startsWith('extras.svg.')) throw error
  const message = error instanceof Error ? error.message : fallback
  throw new IconError('extras.svg.integrity', message)
}

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) fail('extras.svg.contract', `${label} must be finite.`)
  return value
}

function finitePositive(value: number, label: string): number {
  const result = finite(value, label)
  if (result <= 0) fail('extras.svg.contract', `${label} must be positive.`)
  return result
}

function numberText(value: number): string {
  return String(Object.is(value, -0) ? 0 : finite(value, 'SVG number'))
}

function validateColor(color: Color, label: string): void {
  for (const channel of ['red', 'green', 'blue', 'alpha'] as const) {
    const value = color[channel]
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      fail('extras.svg.contract', `${label} ${channel} must be an integer from 0 to 255.`)
    }
  }
}

function digestPart(value: string, label: string): string {
  if (/^[a-f0-9]{64}$/.test(value)) return value
  if (/^sha256-[a-f0-9]{64}$/.test(value)) return value.slice('sha256-'.length)
  fail('extras.svg.integrity', `${label} must be a lowercase SHA-256 identity.`)
}

function publicDigest(value: string, label: string): string {
  return `sha256-${digestPart(value, label)}`
}

async function assertDigest(bytes: Uint8Array, declared: string, label: string): Promise<void> {
  const actual = await sha256Hex(bytes)
  if (actual !== digestPart(declared, label)) {
    fail('extras.svg.integrity', `${label} does not match its canonical bytes.`)
  }
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function rgbaHex(color: Color, alpha = color.alpha): string {
  return `#${[color.red, color.green, color.blue, alpha]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function validateViewBox(viewBox: ViewBox): void {
  finite(viewBox.minX, 'Source viewBox minX')
  finite(viewBox.minY, 'Source viewBox minY')
  finitePositive(viewBox.width, 'Source viewBox width')
  finitePositive(viewBox.height, 'Source viewBox height')
  const edges = canonicalSvgViewportEdges(viewBox)
  if (
    !Number.isFinite(edges.left)
    || !Number.isFinite(edges.top)
    || !Number.isFinite(edges.right)
    || !Number.isFinite(edges.bottom)
    || edges.right <= edges.left
    || edges.bottom <= edges.top
  ) {
    fail('extras.svg.contract', 'Source viewBox collapses at canonical float32 precision.')
  }
}

function validatePath(path: ImportedPath): ImportedPath {
  validateColor(path.fill, 'Path fill')
  finite(path.opacity, 'Path opacity')
  if (path.opacity < 0 || path.opacity > 1) {
    fail('extras.svg.contract', 'Path opacity must be between 0 and 1.')
  }
  if (path.fillRule !== 'nonzero' && path.fillRule !== 'evenodd') {
    fail('extras.svg.contract', 'Path fill-rule must be nonzero or evenodd.')
  }
  let canonicalData: string
  try {
    canonicalData = validatePathData(path.d)
  } catch (error) {
    wrapFailure(error, 'Path data is invalid.')
  }
  if (canonicalData !== path.d) {
    fail('extras.svg.integrity', 'Path data is not in canonical single-space form.')
  }
  return path
}

function canonicalPathSource(source: ImportedSvg): string {
  const viewBox = [source.viewBox.minX, source.viewBox.minY, source.viewBox.width, source.viewBox.height]
    .map(numberText)
    .join(' ')
  const paths = source.paths.map((path) => (
    `<path d="${escapeAttribute(path.d)}" fill="${rgbaHex(path.fill)}" fill-rule="${path.fillRule}" opacity="${numberText(path.opacity)}"/>`
  )).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${paths}</svg>`
}

async function validatePathSource(source: ImportedSvg): Promise<void> {
  validateViewBox(source.viewBox)
  if (!Array.isArray(source.paths) || source.paths.length === 0) {
    fail('extras.svg.contract', 'Path-only SVG must contain at least one path.')
  }
  for (const path of source.paths) validatePath(path)
  const canonicalSource = canonicalPathSource(source)
  if (canonicalSource !== source.normalizedSource) {
    fail('extras.svg.integrity', 'Typed paths do not close against normalized source text.')
  }
  await assertDigest(encoder.encode(canonicalSource), source.sha256, 'Path-only source identity')
}

async function validateRaster(source: ImportedRaster, label: string): Promise<void> {
  if (!Number.isInteger(source.width) || !Number.isInteger(source.height) || source.width < 1 || source.height < 1) {
    fail('extras.svg.contract', `${label} dimensions must be positive integers.`)
  }
  if (source.rgba.byteLength !== source.width * source.height * 4) {
    fail('extras.svg.integrity', `${label} RGBA bytes do not match its dimensions.`)
  }
  if (source.normalizedPng.byteLength === 0) fail('extras.svg.integrity', `${label} normalized PNG is empty.`)
  await assertDigest(source.normalizedPng, source.sha256, `${label} identity`)
}

async function validateSafeSvg(source: ImportedSafeSvg): Promise<void> {
  validateViewBox(source.viewBox)
  if (!Number.isInteger(source.width) || !Number.isInteger(source.height) || source.width < 1 || source.height < 1) {
    fail('extras.svg.contract', 'Safe SVG dimensions must be positive integers.')
  }
  if (!Number.isInteger(source.elementCount) || source.elementCount < 1) {
    fail('extras.svg.contract', 'Safe SVG element count must be positive.')
  }
  if (source.rgba.byteLength !== source.width * source.height * 4 || source.normalizedPng.byteLength === 0) {
    fail('extras.svg.integrity', 'Safe SVG render work copy is malformed.')
  }
  await assertDigest(encoder.encode(source.normalizedSource), source.sha256, 'Safe SVG source identity')
}

function validateOrigin(source: ImportedSource, origin: SourceOrigin): void {
  if (source.kind === 'catalog' && origin.kind !== 'catalog') {
    fail('extras.svg.integrity', 'Catalog source requires Catalog source origin.')
  }
  if (source.kind === 'text' && origin.kind !== 'text') {
    fail('extras.svg.integrity', 'Text source requires Text source origin.')
  }
  if (source.kind !== 'catalog' && source.kind !== 'text' && origin.kind !== 'upload' && origin.kind !== 'sample') {
    fail('extras.svg.integrity', 'Uploaded source kind does not match its source origin.')
  }
  if (origin.kind === 'sample') {
    if (source.kind !== 'path-only-svg' || digestPart(origin.assetSha256, 'Sample asset identity') !== digestPart(source.sha256, 'Source identity')) {
      fail('extras.svg.integrity', 'Sample source identity does not match its path-only asset.')
    }
    digestPart(origin.registryHash, 'Sample registry identity')
  }
}

function catalogProvenance(source: ImportedCatalog): NonNullable<ExtrasSvgProvenanceInputs['catalog']> {
  const provenance = source.provenance
  return Object.freeze({
    provider: source.intent.provider,
    collectionId: source.intent.collectionId,
    iconId: source.intent.iconId,
    variant: source.intent.variant,
    registryId: provenance.registryId,
    registryVersion: provenance.registryVersion,
    registryHash: publicDigest(provenance.registryHash, 'Catalog registry identity'),
    resolverId: provenance.resolverId,
    resolverVersion: provenance.resolverVersion,
    resolverHash: publicDigest(provenance.resolverHash, 'Catalog resolver identity'),
    rawAssetSha256: publicDigest(provenance.rawAssetSha256, 'Catalog raw asset identity'),
    normalizedAssetSha256: publicDigest(provenance.normalizedAssetSha256, 'Catalog normalized asset identity'),
  })
}

async function validateCatalog(source: ImportedCatalog): Promise<ValidatedSource> {
  const asset = source.canonicalAsset
  switch (asset.kind) {
    case 'path-only-svg':
      await validatePathSource(asset)
      break
    case 'safe-svg':
      await validateSafeSvg(asset)
      break
    default:
      fail('extras.svg.contract', 'Catalog canonical asset kind is outside the Phase A Extras SVG contract.')
  }
  const canonicalDigest = digestPart(asset.sha256, 'Catalog canonical asset identity')
  if (
    digestPart(source.sha256, 'Catalog wrapper identity') !== canonicalDigest
    || digestPart(source.provenance.normalizedAssetSha256, 'Catalog normalized asset identity') !== canonicalDigest
  ) {
    fail('extras.svg.integrity', 'Catalog wrapper, canonical asset, and provenance identities do not close.')
  }
  const catalog = catalogProvenance(source)
  return asset.kind === 'path-only-svg'
    ? Object.freeze({ vector: asset, sourceKind: 'catalog-path-only-svg', sourceReason: undefined, catalog })
    : Object.freeze({ vector: undefined, sourceKind: undefined, sourceReason: 'extras.svg.source-safe-svg-unproven', catalog })
}

async function validateText(source: ImportedText): Promise<void> {
  await validateRaster(source.canonicalAsset, 'Text canonical raster')
  if (digestPart(source.sha256, 'Text wrapper identity') !== digestPart(source.canonicalAsset.sha256, 'Text canonical asset identity')) {
    fail('extras.svg.integrity', 'Text wrapper identity does not match its canonical raster.')
  }
  digestPart(source.compilation.registryHash, 'Text registry identity')
  digestPart(source.compilation.rendererHash, 'Text renderer identity')
}

async function validateSource(source: ImportedSource): Promise<ValidatedSource> {
  switch (source.kind) {
    case 'path-only-svg':
      await validatePathSource(source)
      return Object.freeze({ vector: source, sourceKind: 'path-only-svg', sourceReason: undefined, catalog: undefined })
    case 'catalog':
      return validateCatalog(source)
    case 'raster':
      await validateRaster(source, 'Raster source')
      return Object.freeze({ vector: undefined, sourceKind: undefined, sourceReason: 'extras.svg.source-raster', catalog: undefined })
    case 'text':
      await validateText(source)
      return Object.freeze({ vector: undefined, sourceKind: undefined, sourceReason: 'extras.svg.source-text-raster', catalog: undefined })
    case 'safe-svg':
      await validateSafeSvg(source)
      return Object.freeze({ vector: undefined, sourceKind: undefined, sourceReason: 'extras.svg.source-safe-svg-unproven', catalog: undefined })
    default:
      fail('extras.svg.contract', 'Source kind is outside the Phase A Extras SVG contract.')
  }
}

async function validateRecipe(recipe: SharedRecipe): Promise<void> {
  const background = recipe.background
  switch (background.kind) {
    case 'solid':
      validateColor(background.color, 'Solid background')
      break
    case 'linear-gradient':
      validateColor(background.startColor, 'Gradient start color')
      validateColor(background.endColor, 'Gradient end color')
      finite(background.angleDegrees, 'Gradient angle')
      break
    case 'image':
      await validateRaster(background.image, 'Background image')
      if (background.fit !== 'cover' && background.fit !== 'contain') {
        fail('extras.svg.contract', 'Background image fit must be cover or contain.')
      }
      finite(background.positionX, 'Background image positionX')
      finite(background.positionY, 'Background image positionY')
      if (background.positionX < -1 || background.positionX > 1 || background.positionY < -1 || background.positionY > 1) {
        fail('extras.svg.contract', 'Background image position must be between -1 and 1.')
      }
      break
    default:
      fail('extras.svg.contract', 'Background kind is outside the Phase A Extras SVG contract.')
  }

  const foreground = recipe.foreground
  finitePositive(foreground.scale, 'Foreground scale')
  finite(foreground.positionX, 'Foreground positionX')
  finite(foreground.positionY, 'Foreground positionY')
  finite(foreground.padding, 'Foreground padding')
  if (foreground.padding < 0 || foreground.padding >= 0.5) {
    fail('extras.svg.contract', 'Foreground padding must be at least 0 and less than 0.5.')
  }
  if (typeof foreground.trim !== 'boolean') fail('extras.svg.contract', 'Foreground trim must be boolean.')
  if (!['none', 'drop-shadow', 'cast-shadow', 'score'].includes(foreground.effect)) {
    fail('extras.svg.contract', 'Foreground effect is outside the known recipe contract.')
  }
}

function validateTrim(source: ImportedSvg, trim: boolean): void {
  if (!trim) return
  const bounds = source.filledBounds
  if (!bounds) fail('extras.svg.contract', 'Trim requires a visible filled region.')
  finite(bounds.minX, 'Trim minX')
  finite(bounds.minY, 'Trim minY')
  finitePositive(bounds.width, 'Trim width')
  finitePositive(bounds.height, 'Trim height')
  const viewport = canonicalSvgViewportEdges(source.viewBox)
  if (
    bounds.minX < viewport.left
    || bounds.minY < viewport.top
    || bounds.minX + bounds.width > viewport.right
    || bounds.minY + bounds.height > viewport.bottom
  ) {
    fail('extras.svg.contract', 'Trim bounds must stay inside the canonical source viewport.')
  }
}

async function dependencyIdentity(declaration: CompilerDependencyDeclaration): Promise<ExtrasDependencyIdentity> {
  return Object.freeze({
    id: declaration.id,
    version: declaration.version,
    hash: `sha256-${await sha256Hex(encoder.encode(canonicalJson(declaration)))}`,
  })
}

function ineligible(code: ExtrasSvgIneligibilityCode): ExtrasSvgEligibility {
  return Object.freeze({
    status: 'ineligible' as const,
    reason: Object.freeze({ code, message: reasonMessages[code] }),
  })
}

function validateRenderTransform(transform: RenderTransform): void {
  for (const component of ['scale', 'translateX', 'translateY'] as const) {
    if (!Number.isFinite(transform[component])) {
      fail('extras.svg.integrity', `Resolved RenderTransform ${component} must be finite.`)
    }
  }
}

export async function resolveExtrasSvgEligibility(project: ProjectDocument): Promise<ExtrasSvgEligibility> {
  let isolated: ProjectDocument
  try {
    isolated = isolateExtrasProject(project)
  } catch (error) {
    wrapFailure(error, 'Project isolation failed.')
  }

  try {
    validateOrigin(isolated.source, isolated.sourceOrigin)
    const [validatedSource, projectIdentity, eligibilityIdentity, serializerIdentity] = await Promise.all([
      validateSource(isolated.source),
      createDeliveryProjectIdentity(isolated),
      dependencyIdentity(extrasSvgEligibilityDeclaration),
      dependencyIdentity(extrasSvgSerializerDeclaration),
      validateRecipe(isolated.recipe),
    ])

    if (validatedSource.sourceReason) return ineligible(validatedSource.sourceReason)
    if (isolated.recipe.background.kind === 'image') return ineligible('extras.svg.background-image')
    if (isolated.recipe.background.kind === 'linear-gradient') return ineligible('extras.svg.background-gradient-unproven')
    if (isolated.recipe.foreground.effect !== 'none') return ineligible('extras.svg.foreground-effect')

    const source = validatedSource.vector
    const sourceKind = validatedSource.sourceKind
    if (!source || !sourceKind || isolated.recipe.background.kind !== 'solid') {
      fail('extras.svg.integrity', 'Eligible source and background were not proven.')
    }
    validateTrim(source, isolated.recipe.foreground.trim)

    const renderPlan = createRenderPlan(createRenderProject(isolated.source, isolated.recipe), {
      size: OUTPUT_SIZE,
      safeZoneRatio: 1,
    })
    const [backgroundLayer, sourceLayer] = renderPlan.layers
    if (
      renderPlan.layers.length !== 2
      || backgroundLayer?.kind !== 'solid'
      || backgroundLayer.role !== 'background'
      || sourceLayer?.kind !== 'source'
      || sourceLayer.role !== 'foreground'
      || sourceLayer.source.kind !== 'path-only-svg'
      || sourceLayer.effect !== undefined
    ) {
      fail('extras.svg.integrity', 'RenderPlan is outside the proven Phase A two-layer shape.')
    }
    validateRenderTransform(sourceLayer.transform)

    const provenance = Object.freeze({
      projectIdentity,
      sourceKind,
      sourceOrigin: isolated.sourceOrigin.kind,
      sourceIdentity: publicDigest(source.sha256, 'Source identity'),
      ...(validatedSource.catalog ? { catalog: validatedSource.catalog } : {}),
    })
    const plan = Object.freeze({
      [planBrand]: true as const,
      source,
      background: backgroundLayer.color,
      transform: sourceLayer.transform,
      provenance,
      eligibilityIdentity,
      serializerIdentity,
    }) as InternalPlan
    issuedPlans.add(plan)
    return Object.freeze({ status: 'eligible' as const, plan })
  } catch (error) {
    wrapFailure(error, 'Extras SVG eligibility failed.')
  }
}

function serializeSource(plan: InternalPlan): string {
  const source = plan.source
  const edges = canonicalSvgViewportEdges(source.viewBox)
  const clip = `<defs><clipPath id="${CLIP_ID}"><rect x="${numberText(edges.left)}" y="${numberText(edges.top)}" width="${numberText(edges.right - edges.left)}" height="${numberText(edges.bottom - edges.top)}"/></clipPath></defs>`
  const background = `<rect x="0" y="0" width="512" height="512" fill="${rgbaHex(plan.background)}"/>`
  const transform = plan.transform
  const matrix = `matrix(${numberText(transform.scale)} 0 0 ${numberText(transform.scale)} ${numberText(transform.translateX)} ${numberText(transform.translateY)})`
  const paths = source.paths.map((path) => {
    const alpha = quantizePathAlpha(path.fill.alpha, path.opacity)
    return `<path d="${escapeAttribute(path.d)}" fill="${rgbaHex(path.fill, alpha)}" fill-rule="${path.fillRule}"/>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${OUTPUT_VIEW_BOX}">${clip}${background}<g clip-path="url(#${CLIP_ID})" transform="${matrix}">${paths}</g></svg>\n`
}

export async function serializeExtrasSvg(plan: ExtrasSvgSerializationPlan): Promise<ExtrasSvgArtifact> {
  if (!plan || typeof plan !== 'object' || !issuedPlans.has(plan)) {
    fail('extras.svg.plan', 'Serializer requires an opaque plan issued by Extras SVG eligibility.')
  }
  const internal = plan as InternalPlan
  const bytes = encoder.encode(serializeSource(internal))
  const sha256 = `sha256-${await sha256Hex(bytes)}`
  const byteLength = bytes.byteLength
  const artifactIdentity = `sha256-${await sha256Hex(encoder.encode(canonicalJson({
    contract: {
      viewBox: OUTPUT_VIEW_BOX,
      trailingNewline: 'LF',
      clipId: CLIP_ID,
      elementAttributeOrder: 'defs-background-group-paths-v1',
    },
    projectIdentity: internal.provenance.projectIdentity,
    sourceIdentity: internal.provenance.sourceIdentity,
    sourceKind: internal.provenance.sourceKind,
    background: internal.background,
    transform: internal.transform,
    eligibilityIdentity: internal.eligibilityIdentity,
    serializerIdentity: internal.serializerIdentity,
    byteLength,
    sha256,
  })))}`

  return Object.freeze({
    format: 'svg' as const,
    mediaType: 'image/svg+xml' as const,
    bytes,
    byteLength,
    sha256,
    artifactIdentity,
    eligibilityIdentity: internal.eligibilityIdentity,
    serializerIdentity: internal.serializerIdentity,
    provenance: internal.provenance,
  })
}
