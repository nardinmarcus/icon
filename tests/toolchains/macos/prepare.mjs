import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import {
  MACOS_ARTIFACT_HASH,
  MACOS_CANDIDATE_FILES,
  MACOS_SPEC_HASH,
  injectCandidateBytes,
  sha256,
  validateCandidateBinding,
  validateMaterializedCandidate,
} from './contracts.mjs'
import { verifyInjectedMacosProject, verifyMacosSampleProject } from './project.mjs'

const repositoryRoot = process.cwd()
const [temporaryRootArgument, ...commandArguments] = process.argv.slice(2)

function fail(message) {
  throw new Error(`macos.phase-a.NON_PASS: ${message}`)
}

function requiredArgument(flag) {
  const indexes = commandArguments.flatMap((value, index) => value === flag ? [index] : [])
  if (indexes.length !== 1 || !commandArguments[indexes[0] + 1]) fail(`expected exactly one ${flag} value.`)
  return commandArguments[indexes[0] + 1]
}

function requiredGitIdentity(flag) {
  const value = requiredArgument(flag)
  if (!/^[a-f0-9]{40}$/.test(value)) fail(`${flag} is not a full Git object identity.`)
  return value
}

const expectedCommit = requiredGitIdentity('--expected-source-commit')
const expectedTree = requiredGitIdentity('--expected-source-tree')

function git(...args) {
  const result = spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' })
  if (result.status !== 0) fail(`git ${args.join(' ')} failed.`)
  return result.stdout.trim()
}

async function fileIdentity(relativePath) {
  const bytes = await readFile(path.join(repositoryRoot, relativePath))
  return Object.freeze({
    path: relativePath,
    gitBlob: git('rev-parse', `HEAD:${relativePath}`),
    sha256: sha256(bytes),
  })
}

async function requireEmptyTemporaryRoot(argument) {
  if (!argument || !path.isAbsolute(argument) || !path.basename(argument).startsWith('icon-issue123-phase-a.')) {
    fail('expected an absolute unique icon-issue123-phase-a.* temporary root.')
  }
  const stats = await lstat(argument)
  const resolved = await realpath(argument)
  if (!stats.isDirectory() || stats.isSymbolicLink() || resolved !== argument) fail('temporary root is not a real canonical directory.')
  if ((await readdir(argument)).length !== 0) fail('temporary root must be empty before candidate preparation.')
  return resolved
}

const temporaryRoot = await requireEmptyTemporaryRoot(temporaryRootArgument)
const sampleRoot = path.join(repositoryRoot, 'fixtures/sample-projects/macos-toolchain')
await verifyMacosSampleProject(sampleRoot)

