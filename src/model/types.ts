import type { GovernedTargetId, SupportedTarget } from '../platforms/supported-targets'

export type Color = Readonly<{
  red: number
  green: number
  blue: number
  alpha: number
}>

export type ViewBox = Readonly<{
  minX: number
  minY: number
  width: number
  height: number
}>

export type PixelBounds = Readonly<{
  minX: number
  minY: number
  width: number
  height: number
}>

export type GeometryBounds = Readonly<{
  minX: number
  minY: number
  width: number
  height: number
}>

export type ImportedPath = Readonly<{
  d: string
  fill: Color
  fillRule: 'nonzero' | 'evenodd'
  opacity: number
}>

export type ImportedSvg = Readonly<{
  kind: 'path-only-svg'
  name: string
  byteLength: number
  viewBox: ViewBox
  paths: readonly ImportedPath[]
  filledBounds: GeometryBounds | undefined
  normalizedSource: string
  sha256: string
}>

export type ImportedRaster = Readonly<{
  kind: 'raster'
  name: string
  byteLength: number
  originalMediaType: 'image/png' | 'image/jpeg' | 'image/webp'
  width: number
  height: number
  rgba: Uint8ClampedArray
  alphaBounds: PixelBounds | undefined
  normalizedPng: Uint8Array
  sha256: string
}>

export type ImportedSafeSvg = Readonly<{
  kind: 'safe-svg'
  name: string
  byteLength: number
  viewBox: ViewBox
  elementCount: number
  width: number
  height: number
  normalizedSource: string
  rgba: Uint8ClampedArray
  alphaBounds: PixelBounds | undefined
  normalizedPng: Uint8Array
  sha256: string
}>

export type BuiltInFontRef = Readonly<{
  id: string
  version: string
  fingerprint: string
}>

export type TextIntent = Readonly<{
  text: string
  letterSpacing: number
  font: BuiltInFontRef
}>

export type TextCompilationProvenance = Readonly<{
  registryId: string
  registryVersion: string
  registryHash: string
  rendererId: string
  rendererVersion: string
  rendererHash: string
}>

export type ImportedText = Readonly<{
  kind: 'text'
  name: string
  intent: TextIntent
  compilation: TextCompilationProvenance
  canonicalAsset: ImportedRaster
  sha256: string
}>

export type CatalogLicenseText = Readonly<
  | { status: 'unavailable' }
  | {
      status: 'included'
      corpusId: string
      corpusVersion: string
      corpusHash: string
      textId: string
      archivePath: string
      textSha256: string
    }
>

export type CatalogLicense = Readonly<
  | { status: 'unavailable'; text: Extract<CatalogLicenseText, { status: 'unavailable' }> }
  | {
      status: 'known'
      spdxId?: string
      name: string
      url: string
      text: CatalogLicenseText
    }
>

type CatalogIdentity = Readonly<{
  provider: string
  collectionId: string
  iconId: string
  variant: string
}>

export type CatalogIntent = Readonly<CatalogIdentity & (
  | { colorMode: 'monochrome'; color: Color }
  | { colorMode: 'preserve-palette' }
)>

export type CatalogProvenance = Readonly<{
  collectionName: string
  nativeVariants: readonly string[]
  registryId: string
  registryVersion: string
  registryHash: string
  resolverId: string
  resolverVersion: string
  resolverHash: string
  rawAssetSha256: string
  normalizedAssetSha256: string
  author: string
  license: CatalogLicense
  sourceUrl: string
  attribution?: string
  brand: boolean
}>

export type ImportedCatalog = Readonly<{
  kind: 'catalog'
  name: string
  intent: CatalogIntent
  provenance: CatalogProvenance
  canonicalAsset: ImportedSvg | ImportedSafeSvg
  sha256: string
}>

export type ImportedSource = ImportedSvg | ImportedSafeSvg | ImportedRaster | ImportedText | ImportedCatalog

export type SourceOrigin = Readonly<
  | {
      kind: 'upload'
    }
  | {
      kind: 'sample'
      sampleId: string
      sampleName: string
      registryId: string
      registryVersion: string
      registryHash: string
      assetSha256: string
      license: string
    }
  | {
      kind: 'text'
    }
  | {
      kind: 'catalog'
    }
>

export type Target = SupportedTarget
export type TargetId = GovernedTargetId

