import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FORMAL_MACOS_PROJECT_FILES, validateFormalPreparedReceipt } from './formal-contracts.mjs'
import { verifyInjectedMacosProject } from './project.mjs'

function git(repositoryRoot, ...args) {
  const result = spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

test('formal preparation freezes the production compiler delivery and exact injected Xcode input', async () => {
  const repositoryRoot = process.cwd()
  const source = {
    commit: git(repositoryRoot, 'rev-parse', 'HEAD'),
    tree: git(repositoryRoot, 'rev-parse', 'HEAD^{tree}'),
  }
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-issue123-formal-native.test-')))
  try {
    const result = spawnSync(process.execPath, [
      'tests/toolchains/macos/prepare-formal.mjs',
      root,
      '--expected-source-commit', source.commit,
      '--expected-source-tree', source.tree,
    ], { cwd: repositoryRoot, encoding: 'utf8', timeout: 120_000 })
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    const envelope = JSON.parse(result.stdout)
    assert.equal(envelope.status, 'prepared-formal-product')
    assert.equal(envelope.materializedFiles, 12)
    assert.equal(envelope.injectedFiles, 11)

    const bytes = await readFile(path.join(root, 'formal-prepared.json'))
    const prepared = validateFormalPreparedReceipt({
      bytes,
      expected: { sha256: envelope.preparedReceiptSha256, source, binding: envelope.binding },
    })
    assert.equal(prepared.binding.status, 'formal-product-bound')
    assert.equal(prepared.delivery.manifestIdentity, envelope.manifestIdentity)
    await verifyInjectedMacosProject(path.join(root, prepared.project.root), {
      expectedProjectFiles: prepared.project.files,
      expectedInjectedFiles: prepared.injection.injectedFiles,
    }, FORMAL_MACOS_PROJECT_FILES)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