let server
let browser
let browserResult
const consoleErrors = []
try {
  server = await createServer({
    configFile: path.join(repositoryRoot, 'vite.config.ts'),
    root: repositoryRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') fail('Vite candidate harness has no bounded loopback port.')
  browser = await chromium.launch()
  const page = await browser.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.goto(`http://127.0.0.1:${address.port}/tests/toolchains/macos/candidate.html`)
  await page.waitForFunction(() => typeof window.generateMacosCandidate === 'function')
  browserResult = await page.evaluate(() => window.generateMacosCandidate())
} finally {
  await browser?.close()
  await server?.close()
}
if (!browserResult || consoleErrors.length > 0) fail(`browser candidate generation failed: ${JSON.stringify(consoleErrors)}.`)
if (JSON.stringify(browserResult.manifest) !== JSON.stringify(browserResult.report.deliveryManifest)) {
  fail('compiler result Manifest differs from the Doctor-embedded Manifest.')
}

const sourceCommit = git('rev-parse', 'HEAD')
const sourceTree = git('rev-parse', 'HEAD^{tree}')
const compilerSource = await fileIdentity('src/platforms/macos/candidate-compiler.ts')
const materializerSource = await fileIdentity('src/platforms/macos/materializer.ts')
const compilerIdentity = `sha256-${createHash('sha256').update(JSON.stringify({
  declaration: browserResult.compilerDeclaration,
  source: compilerSource.sha256,
})).digest('hex')}`
const materializerIdentity = `sha256-${materializerSource.sha256}`
const zipBytes = Buffer.from(browserResult.zipBytes)
const files = Object.fromEntries(Object.entries(browserResult.materializedFiles).map(([relativePath, bytes]) => [
  relativePath,
  Buffer.from(bytes),
]))
const verified = await validateMaterializedCandidate({
  files,
  report: browserResult.report,
  zipEntryPaths: browserResult.zipEntryPaths,
  doctorBytes: Buffer.from(browserResult.doctorBytes),
})
const binding = validateCandidateBinding({
  sourceCommit,
  sourceTree,
  expectedSourceCommit: expectedCommit,
  expectedSourceTree: expectedTree,
  specHash: browserResult.report.fixtures[0].spec.hash,
  artifactHash: browserResult.report.fixtures[0].contract.hash,
  inputSourceSha256: browserResult.inputSourceSha256,
  projectIdentity: browserResult.report.project.identity,
  compilerIdentity,
  compilerSource,
  materializerIdentity,
  materializerSource,
  dependencyIdentity: browserResult.manifest.dependencyIdentity,
  manifestIdentity: browserResult.manifest.identity,
  zipSha256: sha256(zipBytes),
})
await validateMaterializedCandidate({
  files,
  report: browserResult.report,
  binding,
  zipEntryPaths: browserResult.zipEntryPaths,
  doctorBytes: Buffer.from(browserResult.doctorBytes),
})
if (binding.specHash !== MACOS_SPEC_HASH || binding.artifactHash !== MACOS_ARTIFACT_HASH) fail('fixture postcheck failed.')

const materializedRoot = path.join(temporaryRoot, 'materialized')
await mkdir(materializedRoot)
for (const definition of MACOS_CANDIDATE_FILES) {
  const destination = path.join(materializedRoot, definition.path)
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, files[definition.path], { flag: 'wx' })
}
const candidatePath = path.join(temporaryRoot, 'candidate.zip')
await writeFile(candidatePath, zipBytes, { flag: 'wx' })
const doctorEvidencePath = path.join(temporaryRoot, 'phase-a-doctor.json')
await writeFile(doctorEvidencePath, Buffer.from(browserResult.doctorBytes), { flag: 'wx' })
const projectRoot = path.join(temporaryRoot, 'project')
await cp(sampleRoot, projectRoot, { recursive: true, errorOnExist: true, force: false })
const injection = await injectCandidateBytes({ files, projectRoot })
const disposableProject = await verifyInjectedMacosProject(projectRoot)

const prepared = Object.freeze({
  schemaVersion: 1,
  status: 'prepared',
  source: { commit: sourceCommit, tree: sourceTree },
  fixtures: { spec: MACOS_SPEC_HASH, artifacts: MACOS_ARTIFACT_HASH },
  binding,
  candidate: {
    filename: browserResult.filename,
    path: 'candidate.zip',
    zipSha256: binding.zipSha256,
    manifestIdentity: verified.manifestIdentity,
    manifestFiles: verified.files,
    doctorPath: 'phase-a-doctor.json',
    doctorSha256: sha256(Buffer.from(browserResult.doctorBytes)),
  },
  materialized: { root: 'materialized', files: verified.files },
  injection,
  project: { root: 'project', files: disposableProject.files },
})
const preparedBytes = Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`)
await writeFile(path.join(temporaryRoot, 'phase-a-prepared.json'), preparedBytes, { flag: 'wx' })
process.stdout.write(`${JSON.stringify({
  status: prepared.status,
  temporaryRoot,
  source: prepared.source,
  binding: prepared.binding,
  preparedReceiptSha256: sha256(preparedBytes),
  zipSha256: prepared.candidate.zipSha256,
  manifestIdentity: prepared.candidate.manifestIdentity,
  materializedFiles: prepared.materialized.files.length,
  injectedFiles: prepared.injection.injectedFiles.length,
})}\n`)
