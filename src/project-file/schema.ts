import { z } from 'zod'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fixtureHashSchema = z.string().regex(/^sha256-[a-f0-9]{64}$/)
const MAX_RASTER_PIXELS = 50_000_000
const safeEntrySchema = z.string().min(1).refine(
  (value) =>
    !value.startsWith('/') &&
    !value.endsWith('/') &&
    !value.includes('\\') &&
    value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..'),
  'Unsafe project entry path.',
)

const colorSchema = z.object({
  red: z.number().int().min(0).max(255),
  green: z.number().int().min(0).max(255),
  blue: z.number().int().min(0).max(255),
  alpha: z.number().int().min(0).max(255),
}).strict()

const sourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('path-only-svg'),
    name: z.string().min(1).max(80),
    originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
    asset: z.object({
      path: safeEntrySchema,
      mediaType: z.literal('image/svg+xml'),
      byteLength: z.number().int().positive(),
      sha256: sha256Schema,
    }).strict(),
  }).strict(),
  z.object({
    kind: z.literal('safe-svg'),
    name: z.string().min(1).max(80),
    originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    asset: z.object({
      path: safeEntrySchema,
      mediaType: z.literal('image/svg+xml'),
      byteLength: z.number().int().positive(),
      sha256: sha256Schema,
    }).strict(),
    renderAsset: z.object({
      path: safeEntrySchema,
      mediaType: z.literal('image/png'),
      byteLength: z.number().int().positive(),
      sha256: sha256Schema,
    }).strict(),
  }).strict(),
  z.object({
    kind: z.literal('raster'),
    name: z.string().min(1).max(80),
    originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
    originalMediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    asset: z.object({
      path: safeEntrySchema,
      mediaType: z.literal('image/png'),
      byteLength: z.number().int().positive(),
      sha256: sha256Schema,
    }).strict(),
  }).strict(),
]).superRefine((source, context) => {
  if (source.kind !== 'path-only-svg' && source.width * source.height > MAX_RASTER_PIXELS) {
    context.addIssue({ code: 'custom', message: 'Raster source exceeds the supported pixel boundary.' })
  }
})

export const projectFileV1Schema = z.object({
  schemaVersion: z.literal(1),
  name: z.string().max(80),
  enabledTargets: z.array(z.enum(['android', 'ios', 'web'])).min(1).refine((targets) => new Set(targets).size === targets.length),
  recipe: z.object({
    background: colorSchema,
    foregroundScale: z.number().positive().max(4),
  }).strict(),
  source: sourceSchema,
  fixtureBaselines: z.array(z.object({
    fixtureId: z.string().min(1),
    fixtureVersion: z.string().min(1),
    fixtureHash: fixtureHashSchema,
    platform: z.enum(['android', 'ios', 'web']),
    kind: z.enum(['spec', 'artifact-contract']),
  }).strict()).min(6).refine((fixtures) => new Set(fixtures.map((fixture) => fixture.fixtureId)).size === fixtures.length),
  notices: z.array(z.object({
    path: safeEntrySchema,
    mediaType: z.literal('text/plain'),
    byteLength: z.number().int().nonnegative(),
    sha256: sha256Schema,
  }).strict()),
}).strict()

export type ProjectFileV1 = z.infer<typeof projectFileV1Schema>

export const projectFileV2Schema = z.object({
  schemaVersion: z.literal(2),
  name: z.string().max(80),
  enabledTargets: z.array(z.enum(['android', 'ios', 'web'])).min(1).refine((targets) => new Set(targets).size === targets.length),
  recipe: z.object({
    background: colorSchema,
    foreground: z.object({
      scale: z.number().positive().max(4),
      positionX: z.number().min(-1).max(1),
      positionY: z.number().min(-1).max(1),
      padding: z.number().min(0).max(0.45),
      trim: z.boolean(),
    }).strict(),
  }).strict(),
  source: sourceSchema,
  fixtureBaselines: z.array(z.object({
    fixtureId: z.string().min(1),
    fixtureVersion: z.string().min(1),
    fixtureHash: fixtureHashSchema,
    platform: z.enum(['android', 'ios', 'web']),
    kind: z.enum(['spec', 'artifact-contract']),
  }).strict()).min(6).refine((fixtures) => new Set(fixtures.map((fixture) => fixture.fixtureId)).size === fixtures.length),
  notices: z.array(z.object({
    path: safeEntrySchema,
    mediaType: z.literal('text/plain'),
    byteLength: z.number().int().nonnegative(),
    sha256: sha256Schema,
  }).strict()),
}).strict()

export type ProjectFileV2 = z.infer<typeof projectFileV2Schema>

