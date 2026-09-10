import { IconError } from '../core/IconError'
import { canonicalJson } from '../core/canonical-json'
import { deepFreeze } from '../core/freeze'
import { sha256Hex, textBytes } from '../export/artifact'
import { packageZip, unpackZip } from '../export/zip'
import { decodeCanonicalRgbaPng, encodeRgbaPng } from '../export/png'
import { importEmbeddedProjectPathOnlySvg } from '../import/svg'
import {
  createSafeSvgImporter,
  normalizeSafeSvg,
  safeSvgImporter,
  type SafeSvgDecoder,
} from '../import/safe-svg'
import { findAlphaBounds } from '../import/alpha-bounds'
import { isolateProject, snapshotProject } from '../model/project'
import { projectUsesTrim } from '../model/target-recipe'
import type {
  BackgroundRecipe,
  ImportedRaster,
  ProjectDocument,
  RecipeOverride,
  TargetOverrides,
} from '../model/types'
import { fixtureCatalog } from '../platforms/fixtures'
import { formalMacosFixture } from '../platforms/macos/formal-fixture'
import { formalWindowsWin32Fixture } from '../platforms/windows-win32/formal-fixture'
import {
  projectFileV1Schema,
  projectFileV2Schema,
  projectFileV3Schema,
  projectFileV4Schema,
  projectFileV5Schema,
  projectFileV6Schema,
  projectFileV7Schema,
  projectFileV8OverrideBackgroundPaths,
  projectFileV10OverrideBackgroundPaths,
  projectFileV8Schema,
  projectFileV9Schema,
  projectFileV10Schema,
  projectFileV11Schema,
  type ProjectFileV1,
  type ProjectFileV2,
  type ProjectFileV3,
  type ProjectFileV4,
  type ProjectFileV5,
  type ProjectFileV6,
  type ProjectFileV7,
  type ProjectFileV8,
  type ProjectFileV9,
  type ProjectFileV10,
  type ProjectFileV11,
} from './schema'
import { foregroundEffectsFixture } from '../render/effects'
import { sourceExampleCatalog } from '../source-examples/catalog'
import { assertMonochromeCatalogSafeSvg } from '../source-icons/catalog-monochrome-integrity'

const PROJECT_JSON_PATH = 'project.json'
const SOURCE_SVG_PATH = 'assets/source.svg'
const SOURCE_RASTER_PATH = 'assets/source.png'
const SAFE_SVG_RENDER_PATH = 'assets/source.render.png'
const BACKGROUND_IMAGE_PATH = 'assets/background.png'
const CURRENT_SCHEMA_VERSION = 11

type SupportedProjectFile =
  | ProjectFileV1
  | ProjectFileV2
  | ProjectFileV3
  | ProjectFileV4
  | ProjectFileV5
  | ProjectFileV6
  | ProjectFileV7
  | ProjectFileV8
  | ProjectFileV9
  | ProjectFileV10
  | ProjectFileV11

type ProjectFileV10EmbeddedSource = Exclude<ProjectFileV10['source'], { kind: 'catalog' }>
type ProjectFileV11EmbeddedSource = Exclude<ProjectFileV11['source'], { kind: 'catalog' }>
type ProjectFileV10CatalogCanonical =
  | Extract<ProjectFileV10EmbeddedSource, { kind: 'path-only-svg' }>
  | Extract<ProjectFileV10EmbeddedSource, { kind: 'safe-svg' }>

export type EditableProjectOpenResult = Readonly<{
  mode: 'editable'
  project: ProjectDocument
  fixtureDifferences: readonly string[]
}>

export type ReadOnlyProjectOpenResult = Readonly<{
  mode: 'read-only'
  schemaVersion: number
  name: string
  assets: Readonly<Record<string, Uint8Array>>
  reason: string
}>

export type ProjectOpenResult = EditableProjectOpenResult | ReadOnlyProjectOpenResult

export type ProjectSaveResult = Readonly<{
  filename: string
  bytes: Uint8Array
}>

export type ProjectSaveOptions = Readonly<{
  verifyRoundTrip?: boolean
  safeSvgRenderer?: SafeSvgDecoder
}>

export type ProjectOpenOptions = Readonly<{
  safeSvgRenderer?: SafeSvgDecoder
}>

function fail(code: string, message: string): never {
  throw new IconError(code, message)
}

function projectSafeSvgImporter(renderer?: SafeSvgDecoder) {
  return renderer ? createSafeSvgImporter(renderer) : safeSvgImporter
}

