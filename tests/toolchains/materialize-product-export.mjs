import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { deliveryArtifactsFromManifest, loadProductExportRuntime } from './fixture-catalog.mjs'
import { resetToolchainOutput } from './safe-output-root.mjs'

const [target, zipArgument, outputArgument, expectedProfile] = process.argv.slice(2)
const supportedTargets = new Set(['android', 'ios', 'web'])
if (!supportedTargets.has(target) || !zipArgument || !outputArgument || !expectedProfile) {
  throw new Error(
    'Usage: materialize-product-export.mjs <android|ios|web> <zip> <output-directory> <expected-profile>',
  )
}

const root = process.cwd()
const zipPath = path.resolve(root, zipArgument)
const outputRoot = path.resolve(root, outputArgument)
const zipBytes = await readFile(zipPath)
const runtime = await loadProductExportRuntime(root)
const { fixtureCatalog, unpackZip, validateClosedDoctorReport } = runtime
const entries = unpackZip(zipBytes)
const reportBytes = entries['icon-doctor.json']
if (!reportBytes) throw new Error('Product export is missing icon-doctor.json.')
const report = JSON.parse(Buffer.from(reportBytes).toString('utf8'))
if (report.schemaVersion !== 7) throw new Error(`Expected Doctor schema v7, received ${report.schemaVersion}.`)
if (
  !Array.isArray(report.fixtures)
  || !Array.isArray(report.renderingFixtures)
  || !Array.isArray(report.artifacts)
  || !Array.isArray(report.resolvedScopes)
  || !Array.isArray(report.issues)
) {
  throw new Error('Product export Doctor report has invalid fixture, scope, or artifact collections.')
}
await validateClosedDoctorReport(report)
const reportWarnings = report.issues.filter((issue) => issue?.severity === 'warning')
const deliveryArtifacts = await deliveryArtifactsFromManifest(runtime, report, entries)

const bundle = fixtureCatalog.get(target)
const fixtureMatches = report.fixtures.filter((fixture) => fixture?.target === target)
if (fixtureMatches.length !== 1) {
  throw new Error(`Product export must contain exactly one ${target} fixture declaration.`)
}
const [fixture] = fixtureMatches
if (fixture.profile !== expectedProfile) {
  throw new Error(`Expected ${target} profile ${expectedProfile}, received ${fixture.profile}.`)
}
for (const [label, actual, expected] of [
  ['spec id', fixture.spec?.id, bundle.spec.fixtureId],
  ['spec version', fixture.spec?.version, bundle.spec.fixtureVersion],
  ['spec hash', fixture.spec?.hash, bundle.spec.fixtureHash],
  ['contract id', fixture.contract?.id, bundle.artifacts.fixtureId],
  ['contract version', fixture.contract?.version, bundle.artifacts.fixtureVersion],
  ['contract hash', fixture.contract?.hash, bundle.artifacts.fixtureHash],
]) {
  if (actual !== expected) throw new Error(`Product export ${target} ${label} differs from the committed fixture.`)
}

const deliveredScopeNames = {
  android: expectedProfile === 'mvp' ? ['adaptive', 'monochrome', 'legacy', 'play-store'] : ['adaptive', 'monochrome'],
  ios: ['any'],
  web: ['regular', 'maskable'],
}[target]
for (const scopeName of deliveredScopeNames) {
  const scopes = report.resolvedScopes.filter(
    (scope) => scope?.target === target && scope.scope === scopeName,
  )
  if (scopes.length !== 1 || scopes[0].delivery !== expectedProfile) {
    throw new Error(`Product export ${target} ${scopeName} scope does not match profile ${expectedProfile}.`)
  }
}
if (target === 'android' && expectedProfile !== 'mvp') {
  for (const scopeName of ['legacy', 'play-store']) {
    const scopes = report.resolvedScopes.filter(
      (scope) => scope?.target === 'android' && scope.scope === scopeName,
    )
    if (scopes.length > 1 || (scopes.length === 1 && scopes[0].delivery !== 'preview-only')) {
      throw new Error(`Product export Android ${scopeName} scope must remain unique and preview-only under ${expectedProfile}.`)
    }
  }
}

function resolveIosAppearances() {
  const enabledAppearances = []
  for (const appearance of ['dark', 'tinted']) {
    const scopes = report.resolvedScopes.filter(
      (scope) => scope?.target === 'ios' && scope.scope === appearance,
    )
    if (scopes.length > 1) throw new Error(`Product export repeats the iOS ${appearance} resolved scope.`)
    if (scopes.length === 0) continue
    const [scope] = scopes
    if (typeof scope.enabled !== 'boolean') {
      throw new Error(`Product export iOS ${appearance} scope has no explicit enabled state.`)
    }
    if (expectedProfile === 'mvp') {
      const delivered = scope.delivery === expectedProfile
      if (scope.enabled !== delivered) {
        throw new Error(`Product export iOS ${appearance} enabled and delivery states disagree.`)
      }
      if (scope.enabled) enabledAppearances.push(appearance)
    } else if (scope.delivery !== 'preview-only') {
      throw new Error(`Product export iOS ${appearance} must remain preview-only under ${expectedProfile}.`)
    }
  }
  return enabledAppearances
}

