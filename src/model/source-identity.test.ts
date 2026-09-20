import { expect, it } from 'vitest'
import { textSource } from '../source-text/draft-test-fixtures'
import { sourceIdentityKey } from './source-identity'
import { createDefaultProject } from './project'
import type { ImportedCatalog, ProjectDocument } from './types'

it('keeps catalog replacement identity independent of style, palette and compiled bytes', () => {
  const base = createDefaultProject(textSource('ICON'), { kind: 'text' })
  // Identity uses catalog intent only; these tests deliberately do not compile assets.
  const catalog = { kind: 'catalog', intent: { provider: 'one', collectionId: 'two', iconId: 'a/b', variant: 'outline', colorMode: 'preserve-palette' }, sha256: 'first' } as ImportedCatalog
  const project: ProjectDocument = { ...base, source: catalog, sourceOrigin: { kind: 'catalog' } }
  expect(sourceIdentityKey(project)).toBe('catalog:one::two::a%2Fb')
  expect(sourceIdentityKey({ ...project, source: { ...catalog, sha256: 'second', intent: { ...catalog.intent, variant: 'filled' } } })).toBe(sourceIdentityKey(project))
  expect(sourceIdentityKey({ ...project, source: { ...catalog, intent: { ...catalog.intent, iconId: 'different' } } })).not.toBe(sourceIdentityKey(project))
})

it('includes Text intent, font identity and canonical bytes but excludes Shared Recipe', () => {
  const source = textSource('ICON')
  const project = createDefaultProject(source, { kind: 'text' })
  const key = sourceIdentityKey(project)
  expect(sourceIdentityKey({ ...project, recipe: { ...project.recipe, foreground: { ...project.recipe.foreground, scale: 0.5 } } })).toBe(key)
  for (const changed of [
    { ...source, sha256: 'different' },
    { ...source, intent: { ...source.intent, text: 'OTHER' } },
    ...['id', 'version', 'fingerprint'].map((field) => ({ ...source, intent: { ...source.intent, font: { ...source.intent.font, [field]: 'different' } } })),
  ]) expect(sourceIdentityKey({ ...project, source: changed })).not.toBe(key)
})

it('distinguishes uploaded and sample origin plus sample identity for the same asset', () => {
  const source = textSource('ICON').canonicalAsset
  const base = createDefaultProject(source, { kind: 'upload' })
  const sample: ProjectDocument = { ...base, sourceOrigin: { kind: 'sample', sampleId: 'one', sampleName: 'One', registryId: 'test', registryVersion: '1', registryHash: 'hash', assetSha256: source.sha256, license: 'test' } }
  expect(sourceIdentityKey(sample)).not.toBe(sourceIdentityKey(base))
  expect(sourceIdentityKey({ ...sample, sourceOrigin: { ...sample.sourceOrigin, kind: 'sample', sampleId: 'two' } as typeof sample.sourceOrigin })).not.toBe(sourceIdentityKey(sample))
})
