import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isIP } from 'node:net'
import { JSDOM, VirtualConsole } from 'jsdom'

export const BROWSER_RELEASE_PLAN_RELATIVE_PATH = 'tasks/release-evidence/browser-release-plan.json'
export const BROWSER_RELEASE_PLAN_IDENTITY_FORMAT = 'icon-browser-release-plan/v4'
export const HOST_BROWSER_DETECTION_FORMAT = 'canonical-applications-info-plist/v1'
export const BROWSER_ROW_ABSENT_STATUS = 'absent-not-installed'

export const INSTALLED_BROWSER_APP_PATHS = Object.freeze({
  chrome: '/Applications/Google Chrome.app',
  edge: '/Applications/Microsoft Edge.app',
  firefox: '/Applications/Firefox.app',
  safari: '/Applications/Safari.app',
})

const CHROME_RELEASE_CATALOG_IDENTITY_FORMAT = 'icon-chrome-release-catalog/v1'
const FIREFOX_PRODUCT_DETAILS_IDENTITY_FORMAT = 'icon-firefox-product-details-stable-selection/v1'

export const OFFICIAL_BROWSER_RELEASE_SOURCES = Object.freeze({
  chrome: Object.freeze({
    id: 'chrome-version-history-mac-stable',
    location: 'https://versionhistory.googleapis.com/v1/chrome/platforms/mac/channels/stable/versions?page_size=200',
  }),
  edge: Object.freeze({
    id: 'edge-enterprise-macos-stable',
    location: 'https://edgeupdates.microsoft.com/api/products?view=enterprise',
  }),
  firefoxVersions: Object.freeze({
    id: 'mozilla-firefox-product-details',
    location: 'https://product-details.mozilla.org/1.0/firefox_versions.json',
  }),
  firefoxHistory: Object.freeze({
    id: 'mozilla-firefox-stability-history',
    location: 'https://product-details.mozilla.org/1.0/firefox_history_stability_releases.json',
  }),
  safari: Object.freeze({
    id: 'apple-security-releases-safari-stable',
    location: 'https://support.apple.com/en-us/100100',
  }),
})

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sha256Pattern = /^sha256-[0-9a-f]{64}$/
const versionPattern = /^\d+\.\d+(?:\.\d+){0,2}$/
const familyOrder = Object.freeze(['chrome', 'edge', 'firefox', 'safari'])
const expectedRanks = Object.freeze({
  chrome: Object.freeze(['current', 'previous']),
  edge: Object.freeze(['current', 'previous']),
  firefox: Object.freeze(['current', 'previous']),
  safari: Object.freeze(['current', 'previous']),
})
const firefoxVersionKeys = new Set([
  'FIREFOX_AURORA',
  'FIREFOX_DEVEDITION',
  'FIREFOX_ESR',
  'FIREFOX_ESR115',
  'FIREFOX_ESR_NEXT',
  'FIREFOX_NIGHTLY',
  'LAST_RELEASE_DATE',
  'LAST_MERGE_DATE',
  'LAST_STRINGFREEZE_DATE',
  'LATEST_FIREFOX_DEVEL_VERSION',
  'LATEST_FIREFOX_OLDER_VERSION',
  'LATEST_FIREFOX_RELEASED_DEVEL_VERSION',
  'LATEST_FIREFOX_VERSION',
  'NEXT_MERGE_DATE',
  'NEXT_RELEASE_DATE',
  'NEXT_STRINGFREEZE_DATE',
])

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function browserReleaseSourceSnapshot(source, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > 16 * 1024 * 1024) {
    throw new Error(`${source.id} official browser authority snapshot size is invalid.`)
  }
  return {
    ...source,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
    bodyBase64: bytes.toString('base64'),
  }
}

function exactKeys(value, required, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`)
  }
  const keys = Object.keys(value)
  if (required.some((key) => !Object.hasOwn(value, key)) || keys.some((key) => !allowed.has(key))) {
    throw new Error(`${label} has unexpected or missing fields.`)
  }
}

function parseJson(bytes, label) {
  if (!Buffer.isBuffer(bytes)) throw new Error(`${label} must be raw response bytes.`)
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`)
  }
}

function versionParts(version) {
  if (typeof version !== 'string' || !versionPattern.test(version)) {
    throw new Error(`Invalid browser release version: ${JSON.stringify(version)}.`)
  }
  return version.split('.').map(Number)
}