export const projectFileV3Schema = z.object({
  schemaVersion: z.literal(3),
  name: z.string().max(80),
  enabledTargets: z.array(z.enum(['android', 'ios', 'web'])).min(1).refine((targets) => new Set(targets).size === targets.length),
  recipe: z.object({
    background: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('solid'),
        color: colorSchema,
      }).strict(),
      z.object({
        kind: z.literal('linear-gradient'),
        startColor: colorSchema,
        endColor: colorSchema,
        angleDegrees: z.number().min(0).lt(360),
      }).strict(),
    ]),
    foreground: z.object({
      scale: z.number().positive().max(4),
      positionX: z.number().min(-1).max(1),
      positionY: z.number().min(-1).max(1),
      padding: z.number().min(0).max(0.45),
      trim: z.boolean(),
    }).strict(),
  }).strict(),
  source: sourceSchema,
  fixtureBaselines: z.array(z.object({
    fixtureId: z.string().min(1),
    fixtureVersion: z.string().min(1),
    fixtureHash: fixtureHashSchema,
    platform: z.enum(['android', 'ios', 'web']),
    kind: z.enum(['spec', 'artifact-contract']),
  }).strict()).min(6).refine((fixtures) => new Set(fixtures.map((fixture) => fixture.fixtureId)).size === fixtures.length),
  notices: z.array(z.object({
    path: safeEntrySchema,
    mediaType: z.literal('text/plain'),
    byteLength: z.number().int().nonnegative(),
    sha256: sha256Schema,
  }).strict()),
}).strict()

export type ProjectFileV3 = z.infer<typeof projectFileV3Schema>

const backgroundImageSchema = z.object({
  kind: z.literal('image'),
  image: z.object({
    name: z.string().min(1).max(80),
    originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
    originalMediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    asset: z.object({
      path: safeEntrySchema,
      mediaType: z.literal('image/png'),
      byteLength: z.number().int().positive(),
      sha256: sha256Schema,
    }).strict(),
  }).strict(),
  fit: z.enum(['cover', 'contain']),
  positionX: z.number().min(-1).max(1),
  positionY: z.number().min(-1).max(1),
}).strict().superRefine((background, context) => {
  if (background.image.width * background.image.height > MAX_RASTER_PIXELS) {
    context.addIssue({ code: 'custom', message: 'Background image exceeds the supported pixel boundary.' })
  }
})

export const projectFileV4Schema = z.object({
  schemaVersion: z.literal(4),
  name: z.string().max(80),
  enabledTargets: z.array(z.enum(['android', 'ios', 'web'])).min(1).refine((targets) => new Set(targets).size === targets.length),
  recipe: z.object({
    background: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('solid'),
        color: colorSchema,
      }).strict(),
      z.object({
        kind: z.literal('linear-gradient'),
        startColor: colorSchema,
        endColor: colorSchema,
        angleDegrees: z.number().min(0).lt(360),
      }).strict(),
      backgroundImageSchema,
    ]),
    foreground: z.object({
      scale: z.number().positive().max(4),
      positionX: z.number().min(-1).max(1),
      positionY: z.number().min(-1).max(1),
      padding: z.number().min(0).max(0.45),
      trim: z.boolean(),
    }).strict(),
  }).strict(),
  source: sourceSchema,
  fixtureBaselines: z.array(z.object({
    fixtureId: z.string().min(1),
    fixtureVersion: z.string().min(1),
    fixtureHash: fixtureHashSchema,
    platform: z.enum(['android', 'ios', 'web']),
    kind: z.enum(['spec', 'artifact-contract']),
  }).strict()).min(6).refine((fixtures) => new Set(fixtures.map((fixture) => fixture.fixtureId)).size === fixtures.length),
  notices: z.array(z.object({
    path: safeEntrySchema,
    mediaType: z.literal('text/plain'),
    byteLength: z.number().int().nonnegative(),
    sha256: sha256Schema,
  }).strict()),
}).strict()

export type ProjectFileV4 = z.infer<typeof projectFileV4Schema>

export const projectFileV5Schema = projectFileV4Schema.extend({
  schemaVersion: z.literal(5),
  recipe: projectFileV4Schema.shape.recipe.extend({
    foreground: projectFileV4Schema.shape.recipe.shape.foreground.extend({
      effect: z.enum(['none', 'drop-shadow', 'cast-shadow', 'score']),
    }).strict(),
  }).strict(),
  renderingBaselines: z.array(z.object({
    fixtureId: z.literal('foreground-effects'),
    fixtureVersion: z.string().min(1),
    fixtureHash: fixtureHashSchema,
    kind: z.literal('rendering'),
  }).strict()).length(1),
}).strict()

export type ProjectFileV5 = z.infer<typeof projectFileV5Schema>

const uploadSourceOriginSchema = z.object({
  kind: z.literal('upload'),
}).strict()

