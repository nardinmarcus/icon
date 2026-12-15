import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Route } from '@playwright/test'
import type { DoctorReport } from '../../src/diagnostics/report'
import type { DeliveryManifestRevision, DoctorArtifactProjection } from '../../src/export/delivery-manifest'
import type { CatalogLicense } from '../../src/model/types'
import type { ProjectFileV10 } from '../../src/project-file/schema'

test.use({ serviceWorkers: 'allow' }) // direct-seam harness on the dev server; keeps the default

const fixedTime = new Date('2026-07-28T00:00:00.000Z')
const alternateTime = new Date('2026-07-29T00:00:00.000Z')
type Mode = 'generic' | 'brand'

type Fixture = Readonly<{
  path: string
  bytes: Buffer
  sha256: string
}>

type RequestEvidence = Readonly<{
  method: string
  url: string
  postData: string | null
  authorization?: string
  cookie?: string
  fixturePath: string
  fixtureSha256: string
}>

type ExportEntry = Readonly<{
  path: string
  byteLength: number
  sha256: string
}>

type DirectSeamRun = Readonly<{
  trace: readonly string[]
  selected: Readonly<{
    provider: string
    collectionId: string
    iconId: string
    variant: string
  }>
  selectedBrand: boolean
  record: Readonly<{
    provider: string
    registryId: string
    resolverId: string
    license: CatalogLicense
    brand: boolean
  }>
  source: Readonly<{
    kind: string
    sha256: string
    canonicalAssetSha256: string
    normalizedAssetSha256: string
    rawAssetSha256: string
    canonicalSourceSha256: string
    rawSourceSha256: string
  }>
  project: Readonly<{
    sha256: string
    byteLength: number
    document: ProjectFileV10
    canonicalJsonNewline: boolean
    roundTripExact: boolean
  }>
  export: Readonly<{
    sha256: string
    byteLength: number
    report: DoctorReport
    manifest: DeliveryManifestRevision
    artifactProjection: readonly DoctorArtifactProjection[]
    entries: readonly ExportEntry[]
    nonDoctorEntries: readonly ExportEntry[]
    licenseText: string
  }>
}>

type ClockMatrix = Readonly<{
  first: DirectSeamRun
  second: DirectSeamRun
  third: DirectSeamRun
}>

const fixtureSha256 = {
  'search-home.v1.json': '15c49c107145489ae4e496314c6bcdb3190b726db3efc673e98abca94efa04dc',
  'mdi-home.v1.json': '66a1a95ce607e1ed33130d3e3d4149122495462bd8a69732f487693b823768a3',
  'search-github-brands.v1.json': 'c42148cc1e5769710acbd9e58d8e85de0e6b9e8c60697e2959978c9af02d8334',
  'simple-icons-github.v1.json': '8752e3173084ddaf2c81d2de5d059eeca6fca50b6ef41db34d6dd1606677ecda',
} as const

type FixtureName = keyof typeof fixtureSha256

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDirectSeamRun(value: unknown): value is DirectSeamRun {
  if (!isRecord(value) || !Array.isArray(value.trace) || !isRecord(value.selected) || !isRecord(value.export)) return false
  return value.trace.every((item) => typeof item === 'string')
    && typeof value.selected.provider === 'string'
    && typeof value.selected.collectionId === 'string'
    && typeof value.selected.iconId === 'string'
    && typeof value.selected.variant === 'string'
    && typeof value.selectedBrand === 'boolean'
}

const fixtures = {
  genericSearch: readFixture('search-home.v1.json'),
  genericIcon: readFixture('mdi-home.v1.json'),
  brandSearch: readFixture('search-github-brands.v1.json'),
  brandIcon: readFixture('simple-icons-github.v1.json'),
} as const

function readFixture(name: FixtureName): Fixture {
  const path = `fixtures/source-icons/iconify/${name}`
  const bytes = readFileSync(new URL(`../../${path}`, import.meta.url))
  const actualSha256 = createHash('sha256').update(bytes).digest('hex')
  if (actualSha256 !== fixtureSha256[name]) throw new Error(`Fixture SHA drift for ${path}.`)
  return Object.freeze({ path, bytes, sha256: fixtureSha256[name] })
}