function compareVersions(left, right) {
  const leftParts = versionParts(left)
  const rightParts = versionParts(right)
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

function selectCurrentAndPrevious(family, versions) {
  const unique = [...new Set(versions)]
  if (unique.length !== versions.length) throw new Error(`${family} authority contains duplicate release versions.`)
  const descending = unique.sort((left, right) => compareVersions(right, left))
  const byMajor = []
  for (const version of descending) {
    const major = versionParts(version)[0]
    if (!byMajor.some((entry) => entry.major === major)) byMajor.push({ major, version })
  }
  if (byMajor.length < 2) throw new Error(`${family} authority must contain two distinct stable release majors.`)
  return [
    { family, rank: 'current', version: byMajor[0].version },
    { family, rank: 'previous', version: byMajor[1].version },
  ]
}

function parseChromeReleaseCatalog(bytes) {
  const authority = parseJson(bytes, 'Chrome authority')
  exactKeys(authority, ['versions'], new Set(['versions', 'nextPageToken']), 'Chrome authority')
  if (
    Object.hasOwn(authority, 'nextPageToken')
    && (
      typeof authority.nextPageToken !== 'string'
      || authority.nextPageToken.length === 0
    )
  ) throw new Error('Chrome authority nextPageToken must be a non-empty opaque string.')
  if (!Array.isArray(authority.versions) || authority.versions.length < 2) {
    throw new Error('Chrome authority must contain stable macOS releases.')
  }
  const entries = authority.versions.map((entry) => {
    exactKeys(entry, ['name', 'version'], new Set(['name', 'version']), 'Chrome authority release')
    if (entry.name !== `chrome/platforms/mac/channels/stable/versions/${entry.version}`) {
      throw new Error('Chrome authority release identity is invalid.')
    }
    versionParts(entry.version)
    return { name: entry.name, version: entry.version }
  })
  return {
    entries,
    matrix: selectCurrentAndPrevious('chrome', entries.map(({ version }) => version)),
  }
}

export function parseChromeReleaseAuthority(bytes) {
  return parseChromeReleaseCatalog(bytes).matrix
}

export function parseEdgeReleaseAuthority(bytes) {
  const authority = parseJson(bytes, 'Edge authority')
  if (!Array.isArray(authority)) throw new Error('Edge authority must be a JSON array.')
  const products = authority.filter((product) => product?.Product === 'Stable')
  if (products.length !== 1) throw new Error('Edge authority must contain exactly one Stable product.')
  const product = products[0]
  exactKeys(product, ['Product', 'Releases'], new Set(['Product', 'Releases']), 'Edge Stable product')
  if (!Array.isArray(product.Releases)) throw new Error('Edge Stable releases must be an array.')
  const allowedReleaseKeys = new Set([
    'Architecture', 'Artifacts', 'CVEs', 'ExpectedExpiryDate', 'Platform', 'ProductVersion',
    'PublishedTime', 'ReleaseId', 'SeverityLevel',
  ])
  const versions = product.Releases
    .filter((release) => release?.Platform === 'MacOS' && release?.Architecture === 'universal')
    .map((release) => {
      exactKeys(
        release,
        ['Architecture', 'Platform', 'ProductVersion', 'PublishedTime'],
        allowedReleaseKeys,
        'Edge macOS stable release',
      )
      versionParts(release.ProductVersion)
      if (typeof release.PublishedTime !== 'string' || Number.isNaN(Date.parse(release.PublishedTime))) {
        throw new Error('Edge macOS stable release has an invalid publication time.')
      }
      return release.ProductVersion
    })
  if (versions.length < 2) throw new Error('Edge authority must contain two distinct stable Edge releases.')
  return selectCurrentAndPrevious('edge', versions)
}

function parseFirefoxProductDetails(versionsBytes) {
  const versionsAuthority = parseJson(versionsBytes, 'Firefox versions authority')
  exactKeys(
    versionsAuthority,
    ['LATEST_FIREFOX_VERSION', 'LAST_RELEASE_DATE'],
    firefoxVersionKeys,
    'Firefox versions authority',
  )
  const current = versionsAuthority.LATEST_FIREFOX_VERSION
  versionParts(current)
  if (typeof versionsAuthority.LAST_RELEASE_DATE !== 'string' || Number.isNaN(Date.parse(versionsAuthority.LAST_RELEASE_DATE))) {
    throw new Error('Firefox versions authority has an invalid release date.')
  }
  return {
    LATEST_FIREFOX_VERSION: current,
    LAST_RELEASE_DATE: versionsAuthority.LAST_RELEASE_DATE,
  }
}

export function parseFirefoxReleaseAuthority(versionsBytes, historyBytes) {
  const productDetails = parseFirefoxProductDetails(versionsBytes)
  const current = productDetails.LATEST_FIREFOX_VERSION
  const history = parseJson(historyBytes, 'Firefox history authority')
  if (!history || typeof history !== 'object' || Array.isArray(history) || Object.keys(history).length < 2) {
    throw new Error('Firefox history authority must be a release-date object.')
  }
  const currentMajor = versionParts(current)[0]
  const historyVersions = Object.entries(history).map(([version, releasedAt]) => {
    versionParts(version)
    if (typeof releasedAt !== 'string' || Number.isNaN(Date.parse(releasedAt))) {
      throw new Error('Firefox history authority contains an invalid release date.')
    }
    return version
  })
  const previousVersions = historyVersions.filter((version) => versionParts(version)[0] < currentMajor)
  if (!previousVersions.length) throw new Error('Firefox history authority does not contain a previous stable release.')
  const previous = previousVersions.sort((left, right) => compareVersions(right, left))[0]
  return [
    { family: 'firefox', rank: 'current', version: current },
    { family: 'firefox', rank: 'previous', version: previous },
  ]
}

export function parseSafariReleaseAuthority(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new Error('Safari authority must be raw Apple response bytes.')
  let source
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    throw new Error(`Safari authority is not UTF-8: ${error.message}`)
  }
  const document = new JSDOM(source, { virtualConsole: new VirtualConsole() }).window.document
  const normalize = (value) => value.replace(/\s+/g, ' ').trim()
  const expectedHeaders = ['Name and information link', 'Available for', 'Release date']
  const tables = [...document.querySelectorAll('table')].filter((table) => {
    const headers = [...table.querySelectorAll('th')].map((cell) => normalize(cell.textContent ?? ''))
    return JSON.stringify(headers) === JSON.stringify(expectedHeaders)
  })
  if (tables.length !== 1) throw new Error('Safari authority must contain one exact Apple security updates table.')
  const versions = []
  for (const row of tables[0].querySelectorAll('tr')) {
    const cells = [...row.querySelectorAll(':scope > td')]
    if (cells.length === 0) continue
    if (cells.length !== 3) throw new Error('Safari authority release row must contain exactly three cells.')
    const name = normalize(cells[0].textContent ?? '')
    if (!name.startsWith('Safari ')) continue
    const match = /^Safari (\d+(?:\.\d+){0,2})( ?This update has no published CVE entries\.)?$/.exec(name)
    if (!match) throw new Error('Safari authority contains a non-stable or malformed Safari release.')
    const version = match[1].includes('.') ? match[1] : `${match[1]}.0`
    versionParts(version)
    if (version.split('.').some((part) => part.length > 1 && part.startsWith('0'))) {
      throw new Error('Safari authority contains a non-canonical release version.')
    }
    const links = [...cells[0].querySelectorAll('a[href]')]
    if (match[2]) {
      if (links.length !== 0) throw new Error('Safari no-CVE release must not splice an information link.')
    } else {
      if (links.length !== 1) throw new Error('Safari authority release must contain one Apple information link.')
      const link = new URL(links[0].getAttribute('href'), OFFICIAL_BROWSER_RELEASE_SOURCES.safari.location)
      if (
        link.protocol !== 'https:'
        || link.hostname !== 'support.apple.com'
        || link.username
        || link.password
      ) throw new Error('Safari authority release information link is not an official credential-free Apple URL.')
    }
    if (!/\bmacOS\b/.test(normalize(cells[1].textContent ?? ''))) {
      throw new Error('Safari authority release is not available for macOS.')
    }
    const date = normalize(cells[2].textContent ?? '')
    const dateMatch = /^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/.exec(date)
    const month = dateMatch
      ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(dateMatch[2])
      : -1
    const parsedDate = dateMatch
      ? new Date(Date.UTC(Number(dateMatch[3]), month, Number(dateMatch[1])))
      : null
    if (
      !dateMatch
      || parsedDate.getUTCFullYear() !== Number(dateMatch[3])
      || parsedDate.getUTCMonth() !== month
      || parsedDate.getUTCDate() !== Number(dateMatch[1])
    ) {
      throw new Error('Safari authority release date is invalid.')
    }
    versions.push(version)
  }
  if (new Set(versions).size !== versions.length) throw new Error('Safari authority contains duplicate release versions.')
  return selectCurrentAndPrevious('safari', versions)
}