const sampleSourceOriginSchema = z.object({
    kind: z.literal('sample'),
    sampleId: z.string().min(1).max(80),
    sampleName: z.string().min(1).max(80),
    registryId: z.string().min(1).max(80),
    registryVersion: z.string().min(1).max(40),
    registryHash: fixtureHashSchema,
    assetSha256: sha256Schema,
    license: z.string().min(1).max(160),
  }).strict()

const sourceOriginSchema = z.discriminatedUnion('kind', [
  uploadSourceOriginSchema,
  sampleSourceOriginSchema,
])

export const projectFileV6Schema = projectFileV5Schema.extend({
  schemaVersion: z.literal(6),
  sourceOrigin: sourceOriginSchema,
}).strict().superRefine((document, context) => {
  if (document.sourceOrigin.kind === 'sample' && document.source.kind !== 'path-only-svg') {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'kind'],
      message: 'Sample identity requires a path-only SVG source.',
    })
  }
  if (document.sourceOrigin.kind === 'sample' && document.sourceOrigin.assetSha256 !== document.source.asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'assetSha256'],
      message: 'Sample identity must match the embedded source asset.',
    })
  }
})

export type ProjectFileV6 = z.infer<typeof projectFileV6Schema>

const textSourceSchema = z.object({
  kind: z.literal('text'),
  name: z.string().min(1).max(80),
  originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
  intent: z.object({
    text: z.string().min(1).max(80),
    font: z.object({
      id: z.string().min(1).max(80),
      version: z.string().min(1).max(40),
      fingerprint: sha256Schema,
    }).strict(),
  }).strict(),
  compilation: z.object({
    registryId: z.string().min(1).max(80),
    registryVersion: z.string().min(1).max(40),
    registryHash: fixtureHashSchema,
    rendererId: z.string().min(1).max(80),
    rendererVersion: z.string().min(1).max(40),
    rendererHash: fixtureHashSchema,
  }).strict(),
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
  sha256: sha256Schema,
  asset: z.object({
    path: safeEntrySchema,
    mediaType: z.literal('image/png'),
    byteLength: z.number().int().positive(),
    sha256: sha256Schema,
  }).strict(),
}).strict().superRefine((source, context) => {
  if (source.width * source.height > MAX_RASTER_PIXELS) {
    context.addIssue({ code: 'custom', message: 'Text canonical asset exceeds the supported pixel boundary.' })
  }
  if (source.sha256 !== source.asset.sha256) {
    context.addIssue({ code: 'custom', path: ['sha256'], message: 'Text source hash must match its canonical rendered asset.' })
  }
})

const sourceOriginV7Schema = z.discriminatedUnion('kind', [
  uploadSourceOriginSchema,
  sampleSourceOriginSchema,
  z.object({ kind: z.literal('text') }).strict(),
])

export const projectFileV7Schema = z.object({
  ...projectFileV6Schema.shape,
  schemaVersion: z.literal(7),
  source: z.union([sourceSchema, textSourceSchema]),
  sourceOrigin: sourceOriginV7Schema,
}).strict().superRefine((document, context) => {
  if (document.sourceOrigin.kind === 'sample' && document.source.kind !== 'path-only-svg') {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'kind'],
      message: 'Sample identity requires a path-only SVG source.',
    })
  }
  if (document.sourceOrigin.kind === 'sample' && document.sourceOrigin.assetSha256 !== document.source.asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'assetSha256'],
      message: 'Sample identity must match the embedded source asset.',
    })
  }
  if ((document.source.kind === 'text') !== (document.sourceOrigin.kind === 'text')) {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'kind'],
      message: 'Text source identity must match the embedded Text source.',
    })
  }
})

export type ProjectFileV7 = z.infer<typeof projectFileV7Schema>

export const projectFileV8OverrideBackgroundPaths = {
  android: 'assets/overrides/android/background.png',
  androidLegacy: 'assets/overrides/android/legacy/background.png',
  androidPlayStore: 'assets/overrides/android/play-store/background.png',
  ios: 'assets/overrides/ios/background.png',
  iosDark: 'assets/overrides/ios/dark/background.png',
  iosTinted: 'assets/overrides/ios/tinted/background.png',
  web: 'assets/overrides/web/background.png',
  webMaskable: 'assets/overrides/web/maskable/background.png',
} as const

function overrideBackgroundImageSchema<const Path extends string>(path: Path) {
  return z.object({
    kind: z.literal('image'),
    image: z.object({
      name: z.string().min(1).max(80),
      originalByteLength: z.number().int().positive().max(20 * 1024 * 1024),
      originalMediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
      width: z.number().int().positive().max(8192),
      height: z.number().int().positive().max(8192),
      asset: z.object({
        path: z.literal(path),
        mediaType: z.literal('image/png'),
        byteLength: z.number().int().positive(),
        sha256: sha256Schema,
      }).strict(),
    }).strict(),
    fit: z.enum(['cover', 'contain']),
    positionX: z.number().min(-1).max(1),
    positionY: z.number().min(-1).max(1),
  }).strict().superRefine((background, context) => {
    if (background.image.width * background.image.height > MAX_RASTER_PIXELS) {
      context.addIssue({ code: 'custom', message: 'Override background image exceeds the supported pixel boundary.' })
    }
  })
}

