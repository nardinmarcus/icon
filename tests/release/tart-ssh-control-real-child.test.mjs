import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const harness = path.join(repositoryRoot, 'tests/release/fixtures/tart-ssh-control-harness.mjs')

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

function runHarness(scenario) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'icon-issue45-real-'))
  const root = path.join(parent, 'owned')
  const result = spawnSync(process.execPath, [harness, scenario, root], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {},
    timeout: 5_000,
  })
  let pids = []
  try {
    pids = readFileSync(path.join(root, 'pids'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number)
  } catch {}
  const survivors = pids.filter(processExists)
  for (const pid of survivors) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  if (survivors.length > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 1)
  assert.equal(result.signal, null)
  assert.equal(result.stdout, '')
  const envelope = JSON.parse(result.stderr)
  assert.deepEqual(survivors, [], `helper left orphan processes: ${survivors.join(', ')}`)
  rmSync(parent, { recursive: true, force: true })
  return { envelope, raw: result.stderr }
}

test('real wrapper and TERM-ignoring descendant are KILLed with no orphan and deterministic stderr', () => {
  const first = runHarness('timeout')
  const second = runHarness('timeout')
  assert.equal(first.envelope.error.name, 'SSH_COMMAND_TIMEOUT')
  assert.equal(second.raw, first.raw)
})

test('successful wrapper exit cannot leave an owned descendant orphan', () => {
  const result = runHarness('success-descendant')
  assert.equal(result.envelope.error.name, 'SSH_PROCESS_GROUP_SURVIVED')
})

test('successful control operation exit cannot leave an owned descendant orphan', () => {
  const result = runHarness('control-success-descendant')
  assert.equal(result.envelope.error.name, 'SSH_PROCESS_GROUP_SURVIVED')
})

test('successful master exit cannot leave an owned descendant orphan', () => {
  const result = runHarness('master-success-descendant')
  assert.equal(result.envelope.error.name, 'SSH_PROCESS_GROUP_SURVIVED')
})

test('real master readiness timeout is bounded and leaves no master or socket owner', () => {
  const result = runHarness('ready-timeout')
  assert.equal(result.envelope.error.name, 'SSH_CONTROL_READY_TIMEOUT')
})

test('real master close timeout escalates to KILL and removes the exact owned socket', () => {
  const result = runHarness('close-timeout')
  assert.equal(result.envelope.error.name, 'SSH_CONTROL_CLOSE_TIMEOUT')
})