function parseHostBrowserState(host) {
  exactKeys(host, ['detection', 'families'], new Set(['detection', 'families']), 'Browser release host state')
  if (host.detection !== HOST_BROWSER_DETECTION_FORMAT) {
    throw new Error('Browser release host detection format is invalid.')
  }
  exactKeys(host.families, familyOrder, new Set(familyOrder), 'Browser release host families')
  for (const family of familyOrder) {
    const entry = host.families[family]
    exactKeys(entry, ['path', 'version'], new Set(['path', 'version']), `${family} host browser state`)
    if (entry.path !== INSTALLED_BROWSER_APP_PATHS[family]) {
      throw new Error(`${family} host browser state must probe the canonical stable application path.`)
    }
    if (entry.version !== null) versionParts(entry.version)
  }
  return host
}

function hostRows(host, authorityMatrix) {
  const authority = new Map(authorityMatrix.map((row) => [`${row.family}\0${row.rank}`, row.version]))
  const rows = []
  for (const family of familyOrder) {
    const installedVersion = host.families[family].version
    if (installedVersion === null) {
      rows.push({ family, rank: 'current', version: authority.get(`${family}\0current`), status: BROWSER_ROW_ABSENT_STATUS })
    } else {
      rows.push({ family, rank: 'current', version: installedVersion })
    }
    const plannedPrevious = authority.get(`${family}\0previous`)
    // Canonical stable-path detection yields at most one install per family; that
    // install serves the current row, so the previous rank is always recorded as
    // an explicit absent-not-installed ledger row until multi-install detection
    // exists.
    rows.push({ family, rank: 'previous', version: plannedPrevious, status: BROWSER_ROW_ABSENT_STATUS })
  }
  return rows
}

