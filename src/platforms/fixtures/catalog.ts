import androidArtifactsData from '../../../fixtures/artifact-contracts/android-mvp.v1.json'
import iosArtifactsData from '../../../fixtures/artifact-contracts/ios-mvp.v1.json'
import macosArtifactsData from '../../../fixtures/artifact-contracts/macos-mvp.v1.json'
import windowsWin32ArtifactsData from '../../../fixtures/artifact-contracts/windows-win32-mvp.v1.json'
import webArtifactsData from '../../../fixtures/artifact-contracts/web-mvp.v1.json'
import androidSpecData from '../../../fixtures/platform-specs/android-launcher.v1.json'
import iosSpecData from '../../../fixtures/platform-specs/ios-appicon.v1.json'
import macosSpecData from '../../../fixtures/platform-specs/macos-appicon.v1.json'
import windowsWin32SpecData from '../../../fixtures/platform-specs/windows-win32-ico.v1.json'
import webSpecData from '../../../fixtures/platform-specs/web-pwa-icons.v1.json'
import {
  artifactContractDocumentSchema,
  platformSpecDocumentSchema,
  type ArtifactDefinition,
  type ArtifactContractDocument,
  type ArtifactResolutionContext,
  type FixtureIntegrityResult,
  type Platform,
  type PlatformFixtureBundle,
  type PlatformSpecDocument,
} from './schema'

type FixtureDocument = PlatformSpecDocument | ArtifactContractDocument
type CandidateMacosFixtureBundle = Omit<PlatformFixtureBundle, 'platform' | 'spec'> & Readonly<{
  platform: 'macos'
  spec: Extract<PlatformSpecDocument, { fixtureId: 'macos-appicon-spec' }>
}>

type FixtureCatalog = Readonly<{
  get(platform: 'macos'): CandidateMacosFixtureBundle
  get(platform: Platform): PlatformFixtureBundle
  list(): readonly PlatformFixtureBundle[]
  resolveArtifacts(
    platform: Platform,
    profileId: string,
    context: ArtifactResolutionContext,
  ): readonly ArtifactDefinition[]
  verifyIntegrity(): Promise<readonly FixtureIntegrityResult[]>
}>

const specDataByPlatform = {
  android: androidSpecData,
  ios: iosSpecData,
  macos: macosSpecData,
  'windows-win32': windowsWin32SpecData,
  web: webSpecData,
} satisfies Readonly<Record<Platform, unknown>>

const artifactDataByPlatform = {
  android: androidArtifactsData,
  ios: iosArtifactsData,
  macos: macosArtifactsData,
  'windows-win32': windowsWin32ArtifactsData,
  web: webArtifactsData,
} satisfies Readonly<Record<Platform, unknown>>

const fixturePlatforms = ['android', 'ios', 'web', 'macos', 'windows-win32'] as const satisfies readonly Platform[]

