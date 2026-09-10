import { describe, expect, it } from 'vitest'
import {
  commitProject,
  createProjectHistory,
  redoProject,
  undoProject,
} from '../history/project-history'
import type {
  ImportedCatalog,
  ImportedRaster,
  ImportedSafeSvg,
  ImportedSource,
  ImportedSvg,
  ImportedText,
  ProjectDocument,
  SourceOrigin,
} from './types'
import { createDefaultProject, isolateProject, replaceProjectSource, snapshotProject } from './project'

function raster(seed: number, name = 'raster'): ImportedRaster {
  return {
    kind: 'raster',
    name,
    byteLength: 2,
    originalMediaType: 'image/png',
    width: 1,
    height: 1,
    rgba: new Uint8ClampedArray([seed, 2, 3, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([seed, 9]),
    sha256: `${seed}`.padStart(64, '0'),
  }
}

function safeSvg(seed: number): ImportedSafeSvg {
  return {
    kind: 'safe-svg',
    name: 'safe-svg',
    byteLength: 10,
    viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
    elementCount: 1,
    width: 1,
    height: 1,
    normalizedSource: '<svg/>',
    rgba: new Uint8ClampedArray([seed, 2, 3, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([seed, 9]),
    sha256: `${seed}`.padStart(64, '0'),
  }
}

function text(seed: number): ImportedText {
  const canonicalAsset = raster(seed, 'text-raster')
  return {
    kind: 'text',
    name: 'A',
    intent: { text: 'A', letterSpacing: 0, font: { id: 'abeezee', version: '1.003', fingerprint: 'a'.repeat(64) } },
    compilation: {
      registryId: 'source-text-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'source-text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'c'.repeat(64)}`,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

function catalog(seed: number): ImportedCatalog {
  const canonicalAsset = safeSvg(seed)
  return {
    kind: 'catalog',
    name: `catalog-${seed}`,
    intent: {
      provider: 'offline-test',
      collectionId: 'typed-array-fixtures',
      iconId: `palette-${seed}`,
      variant: 'multicolor',
      colorMode: 'preserve-palette',
    },
    provenance: {
      collectionName: 'Typed-array fixtures',
      nativeVariants: ['multicolor'],
      registryId: 'offline-test-registry',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'a'.repeat(64)}`,
      resolverId: 'safe-svg-test-resolver',
      resolverVersion: '1.0.0',
      resolverHash: `sha256-${'b'.repeat(64)}`,
      rawAssetSha256: 'c'.repeat(64),
      normalizedAssetSha256: canonicalAsset.sha256,
      author: 'Icon test fixtures',
      license: { status: 'unavailable', text: { status: 'unavailable' } },
      sourceUrl: 'https://example.test/catalog',
      brand: false,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
}

function emptyVector(): ImportedSvg {
  return {
    kind: 'path-only-svg',
    name: 'empty-vector',
    byteLength: 1,
    viewBox: { minX: 0, minY: 0, width: 10, height: 10 },
    paths: [{
      d: 'M0 0 L10 10',
      fill: { red: 255, green: 255, blue: 255, alpha: 255 },
      fillRule: 'nonzero',
      opacity: 1,
    }],
    filledBounds: undefined,
    normalizedSource: '<svg/>',
    sha256: 'e'.repeat(64),
  }
}

function binaryAsset(source: ImportedSource): ImportedRaster | ImportedSafeSvg {
  if (source.kind === 'text') return source.canonicalAsset
  if (source.kind === 'catalog' && source.canonicalAsset.kind === 'safe-svg') return source.canonicalAsset
  if (source.kind === 'raster' || source.kind === 'safe-svg') return source
  throw new Error('Expected a binary source fixture.')
}

function originFor(source: ImportedSource): SourceOrigin {
  if (source.kind === 'text') return { kind: 'text' }
  if (source.kind === 'catalog') return { kind: 'catalog' }
  return { kind: 'upload' }
}

function expectOwnedBinaryCopy(actualSource: ImportedSource, callerSource: ImportedSource): void {
  const actual = binaryAsset(actualSource)
  const caller = binaryAsset(callerSource)
  const expectedRgba = Array.from(actual.rgba)
  const expectedPng = Array.from(actual.normalizedPng)

  expect(actual.rgba).not.toBe(caller.rgba)
  expect(actual.normalizedPng).not.toBe(caller.normalizedPng)
  expect(Object.isFrozen(actual.rgba)).toBe(false)
  expect(Object.isFrozen(actual.normalizedPng)).toBe(false)

  caller.rgba[0] ^= 0xff
  caller.normalizedPng[0] ^= 0xff
  expect(Array.from(actual.rgba)).toEqual(expectedRgba)
  expect(Array.from(actual.normalizedPng)).toEqual(expectedPng)
}

function expectSharedBinaryPayload(actualSource: ImportedSource, callerSource: ImportedSource): void {
  const actual = binaryAsset(actualSource)
  const caller = binaryAsset(callerSource)
  expect(actualSource).toBe(callerSource)
  expect(actual.rgba).toBe(caller.rgba)
  expect(actual.normalizedPng).toBe(caller.normalizedPng)
}

const sourceCases = [
  { label: 'raster', create: () => raster(11) },
  { label: 'safe SVG', create: () => safeSvg(22) },
  { label: 'text canonical raster', create: () => text(33) },
  { label: 'Catalog canonical safe SVG', create: () => catalog(34) },
] as const

describe('project binary ownership', () => {
  it('creates schema 11 projects with no target overrides', () => {
    const project = createDefaultProject(raster(1))
    expect(project.schemaVersion).toBe(11)
    expect(project.enabledTargets).toEqual(['android', 'ios', 'web'])
    expect(project.enabledTargets).not.toContain('macos')
    expect(project.enabledTargets).not.toContain('windows-win32')
    expect(project.overrides).toEqual({})
    expect(Object.isFrozen(project.overrides)).toBe(true)
  })

  it.each(sourceCases)('createDefaultProject owns $label buffers', ({ create }) => {
    const callerSource = create()
    const project = createDefaultProject(callerSource, originFor(callerSource))
    expectOwnedBinaryCopy(project.source, callerSource)
  })

  it.each(sourceCases)('replaceProjectSource owns replacement $label buffers', ({ create }) => {
    const initialSource = raster(44)
    const initial = createDefaultProject(initialSource)
    const callerSource = create()
    const project = replaceProjectSource(initial, callerSource, originFor(callerSource))
    expectOwnedBinaryCopy(project.source, callerSource)
  })

  it.each(sourceCases)('snapshotProject shares immutable $label payload identity', ({ create }) => {
    const callerSource = create()
    const callerProject = createDefaultProject(callerSource, originFor(callerSource))
    const project = snapshotProject(callerProject)
    expectSharedBinaryPayload(project.source, callerProject.source)
  })

  it('snapshotProject shares immutable image background payload identity', () => {
    const base = createDefaultProject(raster(55))
    const callerImage = raster(66, 'background')
    const callerProject: ProjectDocument = {
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: callerImage, fit: 'cover', positionX: 0, positionY: 0 },
      },
    }
    const project = snapshotProject(callerProject)
    if (project.recipe.background.kind !== 'image') throw new Error('Expected image background.')
    expect(project.recipe.background.image).toBe(callerImage)
    expectSharedBinaryPayload(project.recipe.background.image, callerImage)
  })

  it('replaceProjectSource retains existing image background payload identity', () => {
    const base = createDefaultProject(raster(77))
    const callerImage = raster(88, 'background')
    const callerProject: ProjectDocument = {
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: callerImage, fit: 'contain', positionX: 0.25, positionY: -0.25 },
      },
    }
    const replacement = safeSvg(99)
    const project = replaceProjectSource(callerProject, replacement, { kind: 'upload' })
    if (project.recipe.background.kind !== 'image') throw new Error('Expected image background.')
    expect(project.recipe.background.image).toBe(callerImage)
    expectSharedBinaryPayload(project.recipe.background.image, callerImage)
  })

  it('rejects an empty vector replacement while any target retains Trim intent', () => {
    const base = createDefaultProject(raster(77))
    const baseTrim = snapshotProject({
      ...base,
      recipe: { ...base.recipe, foreground: { ...base.recipe.foreground, trim: true } },
    })
    expect(() => replaceProjectSource(baseTrim, emptyVector(), { kind: 'upload' })).toThrow('Turn off Trim')

    const hiddenTrim = snapshotProject({
      ...base,
      overrides: {
        android: {
          subconfigs: { monochrome: { recipe: { foreground: { trim: true } } } },
        },
      },
    })
    expect(() => replaceProjectSource(hiddenTrim, emptyVector(), { kind: 'upload' })).toThrow('Turn off Trim')
  })

  it.each(sourceCases)('isolateProject owns isolated $label buffers', ({ create }) => {
    const callerSource = create()
    const callerProject = createDefaultProject(callerSource, originFor(callerSource))
    const project = isolateProject(callerProject)
    expectOwnedBinaryCopy(project.source, callerProject.source)
  })

  it('keeps Catalog Source intent, provenance, and canonical typed arrays exact through history', () => {
    const initial = createDefaultProject(catalog(151), { kind: 'catalog' })
    const replacementSource = catalog(152)
    const replacement = replaceProjectSource(initial, replacementSource, { kind: 'catalog' })
    const committed = commitProject(createProjectHistory(initial), replacement)

    expect(committed.present.source).toEqual(replacement.source)
    expect(undoProject(committed).present.source).toEqual(initial.source)
    expect(redoProject(undoProject(committed)).present.source).toEqual(replacement.source)
    expect(binaryAsset(committed.present.source).rgba).toBe(binaryAsset(replacement.source).rgba)
    expect(binaryAsset(committed.present.source).normalizedPng).toBe(binaryAsset(replacement.source).normalizedPng)
  })

  it('fails closed when Catalog Source origin or canonical hashes disagree', () => {
    const valid = catalog(160)
    expect(() => createDefaultProject(valid, { kind: 'upload' })).toThrow('Catalog source identity')
    expect(() => createDefaultProject(raster(161), { kind: 'catalog' })).toThrow('Catalog source identity')
    expect(() => createDefaultProject({ ...valid, sha256: 'd'.repeat(64) }, { kind: 'catalog' }))
      .toThrow('Catalog source identity does not match its canonical asset')
    expect(() => createDefaultProject({
      ...valid,
      provenance: { ...valid.provenance, normalizedAssetSha256: 'e'.repeat(64) },
    }, { kind: 'catalog' })).toThrow('Catalog source identity does not match its canonical asset')
  })

  it('isolateProject owns image background buffers independently of its caller', () => {
    const base = createDefaultProject(raster(111))
    const callerImage = raster(122, 'background')
    const callerProject: ProjectDocument = {
      ...base,
      recipe: {
        ...base.recipe,
        background: { kind: 'image', image: callerImage, fit: 'cover', positionX: 0, positionY: 0 },
      },
    }
    const project = isolateProject(callerProject)
    if (project.recipe.background.kind !== 'image') throw new Error('Expected image background.')
    expect(project.recipe.background.image).not.toBe(callerImage)
    expectOwnedBinaryCopy(project.recipe.background.image, callerImage)
  })

  it('snapshotProject clones override containers while sharing their raster payloads', () => {
    const base = createDefaultProject(raster(130))
    const targetImage = raster(131, 'target background')
    const appearanceImage = raster(132, 'appearance background')
    const subconfigImage = raster(133, 'subconfig background')
    const callerProject: ProjectDocument = {
      ...base,
      overrides: {
        android: {
          recipe: { background: { kind: 'image', image: targetImage, fit: 'cover', positionX: 0, positionY: 0 } },
          subconfigs: { legacy: { shape: 'circle', recipe: {} } },
        },
        ios: {
          appearances: {
            dark: {
              enabled: true,
              recipe: { background: { kind: 'image', image: appearanceImage, fit: 'contain', positionX: 0, positionY: 0 } },
            },
          },
        },
        web: {
          subconfigs: {
            maskable: {
              recipe: { background: { kind: 'image', image: subconfigImage, fit: 'cover', positionX: 0, positionY: 0 } },
            },
          },
        },
        macos: {
          recipe: { foreground: { scale: 0.73 } },
        },
        'windows-win32': {
          recipe: { foreground: { scale: 0.61, positionX: -0.2 } },
        },
      },
    }

    const project = snapshotProject(callerProject)
    expect(project.overrides).not.toBe(callerProject.overrides)
    expect(project.overrides.android).not.toBe(callerProject.overrides.android)
    expect(project.overrides.ios?.appearances).not.toBe(callerProject.overrides.ios?.appearances)
    expect(project.overrides.web?.subconfigs).not.toBe(callerProject.overrides.web?.subconfigs)
    expect(project.overrides.macos).not.toBe(callerProject.overrides.macos)
    expect(project.overrides.macos?.recipe?.foreground?.scale).toBe(0.73)
    expect(project.overrides['windows-win32']).not.toBe(callerProject.overrides['windows-win32'])
    expect(project.overrides['windows-win32']?.recipe?.foreground).toEqual({ scale: 0.61, positionX: -0.2 })
    expect(project.overrides.android?.recipe?.background).not.toBe(callerProject.overrides.android?.recipe?.background)
    expect(project.overrides.android?.recipe?.background?.kind).toBe('image')
    if (project.overrides.android?.recipe?.background?.kind !== 'image') throw new Error('Expected target image override.')
    if (project.overrides.ios?.appearances?.dark?.recipe.background?.kind !== 'image') throw new Error('Expected appearance image override.')
    if (project.overrides.web?.subconfigs?.maskable?.recipe.background?.kind !== 'image') throw new Error('Expected subconfig image override.')
    expect(project.overrides.android.recipe.background.image).toBe(targetImage)
    expect(project.overrides.android.subconfigs?.legacy?.shape).toBe('circle')
    expect(project.overrides.ios.appearances.dark.enabled).toBe(true)
    expect(project.overrides.ios.appearances.dark.recipe.background.image).toBe(appearanceImage)
    expect(project.overrides.web.subconfigs.maskable.recipe.background.image).toBe(subconfigImage)
  })

  it('isolateProject owns every override background image independently of its caller', () => {
    const base = createDefaultProject(raster(140))
    const targetImage = raster(141, 'target background')
    const appearanceImage = raster(142, 'appearance background')
    const subconfigImage = raster(143, 'subconfig background')
    const callerProject: ProjectDocument = {
      ...base,
      overrides: {
        android: {
          recipe: { background: { kind: 'image', image: targetImage, fit: 'cover', positionX: 0, positionY: 0 } },
        },
        ios: {
          appearances: {
            tinted: {
              enabled: false,
              recipe: { background: { kind: 'image', image: appearanceImage, fit: 'contain', positionX: 0, positionY: 0 } },
            },
          },
        },
        web: {
          subconfigs: {
            maskable: {
              recipe: { background: { kind: 'image', image: subconfigImage, fit: 'cover', positionX: 0, positionY: 0 } },
            },
          },
        },
      },
    }

    const project = isolateProject(callerProject)
    if (project.overrides.android?.recipe?.background?.kind !== 'image') throw new Error('Expected target image override.')
    if (project.overrides.ios?.appearances?.tinted?.recipe.background?.kind !== 'image') throw new Error('Expected appearance image override.')
    if (project.overrides.web?.subconfigs?.maskable?.recipe.background?.kind !== 'image') throw new Error('Expected subconfig image override.')
    expectOwnedBinaryCopy(project.overrides.android.recipe.background.image, targetImage)
    expectOwnedBinaryCopy(project.overrides.ios.appearances.tinted.recipe.background.image, appearanceImage)
    expectOwnedBinaryCopy(project.overrides.web.subconfigs.maskable.recipe.background.image, subconfigImage)
  })
})