function assertMatrix(matrix, host, authorityMatrix) {
  if (!Array.isArray(matrix)) throw new Error('Browser release matrix must be an array.')
  const expected = familyOrder.flatMap((family) => expectedRanks[family].map((rank) => `${family}\0${rank}`))
  const seen = new Set()
  const actual = matrix.map((row) => {
    const absent = row.status !== undefined
    if (absent && row.status !== BROWSER_ROW_ABSENT_STATUS) {
      throw new Error('Browser release row status is invalid.')
    }
    exactKeys(
      row,
      ['family', 'rank', 'version'],
      new Set(['family', 'rank', 'version', 'status']),
      'Browser release row',
    )
    if (!familyOrder.includes(row.family) || !expectedRanks[row.family]?.includes(row.rank)) {
      throw new Error('Browser release matrix contains an unknown family or rank.')
    }
    versionParts(row.version)
    if (!row.status) {
      const identity = `${row.family}\0${row.version}`
      if (seen.has(identity)) throw new Error('Browser release matrix contains a duplicate executable family and version row.')
      seen.add(identity)
    }
    return `${row.family}\0${row.rank}`
  })
  if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
    throw new Error('Browser release matrix must contain each canonical current/previous row exactly once.')
  }
  if (host && authorityMatrix) {
    const authority = new Map(authorityMatrix.map((row) => [`${row.family}\0${row.rank}`, row.version]))
    for (const row of matrix) {
      const installedVersion = host.families[row.family].version
      if (row.rank === 'current') {
        if (row.status === BROWSER_ROW_ABSENT_STATUS) {
          if (installedVersion !== null || row.version !== authority.get(`${row.family}\0current`)) {
            throw new Error(`Browser release matrix ${row.family} current row contradicts the detected host state.`)
          }
        } else if (row.version !== installedVersion) {
          throw new Error(`Browser release matrix ${row.family} current row does not match the installed browser.`)
        }
      } else if (row.status === BROWSER_ROW_ABSENT_STATUS) {
        if (row.version !== authority.get(`${row.family}\0previous`)) {
          throw new Error(`Browser release matrix ${row.family} previous row contradicts the official planned release.`)
        }
      } else if (row.version !== installedVersion || installedVersion !== authority.get(`${row.family}\0previous`)) {
        throw new Error(`Browser release matrix ${row.family} previous row is not the distinct installed previous release.`)
      }
    }
  }
}

function planIdentityBytes(sources, host, matrix) {
  return Buffer.from(`${JSON.stringify({
    identityFormat: BROWSER_RELEASE_PLAN_IDENTITY_FORMAT,
    host: {
      detection: host.detection,
      families: familyOrder.map((family) => [
        family,
        host.families[family].path,
        host.families[family].version,
      ]),
    },
    sources: sources.map((source) => {
      const body = Buffer.from(source.bodyBase64, 'base64')
      if (source.id === OFFICIAL_BROWSER_RELEASE_SOURCES.chrome.id) {
        const catalog = parseChromeReleaseCatalog(body)
        const semanticBytes = Buffer.from(`${JSON.stringify({
          identityFormat: CHROME_RELEASE_CATALOG_IDENTITY_FORMAT,
          versions: catalog.entries.map(({ name, version }) => [name, version]),
        })}\n`)
        return [source.id, source.location, CHROME_RELEASE_CATALOG_IDENTITY_FORMAT, sha256(semanticBytes)]
      }
      if (source.id === OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxVersions.id) {
        const productDetails = parseFirefoxProductDetails(body)
        const semanticBytes = Buffer.from(`${JSON.stringify({
          identityFormat: FIREFOX_PRODUCT_DETAILS_IDENTITY_FORMAT,
          ...productDetails,
        })}\n`)
        return [source.id, source.location, FIREFOX_PRODUCT_DETAILS_IDENTITY_FORMAT, sha256(semanticBytes)]
      }
      return [source.id, source.location, 'raw-sha256/v1', source.sha256]
    }),
    matrix: matrix.map(({ family, rank, version, status }) => [family, rank, version, status ?? null]),
  })}\n`)
}

