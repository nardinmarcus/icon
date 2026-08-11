import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

test('formal native runner writes one terminal NON_PASS receipt before any native attempt for an invalid root', async () => {
  const runner = path.join(process.cwd(), 'tests/toolchains/macos/run-formal-native.mjs')
  const missingRoot = `/private/tmp/icon-issue123-formal-native.missing-${process.pid}`
  const result = spawnSync(process.execPath, [runner, missingRoot], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  const envelope = JSON.parse(result.stdout.trim())
  assert.equal(envelope.status, 'NON_PASS')
  assert.equal(envelope.phase, 'argument-preflight')
  assert.equal(path.basename(envelope.evidence), 'formal-native-result.json')
  const receipt = JSON.parse(await readFile(envelope.evidence, 'utf8'))
  assert.equal(receipt.status, 'NON_PASS')
  assert.equal(receipt.exitCode, 1)
  assert.match(receipt.error, /existing readable directory/i)
  await rm(path.dirname(envelope.evidence), { recursive: true, force: true })
})

test('formal native runner depends on the formal product contract and shared verifier primitives, never candidate contracts', async () => {
  const source = await readFile(new URL('./run-formal-native.mjs', import.meta.url), 'utf8')
  const projectSource = await readFile(new URL('./project.mjs', import.meta.url), 'utf8')
  assert.match(source, /from '\.\/formal-contracts\.mjs'/)
  assert.match(source, /from '\.\/project\.mjs'/)
  assert.match(source, /from '\.\/xcode-verifier\.mjs'/)
  assert.doesNotMatch(source, /from '\.\/contracts\.mjs'/)
  assert.doesNotMatch(source, /validateCandidate|MACOS_CANDIDATE/)
  assert.doesNotMatch(projectSource, /from '\.\/contracts\.mjs'/)
  const attemptMarker = source.indexOf("path.join(temporaryRoot, 'formal-native-attempt.json')")
  const toolchainProbe = source.indexOf("developerDir: runCommand(xcodeSelectPath")
  const nativeConsumption = source.indexOf('consumeFrozenMacosProject({')
  assert.ok(attemptMarker > 0 && attemptMarker < toolchainProbe && toolchainProbe < nativeConsumption)
})

test('formal native receipt and execution share one canonical build command', async () => {
  const source = await readFile(new URL('./run-formal-native.mjs', import.meta.url), 'utf8')
  assert.match(source, /const buildCommand = nativeBuildCommand\('\.', derivedDataPath, resultBundlePath, xcodebuildPath\)/)
  assert.match(source, /command: buildCommand\.command,\s+args: buildCommand\.args,/)
  assert.match(source, /execute\(buildCommand\.command, buildCommand\.args, timeoutMs, frozenBinding\.childOptions\)/)
  assert.doesNotMatch(source, /expectedBuildArguments/)
})

test('README keeps formal preparation and the one-shot native command separate with externally frozen values', async () => {
  const readme = await readFile(new URL('./README.md', import.meta.url), 'utf8')
  assert.match(readme, /prepare-formal\.mjs "\$FORMAL_NATIVE_ROOT"/)
  assert.match(readme, /run-formal-native\.mjs "\$FORMAL_NATIVE_ROOT"/)
  assert.match(readme, /--expected-prepared-receipt-sha256 "\$EXPECTED_PREPARED_RECEIPT_SHA256"/)
  assert.match(readme, /--expected-binding-json "\$EXPECTED_BINDING_JSON"/)
  assert.match(readme, /exactly once/i)
})