const resolutionContext = {
  targetEnabled: true,
  ...(target === 'android'
    ? {
        vectorEligibility: Object.fromEntries(
          ['foreground', 'background', 'monochrome'].map((layer) => {
            const eligibility = report.vectorEligibility?.[layer]
            if (eligibility !== 'eligible' && !(typeof eligibility === 'string' && eligibility.startsWith('ineligible:'))) {
              throw new Error(`Product export has invalid Android ${layer} vector eligibility.`)
            }
            return [layer, eligibility === 'eligible' ? 'eligible' : 'ineligible']
          }),
        ),
      }
    : {}),
  ...(target === 'ios'
    ? {
        enabledAppearances: resolveIosAppearances(),
      }
    : {}),
}
const definitions = fixtureCatalog.resolveArtifacts(target, expectedProfile, resolutionContext)
const expectedArtifacts = definitions.flatMap((definition) =>
  definition.variants?.length
    ? definition.variants.map((variant) => ({ definition, path: variant.path }))
    : [{ definition, path: definition.pathTemplate }],
)
const expectedByPath = new Map(expectedArtifacts.map((artifact) => [artifact.path, artifact.definition]))
if (expectedByPath.size !== expectedArtifacts.length) {
  throw new Error(`Committed ${target} fixture resolves duplicate artifact paths for ${expectedProfile}.`)
}

const artifacts = deliveryArtifacts.filter((artifact) => artifact?.target === target)
if (artifacts.length === 0) throw new Error(`Product export contains no ${target} artifacts.`)
const actualByPath = new Map()
for (const artifact of artifacts) {
  if (actualByPath.has(artifact.path)) throw new Error(`Product export Doctor repeats ${target}/${artifact.path}.`)
  actualByPath.set(artifact.path, artifact)
}
const expectedPaths = [...expectedByPath.keys()].sort()
const actualPaths = [...actualByPath.keys()].sort()
if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
  throw new Error(
    `Product export ${target} artifact set differs from ${expectedProfile}: expected ${JSON.stringify(expectedPaths)}, received ${JSON.stringify(actualPaths)}.`,
  )
}
for (const [artifactPath, definition] of expectedByPath) {
  const artifact = actualByPath.get(artifactPath)
  if (
    artifact.mediaType !== definition.mediaType ||
    JSON.stringify(artifact.sourceRuleIds) !== JSON.stringify(definition.sourceRuleIds)
  ) {
    throw new Error(`Product export Doctor metadata differs from the ${target} contract: ${artifactPath}.`)
  }
}

const zipTargetPaths = Object.keys(entries)
  .filter((entryPath) => entryPath.startsWith(`${target}/`))
  .map((entryPath) => entryPath.slice(target.length + 1))
  .sort()
if (JSON.stringify(zipTargetPaths) !== JSON.stringify(expectedPaths)) {
  throw new Error(`Product export ZIP ${target} entries are not the closed ${expectedProfile} artifact set.`)
}

const outputRealPath = await resetToolchainOutput(root, outputRoot)
const files = []
for (const artifact of artifacts) {
  const entryPath = `${target}/${artifact.path}`
  const bytes = entries[entryPath]
  const segments = artifact.path.split('/')
  if (!bytes || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`Product export has an unsafe or missing ${target} artifact: ${artifact.path}.`)
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (bytes.byteLength !== artifact.byteLength || sha256 !== artifact.sha256) {
    throw new Error(`Product export artifact differs from Doctor: ${entryPath}.`)
  }
  const destination = path.join(outputRealPath, ...segments)
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, bytes)
  files.push({ path: artifact.path, byteLength: bytes.byteLength, sha256 })
}

const evidence = {
  status: 'passed',
  deliveryManifestIdentity: report.deliveryManifest.identity,
  doctorEnvelope: {
    path: 'icon-doctor.json',
    byteLength: reportBytes.byteLength,
    sha256: createHash('sha256').update(reportBytes).digest('hex'),
  },
  doctorStatus: report.status,
  warnings: reportWarnings.map((issue) => ({
    target: issue.target,
    ruleId: issue.ruleId,
    confirmationKey: issue.confirmation.key,
    acknowledged: issue.confirmation.acknowledged,
  })),
  target,
  profile: expectedProfile,
  resolutionContext,
  sourceZip: path.relative(root, zipPath),
  sourceZipSha256: createHash('sha256').update(zipBytes).digest('hex'),
  exportedAt: report.exportedAt,
  files: files.sort((left, right) => left.path.localeCompare(right.path)),
}
await writeFile(path.join(outputRealPath, '.materialized.json'), `${JSON.stringify(evidence, null, 2)}\n`)
process.stdout.write(
  `Materialized ${files.length} Doctor-verified ${target} ${expectedProfile} artifacts from ${path.relative(root, zipPath)}.\n`,
)