export function buildOfficialBrowserReleasePlan({
  chrome,
  edge,
  firefoxVersions,
  firefoxHistory,
  safari,
  host,
  retrievedAt = new Date().toISOString(),
}) {
  if (typeof retrievedAt !== 'string' || Number.isNaN(Date.parse(retrievedAt))) {
    throw new Error('Browser release retrieval timestamp is invalid.')
  }
  const sources = [
    browserReleaseSourceSnapshot(OFFICIAL_BROWSER_RELEASE_SOURCES.chrome, chrome),
    browserReleaseSourceSnapshot(OFFICIAL_BROWSER_RELEASE_SOURCES.edge, edge),
    browserReleaseSourceSnapshot(OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxVersions, firefoxVersions),
    browserReleaseSourceSnapshot(OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxHistory, firefoxHistory),
    browserReleaseSourceSnapshot(OFFICIAL_BROWSER_RELEASE_SOURCES.safari, safari),
  ]
  const authorityMatrix = [
    ...parseChromeReleaseAuthority(chrome),
    ...parseEdgeReleaseAuthority(edge),
    ...parseFirefoxReleaseAuthority(firefoxVersions, firefoxHistory),
    ...parseSafariReleaseAuthority(safari),
  ]
  assertMatrix(authorityMatrix)
  const hostState = parseHostBrowserState(host)
  const matrix = hostRows(hostState, authorityMatrix)
  assertMatrix(matrix, hostState, authorityMatrix)
  const plannedByRank = new Map(authorityMatrix.map((row) => [`${row.family}\0${row.rank}`, row.version]))
  const families = Object.fromEntries(familyOrder.map((family) => [family, {
    ...hostState.families[family],
    plannedCurrent: plannedByRank.get(`${family}\0current`),
    plannedPrevious: plannedByRank.get(`${family}\0previous`),
  }]))
  return {
    schemaVersion: 1,
    identityFormat: BROWSER_RELEASE_PLAN_IDENTITY_FORMAT,
    hashAlgorithm: 'sha256',
    planId: sha256(planIdentityBytes(sources, hostState, matrix)),
    retrievedAt,
    sources,
    host: { detection: hostState.detection, families },
    matrix,
  }
}

function assertPlan(plan) {
  exactKeys(
    plan,
    ['schemaVersion', 'identityFormat', 'hashAlgorithm', 'planId', 'retrievedAt', 'sources', 'host', 'matrix'],
    new Set(['schemaVersion', 'identityFormat', 'hashAlgorithm', 'planId', 'retrievedAt', 'sources', 'host', 'matrix']),
    'Browser release plan',
  )
  if (
    plan.schemaVersion !== 1
    || plan.identityFormat !== BROWSER_RELEASE_PLAN_IDENTITY_FORMAT
    || plan.hashAlgorithm !== 'sha256'
    || !sha256Pattern.test(plan.planId)
    || typeof plan.retrievedAt !== 'string'
    || Number.isNaN(Date.parse(plan.retrievedAt))
    || !Array.isArray(plan.sources)
    || plan.sources.length !== 5
  ) throw new Error('Browser release plan metadata is invalid.')
  const expectedSources = Object.values(OFFICIAL_BROWSER_RELEASE_SOURCES)
  plan.sources.forEach((source, index) => {
    exactKeys(
      source,
      ['id', 'location', 'bytes', 'sha256', 'bodyBase64'],
      new Set(['id', 'location', 'bytes', 'sha256', 'bodyBase64']),
      'Browser release source',
    )
    const body = typeof source.bodyBase64 === 'string' ? Buffer.from(source.bodyBase64, 'base64') : null
    if (
      source.id !== expectedSources[index].id
      || source.location !== expectedSources[index].location
      || !Number.isInteger(source.bytes)
      || source.bytes <= 0
      || source.bytes > 16 * 1024 * 1024
      || !sha256Pattern.test(source.sha256)
      || !body
      || body.byteLength !== source.bytes
      || body.toString('base64') !== source.bodyBase64
      || sha256(body) !== source.sha256
    ) throw new Error('Browser release plan source identity is invalid.')
  })
  const hostFamilies = {}
  exactKeys(plan.host, ['detection', 'families'], new Set(['detection', 'families']), 'Browser release host state')
  if (plan.host.detection !== HOST_BROWSER_DETECTION_FORMAT) {
    throw new Error('Browser release host detection format is invalid.')
  }
  exactKeys(plan.host.families, familyOrder, new Set(familyOrder), 'Browser release host families')
  for (const family of familyOrder) {
    const entry = plan.host.families[family]
    exactKeys(
      entry,
      ['path', 'version', 'plannedCurrent', 'plannedPrevious'],
      new Set(['path', 'version', 'plannedCurrent', 'plannedPrevious']),
      `${family} browser release host state`,
    )
    if (entry.path !== INSTALLED_BROWSER_APP_PATHS[family]) {
      throw new Error(`${family} browser release host state must record the canonical stable application path.`)
    }
    if (entry.version !== null) versionParts(entry.version)
    versionParts(entry.plannedCurrent)
    versionParts(entry.plannedPrevious)
    hostFamilies[family] = { path: entry.path, version: entry.version }
  }
  assertMatrix(plan.matrix, { detection: plan.host.detection, families: hostFamilies })
  for (const row of plan.matrix) {
    const familyState = plan.host.families[row.family]
    if (row.rank === 'current') {
      if (row.status === BROWSER_ROW_ABSENT_STATUS) {
        if (familyState.version !== null || row.version !== familyState.plannedCurrent) {
          throw new Error(`Browser release plan ${row.family} current row contradicts its host state.`)
        }
      } else if (row.version !== familyState.version) {
        throw new Error(`Browser release plan ${row.family} current row does not match its host state.`)
      }
    } else if (row.status !== BROWSER_ROW_ABSENT_STATUS || row.version !== familyState.plannedPrevious) {
      throw new Error(`Browser release plan ${row.family} previous row must be the explicitly absent planned release.`)
    }
  }
  if (plan.planId !== sha256(planIdentityBytes(plan.sources, { detection: plan.host.detection, families: hostFamilies }, plan.matrix))) {
    throw new Error('Browser release plan ID does not match its canonical sources and matrix.')
  }
}