function fixtureForUrl(url: URL): Fixture | undefined {
  if (url.pathname === '/search' && url.searchParams.get('query') === 'home') return fixtures.genericSearch
  if (url.pathname === '/search' && url.searchParams.get('query') === 'github') return fixtures.brandSearch
  if (url.pathname === '/mdi.json' && url.searchParams.get('icons') === 'home') return fixtures.genericIcon
  if (url.pathname === '/simple-icons.json' && url.searchParams.get('icons') === 'github') return fixtures.brandIcon
  return undefined
}

async function fulfillIconify(route: Route, requests: RequestEvidence[]): Promise<void> {
  const request = route.request()
  const url = new URL(request.url())
  const fixture = fixtureForUrl(url)
  if (!fixture || request.method() !== 'GET') {
    await route.abort('failed')
    return
  }
  const headers = request.headers()
  requests.push({
    method: request.method(),
    url: request.url(),
    postData: request.postData(),
    ...(headers.authorization ? { authorization: headers.authorization } : {}),
    ...(headers.cookie ? { cookie: headers.cookie } : {}),
    fixturePath: fixture.path,
    fixtureSha256: fixture.sha256,
  })
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: fixture.bytes,
  })
}

async function invoke(page: Page, mode: Mode): Promise<DirectSeamRun> {
  const result: unknown = await page.evaluate(async (selectedMode) => {
    const seam = (window as typeof window & {
      __icon109DirectSeam?: { capture: (value: 'generic' | 'brand') => Promise<unknown> }
    }).__icon109DirectSeam
    if (!seam) throw new Error('R5 direct seam page did not initialize.')
    return seam.capture(selectedMode)
  }, mode)
  if (!isDirectSeamRun(result)) throw new Error('R5 direct seam returned an invalid contract result.')
  return result
}

function assertExactRequests(requests: readonly RequestEvidence[], mode: Mode): void {
  const query = mode === 'brand' ? 'github' : 'home'
  const searchFixture = mode === 'brand' ? fixtures.brandSearch : fixtures.genericSearch
  const iconFixture = mode === 'brand' ? fixtures.brandIcon : fixtures.genericIcon
  const expectedSearchSha256 = mode === 'brand'
    ? fixtureSha256['search-github-brands.v1.json']
    : fixtureSha256['search-home.v1.json']
  const expectedIconSha256 = mode === 'brand'
    ? fixtureSha256['simple-icons-github.v1.json']
    : fixtureSha256['mdi-home.v1.json']
  const collection = mode === 'brand' ? 'simple-icons' : 'mdi'
  const icon = mode === 'brand' ? 'github' : 'home'
  expect(requests).toHaveLength(2)
  expect(requests[0]).toMatchObject({
    method: 'GET',
    url: `https://api.iconify.design/search?query=${query}&limit=32${mode === 'brand' ? '&category=Logos' : ''}`,
    postData: null,
    fixturePath: searchFixture.path,
    fixtureSha256: expectedSearchSha256,
  })
  expect(requests[1]).toMatchObject({
    method: 'GET',
    url: `https://api.iconify.design/${collection}.json?icons=${icon}`,
    postData: null,
    fixturePath: iconFixture.path,
    fixtureSha256: expectedIconSha256,
  })
  for (const request of requests) {
    expect(request.authorization).toBeUndefined()
    expect(request.cookie).toBeUndefined()
  }
}