export function assertFixtureBundleInvariants(
  spec: PlatformSpecDocument,
  artifacts: ArtifactContractDocument,
): void {
  const mvpProfile = artifacts.deliveryProfiles.mvp
  if (!mvpProfile) throw new Error(`Missing ${spec.platform} MVP delivery profile.`)
  const mvpArtifactIds = new Set(mvpProfile.artifactIds)
  for (const rule of spec.rules) {
    if (rule.enforcement === 'validator') continue
    const connected = artifacts.artifacts.some((artifact) => (
      mvpArtifactIds.has(artifact.artifactId) && artifact.sourceRuleIds.includes(rule.ruleId)
    ))
    if (!connected) {
      throw new Error(`Unbound ${spec.platform} MVP diagnostic rule: ${rule.ruleId}.`)
    }
  }

  if (spec.platform === 'android') {
    for (const artifactId of ['android-legacy-launcher', 'android-round-launcher']) {
      const artifact = artifacts.artifacts.find((candidate) => candidate.artifactId === artifactId)
      const expected = spec.spec.legacy.densities.map((density) => ({
        variantId: density.qualifier,
        widthPx: spec.spec.legacy.baseSizeDp * density.scale,
        heightPx: spec.spec.legacy.baseSizeDp * density.scale,
      }))
      const actual = artifact?.variants?.map(({ variantId, widthPx, heightPx }) => ({ variantId, widthPx, heightPx }))
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`Android density contract drift: ${artifactId}.`)
      }
    }

    for (const artifact of artifacts.artifacts.filter((candidate) => candidate.kind === 'vector-xml')) {
      const viewport = artifact.vectorViewport
      if (
        !viewport ||
        viewport.widthDp !== spec.spec.adaptive.layerCanvasDp ||
        viewport.heightDp !== spec.spec.adaptive.layerCanvasDp ||
        viewport.viewportWidth !== spec.spec.adaptive.layerCanvasDp ||
        viewport.viewportHeight !== spec.spec.adaptive.layerCanvasDp
      ) {
        throw new Error(`Android vector viewport drift: ${artifact.artifactId}.`)
      }
    }
  }

  if (spec.platform === 'ios') {
    for (const appearance of spec.spec.assetCatalog.appearances) {
      const artifact = artifacts.artifacts.find((candidate) => candidate.appearance === appearance.appearance)
      if (
        !artifact ||
        artifact.widthPx !== spec.spec.assetCatalog.masterWidthPx ||
        artifact.heightPx !== spec.spec.assetCatalog.masterHeightPx ||
        artifact.alphaPolicy !== appearance.alphaPolicy ||
        artifact.colorPolicy !== appearance.colorPolicy ||
        (appearance.appearance === 'any'
          ? artifact.requiredWhen.kind !== 'target-enabled'
          : artifact.requiredWhen.kind !== 'appearance-enabled' ||
            artifact.requiredWhen.appearance !== appearance.appearance)
      ) {
        throw new Error(`iOS appearance contract drift: ${appearance.appearance}.`)
      }
    }
  }

  if (spec.platform === 'macos') {
    const imageDefinition = artifacts.artifacts.find((candidate) => candidate.artifactId === 'macos-appicon-images')
    const expected = spec.spec.assetCatalog.slots.map((slot) => ({
      variantId: slot.slotId,
      path: `${spec.spec.assetCatalog.directoryName}/${slot.filename}`,
      widthPx: slot.widthPx,
      heightPx: slot.heightPx,
    }))
    const actual = imageDefinition?.variants?.map(({ variantId, path, widthPx, heightPx }) => ({
      variantId,
      path,
      widthPx,
      heightPx,
    }))
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error('macOS AppIcon slot contract drift.')
    }
    const flattenedPaths = artifacts.artifacts.flatMap((artifact) => (
      artifact.variants?.map((variant) => variant.path) ?? [artifact.pathTemplate]
    ))
    if (flattenedPaths.some((path) => /layer|composer|\\.icon$/i.test(path))) {
      throw new Error('macOS candidate must not contain Layered Icon Composer output.')
    }
  }

  if (spec.platform === 'windows-win32') {
    const ico = artifacts.artifacts.find((candidate) => candidate.artifactId === 'windows-win32-ico')
    const actualFrames = ico?.frames?.map(({ widthPx, heightPx, bitDepth, encoding }) => ({
      widthPx,
      heightPx,
      planes: 1,
      bitDepth,
      encoding,
    }))
    if (JSON.stringify(actualFrames) !== JSON.stringify(spec.spec.ico.entries)) {
      throw new Error('Windows Win32 ICO entry contract drift.')
    }
    const paths = artifacts.artifacts.map((artifact) => artifact.pathTemplate).sort()
    const expectedPaths = [
      spec.spec.resourceIntegration.readmeFilename,
      spec.spec.ico.filename,
      spec.spec.resourceIntegration.scriptFilename,
      spec.spec.resourceIntegration.headerFilename,
    ].sort()
    if (JSON.stringify(paths) !== JSON.stringify(expectedPaths)) {
      throw new Error('Windows Win32 resource integration contract drift.')
    }
    if (paths.some((path) => /msix|winui/i.test(path))) {
      throw new Error('Windows Win32 candidate must exclude MSIX and WinUI assets.')
    }
  }

  if (spec.platform === 'web') {
    for (const icon of spec.spec.manifestFragment.icons) {
      const artifact = artifacts.artifacts.find((candidate) => candidate.pathTemplate === icon.src)
      const match = /^(\d+)x(\d+)$/.exec(icon.sizes)
      const expectedPurpose = artifact?.artifactId.includes('maskable') ? 'maskable' : 'any'
      if (
        !artifact ||
        artifact.kind !== 'raster' ||
        !match ||
        artifact.widthPx !== Number(match[1]) ||
        artifact.heightPx !== Number(match[2]) ||
        artifact.mediaType !== icon.type ||
        expectedPurpose !== icon.purpose
      ) {
        throw new Error(`Web manifest contract drift: ${icon.src}.`)
      }
    }
  }
}

