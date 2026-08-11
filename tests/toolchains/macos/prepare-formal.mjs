import { spawnSync } from 'node:child_process'
import { cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import {
  FORMAL_MACOS_ARTIFACT_HASH,
  FORMAL_MACOS_FILES,
  FORMAL_MACOS_PROJECT_FILES,
  FORMAL_MACOS_SPEC_HASH,
  formalSha256,
  injectFormalMacosBytes,
  validateFormalMacosBinding,
  validateFormalMacosDelivery,
} from './formal-contracts.mjs'
import { verifyInjectedMacosProject, verifyMacosSampleProject } from './project.mjs'

const repositoryRoot = process.cwd()
const [temporaryRootArgument, ...commandArguments] = process.argv.slice(2)

function fail(message) {
  throw new Error(`macos.formal-native.NON_PASS: ${message}`)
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
    sha256: formalSha256(bytes),
  })
}

async function requireEmptyTemporaryRoot(argument) {
  if (!argument || !path.isAbsolute(argument) || !path.basename(argument).startsWith('icon-issue123-formal-native.')) {
    fail('expected an absolute unique icon-issue123-formal-native.* temporary root.')
  }
  const stats = await lstat(argument)
  const resolved = await realpath(argument)
  if (!stats.isDirectory() || stats.isSymbolicLink() || resolved !== argument) fail('temporary root is not a real canonical directory.')
  if ((await readdir(argument)).length !== 0) fail('temporary root must be empty before formal preparation.')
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
  if (!address || typeof address === 'string') fail('Vite formal harness has no bounded loopback port.')
  browser = await chromium.launch()
  const page = await browser.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.goto(`http://127.0.0.1:${address.port}/tests/toolchains/macos/formal.html`)
  await page.waitForFunction(() => typeof window.generateFormalMacosDelivery === 'function')
  browserResult = await page.evaluate(() => window.generateFormalMacosDelivery())
} finally {
  await browser?.close()
  await server?.close()
}
if (!browserResult || consoleErrors.length > 0) fail(`browser formal delivery generation failed: ${JSON.stringify(consoleErrors)}.`)
if (JSON.stringify(browserResult.manifest) !== JSON.stringify(browserResult.report.deliveryManifest)) {
  fail('compiler result Manifest differs from the Doctor-embedded Manifest.')
}

const sourceCommit = git('rev-parse', 'HEAD')
const sourceTree = git('rev-parse', 'HEAD^{tree}')
const sourceFiles = await Promise.all([
  'src/export/delivery-compiler.ts',
  'src/platforms/macos/platform-adapter.ts',
  'src/platforms/macos/formal-fixture.ts',
].map(fileIdentity))
const zipBytes = Buffer.from(browserResult.zipBytes)
const doctorBytes = Buffer.from(browserResult.doctorBytes)
const files = Object.fromEntries(Object.entries(browserResult.materializedFiles).map(([relativePath, bytes]) => [
  relativePath,
  Buffer.from(bytes),
]))
const zipFiles = Object.fromEntries(Object.entries(browserResult.zipFiles).map(([relativePath, bytes]) => [
  relativePath,
  Buffer.from(bytes),
]))
const binding = validateFormalMacosBinding({
  sourceCommit,
  sourceTree,
  expectedSourceCommit: expectedCommit,
  expectedSourceTree: expectedTree,
  specHash: FORMAL_MACOS_SPEC_HASH,
  artifactHash: FORMAL_MACOS_ARTIFACT_HASH,
  inputSourceSha256: browserResult.inputSourceSha256,
  projectIdentity: browserResult.projectIdentity,
  attemptId: browserResult.attemptId,
  dependencyIdentity: browserResult.dependencyIdentity,
  manifestIdentity: browserResult.manifest.identity,
  zipSha256: formalSha256(zipBytes),
  doctorSha256: formalSha256(doctorBytes),
  sourceFiles,
})
const verified = await validateFormalMacosDelivery({
  files,
  report: browserResult.report,
  binding,
  zipFiles,
  zipEntryPaths: browserResult.zipEntryPaths,
  doctorBytes,
})

const materializedRoot = path.join(temporaryRoot, 'materialized')
await mkdir(materializedRoot)
for (const definition of FORMAL_MACOS_FILES) {
  const destination = path.join(materializedRoot, definition.path)
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, files[definition.path], { flag: 'wx' })
}
const deliveryPath = path.join(temporaryRoot, 'formal-delivery.zip')
await writeFile(deliveryPath, zipBytes, { flag: 'wx' })
const doctorPath = path.join(temporaryRoot, 'formal-doctor.json')
await writeFile(doctorPath, doctorBytes, { flag: 'wx' })
const projectRoot = path.join(temporaryRoot, 'project')
await cp(sampleRoot, projectRoot, { recursive: true, errorOnExist: true, force: false })
const injection = await injectFormalMacosBytes({ files, projectRoot })
const disposableProject = await verifyInjectedMacosProject(projectRoot, undefined, FORMAL_MACOS_PROJECT_FILES)

const prepared = Object.freeze({
  schemaVersion: 1,
  status: 'prepared-formal-product',
  source: { commit: sourceCommit, tree: sourceTree },
  fixtures: {
    spec: { id: 'macos-appicon-delivery', version: '1.0.0', hash: FORMAL_MACOS_SPEC_HASH },
    artifacts: { id: 'macos-delivery-mvp-artifacts', version: '1.0.0', hash: FORMAL_MACOS_ARTIFACT_HASH },
  },
  binding,
  delivery: {
    filename: browserResult.filename,
    path: 'formal-delivery.zip',
    zipSha256: binding.zipSha256,
    manifestIdentity: verified.manifestIdentity,
    manifestFiles: verified.files,
    doctorPath: 'formal-doctor.json',
    doctorSha256: binding.doctorSha256,
  },
  materialized: { root: 'materialized', files: verified.files },
  injection,
  project: { root: 'project', files: disposableProject.files },
})
const preparedBytes = Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`)
await writeFile(path.join(temporaryRoot, 'formal-prepared.json'), preparedBytes, { flag: 'wx' })
process.stdout.write(`${JSON.stringify({
  status: prepared.status,
  temporaryRoot,
  source: prepared.source,
  binding: prepared.binding,
  preparedReceiptSha256: formalSha256(preparedBytes),
  zipSha256: prepared.delivery.zipSha256,
  doctorSha256: prepared.delivery.doctorSha256,
  manifestIdentity: prepared.delivery.manifestIdentity,
  materializedFiles: prepared.materialized.files.length,
  injectedFiles: prepared.injection.injectedFiles.length,
})}\n`)
