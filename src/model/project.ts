import { IconError } from '../core/IconError'
import { deepFreeze } from '../core/freeze'
import { projectUsesTrim } from './target-recipe'
import type {
  BackgroundRecipe,
  ImportedRaster,
  ImportedSource,
  ProjectDocument,
  RecipeOverride,
  SharedRecipe,
  SourceOrigin,
  TargetOverrides,
} from './types'

function snapshotRaster(raster: ImportedRaster): ImportedRaster {
  return {
    ...raster,
    rgba: Uint8ClampedArray.from(raster.rgba),
    alphaBounds: raster.alphaBounds ? { ...raster.alphaBounds } : undefined,
    normalizedPng: Uint8Array.from(raster.normalizedPng),
  }
}

function snapshotSource(source: ImportedSource): ImportedSource {
  switch (source.kind) {
    case 'raster':
      return snapshotRaster(source)
    case 'safe-svg':
      return {
        ...source,
        viewBox: { ...source.viewBox },
        rgba: Uint8ClampedArray.from(source.rgba),
        alphaBounds: source.alphaBounds ? { ...source.alphaBounds } : undefined,
        normalizedPng: Uint8Array.from(source.normalizedPng),
      }
    case 'text':
      return {
        ...source,
        intent: { ...source.intent, font: { ...source.intent.font } },
        compilation: { ...source.compilation },
        canonicalAsset: snapshotRaster(source.canonicalAsset),
      }
    case 'path-only-svg':
      return source
  }
}

function snapshotBackground(background: BackgroundRecipe, isolateBinary: boolean): BackgroundRecipe {
  switch (background.kind) {
    case 'solid':
      return { ...background, color: { ...background.color } }
    case 'linear-gradient':
      return {
        ...background,
        startColor: { ...background.startColor },
        endColor: { ...background.endColor },
      }
    case 'image':
      return { ...background, image: isolateBinary ? snapshotRaster(background.image) : background.image }
  }
}

function snapshotRecipe(recipe: SharedRecipe, isolateBinary: boolean): SharedRecipe {
  return {
    background: snapshotBackground(recipe.background, isolateBinary),
    foreground: { ...recipe.foreground },
  }
}

function snapshotRecipeOverride<T extends RecipeOverride>(override: T, isolateBinary: boolean): T {
  return {
    ...(override.background ? { background: snapshotBackground(override.background, isolateBinary) } : {}),
    ...(override.foreground ? { foreground: { ...override.foreground } } : {}),
  } as T
}

