// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { assertFixtureBundleInvariants, fixtureCatalog } from './catalog'
import { formalWindowsWin32Fixture } from '../windows-win32/formal-fixture'

describe('fixtureCatalog', () => {
  it('exposes one immutable spec and artifact contract per MVP platform', () => {
    const bundles = fixtureCatalog.list()

    expect(bundles.map((bundle) => bundle.platform)).toEqual([
      'android',
      'ios',
      'web',
      'macos',
      'windows-win32',
    ])
    expect(Object.isFrozen(bundles)).toBe(true)
    for (const bundle of bundles) {
      expect(bundle.spec.platform).toBe(bundle.platform)
      expect(bundle.artifacts.platform).toBe(bundle.platform)
      expect(Object.isFrozen(bundle)).toBe(true)
      expect(Object.isFrozen(bundle.spec)).toBe(true)
      expect(Object.isFrozen(bundle.artifacts.artifacts)).toBe(true)
    }
  })

  it('keeps every rule connected to a source and every artifact connected to a rule', () => {
    for (const bundle of fixtureCatalog.list()) {
      const sourceIds = new Set(bundle.spec.sources.map((source) => source.sourceId))
      const ruleIds = new Set(bundle.spec.rules.map((rule) => rule.ruleId))

      for (const rule of bundle.spec.rules) {
        expect(rule.sourceIds.every((sourceId) => sourceIds.has(sourceId))).toBe(true)
        if (rule.enforcement !== 'validator') {
          expect(rule.presentation.title).not.toBe('')
          expect(rule.presentation.nextAction).not.toBe('')
        }
      }

      for (const artifact of bundle.artifacts.artifacts) {
        expect(artifact.sourceRuleIds.every((ruleId) => ruleIds.has(ruleId))).toBe(true)
      }
    }
  })

  it('models Android viewport, guaranteed safe zone, and reserved inset as distinct values', () => {
    const bundle = fixtureCatalog.get('android')
    if (bundle.spec.platform !== 'android') throw new Error('Expected Android fixture.')

    expect(bundle.spec.fixtureVersion).toBe('1.1.2')
    expect(bundle.spec.supersedes).toEqual(['1.1.1'])
    const { adaptive } = bundle.spec.spec
    expect(adaptive.maskedViewportDp).toBeGreaterThan(adaptive.guaranteedSafeZoneDp)
    expect(adaptive.guaranteedSafeZoneDp).toBe(adaptive.recommendedLogoDp.max)
    expect((adaptive.layerCanvasDp - adaptive.maskedViewportDp) / 2).toBe(adaptive.reservedInsetDp)
  })

  it('keeps every non-validator rule bound to a current MVP artifact definition', () => {
    for (const bundle of fixtureCatalog.list()) {
      const mvpArtifactIds = new Set(bundle.artifacts.deliveryProfiles.mvp.artifactIds)
      for (const rule of bundle.spec.rules.filter((candidate) => candidate.enforcement !== 'validator')) {
        expect(bundle.artifacts.artifacts.some((artifact) => (
          mvpArtifactIds.has(artifact.artifactId) && artifact.sourceRuleIds.includes(rule.ruleId)
        ))).toBe(true)
      }
    }

    const web = fixtureCatalog.get('web')
    const artifacts = structuredClone(web.artifacts)
    for (const artifact of artifacts.artifacts) {
      artifact.sourceRuleIds = artifact.sourceRuleIds.filter((ruleId) => ruleId !== 'web.maskable.safe-zone')
    }
    expect(() => assertFixtureBundleInvariants(web.spec, artifacts)).toThrow(
      'Unbound web MVP diagnostic rule: web.maskable.safe-zone.',
    )
  })

  it('keeps optional iOS appearances out of the default contract', () => {
    const bundle = fixtureCatalog.get('ios')
    if (bundle.spec.platform !== 'ios') throw new Error('Expected iOS fixture.')

    const appearances = bundle.spec.spec.assetCatalog.appearances
    expect(appearances.find((item) => item.appearance === 'any')?.requiredByDefault).toBe(true)
    expect(appearances.filter((item) => item.appearance !== 'any').every((item) => !item.requiredByDefault)).toBe(
      true,
    )
    expect(bundle.spec.spec.assetCatalog.modernSelectorStatus).toBe('candidate-needs-xcode')
  })

  it('keeps the Web maskable safe zone normalized and the fragment limited to icons', () => {
    const bundle = fixtureCatalog.get('web')
    if (bundle.spec.platform !== 'web') throw new Error('Expected Web fixture.')

    expect(bundle.spec.spec.maskableSafeZone.radiusOfMinimumDimensionRatio).toBe(0.4)
    expect(bundle.spec.spec.manifestFragment.topLevelMember).toBe('icons')
    expect(bundle.spec.spec.manifestFragment.replacesWholeManifest).toBe(false)
  })

  it('keeps the macOS candidate closed, complete, and free of layered output', () => {
    const bundle = fixtureCatalog.get('macos')
    if (bundle.spec.platform !== 'macos') throw new Error('Expected macOS fixture.')

    expect(bundle.spec.spec.candidateStatus).toBe('governed-dormant')
    expect(bundle.spec.spec.defaultEnabled).toBe(false)
    expect(bundle.spec.spec.officialXcodeAcceptance).toBe('pending')
    expect(bundle.spec.spec.assetCatalog.slots).toHaveLength(10)
    expect(bundle.spec.spec.layeredIconComposer).toEqual({ output: 'excluded', futureTargetSlice: true })
    expect(fixtureCatalog.resolveArtifacts('macos', 'mvp', { targetEnabled: true }))
      .toEqual(bundle.artifacts.artifacts)
  })

  it('keeps the Windows Win32 candidate closed, dormant, and free of MSIX and WinUI output', () => {
    const bundle = fixtureCatalog.get('windows-win32')
    if (bundle.spec.fixtureId !== 'windows-win32-ico-spec') throw new Error('Expected Windows Win32 candidate fixture.')

    expect(bundle.spec.spec.candidateStatus).toBe('governed-dormant')
    expect(bundle.spec.spec.defaultEnabled).toBe(false)
    expect(bundle.spec.spec.officialWindowsToolchainAcceptance).toBe('pending')
    expect(bundle.spec.spec.ico.entries.map(({ widthPx }) => widthPx)).toEqual([16, 24, 32, 48, 256])
    expect(bundle.spec.spec.ico.entries.every(({ bitDepth, encoding }) => bitDepth === 32 && encoding === 'png'))
      .toBe(true)
    expect(bundle.artifacts.artifacts.some(({ pathTemplate }) => /msix|winui/i.test(pathTemplate))).toBe(false)
    expect(fixtureCatalog.resolveArtifacts('windows-win32', 'mvp', { targetEnabled: true }))
      .toEqual(bundle.artifacts.artifacts)
  })

  it('exposes the formal Windows Win32 delivery fixture as the supported contract with validated acceptance', () => {
    if (formalWindowsWin32Fixture.spec.fixtureId !== 'windows-win32-delivery') {
      throw new Error('Expected formal Windows Win32 fixture.')
    }

    expect('candidateStatus' in formalWindowsWin32Fixture.spec.spec).toBe(false)
    expect('officialWindowsToolchainAcceptance' in formalWindowsWin32Fixture.spec.spec).toBe(false)
    expect(formalWindowsWin32Fixture.spec.spec.ico.entries.map(({ widthPx }) => widthPx)).toEqual([16, 24, 32, 48, 256])
    expect(formalWindowsWin32Fixture.spec.platformVersion.acceptance).toBe(
      'Official Windows toolchain acceptance validated',
    )
    const ruleIds = formalWindowsWin32Fixture.spec.rules.map(({ ruleId }) => ruleId)
    expect(ruleIds).toContain('windows-win32.official-toolchain-acceptance-validated')
    expect(ruleIds).not.toContain('windows-win32.official-toolchain-acceptance-pending')
    expect(formalWindowsWin32Fixture.artifacts.artifacts.some(({ pathTemplate }) => /msix|winui/i.test(pathTemplate)))
      .toBe(false)
  })

  it('exposes the exact integrity-checked calibration guide identities and geometry', async () => {
    const integrity = await fixtureCatalog.verifyIntegrity()
    const androidIntegrity = integrity.find((result) => result.fixtureId === 'android-launcher-spec')
    const webIntegrity = integrity.find((result) => result.fixtureId === 'web-pwa-icons-spec')
    expect(androidIntegrity).toEqual({
      fixtureId: 'android-launcher-spec',
      expectedHash: 'sha256-3dbcce3d755c2740ede6269a23d28ed26fa8b8ef19dfaffacd17ef7d4e3ce809',
      actualHash: 'sha256-3dbcce3d755c2740ede6269a23d28ed26fa8b8ef19dfaffacd17ef7d4e3ce809',
      valid: true,
    })
    expect(webIntegrity).toEqual({
      fixtureId: 'web-pwa-icons-spec',
      expectedHash: 'sha256-b0734b4dcfad43716602acf7671d31b620dacd789aba467dddacf4536d4f1614',
      actualHash: 'sha256-b0734b4dcfad43716602acf7671d31b620dacd789aba467dddacf4536d4f1614',
      valid: true,
    })

    const android = fixtureCatalog.get('android')
    const web = fixtureCatalog.get('web')
    if (android.spec.platform !== 'android') throw new Error('Expected Android fixture.')
    if (web.spec.platform !== 'web') throw new Error('Expected Web fixture.')
    expect(android.spec.spec.adaptive).toMatchObject({
      layerCanvasDp: 108,
      maskedViewportDp: 72,
      guaranteedSafeZoneDp: 66,
    })
    expect(web.spec.spec.maskableSafeZone).toEqual({
      shape: 'circle',
      centerXRatio: 0.5,
      centerYRatio: 0.5,
      radiusOfMinimumDimensionRatio: 0.4,
    })
  })

  it('resolves typed Slice 1 profiles with closed artifact references', () => {
    const android = fixtureCatalog.resolveArtifacts('android', 'slice1', {
      targetEnabled: true,
      vectorEligibility: { foreground: 'eligible', background: 'eligible', monochrome: 'eligible' },
    })
    expect(android.map((artifact) => artifact.artifactId)).toEqual([
      'android-adaptive-foreground-vector',
      'android-adaptive-background-vector',
      'android-adaptive-monochrome-vector',
      'android-adaptive-icon-xml',
      'android-integration-readme',
    ])
    const rasterBackground = fixtureCatalog.resolveArtifacts('android', 'slice1', {
      targetEnabled: true,
      vectorEligibility: { foreground: 'eligible', background: 'ineligible', monochrome: 'eligible' },
    })
    expect(rasterBackground.map((artifact) => artifact.artifactId)).toEqual([
      'android-adaptive-background-raster',
      'android-adaptive-foreground-vector',
      'android-adaptive-monochrome-vector',
      'android-adaptive-icon-xml',
      'android-integration-readme',
    ])

    const ios = fixtureCatalog.resolveArtifacts('ios', 'slice1', { targetEnabled: true, enabledAppearances: [] })
    expect(ios.map((artifact) => artifact.artifactId)).toEqual([
      'ios-contents-json',
      'ios-appicon-any',
      'ios-integration-readme',
    ])

    const web = fixtureCatalog.resolveArtifacts('web', 'slice1', { targetEnabled: true })
    expect(web).toHaveLength(6)
    expect(Object.isFrozen(web)).toBe(true)

    const webMvp = fixtureCatalog.resolveArtifacts('web', 'mvp', { targetEnabled: true })
    expect(webMvp.map((artifact) => artifact.artifactId)).toEqual([
      'web-favicon',
      'web-apple-touch-icon',
      'web-icon-192',
      'web-icon-512',
      'web-icon-192-maskable',
      'web-icon-512-maskable',
      'web-manifest-icons-fragment',
      'web-integration-readme',
    ])
  })

  it('resolves exact Android MVP file counts for vector, mixed, and raster layers', () => {
    const fileCount = (artifacts: ReturnType<typeof fixtureCatalog.resolveArtifacts>) =>
      artifacts.reduce((count, artifact) => count + (artifact.variants?.length ?? 1), 0)
    const resolveAndroid = (
      vectorEligibility: Readonly<Record<'foreground' | 'background' | 'monochrome', 'eligible' | 'ineligible'>>,
    ) => fixtureCatalog.resolveArtifacts('android', 'mvp', { targetEnabled: true, vectorEligibility })

    const allVector = resolveAndroid({ foreground: 'eligible', background: 'eligible', monochrome: 'eligible' })
    const mixed = resolveAndroid({ foreground: 'ineligible', background: 'eligible', monochrome: 'eligible' })
    const allRaster = resolveAndroid({ foreground: 'ineligible', background: 'ineligible', monochrome: 'ineligible' })

    expect(fileCount(allVector)).toBe(17)
    expect(fileCount(mixed)).toBe(21)
    expect(fileCount(allRaster)).toBe(29)
    expect(allVector.map((artifact) => artifact.artifactId)).toEqual([
      'android-legacy-launcher',
      'android-round-launcher',
      'android-adaptive-foreground-vector',
      'android-adaptive-background-vector',
      'android-adaptive-monochrome-vector',
      'android-adaptive-icon-xml',
      'android-round-adaptive-icon-xml',
      'android-play-store-icon',
      'android-integration-readme',
    ])
  })

  it('verifies all committed fixture hashes', async () => {
    const results = await fixtureCatalog.verifyIntegrity()
    expect(results).toHaveLength(10)
    expect(results.filter((result) => !result.valid)).toEqual([])
  })

  it('rejects duplicate fixture identifiers and output paths at the schema boundary', async () => {
    const { artifactContractDocumentSchema, platformSpecDocumentSchema } = await import('./schema')
    const web = fixtureCatalog.get('web')
    const duplicateArtifact = structuredClone(web.artifacts)
    duplicateArtifact.artifacts[1].artifactId = duplicateArtifact.artifacts[0].artifactId
    duplicateArtifact.artifacts[1].pathTemplate = duplicateArtifact.artifacts[0].pathTemplate
    expect(artifactContractDocumentSchema.safeParse(duplicateArtifact).success).toBe(false)

    const unknownTarget = structuredClone(web.artifacts) as unknown as Record<string, unknown>
    unknownTarget.fixtureId = 'linux-mvp-artifacts'
    unknownTarget.platform = 'linux'
    expect(artifactContractDocumentSchema.safeParse(unknownTarget).success).toBe(false)

    const duplicateSource = structuredClone(web.spec)
    duplicateSource.sources[1].sourceId = duplicateSource.sources[0].sourceId
    expect(platformSpecDocumentSchema.safeParse(duplicateSource).success).toBe(false)

    const invalidDoctor = structuredClone(web.spec) as unknown as {
      rules: Array<Record<string, unknown>>
    }
    const doctorRule = invalidDoctor.rules.find((rule) => rule.enforcement === 'doctor')
    if (!doctorRule) throw new Error('Expected a Doctor rule fixture.')
    doctorRule.severity = 'error'
    expect(platformSpecDocumentSchema.safeParse(invalidDoctor).success).toBe(false)

    const missingPresentation = structuredClone(web.spec) as unknown as {
      rules: Array<Record<string, unknown>>
    }
    const integrationRule = missingPresentation.rules.find((rule) => rule.enforcement === 'integration-doc')
    if (!integrationRule) throw new Error('Expected an integration-doc rule fixture.')
    delete integrationRule.presentation
    expect(platformSpecDocumentSchema.safeParse(missingPresentation).success).toBe(false)
  })
})