function assertCurrentContract(run: DirectSeamRun, mode: Mode): void {
  const expected = mode === 'brand'
    ? {
        collectionId: 'simple-icons',
        iconId: 'github',
        brand: true,
        sourceSha256: 'a140fae9dcb34f1737c60022cf8faefc6558a46ae777b724e30b625b6b041d05',
        provider: 'iconify',
        licenseSpdx: 'CC0-1.0',
        licenseName: 'CC0 1.0',
        licenseUrl: 'https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md',
        attribution: 'Simple Icons by Simple Icons Collaborators',
      }
    : {
        collectionId: 'mdi',
        iconId: 'home',
        brand: false,
        sourceSha256: '545242382a0155c18603893d3de2f18ab3027331b5eeb279e2feebfb2db855ab',
        provider: 'iconify',
        licenseSpdx: 'Apache-2.0',
        licenseName: 'Apache 2.0',
        licenseUrl: 'https://github.com/Templarian/MaterialDesign/blob/master/LICENSE',
        attribution: 'Material Design Icons by Pictogrammers',
      }
  expect(run.trace).toEqual([
    'createIconifySourceIconRegistry',
    'registry.search',
    'registry.resolve',
    'compileCatalogSource',
    'createDefaultProject',
    'saveIconProject',
    'createExportService().exportProject',
  ])
  expect(run.selected).toEqual({ provider: expected.provider, collectionId: expected.collectionId, iconId: expected.iconId, variant: 'default' })
  expect(run.selectedBrand).toBe(expected.brand)
  expect(run.record).toMatchObject({ provider: expected.provider, brand: expected.brand })
  expect(run.record.registryId).toBe('iconify-public-api')
  expect(run.record.resolverId).toBe('iconify-json-safe-svg')
  expect(run.record.brand).toBe(expected.brand)
  expect(run.record.license).toEqual({
    status: 'known',
    spdxId: expected.licenseSpdx,
    name: expected.licenseName,
    url: expected.licenseUrl,
    text: { status: 'unavailable' },
  })
  expect(run.source).toMatchObject({
    kind: 'safe-svg',
    sha256: expected.sourceSha256,
    canonicalAssetSha256: expected.sourceSha256,
    normalizedAssetSha256: expected.sourceSha256,
  })
  expect(run.source.canonicalSourceSha256).toBe(expected.sourceSha256)
  expect(run.source.rawSourceSha256).toBe(run.source.rawAssetSha256)
  expect(run.project.document).toMatchObject({
    schemaVersion: 11,
    sourceOrigin: { kind: 'catalog' },
    source: {
      kind: 'catalog',
      intent: { provider: expected.provider, collectionId: expected.collectionId, iconId: expected.iconId, variant: 'default' },
      provenance: {
        registryId: 'iconify-public-api',
        resolverId: 'iconify-json-safe-svg',
        brand: expected.brand,
        normalizedAssetSha256: expected.sourceSha256,
      },
      sha256: expected.sourceSha256,
    },
  })
  expect(run.project.document.source.sha256).toBe(run.project.document.source.canonicalAsset.asset.sha256)
  expect(run.project.document.source.sha256).toBe(run.project.document.source.provenance.normalizedAssetSha256)
  expect(run.project.canonicalJsonNewline).toBe(true)
  expect(run.project.roundTripExact).toBe(true)
  expect(run.export.report.schemaVersion).toBe(7)
  expect(run.export.report.project.schemaVersion).toBe(11)
  expect(run.export.report.project.sourceOrigin).toEqual({ kind: 'catalog' })
  expect(run.export.manifest.schemaVersion).toBe(1)
  expect(run.export.manifest.isFinal).toBe(true)
  expect(run.export.manifest.targets.every((target) => target.status === 'ready')).toBe(true)
  expect(run.export.manifest.entries.some((entry) => entry.path === 'icon-doctor.json')).toBe(false)
  expect(run.export.artifactProjection).toEqual(run.export.report.artifacts)
  expect(run.export.entries.some((entry) => entry.path === 'icon-doctor.json')).toBe(true)
  expect(run.export.licenseText).toContain('Provider: iconify')
  expect(run.export.licenseText).toContain(`Brand: ${expected.brand ? 'Yes' : 'No'}`)
  expect(run.export.licenseText).toContain(`Attribution: ${expected.attribution}`)
  expect(run.export.manifest.entries.every((entry) => entry.licenseRefs.some((license) => license.name === expected.licenseName && license.spdxId === expected.licenseSpdx && license.url === expected.licenseUrl))).toBe(true)
}

async function runClockMatrix(page: Page, mode: Mode, requests: RequestEvidence[]): Promise<ClockMatrix> {
  await page.clock.setFixedTime(fixedTime)
  await page.goto('/')
  const firstStart = requests.length
  const first = await invoke(page, mode)
  const firstRequests = requests.slice(firstStart)
  const secondStart = requests.length
  const second = await invoke(page, mode)
  const secondRequests = requests.slice(secondStart)
  await page.clock.setFixedTime(alternateTime)
  const thirdStart = requests.length
  const third = await invoke(page, mode)
  const thirdRequests = requests.slice(thirdStart)
  assertExactRequests(firstRequests, mode)
  assertExactRequests(secondRequests, mode)
  assertExactRequests(thirdRequests, mode)
  return { first, second, third }
}