function snapshotOverrides(overrides: TargetOverrides, isolateBinary: boolean): TargetOverrides {
  return {
    ...(overrides.android
      ? {
          android: {
            ...(overrides.android.recipe
              ? { recipe: snapshotRecipeOverride(overrides.android.recipe, isolateBinary) }
              : {}),
            ...(overrides.android.subconfigs
              ? {
                  subconfigs: {
                    ...(overrides.android.subconfigs.monochrome
                      ? {
                          monochrome: {
                            recipe: snapshotRecipeOverride(overrides.android.subconfigs.monochrome.recipe, isolateBinary),
                          },
                        }
                      : {}),
                    ...(overrides.android.subconfigs.legacy
                      ? {
                          legacy: {
                            ...(overrides.android.subconfigs.legacy.shape
                              ? { shape: overrides.android.subconfigs.legacy.shape }
                              : {}),
                            recipe: snapshotRecipeOverride(overrides.android.subconfigs.legacy.recipe, isolateBinary),
                          },
                        }
                      : {}),
                    ...(overrides.android.subconfigs.playStore
                      ? {
                          playStore: {
                            recipe: snapshotRecipeOverride(overrides.android.subconfigs.playStore.recipe, isolateBinary),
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
            ...(overrides.ios.recipe ? { recipe: snapshotRecipeOverride(overrides.ios.recipe, isolateBinary) } : {}),
            ...(overrides.ios.appearances
              ? {
                  appearances: {
                    ...(overrides.ios.appearances.dark
                      ? {
                          dark: {
                            enabled: overrides.ios.appearances.dark.enabled,
                            recipe: snapshotRecipeOverride(overrides.ios.appearances.dark.recipe, isolateBinary),
                          },
                        }
                      : {}),
                    ...(overrides.ios.appearances.tinted
                      ? {
                          tinted: {
                            enabled: overrides.ios.appearances.tinted.enabled,
                            recipe: snapshotRecipeOverride(overrides.ios.appearances.tinted.recipe, isolateBinary),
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
            ...(overrides.web.recipe ? { recipe: snapshotRecipeOverride(overrides.web.recipe, isolateBinary) } : {}),
            ...(overrides.web.subconfigs
              ? {
                  subconfigs: {
                    ...(overrides.web.subconfigs.maskable
                      ? {
                          maskable: {
                            recipe: snapshotRecipeOverride(overrides.web.subconfigs.maskable.recipe, isolateBinary),
                          },
                        }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
  }
}

function snapshotSourceOrigin(source: ImportedSource, origin: SourceOrigin): SourceOrigin {
  if ((source.kind === 'text') !== (origin.kind === 'text')) {
    throw new IconError('project.text-source-origin', 'Text source identity must match the Text source asset.')
  }
  if (source.kind === 'text' && source.sha256 !== source.canonicalAsset.sha256) {
    throw new IconError('project.text-asset-mismatch', 'Text source identity does not match its canonical rendered asset.')
  }
  if (origin.kind === 'sample' && source.kind !== 'path-only-svg') {
    throw new IconError('project.sample-source-kind', 'Sample identity requires a path-only SVG source.')
  }
  if (origin.kind === 'sample' && origin.assetSha256 !== source.sha256) {
    throw new IconError('project.sample-asset-mismatch', 'Sample identity does not match the normalized source asset.')
  }
  return { ...origin }
}

export function createDefaultProject(
  source: ImportedSource,
  origin: SourceOrigin = { kind: 'upload' },
): ProjectDocument {
  return deepFreeze({
    schemaVersion: 8 as const,
    name: source.name,
    enabledTargets: ['android', 'ios', 'web'] as const,
    source: snapshotSource(source),
    sourceOrigin: snapshotSourceOrigin(source, origin),
    recipe: {
      background: {
        kind: 'solid' as const,
        color: { red: 11, green: 107, blue: 211, alpha: 255 },
      },
      foreground: {
        scale: 48 / 66,
        positionX: 0,
        positionY: 0,
        padding: 0,
        trim: false,
        effect: 'none' as const,
      },
    },
    overrides: {},
  })
}

export function replaceProjectSource(
  project: ProjectDocument,
  source: ImportedSource,
  origin: SourceOrigin,
): ProjectDocument {
  if (source.kind === 'path-only-svg' && !source.filledBounds && projectUsesTrim(project)) {
    throw new IconError(
      'project.empty-vector-trim',
      'Turn off Trim in every customized target before using a vector with no visible filled region.',
    )
  }
  const isolatedSource = snapshotSource(source)
  return snapshotProject({
    ...project,
    name: source.name,
    source: isolatedSource,
    sourceOrigin: snapshotSourceOrigin(source, origin),
  })
}

export function snapshotProject(project: ProjectDocument): ProjectDocument {
  return deepFreeze({
    ...project,
    enabledTargets: [...project.enabledTargets],
    source: project.source,
    sourceOrigin: snapshotSourceOrigin(project.source, project.sourceOrigin),
    recipe: snapshotRecipe(project.recipe, false),
    overrides: snapshotOverrides(project.overrides, false),
  }) as ProjectDocument
}

export function isolateProject(project: ProjectDocument): ProjectDocument {
  return deepFreeze({
    ...project,
    enabledTargets: [...project.enabledTargets],
    source: snapshotSource(project.source),
    sourceOrigin: snapshotSourceOrigin(project.source, project.sourceOrigin),
    recipe: snapshotRecipe(project.recipe, true),
    overrides: snapshotOverrides(project.overrides, true),
  }) as ProjectDocument
}