function safeFilename(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${normalized || 'icon-project'}.icon-project`
}

function currentFixtureBaselines(
  enabledTargets: readonly string[] = [],
): ProjectFileV10['fixtureBaselines'] {
  const catalogBaselines = fixtureCatalog.list()
    .filter((bundle) => (
      bundle.platform !== 'macos'
      && bundle.platform !== 'windows-win32'
    ))
    .flatMap((bundle) => [
      {
        fixtureId: bundle.spec.fixtureId,
        fixtureVersion: bundle.spec.fixtureVersion,
        fixtureHash: bundle.spec.fixtureHash,
        platform: bundle.platform,
        kind: 'spec' as const,
      },
      {
        fixtureId: bundle.artifacts.fixtureId,
        fixtureVersion: bundle.artifacts.fixtureVersion,
        fixtureHash: bundle.artifacts.fixtureHash,
        platform: bundle.platform,
        kind: 'artifact-contract' as const,
      },
    ])
  const formalMacosBaselines = enabledTargets.includes('macos')
    ? [
        {
          fixtureId: formalMacosFixture.spec.fixtureId,
          fixtureVersion: formalMacosFixture.spec.fixtureVersion,
          fixtureHash: formalMacosFixture.spec.fixtureHash,
          platform: 'macos' as const,
          kind: 'spec' as const,
        },
        {
          fixtureId: formalMacosFixture.artifacts.fixtureId,
          fixtureVersion: formalMacosFixture.artifacts.fixtureVersion,
          fixtureHash: formalMacosFixture.artifacts.fixtureHash,
          platform: 'macos' as const,
          kind: 'artifact-contract' as const,
        },
      ]
    : []
  const formalWindowsBaselines = enabledTargets.includes('windows-win32')
    ? [
        {
          fixtureId: formalWindowsWin32Fixture.spec.fixtureId,
          fixtureVersion: formalWindowsWin32Fixture.spec.fixtureVersion,
          fixtureHash: formalWindowsWin32Fixture.spec.fixtureHash,
          platform: 'windows-win32' as const,
          kind: 'spec' as const,
        },
        {
          fixtureId: formalWindowsWin32Fixture.artifacts.fixtureId,
          fixtureVersion: formalWindowsWin32Fixture.artifacts.fixtureVersion,
          fixtureHash: formalWindowsWin32Fixture.artifacts.fixtureHash,
          platform: 'windows-win32' as const,
          kind: 'artifact-contract' as const,
        },
      ]
    : []
  return [...catalogBaselines, ...formalMacosBaselines, ...formalWindowsBaselines]
    .sort((left, right) => left.fixtureId.localeCompare(right.fixtureId))
}

function currentRenderingBaselines(): ProjectFileV9['renderingBaselines'] {
  return [{
    fixtureId: foregroundEffectsFixture.fixtureId,
    fixtureVersion: foregroundEffectsFixture.fixtureVersion,
    fixtureHash: foregroundEffectsFixture.fixtureHash,
    kind: 'rendering',
  }]
}

function parseProjectJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return fail('project.invalid-json', 'project.json is not valid UTF-8 JSON.')
  }
}

function readHeader(value: unknown): Readonly<{ schemaVersion: number; name: string }> {
  if (!value || typeof value !== 'object') fail('project.invalid-root', 'project.json must contain an object.')
  const record = value as Readonly<Record<string, unknown>>
  if (!Number.isInteger(record.schemaVersion) || (record.schemaVersion as number) < 1) {
    fail('project.invalid-schema', 'Project schemaVersion must be a positive integer.')
  }
  return {
    schemaVersion: record.schemaVersion as number,
    name: typeof record.name === 'string' ? record.name.slice(0, 80) : 'Unknown project',
  }
}

function embeddedSourceDocument(document: SupportedProjectFile): ProjectFileV10EmbeddedSource {
  if ((document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11) && document.source.kind === 'catalog') {
    return document.source.canonicalAsset
  }
  return document.source as ProjectFileV10EmbeddedSource
}

function expectedEntries(document: SupportedProjectFile): readonly string[] {
  const canonicalSource = embeddedSourceDocument(document)
  const backgroundAsset = 'kind' in document.recipe.background && document.recipe.background.kind === 'image'
    ? [document.recipe.background.image.asset.path]
    : []
  const overrideBackgroundAssets = document.schemaVersion === 8 || document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11
    ? [
        document.overrides.android?.recipe?.background,
        document.overrides.android?.subconfigs?.legacy?.recipe.background,
        document.overrides.android?.subconfigs?.playStore?.recipe.background,
        document.overrides.ios?.recipe?.background,
        document.overrides.ios?.appearances?.dark?.recipe.background,
        document.overrides.ios?.appearances?.tinted?.recipe.background,
        document.overrides.web?.recipe?.background,
        document.overrides.web?.subconfigs?.maskable?.recipe.background,
        ...(document.schemaVersion === 10 || document.schemaVersion === 11
          ? [
              document.overrides.macos?.recipe?.background,
              document.overrides['windows-win32']?.recipe?.background,
            ]
          : []),
      ].flatMap((background) => background?.kind === 'image' ? [background.image.asset.path] : [])
    : []
  return [
    PROJECT_JSON_PATH,
    canonicalSource.asset.path,
    ...(canonicalSource.kind === 'safe-svg' ? [canonicalSource.renderAsset.path] : []),
    ...backgroundAsset,
    ...overrideBackgroundAssets,
    ...document.notices.map((notice) => notice.path),
  ].sort()
}

function fixtureDifferences(document: SupportedProjectFile): readonly string[] {
  const current = new Map(currentFixtureBaselines(document.enabledTargets).map((fixture) => [fixture.fixtureId, fixture]))
  const differences = document.fixtureBaselines.flatMap((saved) => {
    const active = current.get(saved.fixtureId)
    return !active || active.fixtureVersion !== saved.fixtureVersion || active.fixtureHash !== saved.fixtureHash
      ? [saved.fixtureId]
      : []
  })
  for (const fixtureId of current.keys()) {
    if (!document.fixtureBaselines.some((saved) => saved.fixtureId === fixtureId)) differences.push(fixtureId)
  }
  if (
    document.schemaVersion === 5
    || document.schemaVersion === 6
    || document.schemaVersion === 7
    || document.schemaVersion === 8
    || document.schemaVersion === 9
    || document.schemaVersion === 10
    || document.schemaVersion === 11
  ) {
    const saved = document.renderingBaselines[0]
    const active = currentRenderingBaselines()[0]
    if (
      !saved
      || saved.fixtureId !== active.fixtureId
      || saved.fixtureVersion !== active.fixtureVersion
      || saved.fixtureHash !== active.fixtureHash
    ) {
      differences.push(active.fixtureId)
    }
  }
  if (
    (document.schemaVersion === 6 || document.schemaVersion === 7 || document.schemaVersion === 8 || document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11)
    && document.sourceOrigin.kind === 'sample'
  ) {
    const origin = document.sourceOrigin
    const active = sourceExampleCatalog.fixture
    const sample = sourceExampleCatalog.list().find((candidate) => candidate.id === origin.sampleId)
    if (
      origin.registryId !== active.fixtureId
      || origin.registryVersion !== active.fixtureVersion
      || origin.registryHash !== active.fixtureHash
      || !sample
      || sample.name !== origin.sampleName
      || sample.normalizedSha256 !== origin.assetSha256
      || sample.license !== origin.license
    ) {
      differences.push(origin.registryId)
    }
  }
  return Object.freeze([...new Set(differences)].sort())
}

async function decodeEmbeddedRaster(
  bytes: Uint8Array,
  metadata: Readonly<{
    name: string
    originalByteLength: number
    originalMediaType: ImportedRaster['originalMediaType']
    width: number
    height: number
    asset: Readonly<{ byteLength: number; sha256: string }>
  }>,
  label: string,
): Promise<ImportedRaster> {
  if (bytes.byteLength !== metadata.asset.byteLength || (await sha256Hex(bytes)) !== metadata.asset.sha256) {
    fail('project.asset-integrity', `The embedded ${label} asset does not match its recorded hash.`)
  }
  let decoded: ReturnType<typeof decodeCanonicalRgbaPng>
  try {
    decoded = decodeCanonicalRgbaPng(bytes)
  } catch {
    return fail('project.asset-normalization', `The embedded ${label} is not a canonical normalized PNG.`)
  }
  if (decoded.width !== metadata.width || decoded.height !== metadata.height) {
    fail('project.asset-dimensions', `The embedded ${label} dimensions differ from project.json.`)
  }
  const canonical = encodeRgbaPng(decoded.width, decoded.height, decoded.rgba)
  if (await sha256Hex(canonical) !== metadata.asset.sha256) {
    fail('project.asset-normalization', `The embedded ${label} is not a canonical normalized PNG.`)
  }
  return deepFreeze({
    kind: 'raster' as const,
    name: metadata.name,
    byteLength: metadata.originalByteLength,
    originalMediaType: metadata.originalMediaType,
    width: decoded.width,
    height: decoded.height,
    rgba: decoded.rgba,
    alphaBounds: findAlphaBounds(decoded.rgba, decoded.width, decoded.height),
    normalizedPng: bytes.slice(),
    sha256: metadata.asset.sha256,
  })
}

type SerializedBackground = ProjectFileV8['recipe']['background']
type SerializedImageBackground = Extract<SerializedBackground, { kind: 'image' }>
type SerializedBackgroundForPath<Path extends string> =
  | Exclude<SerializedBackground, { kind: 'image' }>
  | Omit<SerializedImageBackground, 'image'> & Readonly<{
      image: Omit<SerializedImageBackground['image'], 'asset'> & Readonly<{
        asset: Omit<SerializedImageBackground['image']['asset'], 'path'> & Readonly<{ path: Path }>
      }>
    }>

type SerializedRecipeOverride<Path extends string, Override extends RecipeOverride> =
  Omit<Override, 'background'> & Readonly<{ background?: SerializedBackgroundForPath<Path> }>

type SerializedOverrideResult<Path extends string, Override extends RecipeOverride> = Readonly<{
  document: SerializedRecipeOverride<Path, Override>
  asset?: Readonly<{ path: Path; bytes: Uint8Array }>
}>

async function serializeRecipeOverride<Path extends string, Override extends RecipeOverride>(
  override: Override,
  path: Path,
  label: string,
): Promise<SerializedOverrideResult<Path, Override>> {
  if (!override.background) {
    return { document: { ...override } as SerializedRecipeOverride<Path, Override> }
  }
  const serialized = await serializeBackground(override.background, path, label)
  return {
    document: { ...override, background: serialized.document },
    ...(serialized.bytes ? { asset: { path, bytes: serialized.bytes } } : {}),
  }
}

async function serializeBackground<Path extends string>(
  background: BackgroundRecipe,
  path: Path,
  label: string,
): Promise<Readonly<{ document: SerializedBackgroundForPath<Path>; bytes?: Uint8Array }>> {
  if (background.kind !== 'image') return { document: background }
  const bytes = background.image.normalizedPng.slice()
  if (await sha256Hex(bytes) !== background.image.sha256) {
    fail('project.background-integrity', `The current normalized ${label} hash is invalid.`)
  }
  let decoded: ReturnType<typeof decodeCanonicalRgbaPng>
  try {
    decoded = decodeCanonicalRgbaPng(bytes)
  } catch {
    return fail('project.background-normalization', `The current ${label} is not a canonical normalized PNG.`)
  }
  if (decoded.width !== background.image.width || decoded.height !== background.image.height) {
    fail('project.background-dimensions', `The current normalized ${label} dimensions are invalid.`)
  }
  if (await sha256Hex(encodeRgbaPng(decoded.width, decoded.height, decoded.rgba)) !== background.image.sha256) {
    fail('project.background-normalization', `The current ${label} is not a canonical normalized PNG.`)
  }
  return {
    document: {
      kind: 'image',
      image: {
        name: background.image.name,
        originalByteLength: background.image.byteLength,
        originalMediaType: background.image.originalMediaType,
        width: background.image.width,
        height: background.image.height,
        asset: {
          path,
          mediaType: 'image/png',
          byteLength: bytes.byteLength,
          sha256: background.image.sha256,
        },
      },
      fit: background.fit,
      positionX: background.positionX,
      positionY: background.positionY,
    },
    bytes,
  }
}

async function decodeBackground(
  background: SerializedBackground,
  entries: Readonly<Record<string, Uint8Array>>,
  label: string,
): Promise<BackgroundRecipe> {
  if (background.kind !== 'image') return background
  const bytes = entries[background.image.asset.path]
  if (!bytes) fail('project.missing-asset', `The embedded ${label} asset is missing.`)
  return {
    kind: 'image',
    image: await decodeEmbeddedRaster(bytes, background.image, label),
    fit: background.fit,
    positionX: background.positionX,
    positionY: background.positionY,
  }
}

async function decodeRecipeOverride<Override extends Readonly<{
  background?: SerializedBackground
  foreground?: Readonly<Record<string, unknown>>
}>>(
  override: Override,
  entries: Readonly<Record<string, Uint8Array>>,
  label: string,
): Promise<Omit<Override, 'background'> & Readonly<{ background?: BackgroundRecipe }>> {
  return {
    ...override,
    ...(override.background ? { background: await decodeBackground(override.background, entries, label) } : {}),
  }
}

function addSerializedAsset(
  entries: Record<string, Uint8Array>,
  result: Readonly<{ asset?: Readonly<{ path: string; bytes: Uint8Array }> }>,
): void {
  if (result.asset) entries[result.asset.path] = result.asset.bytes
}

async function serializeOverrides(overrides: TargetOverrides): Promise<Readonly<{
  document: ProjectFileV10['overrides']
  assets: Readonly<Record<string, Uint8Array>>
}>> {
  const assets: Record<string, Uint8Array> = {}
  const androidRecipe = overrides.android?.recipe
    ? await serializeRecipeOverride(
        overrides.android.recipe,
        projectFileV8OverrideBackgroundPaths.android,
        'Android override background image',
      )
    : undefined
  const androidLegacy = overrides.android?.subconfigs?.legacy
    ? await serializeRecipeOverride(
        overrides.android.subconfigs.legacy.recipe,
        projectFileV8OverrideBackgroundPaths.androidLegacy,
        'Android legacy override background image',
      )
    : undefined
  const androidPlayStore = overrides.android?.subconfigs?.playStore
    ? await serializeRecipeOverride(
        overrides.android.subconfigs.playStore.recipe,
        projectFileV8OverrideBackgroundPaths.androidPlayStore,
        'Android Play Store override background image',
      )
    : undefined
  const iosRecipe = overrides.ios?.recipe
    ? await serializeRecipeOverride(
        overrides.ios.recipe,
        projectFileV8OverrideBackgroundPaths.ios,
        'iOS override background image',
      )
    : undefined
  const iosDark = overrides.ios?.appearances?.dark
    ? await serializeRecipeOverride(
        overrides.ios.appearances.dark.recipe,
        projectFileV8OverrideBackgroundPaths.iosDark,
        'iOS dark override background image',
      )
    : undefined
  const iosTinted = overrides.ios?.appearances?.tinted
    ? await serializeRecipeOverride(
        overrides.ios.appearances.tinted.recipe,
        projectFileV8OverrideBackgroundPaths.iosTinted,
        'iOS tinted override background image',
      )
    : undefined
  const webRecipe = overrides.web?.recipe
    ? await serializeRecipeOverride(
        overrides.web.recipe,
        projectFileV8OverrideBackgroundPaths.web,
        'Web override background image',
      )
    : undefined
  const webMaskable = overrides.web?.subconfigs?.maskable
    ? await serializeRecipeOverride(
        overrides.web.subconfigs.maskable.recipe,
        projectFileV8OverrideBackgroundPaths.webMaskable,
        'Web maskable override background image',
      )
    : undefined
  const macosRecipe = overrides.macos?.recipe
    ? await serializeRecipeOverride(
        overrides.macos.recipe,
        projectFileV10OverrideBackgroundPaths.macos,
        'macOS override background image',
      )
    : undefined
  const windowsWin32Recipe = overrides['windows-win32']?.recipe
    ? await serializeRecipeOverride(
        overrides['windows-win32'].recipe,
        projectFileV10OverrideBackgroundPaths.windowsWin32,
        'Windows Win32 override background image',
      )
    : undefined

  for (const result of [
    androidRecipe,
    androidLegacy,
    androidPlayStore,
    iosRecipe,
    iosDark,
    iosTinted,
    webRecipe,
    webMaskable,
    macosRecipe,
    windowsWin32Recipe,
  ]) {
    if (result) addSerializedAsset(assets, result)
  }

  return {
    document: {
      ...(overrides.android
        ? {
            android: {
              ...(androidRecipe ? { recipe: androidRecipe.document } : {}),
              ...(overrides.android.subconfigs
                ? {
                    subconfigs: {
                      ...(overrides.android.subconfigs.monochrome
                        ? { monochrome: overrides.android.subconfigs.monochrome }
                        : {}),
                      ...(overrides.android.subconfigs.legacy && androidLegacy
                        ? {
                            legacy: {
                              ...(overrides.android.subconfigs.legacy.shape
                                ? { shape: overrides.android.subconfigs.legacy.shape }
                                : {}),
                              recipe: androidLegacy.document,
                            },
                          }
                        : {}),
                      ...(overrides.android.subconfigs.playStore && androidPlayStore
                        ? { playStore: { recipe: androidPlayStore.document } }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(overrides.ios
        ? {
            ios: {
              ...(iosRecipe ? { recipe: iosRecipe.document } : {}),
              ...(overrides.ios.appearances
                ? {
                    appearances: {
                      ...(overrides.ios.appearances.dark && iosDark
                        ? {
                            dark: {
                              enabled: overrides.ios.appearances.dark.enabled,
                              recipe: iosDark.document,
                            },
                          }
                        : {}),
                      ...(overrides.ios.appearances.tinted && iosTinted
                        ? {
                            tinted: {
                              enabled: overrides.ios.appearances.tinted.enabled,
                              recipe: iosTinted.document,
                            },
                          }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(overrides.web
        ? {
            web: {
              ...(webRecipe ? { recipe: webRecipe.document } : {}),
              ...(overrides.web.subconfigs
                ? {
                    subconfigs: {
                      ...(overrides.web.subconfigs.maskable && webMaskable
                        ? { maskable: { recipe: webMaskable.document } }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(overrides.macos
        ? {
            macos: {
              ...(macosRecipe ? { recipe: macosRecipe.document } : {}),
            },
        }
        : {}),
      ...(overrides['windows-win32']
        ? {
            'windows-win32': {
              ...(windowsWin32Recipe ? { recipe: windowsWin32Recipe.document } : {}),
            },
          }
        : {}),
    },
    assets,
  }
}

async function decodeOverrides(
  overrides: ProjectFileV10['overrides'],
  entries: Readonly<Record<string, Uint8Array>>,
): Promise<TargetOverrides> {
  return {
    ...(overrides.android
      ? {
          android: {
            ...(overrides.android.recipe
              ? {
                  recipe: await decodeRecipeOverride(
                    overrides.android.recipe,
                    entries,
                    'Android override background image',
                  ),
                }
              : {}),
            ...(overrides.android.subconfigs
              ? {
                  subconfigs: {
                    ...(overrides.android.subconfigs.monochrome
                      ? { monochrome: overrides.android.subconfigs.monochrome }
                      : {}),
                    ...(overrides.android.subconfigs.legacy
                      ? {
                          legacy: {
                            ...(overrides.android.subconfigs.legacy.shape
                              ? { shape: overrides.android.subconfigs.legacy.shape }
                              : {}),
                            recipe: await decodeRecipeOverride(
                              overrides.android.subconfigs.legacy.recipe,
                              entries,
                              'Android legacy override background image',
                            ),
                          },
                        }
                      : {}),
                    ...(overrides.android.subconfigs.playStore
                      ? {
                          playStore: {
                            recipe: await decodeRecipeOverride(
                              overrides.android.subconfigs.playStore.recipe,
                              entries,
                              'Android Play Store override background image',
                            ),
                          },
                        }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(overrides.ios
      ? {
          ios: {
            ...(overrides.ios.recipe
              ? { recipe: await decodeRecipeOverride(overrides.ios.recipe, entries, 'iOS override background image') }
              : {}),
            ...(overrides.ios.appearances
              ? {
                  appearances: {
                    ...(overrides.ios.appearances.dark
                      ? {
                          dark: {
                            enabled: overrides.ios.appearances.dark.enabled,
                            recipe: await decodeRecipeOverride(
                              overrides.ios.appearances.dark.recipe,
                              entries,
                              'iOS dark override background image',
                            ),
                          },
                        }
                      : {}),
                    ...(overrides.ios.appearances.tinted
                      ? {
                          tinted: {
                            enabled: overrides.ios.appearances.tinted.enabled,
                            recipe: await decodeRecipeOverride(
                              overrides.ios.appearances.tinted.recipe,
                              entries,
                              'iOS tinted override background image',
                            ),
                          },
                        }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(overrides.web
      ? {
          web: {
            ...(overrides.web.recipe
              ? { recipe: await decodeRecipeOverride(overrides.web.recipe, entries, 'Web override background image') }
              : {}),
            ...(overrides.web.subconfigs
              ? {
                  subconfigs: {
                    ...(overrides.web.subconfigs.maskable
                      ? {
                          maskable: {
                            recipe: await decodeRecipeOverride(
                              overrides.web.subconfigs.maskable.recipe,
                              entries,
                              'Web maskable override background image',
                            ),
                          },
                        }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(overrides.macos
      ? {
          macos: {
            ...(overrides.macos.recipe
              ? {
                  recipe: await decodeRecipeOverride(
                    overrides.macos.recipe,
                    entries,
                    'macOS override background image',
                  ),
                }
              : {}),
          },
      }
      : {}),
    ...(overrides['windows-win32']
      ? {
          'windows-win32': {
            ...(overrides['windows-win32'].recipe
              ? {
                  recipe: await decodeRecipeOverride(
                    overrides['windows-win32'].recipe,
                    entries,
                    'Windows Win32 override background image',
                  ),
                }
              : {}),
          },
        }
      : {}),
  }
}

export async function openIconProject(
  bytes: Uint8Array,
  options: ProjectOpenOptions = {},
): Promise<ProjectOpenResult> {
  const entries = unpackZip(bytes)
  const projectBytes = entries[PROJECT_JSON_PATH]
  if (!projectBytes) fail('project.missing-json', 'The project container is missing project.json.')
  const raw = parseProjectJson(projectBytes)
  const header = readHeader(raw)

  if (header.schemaVersion > CURRENT_SCHEMA_VERSION) {
    const assets = Object.fromEntries(
      Object.entries(entries)
        .filter(([path]) => path.startsWith('assets/'))
        .map(([path, assetBytes]) => [path, assetBytes.slice()]),
    )
    return deepFreeze({
      mode: 'read-only' as const,
      schemaVersion: header.schemaVersion,
      name: header.name,
      assets,
      reason: `This project uses schema ${header.schemaVersion}; this app supports schema ${CURRENT_SCHEMA_VERSION}.`,
    })
  }

  const parsed = header.schemaVersion === 1
    ? projectFileV1Schema.safeParse(raw)
    : header.schemaVersion === 2
      ? projectFileV2Schema.safeParse(raw)
      : header.schemaVersion === 3
        ? projectFileV3Schema.safeParse(raw)
        : header.schemaVersion === 4
          ? projectFileV4Schema.safeParse(raw)
          : header.schemaVersion === 5
          ? projectFileV5Schema.safeParse(raw)
          : header.schemaVersion === 6
            ? projectFileV6Schema.safeParse(raw)
            : header.schemaVersion === 7
              ? projectFileV7Schema.safeParse(raw)
              : header.schemaVersion === 8
                ? projectFileV8Schema.safeParse(raw)
                : header.schemaVersion === 9
                  ? projectFileV9Schema.safeParse(raw)
                  : header.schemaVersion === 11
                    ? projectFileV11Schema.safeParse(raw)
                    : projectFileV10Schema.safeParse(raw)
  if (!parsed.success) fail('project.invalid-document', `project.json does not match schema ${header.schemaVersion}.`)
  const document = parsed.data
  const actualPaths = Object.keys(entries).sort()
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedEntries(document))) {
    fail('project.entry-set', 'Project entries do not match project.json references.')
  }

  const canonicalDocument = embeddedSourceDocument(document)
  const assetBytes = entries[canonicalDocument.asset.path]
  if (
    assetBytes.byteLength !== canonicalDocument.asset.byteLength ||
    (await sha256Hex(assetBytes)) !== canonicalDocument.asset.sha256
  ) {
    fail('project.asset-integrity', 'The embedded source asset does not match its recorded hash.')
  }
  for (const notice of document.notices) {
    const noticeBytes = entries[notice.path]
    if (noticeBytes.byteLength !== notice.byteLength || (await sha256Hex(noticeBytes)) !== notice.sha256) {
      fail('project.notice-integrity', `Embedded notice changed: ${notice.path}.`)
    }
  }

  let source: ProjectDocument['source']
  if (canonicalDocument.kind === 'path-only-svg') {
    const normalizedSource = new TextDecoder('utf-8', { fatal: true }).decode(assetBytes)
    const imported = await importEmbeddedProjectPathOnlySvg({
      name: `${canonicalDocument.name}.svg`,
      text: normalizedSource,
      byteLength: assetBytes.byteLength,
    })
    if (imported.sha256 !== canonicalDocument.asset.sha256) {
      fail('project.asset-normalization', 'The embedded SVG is not in canonical form.')
    }
    source = deepFreeze({ ...imported, byteLength: canonicalDocument.originalByteLength })
  } else if (canonicalDocument.kind === 'raster') {
    source = await decodeEmbeddedRaster(assetBytes, canonicalDocument, 'source raster')
  } else if (canonicalDocument.kind === 'text') {
    const canonicalAsset = await decodeEmbeddedRaster(assetBytes, {
      name: canonicalDocument.name,
      originalByteLength: canonicalDocument.originalByteLength,
      originalMediaType: 'image/png',
      width: canonicalDocument.width,
      height: canonicalDocument.height,
      asset: canonicalDocument.asset,
    }, 'Text canonical raster')
    if (!canonicalAsset.alphaBounds) {
      fail('project.text-empty-raster', 'The embedded Text canonical raster contains no visible pixels.')
    }
    const committedLetterSpacing = 'letterSpacing' in canonicalDocument.intent
      ? canonicalDocument.intent.letterSpacing
      : undefined
    source = deepFreeze({
      kind: 'text' as const,
      name: canonicalDocument.name,
      // Rebuilt in canonical key order so Save/Open round-trips stay byte-stable
      // across pre-v11 documents (whose JSON lacks letter spacing entirely).
      intent: {
        text: canonicalDocument.intent.text,
        // Pre-v11 documents predate governed letter spacing; absence means the
        // deterministic default that produced their canonical bytes.
        letterSpacing: typeof committedLetterSpacing === 'number' ? committedLetterSpacing : 0,
        font: { ...canonicalDocument.intent.font },
      },
      compilation: canonicalDocument.compilation,
      canonicalAsset,
      sha256: canonicalDocument.sha256,
    })
  } else {
    const normalizedSource = new TextDecoder('utf-8', { fatal: true }).decode(assetBytes)
    const normalized = normalizeSafeSvg({
      name: `${canonicalDocument.name}.svg`,
      text: normalizedSource,
      byteLength: assetBytes.byteLength,
    })
    if (
      normalized.normalizedSource !== normalizedSource ||
      await sha256Hex(assetBytes) !== canonicalDocument.asset.sha256
    ) {
      fail('project.asset-normalization', 'The embedded safe SVG is not in canonical form.')
    }
    const renderBytes = entries[canonicalDocument.renderAsset.path]
    if (
      !renderBytes ||
      renderBytes.byteLength !== canonicalDocument.renderAsset.byteLength ||
      await sha256Hex(renderBytes) !== canonicalDocument.renderAsset.sha256
    ) {
      fail('project.asset-integrity', 'The safe SVG render work copy does not match its recorded hash.')
    }
    const decoded = decodeCanonicalRgbaPng(renderBytes)
    if (decoded.width !== canonicalDocument.width || decoded.height !== canonicalDocument.height) {
      fail('project.asset-dimensions', 'The safe SVG render dimensions differ from project.json.')
    }
    if (await sha256Hex(encodeRgbaPng(decoded.width, decoded.height, decoded.rgba)) !== canonicalDocument.renderAsset.sha256) {
      fail('project.asset-normalization', 'The safe SVG render work copy is not in canonical PNG form.')
    }
    source = deepFreeze({
      kind: 'safe-svg' as const,
      name: normalized.name,
      byteLength: canonicalDocument.originalByteLength,
      viewBox: normalized.viewBox,
      elementCount: normalized.elementCount,
      width: decoded.width,
      height: decoded.height,
      normalizedSource,
      rgba: decoded.rgba,
      alphaBounds: findAlphaBounds(decoded.rgba, decoded.width, decoded.height),
      normalizedPng: renderBytes.slice(),
      sha256: canonicalDocument.asset.sha256,
    })
  }
  if ((document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11) && document.source.kind === 'catalog') {
    if (source.kind !== 'path-only-svg' && source.kind !== 'safe-svg') {
      fail('project.catalog-canonical-kind', 'The embedded Catalog canonical asset is not a validated SVG source.')
    }
    if (source.kind === 'safe-svg') {
      source = await projectSafeSvgImporter(options.safeSvgRenderer).importSafeSvg({
        name: source.name,
        text: source.normalizedSource,
        byteLength: source.byteLength,
      })
    }
    if (document.source.intent.colorMode === 'monochrome' && source.kind === 'safe-svg') {
      assertMonochromeCatalogSafeSvg({
        normalizedSource: source.normalizedSource,
        width: source.width,
        height: source.height,
        color: document.source.intent.color,
        rgba: source.rgba,
      })
    }
    source = deepFreeze({
      kind: 'catalog' as const,
      name: document.source.name,
      intent: document.source.intent,
      provenance: document.source.provenance,
      canonicalAsset: source,
      sha256: document.source.sha256,
    })
  }
  let background: ProjectDocument['recipe']['background']
  if (document.schemaVersion === 1 || document.schemaVersion === 2) {
    background = { kind: 'solid', color: document.recipe.background }
  } else if (document.schemaVersion === 3) {
    background = document.recipe.background
  } else if (document.recipe.background.kind !== 'image') {
    background = document.recipe.background
  } else {
    const backgroundBytes = entries[document.recipe.background.image.asset.path]
    const image = await decodeEmbeddedRaster(backgroundBytes, document.recipe.background.image, 'background image')
    background = {
      kind: 'image',
      image,
      fit: document.recipe.background.fit,
      positionX: document.recipe.background.positionX,
      positionY: document.recipe.background.positionY,
    }
  }
  const foreground: ProjectDocument['recipe']['foreground'] = document.schemaVersion === 1
    ? {
        scale: document.recipe.foregroundScale,
        positionX: 0,
        positionY: 0,
        padding: 0,
        trim: false,
        effect: 'none',
      }
    : document.schemaVersion === 5
      || document.schemaVersion === 6
      || document.schemaVersion === 7
      || document.schemaVersion === 8
      || document.schemaVersion === 9
      || document.schemaVersion === 10
      || document.schemaVersion === 11
      ? document.recipe.foreground
      : { ...document.recipe.foreground, effect: 'none' }
  const project = snapshotProject({
    schemaVersion: 11,
    name: document.name,
    enabledTargets: document.enabledTargets,
    source,
    sourceOrigin: document.schemaVersion === 6 || document.schemaVersion === 7 || document.schemaVersion === 8 || document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11
      ? document.sourceOrigin
      : { kind: 'upload' },
    recipe: { background, foreground },
    overrides: document.schemaVersion === 8 || document.schemaVersion === 9 || document.schemaVersion === 10 || document.schemaVersion === 11
      ? await decodeOverrides(document.overrides, entries)
      : {},
    ...((document.schemaVersion === 10 || document.schemaVersion === 11) && document.appliedRecipePreset
      ? { appliedRecipePreset: document.appliedRecipePreset }
      : {}),
  })
  const openedCanonicalSource = project.source.kind === 'catalog' ? project.source.canonicalAsset : project.source
  if (openedCanonicalSource.kind === 'path-only-svg' && !openedCanonicalSource.filledBounds && projectUsesTrim(project)) {
    fail('project.empty-vector-trim', 'The project enables Trim for a vector source with no visible filled region.')
  }
  return deepFreeze({ mode: 'editable' as const, project, fixtureDifferences: fixtureDifferences(document) })
}

export async function saveIconProject(
  project: ProjectDocument,
  options: ProjectSaveOptions = {},
): Promise<ProjectSaveResult> {
  const snapshot = isolateProject(project)
  let canonicalSource = snapshot.source.kind === 'catalog'
    ? snapshot.source.canonicalAsset
    : snapshot.source
  if (canonicalSource.kind === 'path-only-svg' && !canonicalSource.filledBounds && projectUsesTrim(snapshot)) {
    fail('project.empty-vector-trim', 'The project enables Trim for a vector source with no visible filled region.')
  }
  if (snapshot.source.kind === 'text' && snapshot.source.sha256 !== snapshot.source.canonicalAsset.sha256) {
    fail('project.text-asset-mismatch', 'The Text source hash does not match its canonical rendered asset.')
  }
  if (
    snapshot.source.kind === 'catalog'
    && (
      snapshot.source.sha256 !== canonicalSource.sha256
      || snapshot.source.provenance.normalizedAssetSha256 !== canonicalSource.sha256
    )
  ) {
    fail('project.catalog-asset-mismatch', 'The Catalog source hash does not match its canonical asset.')
  }
  if (snapshot.source.kind === 'catalog' && canonicalSource.kind === 'safe-svg') {
    canonicalSource = await projectSafeSvgImporter(options.safeSvgRenderer).importSafeSvg({
      name: canonicalSource.name,
      text: canonicalSource.normalizedSource,
      byteLength: canonicalSource.byteLength,
    })
  }
  if (
    snapshot.source.kind === 'catalog'
    && snapshot.source.intent.colorMode === 'monochrome'
    && canonicalSource.kind === 'safe-svg'
  ) {
    assertMonochromeCatalogSafeSvg({
      normalizedSource: canonicalSource.normalizedSource,
      width: canonicalSource.width,
      height: canonicalSource.height,
      color: snapshot.source.intent.color,
      rgba: canonicalSource.rgba,
    })
  }
  const sourceBytes = canonicalSource.kind === 'text'
    ? canonicalSource.canonicalAsset.normalizedPng.slice()
    : canonicalSource.kind === 'raster'
      ? canonicalSource.normalizedPng.slice()
      : textBytes(canonicalSource.normalizedSource)
  const sourceHash = await sha256Hex(sourceBytes)
  if (sourceHash !== canonicalSource.sha256) fail('project.source-integrity', 'The current normalized source hash is invalid.')

  const embeddedSourceDocument: ProjectFileV11EmbeddedSource = canonicalSource.kind === 'path-only-svg'
    ? {
        kind: 'path-only-svg',
        name: canonicalSource.name,
        originalByteLength: canonicalSource.byteLength,
        asset: {
          path: SOURCE_SVG_PATH,
          mediaType: 'image/svg+xml',
          byteLength: sourceBytes.byteLength,
          sha256: sourceHash,
        },
      }
    : canonicalSource.kind === 'raster'
      ? {
        kind: 'raster',
        name: canonicalSource.name,
        originalByteLength: canonicalSource.byteLength,
        originalMediaType: canonicalSource.originalMediaType,
        width: canonicalSource.width,
        height: canonicalSource.height,
        asset: {
          path: SOURCE_RASTER_PATH,
          mediaType: 'image/png',
          byteLength: sourceBytes.byteLength,
          sha256: sourceHash,
        },
        }
      : canonicalSource.kind === 'text'
        ? {
            kind: 'text',
            name: canonicalSource.name,
            originalByteLength: canonicalSource.canonicalAsset.byteLength,
            intent: canonicalSource.intent,
            compilation: canonicalSource.compilation,
            width: canonicalSource.canonicalAsset.width,
            height: canonicalSource.canonicalAsset.height,
            sha256: canonicalSource.sha256,
            asset: {
              path: SOURCE_RASTER_PATH,
              mediaType: 'image/png',
              byteLength: sourceBytes.byteLength,
              sha256: sourceHash,
            },
          }
        : {
          kind: 'safe-svg',
          name: canonicalSource.name,
          originalByteLength: canonicalSource.byteLength,
          width: canonicalSource.width,
          height: canonicalSource.height,
          asset: {
            path: SOURCE_SVG_PATH,
            mediaType: 'image/svg+xml',
            byteLength: sourceBytes.byteLength,
            sha256: sourceHash,
          },
          renderAsset: {
            path: SAFE_SVG_RENDER_PATH,
            mediaType: 'image/png',
            byteLength: canonicalSource.normalizedPng.byteLength,
            sha256: await sha256Hex(canonicalSource.normalizedPng),
          },
        }
  const sourceDocument: ProjectFileV11['source'] = snapshot.source.kind === 'catalog'
    ? {
        kind: 'catalog',
        name: snapshot.source.name,
        intent: snapshot.source.intent,
        provenance: {
          ...snapshot.source.provenance,
          nativeVariants: [...snapshot.source.provenance.nativeVariants],
        },
        canonicalAsset: embeddedSourceDocument as ProjectFileV10CatalogCanonical,
        sha256: snapshot.source.sha256,
      }
    : embeddedSourceDocument
  const serializedBackground = await serializeBackground(
    snapshot.recipe.background,
    BACKGROUND_IMAGE_PATH,
    'background image',
  )
  const serializedOverrides = await serializeOverrides(snapshot.overrides)
  const document: ProjectFileV11 = {
    schemaVersion: 11,
    name: snapshot.name,
    enabledTargets: [...snapshot.enabledTargets],
    recipe: {
      background: serializedBackground.document,
      foreground: snapshot.recipe.foreground,
    },
    source: sourceDocument,
    sourceOrigin: snapshot.sourceOrigin,
    overrides: serializedOverrides.document,
    ...(snapshot.appliedRecipePreset ? { appliedRecipePreset: snapshot.appliedRecipePreset } : {}),
    fixtureBaselines: currentFixtureBaselines(snapshot.enabledTargets),
    renderingBaselines: currentRenderingBaselines(),
    notices: [],
  }
  const projectBytes = textBytes(canonicalJson(document))
  const entries: Record<string, Uint8Array> = {
    [PROJECT_JSON_PATH]: projectBytes,
    [embeddedSourceDocument.asset.path]: sourceBytes,
  }
  if (canonicalSource.kind === 'safe-svg' && embeddedSourceDocument.kind === 'safe-svg') {
    entries[embeddedSourceDocument.renderAsset.path] = canonicalSource.normalizedPng.slice()
  }
  if (serializedBackground.bytes) entries[BACKGROUND_IMAGE_PATH] = serializedBackground.bytes
  Object.assign(entries, serializedOverrides.assets)
  const bytes = packageZip(entries)
  if (options.verifyRoundTrip !== false) {
    const reopened = await openIconProject(bytes, options.safeSvgRenderer
      ? { safeSvgRenderer: options.safeSvgRenderer }
      : {})
    if (reopened.mode !== 'editable' || JSON.stringify(reopened.project) !== JSON.stringify(snapshot)) {
      fail('project.roundtrip', 'The saved project failed its final round-trip verification.')
    }
  }
  return Object.freeze({ filename: safeFilename(snapshot.name), bytes })
}

export function saveReadOnlyAssets(project: ReadOnlyProjectOpenResult): ProjectSaveResult {
  if (Object.keys(project.assets).length === 0) fail('project.no-assets', 'The read-only project contains no extractable assets.')
  return Object.freeze({
    filename: safeFilename(`${project.name}-assets`).replace(/\.icon-project$/, '.zip'),
    bytes: packageZip(project.assets),
  })
}