async function resolvePlanDirectory(repositoryRoot, { create = false } = {}) {
  const resolvedRoot = await realpath(repositoryRoot)
  let current = resolvedRoot
  const identities = []
  for (const segment of ['tasks', 'release-evidence']) {
    current = path.join(current, segment)
    try {
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
      if (await realpath(current) !== current) throw new Error(`${segment} must remain inside the real repository path.`)
      identities.push(`${stats.dev}:${stats.ino}`)
    } catch (error) {
      if (error?.code !== 'ENOENT' || !create) throw error
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') throw mkdirError
      }
      const stats = await lstat(current)
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${segment} must be a real directory.`)
      if (await realpath(current) !== current) throw new Error(`${segment} must remain inside the real repository path.`)
      identities.push(`${stats.dev}:${stats.ino}`)
    }
  }
  return { directory: current, identities }
}

async function ensurePlanDirectory(repositoryRoot) {
  return (await resolvePlanDirectory(repositoryRoot, { create: true })).directory
}

export async function writeBrowserReleasePlan(repositoryRoot, plan) {
  assertPlan(plan)
  const directory = await ensurePlanDirectory(repositoryRoot)
  const destination = path.join(directory, path.basename(BROWSER_RELEASE_PLAN_RELATIVE_PATH))
  const temporary = path.join(directory, `.browser-release-plan-${process.pid}-${randomUUID()}.json.tmp`)
  try {
    await writeFile(temporary, `${JSON.stringify(plan, null, 2)}\n`, { flag: 'wx' })
    await rename(temporary, destination)
  } finally {
    await unlink(temporary).catch((error) => {
      if (error?.code !== 'ENOENT') throw error
    })
  }
  return plan
}

export async function readBrowserReleasePlanSnapshot(repositoryRoot) {
  const before = await resolvePlanDirectory(repositoryRoot)
  const absolutePath = path.join(before.directory, path.basename(BROWSER_RELEASE_PLAN_RELATIVE_PATH))
  let handle
  try {
    handle = await open(absolutePath, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch (error) {
    if (error?.code === 'ELOOP') throw new Error('Browser release plan must be a regular file.')
    throw error
  }
  let bytes
  try {
    const stats = await handle.stat()
    if (!stats.isFile()) throw new Error('Browser release plan must be a regular file.')
    bytes = await handle.readFile()
  } finally {
    await handle.close()
  }
  const after = await resolvePlanDirectory(repositoryRoot)
  if (after.directory !== before.directory || JSON.stringify(after.identities) !== JSON.stringify(before.identities)) {
    throw new Error('Browser release plan parent directories changed during the snapshot read.')
  }
  let plan
  try {
    plan = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`Browser release plan is not valid JSON: ${error.message}`)
  }
  assertPlan(plan)
  return { plan, bytes, byteLength: bytes.byteLength, sha256: sha256(bytes) }
}

export async function readBrowserReleasePlan(repositoryRoot) {
  return (await readBrowserReleasePlanSnapshot(repositoryRoot)).plan
}

export function compareBrowserReleaseMatrices(planned, official) {
  try {
    assertMatrix(planned)
    assertMatrix(official)
  } catch (error) {
    throw new Error(`official browser matrix advanced or is invalid: ${error.message}`)
  }
  const plannedIdentity = planned.map(({ family, rank, version }) => `${family} ${rank} ${version}`).join(', ')
  const officialIdentity = official.map(({ family, rank, version }) => `${family} ${rank} ${version}`).join(', ')
  if (plannedIdentity !== officialIdentity) {
    throw new Error(`Official browser matrix advanced; planned ${plannedIdentity}; official ${officialIdentity}.`)
  }
  return official
}

export function assertBrowserReleaseRow(plan, family, version) {
  assertPlan(plan)
  const rows = plan.matrix.filter((row) => row.family === family && row.version === version && !row.status)
  if (rows.length !== 1) {
    throw new Error(`${family} ${version} is not one exact executable row in browser release plan ${plan.planId}.`)
  }
  return rows[0]
}

function assertTimestamp(value, label) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} must be an ISO timestamp.`)
  }
}

export function createBrowserReleaseRunBinding(plan, family, version, {
  preflightCheckedAt,
  freshnessCheckedAt = null,
} = {}) {
  const row = assertBrowserReleaseRow(plan, family, version)
  assertTimestamp(preflightCheckedAt, 'Browser release preflightCheckedAt')
  if (freshnessCheckedAt !== null) assertTimestamp(freshnessCheckedAt, 'Browser release freshnessCheckedAt')
  return {
    planId: plan.planId,
    row: { ...row },
    preflightCheckedAt,
    freshnessCheckedAt,
  }
}

