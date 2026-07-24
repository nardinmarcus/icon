import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const harness = path.join(repositoryRoot, 'tests/release/fixtures/tart-ssh-control-harness.mjs')
const childFixture = path.join(repositoryRoot, 'tests/release/fixtures/tart-ssh-child.mjs')

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = predicate()
    if (value) return value
    await wait(10)
  }
  return predicate()
}

function waitForClose(child, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.removeListener('close', onClose)
      resolve(null)
    }, timeoutMs)
    const onClose = (status, signal) => {
      clearTimeout(timer)
      resolve({ status, signal })
    }
    child.once('close', onClose)
  })
}

function readRecordedPids(root) {
  try {
    return readFileSync(path.join(root, 'pids'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number)
  } catch {
    return []
  }
}

function invokeHarness(scenario, prefix) {
  const parent = mkdtempSync(path.join(os.tmpdir(), prefix))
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
  const rootCreated = existsSync(root)
  const controlRootCreated = existsSync(path.join(root, 'control'))
  try {
    return { result, survivors, rootCreated, controlRootCreated }
  } finally {
    for (const pid of survivors) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    if (survivors.length > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    rmSync(parent, { recursive: true, force: true })
  }
}

function runHarness(scenario) {
  const { result, survivors, rootCreated, controlRootCreated } = invokeHarness(
    scenario,
    'icon-issue45-real-',
  )
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 1)
  assert.equal(result.signal, null)
  assert.equal(result.stdout, '')
  const envelope = JSON.parse(result.stderr)
  assert.deepEqual(survivors, [], `helper left orphan processes: ${survivors.join(', ')}`)
  return { envelope, raw: result.stderr, rootCreated, controlRootCreated }
}

function runSuccessfulReadinessHarness(scenario = 'ready-success') {
  const { result, survivors } = invokeHarness(scenario, 'i49-ready-')
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.signal, null)
  assert.equal(result.stderr, '')
  const readiness = JSON.parse(result.stdout)
  assert.deepEqual(survivors, [], `helper left orphan processes: ${survivors.join(', ')}`)
  return readiness
}

test('real-child harness rejects an unknown scenario at its closed boundary', () => {
  const result = runHarness('issue56-unknown-scenario')
  assert.equal(result.envelope.error.name, 'HarnessError')
  assert.equal(result.envelope.error.message, 'Unknown real-child scenario.')
  assert.equal(result.rootCreated, false)
  assert.equal(result.controlRootCreated, false)
})

for (const inheritedScenario of ['__proto__', 'constructor', 'toString']) {
  test(`real-child harness rejects inherited scenario name ${inheritedScenario}`, () => {
    const result = runHarness(inheritedScenario)
    assert.equal(result.envelope.error.name, 'HarnessError')
    assert.equal(result.envelope.error.message, 'Unknown real-child scenario.')
    assert.equal(result.rootCreated, false)
    assert.equal(result.controlRootCreated, false)
  })

  test(`real-child fixture rejects inherited mode name ${inheritedScenario}`, () => {
    const result = spawnSync(process.execPath, [childFixture, inheritedScenario], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: {},
      timeout: 5_000,
    })
    assert.equal(result.error, undefined, result.error?.message)
    assert.equal(result.status, 70)
    assert.equal(result.signal, null)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr, '')
  })
}

test('owns the real sshpass launcher and its distinct master process group', () => {
  const readiness = runSuccessfulReadinessHarness('sshpass-ready-success')
  assert.notEqual(readiness.masterPid, readiness.launcherPid)
  assert.equal(readiness.launcherIdentityBefore.processGroupId, readiness.launcherPid)
  assert.equal(readiness.masterIdentityBefore.parentPid, readiness.launcherPid)
  assert.equal(readiness.masterIdentityBefore.processGroupId, readiness.masterPid)
  assert.equal(readiness.masterProcessGroupId, readiness.masterPid)
  assert.deepEqual(readiness.masterIdentityAfter, readiness.masterIdentityBefore)
  assert.deepEqual(readiness.launcherIdentityAfter, readiness.launcherIdentityBefore)
})

