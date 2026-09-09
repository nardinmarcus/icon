import { z } from 'zod'
import {
  isSupportedTarget,
  supportedTargets,
  type SupportedTarget,
} from '../supported-targets'

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[0-9a-f]{64}$/)
export type Platform = SupportedTarget | 'macos' | 'windows-win32'

const fixturePlatforms = [...supportedTargets.map((target) => target.id), 'macos', 'windows-win32'] as const
const fixturePlatformPattern = fixturePlatforms.join('|')
const fixturePlatformSchema = z.custom<Platform>(
  (value) => isSupportedTarget(value) || value === 'macos' || value === 'windows-win32',
  'Unsupported platform fixture target.',
)

const sourceSchema = z
  .object({
    sourceId: z.string().min(1),
    title: z.string().min(1),
    sourceUrl: z.url().startsWith('https://'),
    locator: z.string().min(1),
    documentVersion: z.string().min(1),
    sourceKind: z.enum(['normative', 'official-guidance', 'compatibility']),
    checkedAt: dateSchema,
  })
  .strict()

const ruleIdentityFields = {
  ruleId: z.string().regex(new RegExp(`^(${fixturePlatformPattern})\\.[a-z0-9.-]+$`)),
  origin: z.enum(['official', 'derived', 'project-contract']),
  appliesTo: z.array(z.string().min(1)).min(1),
  sourceIds: z.array(z.string().min(1)).min(1),
  platformVersion: z.string().min(1),
  summary: z.string().min(1),
}

const rulePresentationSchema = z.object({
  title: z.string().min(1),
  nextAction: z.string().min(1),
}).strict()

const ruleSchema = z.discriminatedUnion('enforcement', [
  z.object({
    ...ruleIdentityFields,
    classification: z.literal('deterministic'),
    severity: z.literal('error'),
    enforcement: z.literal('validator'),
  }).strict(),
  z.object({
    ...ruleIdentityFields,
    classification: z.literal('heuristic'),
    severity: z.literal('warning'),
    enforcement: z.literal('doctor'),
    presentation: rulePresentationSchema,
  }).strict(),
  z.object({
    ...ruleIdentityFields,
    classification: z.literal('deterministic'),
    severity: z.literal('info'),
    enforcement: z.literal('integration-doc'),
    presentation: rulePresentationSchema,
  }).strict(),
])

const commonDocumentFields = {
  fixtureVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  checkedAt: dateSchema,
  supersedes: z.array(z.string().min(1)),
  fixtureHash: fixtureHashSchema,
}

const commonSpecFields = {
  ...commonDocumentFields,
  documentType: z.literal('platform-spec'),
  platformVersion: z.record(z.string(), z.string().min(1)),
  sources: z.array(sourceSchema).min(1),
  rules: z.array(ruleSchema).min(1),
}