export async function authorizeBrowserReleaseExecution({
  candidateId,
  family,
  version,
  verifyCandidate,
  verifyFreshness,
  writeRunning,
  writeFailed,
  checkedAt = () => new Date().toISOString(),
}) {
  if (
    typeof verifyCandidate !== 'function'
    || typeof verifyFreshness !== 'function'
    || typeof writeRunning !== 'function'
    || typeof writeFailed !== 'function'
    || typeof checkedAt !== 'function'
  ) throw new Error('Browser release authorization callbacks are invalid.')

  await writeRunning(null)
  let binding
  try {
    const candidate = await verifyCandidate()
    if (candidate?.candidateId !== candidateId) {
      throw new Error('Browser candidate ID does not match the current verified release candidate.')
    }
    const preflight = await verifyFreshness()
    if (candidate.browserReleasePlan?.planId !== preflight?.plan?.planId) {
      throw new Error('Browser candidate is not bound to the verified official browser release plan.')
    }
    binding = createBrowserReleaseRunBinding(preflight.plan, family, version, {
      preflightCheckedAt: checkedAt(),
    })
    await writeRunning(binding)
    return binding
  } catch (error) {
    await writeFailed(error, binding)
    throw error
  }
}

export async function authorizeBrowserReleaseProbe({
  plannedVersion,
  probeVersion,
  writeFailed,
  ...authorization
}) {
  if (typeof probeVersion !== 'function' || typeof writeFailed !== 'function') {
    throw new Error('Browser release probe callbacks are invalid.')
  }
  const binding = await authorizeBrowserReleaseExecution({
    ...authorization,
    version: plannedVersion,
    writeFailed,
  })
  try {
    const observed = await probeVersion()
    if (!observed || observed.version !== plannedVersion) {
      throw new Error(`${authorization.family} executable version does not match planned release ${plannedVersion}.`)
    }
    return { binding, observed }
  } catch (error) {
    await writeFailed(error, binding)
    throw error
  }
}

export async function finalizeBrowserReleaseExecution({
  candidateId,
  family,
  version,
  binding,
  verifyCandidate,
  verifyFreshness,
  checkedAt = () => new Date().toISOString(),
}) {
  const candidate = await verifyCandidate()
  if (candidate?.candidateId !== candidateId) {
    throw new Error('Release candidate changed during browser testing.')
  }
  const postflight = await verifyFreshness()
  if (postflight?.plan?.planId !== binding?.planId) {
    throw new Error('Official browser release plan changed during browser testing.')
  }
  return createBrowserReleaseRunBinding(postflight.plan, family, version, {
    preflightCheckedAt: binding.preflightCheckedAt,
    freshnessCheckedAt: checkedAt(),
  })
}

export function assertBrowserReleaseRunBinding(binding, plan, family, version, { requireFresh = true } = {}) {
  exactKeys(
    binding,
    ['planId', 'row', 'preflightCheckedAt', 'freshnessCheckedAt'],
    new Set(['planId', 'row', 'preflightCheckedAt', 'freshnessCheckedAt']),
    'Browser run release-plan binding',
  )
  const expected = createBrowserReleaseRunBinding(plan, family, version, {
    preflightCheckedAt: binding.preflightCheckedAt,
    freshnessCheckedAt: binding.freshnessCheckedAt,
  })
  if (JSON.stringify(binding) !== JSON.stringify(expected)) {
    throw new Error(`${family} ${version} run is not bound to the exact browser release plan row.`)
  }
  if (requireFresh && binding.freshnessCheckedAt === null) {
    throw new Error(`${family} ${version} run lacks post-run official release freshness.`)
  }
  if (
    binding.freshnessCheckedAt !== null
    && Date.parse(binding.freshnessCheckedAt) < Date.parse(binding.preflightCheckedAt)
  ) {
    throw new Error(`${family} ${version} browser release timestamps are out of order.`)
  }
  return binding.row
}

function macOsHttpsProxy(execute) {
  const result = execute('/usr/sbin/scutil', ['--proxy'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result?.error?.code === 'ENOENT' || result?.status !== 0) return null
  if (result?.error || typeof result?.stdout !== 'string') {
    throw new Error('macOS HTTPS proxy authority probe failed.')
  }
  const values = new Map()
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = /^\s*(HTTPSEnable|HTTPSProxy|HTTPSPort)\s*:\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    if (values.has(match[1])) throw new Error('macOS HTTPS proxy authority contains duplicate fields.')
    values.set(match[1], match[2])
  }
  if (values.get('HTTPSEnable') !== '1') return null
  const host = values.get('HTTPSProxy')
  const port = Number(values.get('HTTPSPort'))
  const dnsName = typeof host === 'string'
    && host.length <= 253
    && /^[A-Za-z0-9.-]+$/.test(host)
    && !host.startsWith('.')
    && !host.endsWith('.')
    && host.split('.').every((label) => label && !label.startsWith('-') && !label.endsWith('-'))
  if ((!isIP(host ?? '') && !dnsName) || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('macOS HTTPS proxy authority is incomplete or unsafe.')
  }
  const formattedHost = isIP(host) === 6 ? `[${host}]` : host
  return `http://${formattedHost}:${port}`
}