export type ForegroundEffect = 'none' | 'drop-shadow' | 'cast-shadow' | 'score'

export type ForegroundRecipe = Readonly<{
  scale: number
  positionX: number
  positionY: number
  padding: number
  trim: boolean
  effect: ForegroundEffect
}>

export type BackgroundRecipe = Readonly<
  | {
      kind: 'solid'
      color: Color
    }
  | {
      kind: 'linear-gradient'
      startColor: Color
      endColor: Color
      angleDegrees: number
    }
  | {
      kind: 'image'
      image: ImportedRaster
      fit: 'cover' | 'contain'
      positionX: number
      positionY: number
    }
>

export type SharedRecipe = Readonly<{
  background: BackgroundRecipe
  foreground: ForegroundRecipe
}>

export type ForegroundRecipeOverride = Readonly<Partial<ForegroundRecipe>>

export type ForegroundFramingOverride = Readonly<Partial<Pick<
  ForegroundRecipe,
  'scale' | 'positionX' | 'positionY' | 'padding' | 'trim'
>>>

export type ScalePositionForegroundOverride = Readonly<Partial<Pick<
  ForegroundRecipe,
  'scale' | 'positionX' | 'positionY'
>>>

export type RecipeOverride = Readonly<{
  background?: BackgroundRecipe
  foreground?: ForegroundRecipeOverride
}>

export type MonochromeRecipeOverride = Readonly<{
  foreground?: ForegroundFramingOverride
}>

export type ScalePositionBackgroundRecipeOverride = Readonly<{
  background?: BackgroundRecipe
  foreground?: ScalePositionForegroundOverride
}>

export type AndroidLegacyShape = 'square' | 'squircle' | 'circle'

export type AndroidMonochromeOverride = Readonly<{
  recipe: MonochromeRecipeOverride
}>

export type AndroidLegacyOverride = Readonly<{
  shape?: AndroidLegacyShape
  recipe: RecipeOverride
}>

export type AndroidPlayStoreOverride = Readonly<{
  recipe: ScalePositionBackgroundRecipeOverride
}>

export type IosAppearanceOverride = Readonly<{
  enabled: boolean
  recipe: RecipeOverride
}>

export type WebMaskableOverride = Readonly<{
  recipe: ScalePositionBackgroundRecipeOverride
}>

export type AndroidTargetOverrides = Readonly<{
  recipe?: RecipeOverride
  subconfigs?: Readonly<{
    monochrome?: AndroidMonochromeOverride
    legacy?: AndroidLegacyOverride
    playStore?: AndroidPlayStoreOverride
  }>
}>

export type IosTargetOverrides = Readonly<{
  recipe?: RecipeOverride
  appearances?: Readonly<{
    dark?: IosAppearanceOverride
    tinted?: IosAppearanceOverride
  }>
}>

export type WebTargetOverrides = Readonly<{
  recipe?: RecipeOverride
  subconfigs?: Readonly<{
    maskable?: WebMaskableOverride
  }>
}>

export type MacosTargetOverrides = Readonly<{
  recipe?: RecipeOverride
}>

export type WindowsWin32TargetOverrides = Readonly<{
  recipe?: RecipeOverride
}>

export type TargetOverrides = Readonly<{
  android?: AndroidTargetOverrides
  ios?: IosTargetOverrides
  web?: WebTargetOverrides
  macos?: MacosTargetOverrides
  'windows-win32'?: WindowsWin32TargetOverrides
}>

export type TargetRecipeContext = Readonly<
  | { target: 'android'; subconfig?: 'monochrome' | 'legacy' | 'play-store' }
  | { target: 'ios'; appearance?: 'dark' | 'tinted' }
  | { target: 'web'; subconfig?: 'maskable' }
  | { target: 'macos' }
  | { target: 'windows-win32' }
>

export type AppliedRecipePresetProvenance = Readonly<{
  presetId: string
  presetVersion: string
  presetFingerprint: string
}>

export type ProjectDocument = Readonly<{
  schemaVersion: 11
  name: string
  enabledTargets: readonly TargetId[]
  source: ImportedSource
  sourceOrigin: SourceOrigin
  recipe: SharedRecipe
  overrides: TargetOverrides
  appliedRecipePreset?: AppliedRecipePresetProvenance
}>