function conditionMatches(artifact: ArtifactDefinition, context: ArtifactResolutionContext): boolean {
  if (!context.targetEnabled) return false
  const condition = artifact.requiredWhen
  if (condition.kind === 'target-enabled') return true
  if (condition.kind === 'vector-eligibility') {
    return context.vectorEligibility?.[condition.layer] === condition.equals
  }
  return context.enabledAppearances?.includes(condition.appearance) ?? false
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }

  return value
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`
  }

  const object = value as Record<string, unknown>
  const keys = Object.keys(object).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(object[key])}`).join(',')}}`
}

async function calculateFixtureHash(document: FixtureDocument): Promise<string> {
  const content = Object.fromEntries(Object.entries(document).filter(([key]) => key !== 'fixtureHash'))
  const bytes = new TextEncoder().encode(canonicalize(content))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `sha256-${hex}`
}

export function createFixtureBundle(
  specData: unknown,
  artifactData: unknown,
): PlatformFixtureBundle {
  const spec = deepFreeze(platformSpecDocumentSchema.parse(specData))
  const artifacts = deepFreeze(artifactContractDocumentSchema.parse(artifactData))
  if (spec.platform !== artifacts.platform) {
    throw new Error(`Mismatched fixture platforms: ${spec.platform} and ${artifacts.platform}.`)
  }
  const expectedMacosArtifactFixtureId = spec.fixtureId === 'macos-appicon-spec'
    ? 'macos-mvp-artifacts'
    : spec.fixtureId === 'macos-appicon-delivery'
      ? 'macos-delivery-mvp-artifacts'
      : undefined
  if (expectedMacosArtifactFixtureId && artifacts.fixtureId !== expectedMacosArtifactFixtureId) {
    throw new Error(`Mismatched macOS fixture identities: ${spec.fixtureId} and ${artifacts.fixtureId}.`)
  }
  const expectedWindowsArtifactFixtureId = spec.fixtureId === 'windows-win32-ico-spec'
    ? 'windows-win32-mvp-artifacts'
    : spec.fixtureId === 'windows-win32-delivery'
      ? 'windows-win32-delivery-mvp-artifacts'
      : undefined
  if (expectedWindowsArtifactFixtureId && artifacts.fixtureId !== expectedWindowsArtifactFixtureId) {
    throw new Error(`Mismatched Windows Win32 fixture identities: ${spec.fixtureId} and ${artifacts.fixtureId}.`)
  }
  assertFixtureBundleInvariants(spec, artifacts)
  return deepFreeze({ platform: spec.platform, spec, artifacts })
}

export async function verifyFixtureBundleIntegrity(
  bundle: PlatformFixtureBundle,
): Promise<Readonly<{ spec: FixtureIntegrityResult; artifacts: FixtureIntegrityResult }>> {
  const verify = async (document: FixtureDocument): Promise<FixtureIntegrityResult> => {
    const actualHash = await calculateFixtureHash(document)
    return deepFreeze({
      fixtureId: document.fixtureId,
      expectedHash: document.fixtureHash,
      actualHash,
      valid: actualHash === document.fixtureHash,
    })
  }
  return deepFreeze({
    spec: await verify(bundle.spec),
    artifacts: await verify(bundle.artifacts),
  })
}

const bundles = deepFreeze(fixturePlatforms.map((platform) =>
  createFixtureBundle(specDataByPlatform[platform], artifactDataByPlatform[platform]),
))

const bundleByPlatform = new Map(bundles.map((bundle) => [bundle.platform, bundle]))

const fixtureCatalogImplementation = deepFreeze({
  get(platform: Platform): PlatformFixtureBundle {
    const bundle = bundleByPlatform.get(platform)

    if (!bundle) {
      throw new Error(`Unknown platform fixture: ${platform}.`)
    }

    return bundle
  },

  list(): readonly PlatformFixtureBundle[] {
    return bundles
  },

  resolveArtifacts(
    platform: Platform,
    profileId: string,
    context: ArtifactResolutionContext,
  ): readonly ArtifactDefinition[] {
    const bundle = bundleByPlatform.get(platform)
    if (!bundle) throw new Error(`Unknown platform fixture: ${platform}.`)
    const profile = bundle.artifacts.deliveryProfiles[profileId]
    if (!profile) throw new Error(`Unknown ${platform} delivery profile: ${profileId}.`)

    const profileIds = new Set(profile.artifactIds)
    const resolved = bundle.artifacts.artifacts.filter(
      (artifact) => profileIds.has(artifact.artifactId) && conditionMatches(artifact, context),
    )
    const resolvedIds = new Set(resolved.map((artifact) => artifact.artifactId))
    const providedIds = new Set(resolved.flatMap((artifact) => artifact.provides ?? []))
    for (const artifact of resolved) {
      for (const reference of artifact.references ?? []) {
        if (!resolvedIds.has(reference) && !providedIds.has(reference)) {
          throw new Error(`Unresolved ${platform} artifact reference: ${artifact.artifactId} -> ${reference}.`)
        }
      }
    }
    return deepFreeze([...resolved])
  },

  async verifyIntegrity(): Promise<readonly FixtureIntegrityResult[]> {
    const results = await Promise.all(bundles.map(verifyFixtureBundleIntegrity))
    return results.flatMap(({ spec, artifacts }) => [spec, artifacts])
  },
})

export const fixtureCatalog = fixtureCatalogImplementation as FixtureCatalog