async function fetchOfficialBytes(fetchImpl, execute, source, proxy) {
  if (fetchImpl === undefined) {
    const transportEnv = { ...process.env }
    for (const name of [
      'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
      'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
    ]) delete transportEnv[name]
    const response = execute('/usr/bin/curl', [
      '--disable',
      '--proxy',
      proxy ?? '',
      '--noproxy',
      '',
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--max-redirs',
      '0',
      '--proto',
      '=https',
      '--connect-timeout',
      '15',
      '--max-time',
      '60',
      source.location,
    ], {
      encoding: 'buffer',
      env: transportEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    })
    if (response?.error || response?.status !== 0) {
      throw new Error(`${source.id} official browser authority request failed.`)
    }
    const bytes = Buffer.from(response.stdout ?? Buffer.alloc(0))
    if (bytes.length === 0 || bytes.length > 16 * 1024 * 1024) {
      throw new Error(`${source.id} official browser authority response size is invalid.`)
    }
    return bytes
  }
  let response
  try {
    response = await fetchImpl(source.location, {
      headers: { accept: source === OFFICIAL_BROWSER_RELEASE_SOURCES.safari ? 'text/html' : 'application/json' },
      redirect: 'error',
    })
  } catch {
    throw new Error(`${source.id} official browser authority request failed.`)
  }
  if (!response || response.ok !== true || response.status !== 200) {
    throw new Error(`${source.id} official browser authority returned a non-200 response.`)
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > 16 * 1024 * 1024) {
    throw new Error(`${source.id} official browser authority response size is invalid.`)
  }
  return bytes
}

export function detectInstalledBrowsers({ execute = spawnSync } = {}) {
  const families = {}
  for (const family of familyOrder) {
    const appPath = INSTALLED_BROWSER_APP_PATHS[family]
    const result = execute('/usr/bin/plutil', [
      '-extract', 'CFBundleShortVersionString', 'raw', path.join(appPath, 'Contents', 'Info.plist'),
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (result?.error?.code === 'ENOENT') {
      throw new Error('Installed browser detection requires macOS plutil.')
    }
    const version = result?.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : null
    if (version !== null) {
      versionParts(version)
    }
    families[family] = { path: appPath, version }
  }
  return { detection: HOST_BROWSER_DETECTION_FORMAT, families }
}

export async function resolveOfficialBrowserReleasePlan({
  fetchImpl,
  execute = spawnSync,
  detectInstalled = detectInstalledBrowsers,
  retrievedAt = new Date().toISOString(),
} = {}) {
  if (fetchImpl !== undefined && typeof fetchImpl !== 'function') {
    throw new Error('Official browser authority fetch override is invalid.')
  }
  if (typeof detectInstalled !== 'function') {
    throw new Error('Installed browser detection override is invalid.')
  }
  const proxy = fetchImpl === undefined ? macOsHttpsProxy(execute) : null
  const [chrome, edge, firefoxVersions, firefoxHistory, safari, host] = await Promise.all([
    fetchOfficialBytes(fetchImpl, execute, OFFICIAL_BROWSER_RELEASE_SOURCES.chrome, proxy),
    fetchOfficialBytes(fetchImpl, execute, OFFICIAL_BROWSER_RELEASE_SOURCES.edge, proxy),
    fetchOfficialBytes(fetchImpl, execute, OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxVersions, proxy),
    fetchOfficialBytes(fetchImpl, execute, OFFICIAL_BROWSER_RELEASE_SOURCES.firefoxHistory, proxy),
    fetchOfficialBytes(fetchImpl, execute, OFFICIAL_BROWSER_RELEASE_SOURCES.safari, proxy),
    Promise.resolve(detectInstalled({ execute })),
  ])
  return buildOfficialBrowserReleasePlan({
    chrome,
    edge,
    firefoxVersions,
    firefoxHistory,
    safari,
    host,
    retrievedAt,
  })
}

export async function verifyBrowserReleasePlanFreshness(repositoryRoot, {
  resolveOfficialPlan = resolveOfficialBrowserReleasePlan,
} = {}) {
  const plan = await readBrowserReleasePlan(repositoryRoot)
  let official
  try {
    official = await resolveOfficialPlan()
  } catch (error) {
    throw new Error(`Official browser release freshness check failed closed: ${error.message}`)
  }
  assertPlan(official)
  compareBrowserReleaseMatrices(plan.matrix, official.matrix)
  if (plan.planId !== official.planId) {
    throw new Error(`Official browser release snapshot changed; expected ${plan.planId}, received ${official.planId}.`)
  }
  return { plan, official }
}

async function main() {
  const [command, ...extra] = process.argv.slice(2)
  if (extra.length || !['resolve', 'verify'].includes(command)) {
    throw new Error('Usage: node scripts/browser-release-plan.mjs <resolve|verify>')
  }
  const result = command === 'resolve'
    ? await writeBrowserReleasePlan(root, await resolveOfficialBrowserReleasePlan())
    : (await verifyBrowserReleasePlanFreshness(root)).plan
  console.log(JSON.stringify({ status: 'passed', operation: command, planId: result.planId, matrix: result.matrix }, null, 2))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