function overrideBackgroundSchema<const Path extends string>(path: Path) {
  return z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('solid'),
      color: colorSchema,
    }).strict(),
    z.object({
      kind: z.literal('linear-gradient'),
      startColor: colorSchema,
      endColor: colorSchema,
      angleDegrees: z.number().min(0).lt(360),
    }).strict(),
    overrideBackgroundImageSchema(path),
  ])
}

const foregroundRecipeOverrideSchema = z.object({
  scale: z.number().positive().max(4).optional(),
  positionX: z.number().min(-1).max(1).optional(),
  positionY: z.number().min(-1).max(1).optional(),
  padding: z.number().min(0).max(0.45).optional(),
  trim: z.boolean().optional(),
  effect: z.enum(['none', 'drop-shadow', 'cast-shadow', 'score']).optional(),
}).strict()

const foregroundFramingOverrideSchema = z.object({
  scale: z.number().positive().max(4).optional(),
  positionX: z.number().min(-1).max(1).optional(),
  positionY: z.number().min(-1).max(1).optional(),
  padding: z.number().min(0).max(0.45).optional(),
  trim: z.boolean().optional(),
}).strict()

const scalePositionForegroundOverrideSchema = z.object({
  scale: z.number().positive().max(4).optional(),
  positionX: z.number().min(-1).max(1).optional(),
  positionY: z.number().min(-1).max(1).optional(),
}).strict()

function recipeOverrideSchema<const Path extends string>(path: Path) {
  return z.object({
    background: overrideBackgroundSchema(path).optional(),
    foreground: foregroundRecipeOverrideSchema.optional(),
  }).strict()
}

function scalePositionBackgroundRecipeOverrideSchema<const Path extends string>(path: Path) {
  return z.object({
    background: overrideBackgroundSchema(path).optional(),
    foreground: scalePositionForegroundOverrideSchema.optional(),
  }).strict()
}

const overridesSchema = z.object({
  android: z.object({
    recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.android).optional(),
    subconfigs: z.object({
      monochrome: z.object({
        recipe: z.object({
          foreground: foregroundFramingOverrideSchema.optional(),
        }).strict(),
      }).strict().optional(),
      legacy: z.object({
        shape: z.enum(['square', 'squircle', 'circle']).optional(),
        recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.androidLegacy),
      }).strict().optional(),
      playStore: z.object({
        recipe: scalePositionBackgroundRecipeOverrideSchema(projectFileV8OverrideBackgroundPaths.androidPlayStore),
      }).strict().optional(),
    }).strict().optional(),
  }).strict().optional(),
  ios: z.object({
    recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.ios).optional(),
    appearances: z.object({
      dark: z.object({
        enabled: z.boolean(),
        recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.iosDark),
      }).strict().optional(),
      tinted: z.object({
        enabled: z.boolean(),
        recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.iosTinted),
      }).strict().optional(),
    }).strict().optional(),
  }).strict().optional(),
  web: z.object({
    recipe: recipeOverrideSchema(projectFileV8OverrideBackgroundPaths.web).optional(),
    subconfigs: z.object({
      maskable: z.object({
        recipe: scalePositionBackgroundRecipeOverrideSchema(projectFileV8OverrideBackgroundPaths.webMaskable),
      }).strict().optional(),
    }).strict().optional(),
  }).strict().optional(),
}).strict()

export const projectFileV8Schema = z.object({
  ...projectFileV7Schema.shape,
  schemaVersion: z.literal(8),
  overrides: overridesSchema,
}).strict().superRefine((document, context) => {
  if (document.sourceOrigin.kind === 'sample' && document.source.kind !== 'path-only-svg') {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'kind'],
      message: 'Sample identity requires a path-only SVG source.',
    })
  }
  if (document.sourceOrigin.kind === 'sample' && document.sourceOrigin.assetSha256 !== document.source.asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'assetSha256'],
      message: 'Sample identity must match the embedded source asset.',
    })
  }
  if ((document.source.kind === 'text') !== (document.sourceOrigin.kind === 'text')) {
    context.addIssue({
      code: 'custom',
      path: ['sourceOrigin', 'kind'],
      message: 'Text source identity must match the embedded Text source.',
    })
  }
})

export type ProjectFileV8 = z.infer<typeof projectFileV8Schema>