test('real sshpass child streams a complete private milestone summary before socket readiness', () => {
  const readiness = runSuccessfulReadinessHarness('sshpass-diagnostic-ready-success')
  assert.deepEqual(readiness.diagnostic.milestones, [
    'actual-ssh-child-observed',
    'tcp-connected',
    'host-key-verified',
    'authenticated',
    'control-socket-observed',
  ])
  assert.equal(readiness.diagnostic.classification, 'complete')
  assert.ok(readiness.diagnostic.byteCount > 0)
  assert.match(readiness.diagnostic.sha256, /^sha256-[0-9a-f]{64}$/)
  const serialized = JSON.stringify(readiness)
  assert.equal(serialized.includes('192.0.2.53'), false)
  assert.equal(serialized.includes('password'), false)
  assert.equal(serialized.includes('debug1'), false)
})

test('real sshpass child preserves method-attempted exit 255 without raw authentication output or survivors', () => {
  const result = runHarness('sshpass-diagnostic-auth-attempt-exit-255')
  assert.equal(result.envelope.error.name, 'SSH_CHANNEL_LOST')
  const phase = result.envelope.error.cause.sshPhase
  assert.equal(phase.id, 'control-master')
  assert.equal(phase.result.exitCode, 255)
  assert.equal(phase.result.diagnostic.authenticationBoundary, 'method-attempted')
  assert.deepEqual(phase.result.diagnostic.milestones, [
    'actual-ssh-child-observed',
    'tcp-connected',
    'host-key-verified',
  ])
  assert.ok(phase.result.diagnostic.byteCount > 0)
  assert.match(phase.result.diagnostic.sha256, /^sha256-[0-9a-f]{64}$/)
  assert.equal(Object.hasOwn(phase.result.diagnostic, 'unsupportedDiagnosticFingerprint'), false)
  for (const forbidden of ['password', 'fixture', '192.0.2.53', 'debug1']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('real sshpass child requires terminal exhaustion before classifying rejected-exhausted', () => {
  const result = runHarness('sshpass-diagnostic-auth-exhausted-exit-255')
  assert.equal(result.envelope.error.name, 'SSH_CHANNEL_LOST')
  const phase = result.envelope.error.cause.sshPhase
  assert.equal(phase.id, 'control-master')
  assert.equal(phase.result.exitCode, 255)
  assert.equal(phase.result.diagnostic.authenticationBoundary, 'rejected-exhausted')
  assert.deepEqual(phase.result.diagnostic.milestones, [
    'actual-ssh-child-observed',
    'tcp-connected',
    'host-key-verified',
  ])
  for (const forbidden of ['Permission denied', 'password', 'fixture', '192.0.2.53', 'debug1']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('real sshpass child classifies only a terminally incomplete ordered authentication envelope', () => {
  const result = runHarness('sshpass-diagnostic-incomplete-exit-255')
  assert.equal(result.envelope.error.name, 'SSH_CHANNEL_LOST')
  const phase = result.envelope.error.cause.sshPhase
  assert.equal(phase.id, 'control-master')
  assert.equal(phase.result.exitCode, 255)
  assert.equal(phase.result.diagnostic.classification, 'unknown')
  assert.equal(phase.result.diagnostic.authenticationBoundary, 'unknown')
  assert.equal(phase.result.diagnostic.invalidationReason, 'incomplete-terminal-envelope')
  assert.deepEqual(phase.result.diagnostic.milestones, [
    'actual-ssh-child-observed',
    'tcp-connected',
    'host-key-verified',
  ])
  for (const forbidden of ['Permission denied', 'password', 'fixture', '192.0.2.53', 'debug1']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('real sshpass child preserves the first unsupported-line fingerprint without raw content', () => {
  const result = runHarness('sshpass-diagnostic-unsupported-exit-255')
  assert.equal(result.envelope.error.name, 'SSH_CHANNEL_LOST')
  const phase = result.envelope.error.cause.sshPhase
  assert.equal(phase.id, 'control-master')
  assert.equal(phase.result.exitCode, 255)
  assert.equal(phase.result.diagnostic.invalidationReason, 'unsupported-diagnostic')
  const rawLine = Buffer.from('debug2: private-real-child-diagnostic\r\n', 'ascii')
  assert.deepEqual(phase.result.diagnostic.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: rawLine.length,
    sha256: `sha256-${createHash('sha256').update(rawLine).digest('hex')}`,
  })
  for (const forbidden of ['private-real-child-diagnostic', 'debug2:', '192.0.2.53']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('unsupported fixture absorbs both owned-group TERM deliveries, emits once, then reaps on KILL', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i57-double-term-'))
  const socketPath = path.join(parent, 'control.sock')
  const pidFile = path.join(parent, 'pids')
  const terminationAckFile = path.join(parent, 'termination-acks')
  const terminationReadyFile = path.join(parent, 'termination-ready')
  const child = spawn(process.execPath, [
    childFixture,
    'master-diagnostic-unsupported-kill',
    socketPath,
    pidFile,
    terminationAckFile,
    terminationReadyFile,
  ], {
    cwd: repositoryRoot,
    detached: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => { stderr += chunk })
  try {
    assert.equal(await waitFor(() => {
      try {
        return existsSync(pidFile)
          && readFileSync(terminationReadyFile, 'utf8') === 'ready\n'
          && stderr.includes('debug2: private-first-unsupported\r\n')
      } catch {
        return false
      }
    }, 1_000), true)
    process.kill(child.pid, 'SIGTERM')
    assert.equal(await waitFor(() => {
      try {
        return readFileSync(terminationAckFile, 'utf8') === '1\n'
          && stderr.includes('Warning: private-later-cleanup\r\n')
      } catch {
        return false
      }
    }, 1_000), true)
    process.kill(child.pid, 'SIGTERM')
    assert.equal(await waitFor(() => {
      try {
        return readFileSync(terminationAckFile, 'utf8') === '1\n2\n'
      } catch {
        return false
      }
    }, 1_000), true)
    assert.equal(processExists(child.pid), true)
    process.kill(child.pid, 'SIGKILL')
    const close = await waitForClose(child, 1_000)
    assert.deepEqual(close, { status: null, signal: 'SIGKILL' })
    assert.equal(processExists(child.pid), false)
    assert.equal(
      stderr,
      [
        'debug1: Connection established.\r\n',
        "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
        'debug2: private-first-unsupported\r\n',
        'Warning: private-later-cleanup\r\n',
      ].join(''),
    )
  } finally {
    if (processExists(child.pid)) process.kill(child.pid, 'SIGKILL')
    await waitForClose(child, 250)
    rmSync(parent, { recursive: true, force: true })
  }
  assert.equal(existsSync(parent), false)
})

test('real sshpass TERM/KILL refresh keeps the first unsupported fingerprint and updates stream proof', () => {
  const result = runHarness('sshpass-diagnostic-unsupported-kill')
  const primary = result.envelope.error.name === 'AggregateError'
    ? result.envelope.error.errors.find((error) => error.cause?.sshPhase)
    : result.envelope.error
  assert.equal(primary.name, 'SSH_CONTROL_READY_TIMEOUT')
  const phase = primary.cause.sshPhase
  assert.equal(phase.id, 'control-readiness-check')
  const prefix = [
    'debug1: Connection established.\r\n',
    "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
  ].join('')
  const firstUnsupported = Buffer.from('debug2: private-first-unsupported\r\n', 'ascii')
  const laterCleanup = Buffer.from('Warning: private-later-cleanup\r\n', 'ascii')
  const fullStream = Buffer.concat([Buffer.from(prefix, 'ascii'), firstUnsupported, laterCleanup])
  assert.equal(phase.result.diagnostic.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(phase.result.diagnostic.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: firstUnsupported.length,
    sha256: `sha256-${createHash('sha256').update(firstUnsupported).digest('hex')}`,
  })
  assert.equal(phase.result.diagnostic.byteCount, fullStream.length)
  assert.equal(
    phase.result.diagnostic.sha256,
    `sha256-${createHash('sha256').update(fullStream).digest('hex')}`,
  )
  assert.equal(phase.result.termination.termSent, true)
  assert.equal(phase.result.termination.killSent, true)
  for (const forbidden of ['private-first-unsupported', 'private-later-cleanup', 'debug2:', 'Warning:']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('real sshpass TERM/KILL refresh preserves the first lifecycle reason and leaves no survivor', () => {
  const result = runHarness('sshpass-diagnostic-invalid-kill')
  const primary = result.envelope.error.name === 'AggregateError'
    ? result.envelope.error.errors.find((error) => error.cause?.sshPhase)
    : result.envelope.error
  assert.equal(primary.name, 'SSH_CONTROL_READY_TIMEOUT')
  const phase = primary.cause.sshPhase
  assert.equal(phase.id, 'control-readiness-check')
  assert.equal(phase.result.diagnostic.classification, 'unknown')
  assert.equal(phase.result.diagnostic.authenticationBoundary, 'unknown')
  assert.equal(phase.result.diagnostic.invalidationReason, 'lifecycle-invalidated')
  assert.equal(phase.result.termination.termSent, true)
  assert.equal(phase.result.termination.killSent, true)
  assert.ok(phase.result.diagnostic.byteCount > Buffer.byteLength([
    'debug1: Connection established.\r\n',
    "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
  ].join('')))
  for (const forbidden of ['later cleanup', 'Warning:', 'debug1', '192.0.2.53']) {
    assert.equal(result.raw.includes(forbidden), false, forbidden)
  }
})

test('actual default control operation accepts the owned OpenSSH-style readiness diagnostic', () => {
  const readiness = runSuccessfulReadinessHarness()
  assert.equal(readiness.status, 'passed')
  assert.equal(readiness.classification, 'control-master-ready')
  assert.notEqual(readiness.masterPid, readiness.launcherPid)
  assert.equal(readiness.masterPidBefore, readiness.masterPid)
  assert.equal(readiness.masterPidAfter, readiness.masterPid)
  assert.equal(readiness.launcherIdentityBefore.pid, readiness.launcherPid)
  assert.deepEqual(readiness.launcherIdentityAfter, readiness.launcherIdentityBefore)
  assert.equal(readiness.masterIdentityBefore.pid, readiness.masterPid)
  assert.deepEqual(readiness.masterIdentityAfter, readiness.masterIdentityBefore)
  assert.deepEqual(readiness.ancestryBefore.map(({ pid }) => pid), [
    readiness.masterPid,
    readiness.launcherPid,
  ])
  assert.deepEqual(readiness.ancestryAfter, readiness.ancestryBefore)
  assert.equal(readiness.result.classification, 'control-check-readiness')
  assert.equal(readiness.result.exitCode, 0)
  assert.equal(readiness.result.signal, null)
  assert.equal(readiness.result.stdout, '')
  assert.equal(readiness.result.stderr, `Master running (pid=${readiness.masterPid})\r\n`)
  assert.equal(readiness.result.termination, null)
  assert.deepEqual(readiness.socketIdentityBefore, readiness.socketIdentityAfter)
})

test('canonical control exit accepts the exact owned master empty exit 255 without survivors', () => {
  const readiness = runSuccessfulReadinessHarness('close-success-255')
  assert.equal(readiness.status, 'passed')
  assert.equal(readiness.classification, 'control-master-ready')
})

test('canonical control exit closes a distinct sshpass-style launcher and master without survivors', () => {
  const readiness = runSuccessfulReadinessHarness('sshpass-close-success-255')
  assert.notEqual(readiness.masterPid, readiness.launcherPid)
  assert.equal(readiness.masterIdentityBefore.parentPid, readiness.launcherPid)
  assert.equal(readiness.masterProcessGroupId, readiness.masterPid)
})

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
  assert.equal(result.envelope.error.cause.sshPhase.id, 'control-readiness-check')
  assert.equal(result.envelope.error.cause.sshPhase.result.timedOut, true)
  assert.equal(result.envelope.error.cause.sshPhase.result.error.code, 'SSH_CONTROL_READY_TIMEOUT')
  assert.equal(result.envelope.error.cause.sshPhase.result.exitCode, null)
  assert.equal(result.envelope.error.cause.sshPhase.result.signal, 'SIGTERM')
  assert.equal(result.envelope.error.cause.sshPhase.result.stdout, 'late termination output\n')
  assert.equal(result.envelope.error.cause.sshPhase.result.stderr, 'late termination diagnostic\n')
  assert.equal(result.envelope.error.cause.sshPhase.result.termination.status, 'passed')
  assert.equal(result.envelope.error.cause.sshPhase.result.termination.termSent, true)
  assert.ok(Number.isSafeInteger(result.envelope.error.cause.sshPhase.result.termination.graceMs))
  assert.ok(Number.isSafeInteger(result.envelope.error.cause.sshPhase.result.termination.reapMs))
})

test('real master close timeout escalates to KILL and removes the exact owned socket', () => {
  const result = runHarness('close-timeout')
  assert.equal(result.envelope.error.name, 'SSH_CONTROL_CLOSE_TIMEOUT')
  assert.equal(result.envelope.error.cause.sshPhase.id, 'control-master-close')
  assert.equal(result.envelope.error.cause.sshPhase.result.timedOut, true)
  assert.equal(result.envelope.error.cause.sshPhase.result.error.code, 'SSH_CONTROL_CLOSE_TIMEOUT')
  assert.equal(result.envelope.error.cause.sshPhase.result.termination.status, 'passed')
  assert.equal(result.envelope.error.cause.sshPhase.result.termination.termSent, true)
  assert.ok(Number.isSafeInteger(result.envelope.error.cause.sshPhase.result.termination.graceMs))
  assert.ok(Number.isSafeInteger(result.envelope.error.cause.sshPhase.result.termination.reapMs))
})

test('real sshpass cleanup TERM/KILLs both exact groups without orphaning its master', () => {
  const result = runHarness('sshpass-close-timeout')
  assert.equal(result.envelope.error.name, 'SSH_CONTROL_CLOSE_TIMEOUT')
})

test('interrupted harness closes every owned process before it exits', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i49-interrupt-'))
  const root = path.join(parent, 'owned')
  const child = spawn(process.execPath, [harness, 'timeout', root], {
    cwd: repositoryRoot,
    env: {},
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => { stderr += chunk })
  try {
    const pids = await waitFor(() => {
      const recorded = readRecordedPids(root)
      return recorded.length >= 3 ? recorded : null
    }, 2_000)
    assert.ok(pids, 'fixture did not start the owned master/session topology')
    child.kill('SIGTERM')
    const terminal = await waitForClose(child, 3_000)
    assert.deepEqual(terminal, { status: 143, signal: null }, stderr)
    const survivors = await waitFor(() => {
      const alive = pids.filter(processExists)
      return alive.length === 0 ? [] : null
    }, 1_000)
    assert.deepEqual(survivors, [], `interrupted harness left orphan processes: ${pids.join(', ')}`)
  } finally {
    if (processExists(child.pid)) child.kill('SIGKILL')
    for (const pid of readRecordedPids(root).filter(processExists)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    await wait(50)
    rmSync(parent, { recursive: true, force: true })
  }
})