test('R5 current Iconify direct seam preserves the native source, Project, Manifest, Doctor, and ZIP contract', async ({ page }) => {
  const requests: RequestEvidence[] = []
  await page.route('https://api.iconify.design/**', (route) => fulfillIconify(route, requests))
  const generic = await runClockMatrix(page, 'generic', requests)
  assertCurrentContract(generic.first, 'generic')
  const brand = await runClockMatrix(page, 'brand', requests)
  assertCurrentContract(brand.first, 'brand')

  expect(generic.first.project.sha256).toBe(generic.second.project.sha256)
  expect(generic.first.project.byteLength).toBe(generic.second.project.byteLength)
  expect(generic.first.export.manifest.identity).toBe(generic.second.export.manifest.identity)
  expect(generic.first.export.artifactProjection).toEqual(generic.second.export.artifactProjection)
  expect(generic.first.export.nonDoctorEntries).toEqual(generic.second.export.nonDoctorEntries)
  expect(generic.first.export.sha256).toBe(generic.second.export.sha256)
  expect(generic.first.export.report.exportedAt).toBe(generic.second.export.report.exportedAt)
  expect(generic.first.project.sha256).toBe(generic.third.project.sha256)
  expect(generic.first.export.manifest.identity).toBe(generic.third.export.manifest.identity)
  expect(generic.first.export.artifactProjection).toEqual(generic.third.export.artifactProjection)
  expect(generic.first.export.nonDoctorEntries).toEqual(generic.third.export.nonDoctorEntries)
  expect(generic.first.export.report.exportedAt).not.toBe(generic.third.export.report.exportedAt)
  expect(generic.first.export.doctor.sha256).not.toBe(generic.third.export.doctor.sha256)
  expect(generic.first.export.sha256).not.toBe(generic.third.export.sha256)
  expect(generic.first.export.report).toEqual({ ...generic.third.export.report, exportedAt: generic.first.export.report.exportedAt })

  expect(brand.first.project.sha256).toBe(brand.second.project.sha256)
  expect(brand.first.project.byteLength).toBe(brand.second.project.byteLength)
  expect(brand.first.export.manifest.identity).toBe(brand.second.export.manifest.identity)
  expect(brand.first.export.artifactProjection).toEqual(brand.second.export.artifactProjection)
  expect(brand.first.export.nonDoctorEntries).toEqual(brand.second.export.nonDoctorEntries)
  expect(brand.first.export.sha256).toBe(brand.second.export.sha256)
  expect(brand.first.export.report.exportedAt).toBe(brand.second.export.report.exportedAt)
  expect(brand.first.project.sha256).toBe(brand.third.project.sha256)
  expect(brand.first.export.manifest.identity).toBe(brand.third.export.manifest.identity)
  expect(brand.first.export.artifactProjection).toEqual(brand.third.export.artifactProjection)
  expect(brand.first.export.nonDoctorEntries).toEqual(brand.third.export.nonDoctorEntries)
  expect(brand.first.export.report.exportedAt).not.toBe(brand.third.export.report.exportedAt)
  expect(brand.first.export.doctor.sha256).not.toBe(brand.third.export.doctor.sha256)
  expect(brand.first.export.sha256).not.toBe(brand.third.export.sha256)
  expect(brand.first.export.report).toEqual({ ...brand.third.export.report, exportedAt: brand.first.export.report.exportedAt })

  expect(requests.map(({ fixturePath }) => fixturePath)).toEqual([
    fixtures.genericSearch.path,
    fixtures.genericIcon.path,
    fixtures.genericSearch.path,
    fixtures.genericIcon.path,
    fixtures.genericSearch.path,
    fixtures.genericIcon.path,
    fixtures.brandSearch.path,
    fixtures.brandIcon.path,
    fixtures.brandSearch.path,
    fixtures.brandIcon.path,
    fixtures.brandSearch.path,
    fixtures.brandIcon.path,
  ])
})