const densitySchema = z
  .object({
    qualifier: z.enum(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']),
    scale: z.number().positive(),
  })
  .strict()

const androidSpecDocumentSchema = z
  .object({
    ...commonSpecFields,
    fixtureId: z.literal('android-launcher-spec'),
    platform: z.literal('android'),
    spec: z
      .object({
        legacy: z
          .object({
            appliesThroughApi: z.number().int().nonnegative(),
            baseSizeDp: z.number().positive(),
            defaultShape: z.literal('square'),
            roundResourceShape: z.literal('circle'),
            coverageSampleGrid: z.literal(4),
            shapeGeometry: z
              .object({
                square: z.object({ kind: z.literal('none') }).strict(),
                circle: z.object({ kind: z.literal('circle') }).strict(),
                squircle: z
                  .object({ kind: z.literal('superellipse'), exponent: z.literal(4) })
                  .strict(),
              })
              .strict(),
            densities: z.array(densitySchema).length(5),
          })
          .strict(),
        adaptive: z
          .object({
            minimumApi: z.number().int().nonnegative(),
            layerCanvasDp: z.number().positive(),
            maskedViewportDp: z.number().positive(),
            guaranteedSafeZoneDp: z.number().positive(),
            reservedInsetDp: z.number().nonnegative(),
            recommendedLogoDp: z
              .object({ min: z.number().positive(), max: z.number().positive() })
              .strict(),
            colorLayers: z.tuple([z.literal('foreground'), z.literal('background')]),
            themedMinimumApi: z.number().int().nonnegative(),
            requireExplicitMonochrome: z.boolean(),
          })
          .strict(),
        playStore: z
          .object({
            widthPx: z.number().int().positive(),
            heightPx: z.number().int().positive(),
            format: z.literal('png'),
            bitDepth: z.literal(32),
            colorSpace: z.literal('srgb'),
            maxBytes: z.number().int().positive(),
            systemAppliesMask: z.boolean(),
            systemAppliesOuterShadow: z.boolean(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict()

const iosAppearanceSchema = z
  .object({
    appearance: z.enum(['any', 'dark', 'tinted']),
    requiredByDefault: z.boolean(),
    outputWhen: z.string().min(1),
    alphaPolicy: z.enum(['xcode-validated', 'requires-transparency']),
    colorPolicy: z.enum(['srgb', 'grayscale-srgb']),
  })
  .strict()

const iosSpecDocumentSchema = z
  .object({
    ...commonSpecFields,
    fixtureId: z.literal('ios-appicon-spec'),
    platform: z.literal('ios'),
    spec: z
      .object({
        toolchainBaseline: z
          .object({
            xcodeVersion: z.string().min(1),
            xcodeBuild: z.string().min(1),
            sdkVersion: z.string().min(1),
            localValidationStatus: z.enum(['verified', 'candidate-needs-xcode']),
          })
          .strict(),
        assetCatalog: z
          .object({
            directoryName: z.literal('AppIcon.appiconset'),
            contentsFilename: z.literal('Contents.json'),
            contentsFormatVersion: z.literal(1),
            idiom: z.literal('universal'),
            platform: z.literal('ios'),
            masterWidthPx: z.literal(1024),
            masterHeightPx: z.literal(1024),
            systemAppliesMask: z.literal(true),
            appearances: z.array(iosAppearanceSchema).length(3),
            modernSelectorStatus: z.enum(['verified', 'candidate-needs-xcode']),
          })
          .strict(),
        appearanceRendering: z
          .object({
            dark: z
              .object({
                transform: z.literal('identity'),
                alphaPolicy: z.literal('validate-only-requires-transparency'),
              })
              .strict(),
            tinted: z
              .object({
                transform: z.literal('final-composite-integer-luma'),
                colorSpace: z.literal('srgb'),
                weights: z
                  .object({
                    red: z.literal(54),
                    green: z.literal(183),
                    blue: z.literal(19),
                  })
                  .strict(),
                divisor: z.literal(256),
                rounding: z.literal('nearest'),
                alpha: z.literal('preserve'),
              })
              .strict(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict()

const macosSlotSchema = z.object({
  slotId: z.string().regex(/^(16|32|128|256|512)-(1x|2x)$/),
  size: z.enum(['16x16', '32x32', '128x128', '256x256', '512x512']),
  scale: z.enum(['1x', '2x']),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
  filename: z.string().regex(/^AppIcon-(16|32|128|256|512)x\1@(1x|2x)\.png$/),
}).strict()

const macosAssetCatalogSchema = z.object({
    directoryName: z.literal('Assets.xcassets/AppIcon.appiconset'),
    contentsFilename: z.literal('Contents.json'),
    contentsFormatVersion: z.literal(1),
    contentsAuthor: z.literal('icon'),
    idiom: z.literal('mac'),
    slots: z.array(macosSlotSchema).length(10),
  }).strict()

const macosSpecDocumentSchema = z.object({
  ...commonSpecFields,
  fixtureId: z.literal('macos-appicon-spec'),
  platform: z.literal('macos'),
  spec: z.object({
    candidateStatus: z.literal('governed-dormant'),
    defaultEnabled: z.literal(false),
    officialXcodeAcceptance: z.literal('pending'),
    assetCatalog: macosAssetCatalogSchema,
    layeredIconComposer: z.object({
      output: z.literal('excluded'),
      futureTargetSlice: z.literal(true),
    }).strict(),
  }).strict(),
}).strict()

const macosDeliverySpecDocumentSchema = z.object({
  ...commonSpecFields,
  fixtureId: z.literal('macos-appicon-delivery'),
  platform: z.literal('macos'),
  spec: z.object({
    assetCatalog: macosAssetCatalogSchema,
    layeredIconComposer: z.object({
      output: z.literal('excluded'),
      futureTargetSlice: z.literal(false),
    }).strict(),
  }).strict(),
}).strict()

function windowsWin32IcoEntrySchema<const Size extends 16 | 24 | 32 | 48 | 256>(size: Size) {
  return z.object({
    widthPx: z.literal(size),
    heightPx: z.literal(size),
    planes: z.literal(1),
    bitDepth: z.literal(32),
    encoding: z.literal('png'),
  }).strict()
}

const windowsWin32IcoContractSchema = z.object({
  filename: z.literal('app.ico'),
  directoryOrder: z.literal('ascending-size'),
  entries: z.tuple([
    windowsWin32IcoEntrySchema(16),
    windowsWin32IcoEntrySchema(24),
    windowsWin32IcoEntrySchema(32),
    windowsWin32IcoEntrySchema(48),
    windowsWin32IcoEntrySchema(256),
  ]),
}).strict()

const windowsWin32ResourceIntegrationSchema = z.object({
  headerFilename: z.literal('resource.h'),
  scriptFilename: z.literal('app.rc'),
  readmeFilename: z.literal('README.md'),
  symbol: z.literal('IDI_APP_ICON'),
  numericId: z.literal(101),
  resourceType: z.literal('ICON'),
}).strict()

const windowsWin32SpecDocumentSchema = z.object({
  ...commonSpecFields,
  fixtureId: z.literal('windows-win32-ico-spec'),
  platform: z.literal('windows-win32'),
  spec: z.object({
    candidateStatus: z.literal('governed-dormant'),
    defaultEnabled: z.literal(false),
    officialWindowsToolchainAcceptance: z.literal('pending'),
    ico: windowsWin32IcoContractSchema,
    resourceIntegration: windowsWin32ResourceIntegrationSchema,
    exclusions: z.object({
      msix: z.literal(true),
      winui: z.literal(true),
    }).strict(),
  }).strict(),
}).strict()

const windowsWin32DeliverySpecDocumentSchema = z.object({
  ...commonSpecFields,
  fixtureId: z.literal('windows-win32-delivery'),
  platform: z.literal('windows-win32'),
  spec: z.object({
    ico: windowsWin32IcoContractSchema,
    resourceIntegration: windowsWin32ResourceIntegrationSchema,
    exclusions: z.object({
      msix: z.literal(true),
      winui: z.literal(true),
    }).strict(),
  }).strict(),
}).strict()

const webManifestIconSchema = z
  .object({
    src: z.string().min(1),
    sizes: z.string().regex(/^\d+x\d+$/),
    type: z.literal('image/png'),
    purpose: z.enum(['any', 'maskable']),
  })
  .strict()

const webSpecDocumentSchema = z
  .object({
    ...commonSpecFields,
    fixtureId: z.literal('web-pwa-icons-spec'),
    platform: z.literal('web'),
    spec: z
      .object({
        maskableSafeZone: z
          .object({
            shape: z.literal('circle'),
            centerXRatio: z.literal(0.5),
            centerYRatio: z.literal(0.5),
            radiusOfMinimumDimensionRatio: z.literal(0.4),
          })
          .strict(),
        manifestFragment: z
          .object({
            topLevelMember: z.literal('icons'),
            icons: z.array(webManifestIconSchema).length(4),
            replacesWholeManifest: z.literal(false),
          })
          .strict(),
      })
      .strict(),
  })
  .strict()

const rasterVariantSchema = z
  .object({
    variantId: z.string().min(1),
    path: z.string().min(1),
    widthPx: z.number().int().positive(),
    heightPx: z.number().int().positive(),
  })
  .strict()

const artifactConditionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('target-enabled') }).strict(),
  z
    .object({
      kind: z.literal('vector-eligibility'),
      layer: z.enum(['foreground', 'background', 'monochrome']),
      equals: z.enum(['eligible', 'ineligible']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('appearance-enabled'),
      appearance: z.enum(['dark', 'tinted']),
    })
    .strict(),
])

const artifactSchema = z
  .object({
    artifactId: z.string().min(1),
    kind: z.enum(['raster', 'vector-xml', 'resource-xml', 'json', 'ico', 'markdown', 'text']),
    pathTemplate: z.string().min(1),
    requiredWhen: artifactConditionSchema,
    mediaType: z.string().min(1),
    format: z.enum(['png', 'ico', 'xml', 'json', 'markdown', 'text']),
    colorSpace: z.literal('srgb').optional(),
    colorPolicy: z.enum(['srgb', 'grayscale-srgb']).optional(),
    appearance: z.enum(['any', 'dark', 'tinted']).optional(),
    alphaPolicy: z
      .enum(['allowed', 'forbidden', 'requires-transparency', 'requires-opaque-background', 'xcode-validated'])
      .optional(),
    widthPx: z.number().int().positive().optional(),
    heightPx: z.number().int().positive().optional(),
    frames: z
      .array(
        z
          .object({
            widthPx: z.number().int().positive(),
            heightPx: z.number().int().positive(),
            bitDepth: z.number().int().positive().optional(),
            encoding: z.enum(['png', 'dib']).optional(),
          })
          .strict(),
      )
      .optional(),
    variants: z.array(rasterVariantSchema).optional(),
    vectorViewport: z
      .object({
        widthDp: z.number().positive(),
        heightDp: z.number().positive(),
        viewportWidth: z.number().positive(),
        viewportHeight: z.number().positive(),
      })
      .strict()
      .optional(),
    references: z.array(z.string().min(1)).optional(),
    provides: z.array(z.string().min(1)).optional(),
    sourceRuleIds: z.array(z.string().min(1)).min(1),
  })
  .strict()

export const artifactContractDocumentSchema = z
  .object({
    ...commonDocumentFields,
    documentType: z.literal('artifact-contract'),
    fixtureId: z.string().regex(new RegExp(`^(${fixturePlatformPattern})-mvp-artifacts$|^macos-delivery-mvp-artifacts$|^windows-win32-delivery-mvp-artifacts$`)),
    platform: fixturePlatformSchema,
    artifacts: z.array(artifactSchema).min(1),
    deliveryProfiles: z.record(
      z.string().regex(/^[a-z][a-z0-9-]*$/),
      z.object({ artifactIds: z.array(z.string().min(1)).min(1) }).strict(),
    ),
  })
  .strict()
  .superRefine((document, context) => {
    if (document.fixtureId === 'macos-delivery-mvp-artifacts' && document.platform !== 'macos') {
      context.addIssue({
        code: 'custom',
        message: 'macOS delivery artifact fixture must use the macOS platform.',
        path: ['platform'],
      })
    }
    if (document.fixtureId === 'windows-win32-delivery-mvp-artifacts' && document.platform !== 'windows-win32') {
      context.addIssue({
        code: 'custom',
        message: 'Windows Win32 delivery artifact fixture must use the Windows Win32 platform.',
        path: ['platform'],
      })
    }
    const artifactIds = new Set<string>()
    const pathTemplates = new Set<string>()

    for (const [artifactIndex, artifact] of document.artifacts.entries()) {
      if (artifactIds.has(artifact.artifactId)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate artifactId: ${artifact.artifactId}`,
          path: ['artifacts', artifactIndex, 'artifactId'],
        })
      }
      artifactIds.add(artifact.artifactId)

      if (pathTemplates.has(artifact.pathTemplate)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate pathTemplate: ${artifact.pathTemplate}`,
          path: ['artifacts', artifactIndex, 'pathTemplate'],
        })
      }
      pathTemplates.add(artifact.pathTemplate)

      const variantIds = new Set<string>()
      const variantPaths = new Set<string>()
      for (const [variantIndex, variant] of (artifact.variants ?? []).entries()) {
        if (variantIds.has(variant.variantId)) {
          context.addIssue({
            code: 'custom',
            message: `Duplicate variantId: ${variant.variantId}`,
            path: ['artifacts', artifactIndex, 'variants', variantIndex, 'variantId'],
          })
        }
        variantIds.add(variant.variantId)

        if (variantPaths.has(variant.path)) {
          context.addIssue({
            code: 'custom',
            message: `Duplicate variant path: ${variant.path}`,
            path: ['artifacts', artifactIndex, 'variants', variantIndex, 'path'],
          })
        }
        variantPaths.add(variant.path)
      }
    }

    const referenceIds = new Set([
      ...document.artifacts.map((artifact) => artifact.artifactId),
      ...document.artifacts.flatMap((artifact) => artifact.provides ?? []),
    ])
    for (const [artifactIndex, artifact] of document.artifacts.entries()) {
      for (const [referenceIndex, reference] of (artifact.references ?? []).entries()) {
        if (!referenceIds.has(reference)) {
          context.addIssue({
            code: 'custom',
            message: `Unknown artifact reference: ${reference}`,
            path: ['artifacts', artifactIndex, 'references', referenceIndex],
          })
        }
      }
    }

    for (const [profileId, profile] of Object.entries(document.deliveryProfiles)) {
      const profileIds = new Set<string>()
      for (const [index, artifactId] of profile.artifactIds.entries()) {
        if (!artifactIds.has(artifactId) || profileIds.has(artifactId)) {
          context.addIssue({
            code: 'custom',
            message: `${artifactIds.has(artifactId) ? 'Duplicate' : 'Unknown'} profile artifactId: ${artifactId}`,
            path: ['deliveryProfiles', profileId, 'artifactIds', index],
          })
        }
        profileIds.add(artifactId)
      }
    }
  })

const nonMacosPlatformSpecDocumentSchema = z.discriminatedUnion('platform', [
    androidSpecDocumentSchema,
    iosSpecDocumentSchema,
    windowsWin32SpecDocumentSchema,
    webSpecDocumentSchema,
  ])

const macosPlatformSpecDocumentSchema = z.union([
  macosSpecDocumentSchema,
  macosDeliverySpecDocumentSchema,
])

const windowsPlatformSpecDocumentSchema = z.union([
  windowsWin32SpecDocumentSchema,
  windowsWin32DeliverySpecDocumentSchema,
])

export const platformSpecDocumentSchema = z
  .union([nonMacosPlatformSpecDocumentSchema, macosPlatformSpecDocumentSchema, windowsPlatformSpecDocumentSchema])
  .superRefine((document, context) => {
    const sourceIds = new Set<string>()
    const ruleIds = new Set<string>()

    for (const [sourceIndex, source] of document.sources.entries()) {
      if (sourceIds.has(source.sourceId)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate sourceId: ${source.sourceId}`,
          path: ['sources', sourceIndex, 'sourceId'],
        })
      }
      sourceIds.add(source.sourceId)
    }

    for (const [ruleIndex, rule] of document.rules.entries()) {
      if (ruleIds.has(rule.ruleId)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate ruleId: ${rule.ruleId}`,
          path: ['rules', ruleIndex, 'ruleId'],
        })
      }

      ruleIds.add(rule.ruleId)

      for (const sourceId of rule.sourceIds) {
        if (!sourceIds.has(sourceId)) {
          context.addIssue({
            code: 'custom',
            message: `Unknown sourceId: ${sourceId}`,
            path: ['rules', ruleIndex, 'sourceIds'],
          })
        }
      }
    }
  })

export type PlatformSpecDocument = z.infer<typeof platformSpecDocumentSchema>
export type ArtifactContractDocument = z.infer<typeof artifactContractDocumentSchema>
export type ArtifactDefinition = ArtifactContractDocument['artifacts'][number]

export type ArtifactResolutionContext = Readonly<{
  targetEnabled: boolean
  vectorEligibility?: Readonly<Record<'foreground' | 'background' | 'monochrome', 'eligible' | 'ineligible'>>
  enabledAppearances?: readonly ('dark' | 'tinted')[]
}>

export type PlatformFixtureBundle = Readonly<{
  platform: Platform
  spec: PlatformSpecDocument
  artifacts: ArtifactContractDocument
}>

export type FixtureIntegrityResult = Readonly<{
  fixtureId: string
  expectedHash: string
  actualHash: string
  valid: boolean
}>
