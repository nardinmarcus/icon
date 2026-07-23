import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { lstatSync, mkdtempSync, renameSync, rmSync, unlinkSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { PassThrough, Readable, Writable } from 'node:stream'
import test from 'node:test'
import { serializeCliError } from '../../scripts/cli-error.mjs'
import { createTartSshControlChannel } from '../../scripts/tart-ssh-control.mjs'

function fakeChild(pid) {
  const child = new EventEmitter()
  child.pid = pid
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  return child
}

function listen(server, socketPath) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, resolve)
  })
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve))
}

async function openDefaultReadinessFixture({
  diagnostic,
  masterPid = 40101,
  result = {},
  exitResult = { exitCode: 0, signal: null, stdout: '', stderr: '' },
  masterCloseResult = { exitCode: 0, signal: null, stdout: '', stderr: '' },
  duringCheck,
  duringExit,
  probeControlProcessIdentity,
  duringIdentityProbe,
  launcherExecutable = 'ssh',
  killProcessGroup = () => {},
  probeProcessGroup = () => false,
} = {}) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i48-unit-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const master = fakeChild(masterPid)
  const server = net.createServer()
  let listening
  let identityProbeCount = 0
  try {
    const channel = await createTartSshControlChannel({
      controlRoot,
      controlPath,
      master: { executable: launcherExecutable, args: ['ssh-master'], env: { SSHPASS: 'admin' } },
      session: { executable: 'ssh', args: ['-S', controlPath], env: {} },
      control: { executable: 'ssh', args: ['-S', controlPath], env: {} },
      connectReadyTimeoutMs: 200,
      commandTimeoutMs: 100,
      terminationGraceMs: 5,
      killReapTimeoutMs: 5,
      closeTimeoutMs: 20,
      pollIntervalMs: 1,
    }, {
      spawnProcess: () => {
        listening ??= listen(server, controlPath)
        return master
      },
      runControlOperation: async (operation) => {
        await listening
        if (operation === 'check') {
          await duringCheck?.({ master, server, controlPath })
          return {
            exitCode: 0,
            signal: null,
            stdout: '',
            stderr: diagnostic,
            ...result,
          }
        }
        await duringExit?.({ master, server, controlPath })
        await closeServer(server)
        setImmediate(() => {
          if (masterCloseResult.stdout) master.stdout.end(masterCloseResult.stdout)
          if (masterCloseResult.stderr) master.stderr.end(masterCloseResult.stderr)
          master.emit('close', masterCloseResult.exitCode, masterCloseResult.signal)
        })
        return exitResult
      },
      probeControlProcessIdentity: (pid) => {
        identityProbeCount += 1
        duringIdentityProbe?.({ pid, master, identityProbeCount })
        if (probeControlProcessIdentity) return probeControlProcessIdentity(pid)
        if (pid !== masterPid) throw Object.assign(new Error('unexpected process'), { code: 'ESRCH' })
        return {
          pid,
          parentPid: 1,
          processGroupId: masterPid,
          startedAt: 'launcher-start',
          executable: launcherExecutable,
        }
      },
      killProcessGroup,
      probeProcessGroup,
    })
    return {
      channel,
      controlPath,
      async cleanup() {
        await channel.close()
        if (server.listening) await closeServer(server)
        rmSync(parent, { recursive: true, force: true })
      },
    }
  } catch (error) {
    try {
      await closeServer(server)
    } catch {}
    rmSync(parent, { recursive: true, force: true })
    throw error
  }
}

test('binds a distinct OpenSSH master child through the frozen sshpass launcher process group', async () => {
  const identities = new Map([
    [40101, {
      pid: 40101,
      parentPid: 1,
      processGroupId: 40101,
      startedAt: 'launcher-start',
      executable: 'sshpass',
    }],
    [40102, {
      pid: 40102,
      parentPid: 40101,
      processGroupId: 40101,
      startedAt: 'master-start',
      executable: 'ssh',
    }],
  ])
  const fixture = await openDefaultReadinessFixture({
    diagnostic: 'Master running (pid=40102)\r\n',
    launcherExecutable: 'sshpass',
    probeControlProcessIdentity(pid) {
      const identity = identities.get(pid)
      if (!identity) throw Object.assign(new Error('process not found'), { code: 'ESRCH' })
      return { ...identity }
    },
  })
  try {
    assert.equal(fixture.channel.readiness.launcherPid, 40101)
    assert.equal(fixture.channel.readiness.masterPid, 40102)
    assert.deepEqual(
      fixture.channel.readiness.masterIdentityBefore,
      fixture.channel.readiness.masterIdentityAfter,
    )
    assert.deepEqual(
      fixture.channel.readiness.launcherIdentityBefore,
      fixture.channel.readiness.launcherIdentityAfter,
    )
    assert.deepEqual(fixture.channel.readiness.ancestryBefore.map(({ pid }) => pid), [40102, 40101])
    assert.deepEqual(fixture.channel.readiness.ancestryBefore, fixture.channel.readiness.ancestryAfter)
    assert.ok(Object.isFrozen(fixture.channel.readiness.masterIdentityBefore))
    assert.ok(Object.isFrozen(fixture.channel.readiness.launcherIdentityBefore))
    assert.ok(Object.isFrozen(fixture.channel.readiness.ancestryBefore))
  } finally {
    await fixture.cleanup()
  }
})

test('fails closed on OpenSSH master group, ancestry, executable, birth, launcher, disappearance, and probe-shape drift', async () => {
  const launcher = {
    pid: 40101,
    parentPid: 1,
    processGroupId: 40101,
    startedAt: 'launcher-start',
    executable: 'sshpass',
  }
  const actualMaster = {
    pid: 40102,
    parentPid: 40101,
    processGroupId: 40101,
    startedAt: 'master-start',
    executable: 'ssh',
  }
  const cases = [
    {
      name: 'wrong pgid',
      expected: 'SSH_CONTROL_MASTER_GROUP_MISMATCH',
      probe(pid) {
        return pid === 40102 ? { ...actualMaster, processGroupId: 99999 } : launcher
      },
    },
    {
      name: 'broken ancestry',
      expected: 'SSH_CONTROL_MASTER_ANCESTRY_INVALID',
      probe(pid) {
        if (pid === 40102) return { ...actualMaster, parentPid: 40103 }
        if (pid === 40103) return { ...actualMaster, pid: 40103, parentPid: 0, executable: 'helper' }
        return launcher
      },
    },
    {
      name: 'unexpected executable',
      expected: 'SSH_CONTROL_MASTER_EXECUTABLE_MISMATCH',
      probe(pid) {
        return pid === 40102 ? { ...actualMaster, executable: 'not-ssh' } : launcher
      },
    },
    {
      name: 'pid reuse birth drift',
      expected: 'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
      masterProbeCount: 0,
      probe(pid) {
        if (pid === 40101) return launcher
        this.masterProbeCount += 1
        return {
          ...actualMaster,
          startedAt: this.masterProbeCount === 1 ? 'master-start' : 'reused-master-start',
        }
      },
    },
    {
      name: 'launcher replacement',
      expected: 'SSH_CONTROL_LAUNCHER_IDENTITY_CHANGED',
      launcherProbeCount: 0,
      probe(pid) {
        if (pid === 40102) return actualMaster
        this.launcherProbeCount += 1
        return {
          ...launcher,
          startedAt: this.launcherProbeCount === 1 ? 'launcher-start' : 'replacement-start',
        }
      },
    },
    {
      name: 'process disappearance',
      expected: 'SSH_PROCESS_IDENTITY_PROBE_FAILED',
      probe(pid) {
        if (pid === 40102) throw Object.assign(new Error('process disappeared'), { code: 'ESRCH' })
        return launcher
      },
    },
    {
      name: 'unknown probe field',
      expected: 'SSH_PROCESS_IDENTITY_INVALID',
      probe(pid) {
        return pid === 40102
          ? { ...actualMaster, command: 'must-not-be-serialized', credential: 'must-not-be-serialized' }
          : launcher
      },
    },
  ]

  for (const scenario of cases) {
    await assert.rejects(
      openDefaultReadinessFixture({
        diagnostic: 'Master running (pid=40102)\r\n',
        launcherExecutable: 'sshpass',
        probeControlProcessIdentity: scenario.probe.bind(scenario),
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, scenario.expected, scenario.name)
        const serialized = JSON.stringify(serializeCliError(primary))
        assert.equal(serialized.includes('must-not-be-serialized'), false)
        return true
      },
    )
  }
})

test('readiness failure cleans only the exact launcher-owned process group', async () => {
  const signals = []
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40102)\r\n',
      launcherExecutable: 'sshpass',
      probeControlProcessIdentity(pid) {
        if (pid === 40102) throw Object.assign(new Error('process disappeared'), { code: 'ESRCH' })
        return {
          pid: 40101,
          parentPid: 1,
          processGroupId: 40101,
          startedAt: 'launcher-start',
          executable: 'sshpass',
        }
      },
      killProcessGroup(pid, signal) { signals.push([pid, signal]) },
    }),
  )
  assert.deepEqual(signals, [[40101, 'SIGTERM']])
})

test('rejects a launcher that settles during the final master identity probe', async () => {
  const identities = new Map([
    [40101, {
      pid: 40101,
      parentPid: 1,
      processGroupId: 40101,
      startedAt: 'launcher-start',
      executable: 'sshpass',
    }],
    [40102, {
      pid: 40102,
      parentPid: 40101,
      processGroupId: 40102,
      startedAt: 'master-start',
      executable: 'ssh',
    }],
  ])
  let fixture
  let failure
  const signals = []
  try {
    fixture = await openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40102)\r\n',
      launcherExecutable: 'sshpass',
      probeControlProcessIdentity(pid) { return { ...identities.get(pid) } },
      duringIdentityProbe({ pid, master, identityProbeCount }) {
        if (pid === 40102 && identityProbeCount === 4) master.emit('close', 0, null)
      },
      killProcessGroup(pid, signal) { signals.push([pid, signal]) },
    })
  } catch (error) {
    failure = error instanceof AggregateError ? error.errors[0] : error
  } finally {
    if (fixture) await fixture.cleanup()
  }
  assert.equal(failure?.code, 'SSH_CONTROL_MASTER_EXIT')
  assert.deepEqual(signals, [[40102, 'SIGTERM'], [40101, 'SIGTERM']])
})

test('accepts only canonical LF or CRLF control-check diagnostics bound to the owned master and socket', async () => {
  for (const newline of ['\n', '\r\n']) {
    const diagnostic = `Master running (pid=40101)${newline}`
    const fixture = await openDefaultReadinessFixture({ diagnostic })
    try {
      assert.equal(fixture.channel.readiness.status, 'passed')
      assert.equal(fixture.channel.readiness.classification, 'control-master-ready')
      assert.equal(fixture.channel.readiness.masterPid, 40101)
      assert.equal(fixture.channel.readiness.masterPidBefore, 40101)
      assert.equal(fixture.channel.readiness.masterPidAfter, 40101)
      assert.deepEqual(fixture.channel.readiness.result, {
        status: 'passed',
        classification: 'control-check-readiness',
        exitCode: 0,
        signal: null,
        stdout: '',
        stderr: diagnostic,
        error: null,
        termination: null,
      })
      assert.deepEqual(
        fixture.channel.readiness.socketIdentityBefore,
        fixture.channel.readiness.socketIdentityAfter,
      )
      assert.ok(Object.isFrozen(fixture.channel.readiness))
      assert.ok(Object.isFrozen(fixture.channel.readiness.result))
      assert.ok(Object.isFrozen(fixture.channel.readiness.socketIdentityBefore))
      assert.ok(Object.isFrozen(fixture.channel.readiness.socketIdentityAfter))
    } finally {
      await fixture.cleanup()
    }
  }
})

test('accepts only canonical LF or CRLF control-exit acknowledgement plus the exact owned master disappearance', async () => {
  for (const newline of ['\n', '\r\n']) {
    const fixture = await openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      exitResult: {
        exitCode: 0,
        signal: null,
        stdout: '',
        stderr: `Exit request sent.${newline}`,
      },
      masterCloseResult: { exitCode: 255, signal: null, stdout: '', stderr: '' },
    })
    try {
      assert.deepEqual(await fixture.channel.close(), { status: 'passed', failures: [] })
    } finally {
      await fixture.cleanup()
    }
  }
})

test('rejects every noncanonical, failed, signalled, or lifecycle-tainted control-exit result', async () => {
  const cases = [
    { name: 'empty acknowledgement', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: '' } },
    { name: 'missing newline', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.' } },
    { name: 'bare CR', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\r' } },
    { name: 'prefix', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'warning: Exit request sent.\n' } },
    { name: 'suffix', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\nwarning\n' } },
    { name: 'duplicate', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\nExit request sent.\n' } },
    { name: 'ANSI', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: '\u001b[32mExit request sent.\u001b[0m\n' } },
    { name: 'stdout', exitResult: { exitCode: 0, signal: null, stdout: 'unexpected', stderr: 'Exit request sent.\n' } },
    { name: 'overflow', exitResult: { exitCode: 0, signal: null, stdout: '', stderr: `${'x'.repeat(128)}\n` } },
    { name: 'nonzero', exitResult: { exitCode: 23, signal: null, stdout: '', stderr: 'Exit request sent.\n' } },
    { name: 'signal', exitResult: { exitCode: null, signal: 'SIGTERM', stdout: '', stderr: 'Exit request sent.\n' } },
    {
      name: 'failed status without error',
      exitResult: { status: 'failed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
    },
    {
      name: 'termination',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n', error: null,
        termination: { status: 'passed', termSent: true, killSent: false, failures: [] },
      },
    },
    {
      name: 'timeout',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n',
        error: null, termination: null, timedOut: true,
      },
    },
    {
      name: 'cancelled',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n',
        error: null, termination: null, cancelled: true,
      },
    },
    {
      name: 'passed lifecycle record',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n',
        error: null, termination: null, lifecycleCleanup: { status: 'passed' },
      },
    },
    {
      name: 'unknown lifecycle record',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n',
        error: null, termination: null, lifecycleCleanup: { status: 'unknown' },
      },
    },
    {
      name: 'lifecycle failure',
      exitResult: {
        status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n', error: null,
        lifecycleCleanup: {
          status: 'failed',
          error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'owned process survived' },
        },
      },
    },
  ]
  for (const scenario of cases) {
    const fixture = await openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      exitResult: scenario.exitResult,
    })
    try {
      const close = await fixture.channel.close()
      assert.equal(close.status, 'failed', scenario.name)
      assert.equal(
        close.failures.some((failure) => serializeCliError(failure).cause?.sshPhase?.id === 'control-exit'),
        true,
        scenario.name,
      )
    } finally {
      await fixture.cleanup()
    }
  }
})

test('rejects a control-exit acknowledgement after frozen launcher or master identity drift', async () => {
  for (const driftPid of [40101, 40102]) {
    const identities = new Map([
      [40101, {
        pid: 40101, parentPid: 1, processGroupId: 40101,
        startedAt: 'launcher-start', executable: 'sshpass',
      }],
      [40102, {
        pid: 40102, parentPid: 40101, processGroupId: 40102,
        startedAt: 'master-start', executable: 'ssh',
      }],
    ])
    let drifted = false
    const fixture = await openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40102)\r\n',
      launcherExecutable: 'sshpass',
      exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
      probeControlProcessIdentity(pid) {
        const identity = identities.get(pid)
        return {
          ...identity,
          startedAt: drifted && pid === driftPid ? `${identity.startedAt}-reused` : identity.startedAt,
        }
      },
    })
    try {
      drifted = true
      const close = await fixture.channel.close()
      assert.equal(close.status, 'failed')
      assert.equal(close.failures.some(({ code }) => code === 'SSH_CONTROL_MASTER_IDENTITY_CHANGED'), true)
    } finally {
      await fixture.cleanup()
    }
  }
})

for (const scenario of [
  {
    name: 'launcher settled',
    expected: 'SSH_CONTROL_MASTER_EXIT',
    mutate({ master }) { master.emit('close', 0, null) },
  },
  {
    name: 'socket lost',
    expected: 'SSH_CONTROL_SOCKET_LOST',
    mutate({ controlPath }) { unlinkSync(controlPath) },
  },
  {
    name: 'socket replaced',
    expected: 'SSH_CONTROL_SOCKET_CHANGED',
    mutate({ controlPath, replacement }) {
      renameSync(controlPath, `${controlPath}.owned`)
      replacement.listen(controlPath)
    },
  },
]) {
  test(`rejects ${scenario.name} during the final pre-exit identity probe`, async () => {
    const identities = new Map([
      [40101, {
        pid: 40101, parentPid: 1, processGroupId: 40101,
        startedAt: 'launcher-start', executable: 'sshpass',
      }],
      [40102, {
        pid: 40102, parentPid: 40101, processGroupId: 40102,
        startedAt: 'master-start', executable: 'ssh',
      }],
    ])
    const replacement = net.createServer()
    let fixture
    let exitAttempted = false
    try {
      fixture = await openDefaultReadinessFixture({
        diagnostic: 'Master running (pid=40102)\r\n',
        launcherExecutable: 'sshpass',
        exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
        duringExit() { exitAttempted = true },
        probeControlProcessIdentity(pid) { return { ...identities.get(pid) } },
        duringIdentityProbe({ pid, master, identityProbeCount }) {
          if (pid === 40101 && identityProbeCount === 7) {
            scenario.mutate({ master, controlPath: fixture?.controlPath, replacement })
          }
        },
      })
      const close = await fixture.channel.close()
      assert.equal(close.status, 'failed', scenario.name)
      assert.equal(close.failures.some(({ code }) => code === scenario.expected), true, scenario.name)
      assert.equal(exitAttempted, false, scenario.name)
    } finally {
      if (fixture) await fixture.cleanup()
      if (replacement.listening) await closeServer(replacement)
    }
  })
}

test('rejects every unexpected master terminal or residual group after a canonical control-exit acknowledgement', async () => {
  const cases = [
    {
      name: 'unexpected master stdout',
      masterCloseResult: { exitCode: 255, signal: null, stdout: 'unexpected', stderr: '' },
    },
    {
      name: 'unexpected master stderr',
      masterCloseResult: { exitCode: 255, signal: null, stdout: '', stderr: 'warning\n' },
    },
    {
      name: 'unexpected master exit',
      masterCloseResult: { exitCode: 23, signal: null, stdout: '', stderr: '' },
    },
    {
      name: 'signalled master',
      masterCloseResult: { exitCode: null, signal: 'SIGTERM', stdout: '', stderr: '' },
    },
  ]
  for (const scenario of cases) {
    const fixture = await openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
      masterCloseResult: scenario.masterCloseResult,
    })
    try {
      const close = await fixture.channel.close()
      assert.equal(close.status, 'failed', scenario.name)
      assert.equal(
        close.failures.some((failure) => serializeCliError(failure).cause?.sshPhase?.id === 'control-master-close'),
        true,
        scenario.name,
      )
    } finally {
      await fixture.cleanup()
    }
  }

  let alive = true
  const fixture = await openDefaultReadinessFixture({
    diagnostic: 'Master running (pid=40101)\r\n',
    exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
    masterCloseResult: { exitCode: 255, signal: null, stdout: '', stderr: '' },
    probeProcessGroup: () => alive,
    killProcessGroup() {},
  })
  try {
    const close = await fixture.channel.close()
    assert.equal(close.status, 'failed')
    assert.equal(close.failures.some(({ code }) => code === 'SSH_PROCESS_GROUP_SURVIVED'), true)
  } finally {
    alive = false
    await fixture.cleanup()
  }
})

test('rejects and preserves a replacement ControlPath installed during control exit', async () => {
  const replacement = net.createServer()
  let replacementPath
  const fixture = await openDefaultReadinessFixture({
    diagnostic: 'Master running (pid=40101)\r\n',
    exitResult: { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' },
    masterCloseResult: { exitCode: 255, signal: null, stdout: '', stderr: '' },
    duringExit: async ({ server, controlPath }) => {
      await closeServer(server)
      replacementPath = controlPath
      await listen(replacement, controlPath)
    },
  })
  try {
    const close = await fixture.channel.close()
    assert.equal(close.status, 'failed')
    assert.equal(close.failures.some(({ code }) => code === 'SSH_CONTROL_SOCKET_CHANGED'), true)
    assert.equal(lstatSync(replacementPath).isSocket(), true)
  } finally {
    await closeServer(replacement)
    await fixture.cleanup()
  }
})

test('rejects every noncanonical or unbounded control-check diagnostic', async () => {
  const diagnostics = [
    '',
    'Master running (pid=40101)',
    'Master running (pid=40101)\r',
    ' Master running (pid=40101)\n',
    'Master running (pid=40101) \n',
    'Master running (pid=40101)\nextra\n',
    'warning\nMaster running (pid=40101)\n',
    'Master running (pid=40101)\nMaster running (pid=40101)\n',
    '\u001b[31mMaster running (pid=40101)\u001b[0m\n',
    'Master\trunning (pid=40101)\n',
    'Master running (pid=abc)\n',
    'Master running (pid=040101)\n',
    `Master running (pid=${'9'.repeat(256)})\n`,
  ]
  for (const diagnostic of diagnostics) {
    await assert.rejects(
      openDefaultReadinessFixture({ diagnostic }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID')
        const phase = serializeCliError(primary).cause.sshPhase
        assert.equal(phase.id, 'control-readiness-check')
        assert.equal(phase.result.error.code, 'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID')
        assert.equal(phase.result.status, 'failed')
        assert.equal(phase.result.stdout, '')
        assert.equal(phase.result.stderr, '')
        assert.equal(phase.result.termination.status, 'passed')
        return true
      },
    )
  }
})

test('rejects an unprovable diagnostic PID, launcher PID drift, lifecycle failure, and nonzero raw check results', async () => {
  await assert.rejects(
    openDefaultReadinessFixture({ diagnostic: 'Master running (pid=40102)\r\n' }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_PROCESS_IDENTITY_PROBE_FAILED',
  )
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      result: {
        status: 'passed',
        termination: {
          status: 'failed',
          error: { code: 'SSH_PROCESS_PROBE_FAILED', message: 'Control process group probe failed.' },
        },
      },
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_PROCESS_PROBE_FAILED',
  )
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      result: {
        status: 'passed',
        termination: { status: 'passed', termSent: true, killSent: false, failures: [] },
      },
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
  )
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      duringCheck: ({ master }) => { master.pid = 40103 },
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_CONTROL_MASTER_PID_CHANGED',
  )
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      result: {
        status: 'failed',
        lifecycleCleanup: {
          status: 'failed',
          error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'Owned descendant survived.' },
        },
      },
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_PROCESS_GROUP_SURVIVED',
  )
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      result: { exitCode: 23 },
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'REMOTE_EXIT',
  )
})

test('rejects a ControlPath socket replacement during readiness proof', async () => {
  const replacement = net.createServer()
  try {
    await assert.rejects(
      openDefaultReadinessFixture({
        diagnostic: 'Master running (pid=40101)\r\n',
        duringCheck: async ({ server, controlPath }) => {
          await closeServer(server)
          await listen(replacement, controlPath)
        },
      }),
      (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_CONTROL_SOCKET_CHANGED',
    )
  } finally {
    try {
      await closeServer(replacement)
    } catch {}
  }
})

test('rejects a lost ControlPath socket during readiness proof', async () => {
  await assert.rejects(
    openDefaultReadinessFixture({
      diagnostic: 'Master running (pid=40101)\r\n',
      duringCheck: async ({ server }) => closeServer(server),
    }),
    (error) => (error instanceof AggregateError ? error.errors[0] : error).code === 'SSH_CONTROL_SOCKET_LOST',
  )
})

test('creates one authenticated control master, reuses it, and closes it explicitly', async () => {
  const spawns = []
  const controlOperations = []
  const master = fakeChild(4101)
  const spawnProcess = (executable, args, options) => {
    const child = spawns.length === 0 ? master : fakeChild(4101 + spawns.length)
    spawns.push({ executable, args, options, child })
    if (spawns.length > 1) {
      setImmediate(() => child.emit('close', 0, null))
    }
    return child
  }

  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-run/ssh-control.sock',
    master: {
      executable: '/opt/homebrew/bin/sshpass',
      args: ['-e', '/usr/bin/ssh', '-M', '-N', '-S', '/private/tmp/icon-edge-upload-run/ssh-control.sock', 'admin@192.0.2.1'],
      env: { SSHPASS: 'admin' },
    },
    session: {
      executable: '/usr/bin/ssh',
      args: ['-S', '/private/tmp/icon-edge-upload-run/ssh-control.sock', 'admin@192.0.2.1'],
      env: {},
    },
    commandTimeoutMs: 1_000,
    terminationGraceMs: 25,
  }, {
    spawnProcess,
    waitForControlReady: async () => {},
    runControlOperation: async (operation) => {
      controlOperations.push(operation)
      if (operation === 'exit') setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    removeControlSocket: () => {},
  })

  assert.equal((await channel.run('/usr/bin/true')).status, 'passed')
  assert.equal((await channel.run('/usr/bin/printf second')).status, 'passed')
  assert.deepEqual(await channel.close(), { status: 'passed', failures: [] })

  assert.equal(spawns.length, 3)
  assert.equal(spawns.filter(({ executable }) => executable.includes('sshpass')).length, 1)
  assert.equal(spawns[1].executable, '/usr/bin/ssh')
  assert.equal(spawns[2].executable, '/usr/bin/ssh')
  assert.ok(spawns.slice(1).every(({ args }) => args.includes('/private/tmp/icon-edge-upload-run/ssh-control.sock')))
  assert.ok(spawns.slice(1).every(({ options }) => !('SSHPASS' in options.env)))
  assert.deepEqual(controlOperations, ['exit'])
})

test('times out a connected command and terminates its exact process group with TERM then KILL', async () => {
  const master = fakeChild(4201)
  const remote = fakeChild(4202)
  const signals = []
  let remoteAlive = true
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-timeout/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 20,
    terminationGraceMs: 10,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(pid, signal) {
      signals.push({ pid, signal })
      if (signal === 'SIGKILL') {
        remoteAlive = false
        setImmediate(() => remote.emit('close', null, 'SIGKILL'))
      }
    },
    probeProcessGroup: (pid) => pid === remote.pid && remoteAlive,
    removeControlSocket: () => {},
  })

  const result = await channel.run('/usr/bin/hang')

  assert.equal(result.status, 'failed')
  assert.equal(result.error.code, 'SSH_COMMAND_TIMEOUT')
  assert.equal(result.timedOut, true)
  assert.equal(result.signal, 'SIGKILL')
  assert.deepEqual(signals, [
    { pid: 4202, signal: 'SIGTERM' },
    { pid: 4202, signal: 'SIGKILL' },
  ])
  assert.deepEqual(result.termination, {
    status: 'passed',
    termSent: true,
    killSent: true,
    graceMs: 10,
    reapMs: 2_000,
    failures: [],
  })
  await channel.close()
})

test('keeps authentication, host-key, channel, remote exit, stderr, and signal failures distinct', async () => {
  const master = fakeChild(4301)
  const outcomes = [
    { exitCode: 255, signal: null, stderr: 'admin@192.0.2.1: Permission denied (publickey,password,keyboard-interactive).\n' },
    { exitCode: 255, signal: null, stderr: 'Host key verification failed.\n' },
    { exitCode: 255, signal: null, stderr: '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\n' },
    { exitCode: 255, signal: null, stderr: 'mux_client_request_session: master session id: 2\n' },
    { exitCode: 23, signal: null, stderr: 'remote verifier failed\n' },
    { exitCode: 0, signal: null, stderr: 'unexpected warning\n' },
    { exitCode: null, signal: 'SIGTERM', stderr: '' },
  ]
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-classification/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 1_000,
    terminationGraceMs: 10,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      if (spawnCount === 1) return master
      const child = fakeChild(4300 + spawnCount)
      const outcome = outcomes[spawnCount - 2]
      setImmediate(() => {
        child.stderr.end(outcome.stderr)
        child.emit('close', outcome.exitCode, outcome.signal)
      })
      return child
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    removeControlSocket: () => {},
  })

  const codes = []
  for (const index of outcomes.keys()) {
    codes.push((await channel.run(`/usr/bin/command-${index}`)).error.code)
  }
  assert.deepEqual(codes, [
    'SSH_AUTH_FAILED',
    'SSH_HOST_KEY_MISMATCH',
    'SSH_HOST_KEY_MISMATCH',
    'SSH_CHANNEL_LOST',
    'REMOTE_EXIT',
    'REMOTE_STDERR',
    'SSH_SIGNAL',
  ])
  await channel.close()
})

test('caller cancellation terminates the command process group and clears the KILL grace', async () => {
  const master = fakeChild(4401)
  const remote = fakeChild(4402)
  const signals = []
  let remoteAlive = true
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-cancel/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 20,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(pid, signal) {
      signals.push({ pid, signal })
      if (signal === 'SIGTERM') {
        remoteAlive = false
        setImmediate(() => remote.emit('close', null, 'SIGTERM'))
      }
    },
    probeProcessGroup: (pid) => pid === remote.pid && remoteAlive,
    removeControlSocket: () => {},
  })
  const controller = new AbortController()
  const running = channel.run('/usr/bin/wait', { signal: controller.signal })
  controller.abort(new Error('caller stopped transaction'))

  const result = await running

  assert.equal(result.status, 'failed')
  assert.equal(result.error.code, 'SSH_COMMAND_CANCELLED')
  assert.equal(result.cancelled, true)
  assert.deepEqual(signals, [{ pid: 4402, signal: 'SIGTERM' }])
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(signals, [{ pid: 4402, signal: 'SIGTERM' }])
  await channel.close()
})

test('close terminates and awaits every active command descendant before closing the master', async () => {
  const master = fakeChild(4501)
  const remote = fakeChild(4502)
  const events = []
  let remoteAlive = true
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-close/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 500,
    terminationGraceMs: 20,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      events.push('master-exit')
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(pid, signal) {
      events.push(`${signal}:${pid}`)
      if (signal === 'SIGTERM') setImmediate(() => {
        remoteAlive = false
        events.push('remote-close')
        remote.emit('close', null, 'SIGTERM')
      })
    },
    probeProcessGroup: (pid) => pid === remote.pid && remoteAlive,
    removeControlSocket: () => events.push('socket-remove'),
  })

  const running = channel.run('/usr/bin/wait')
  const closed = await channel.close()
  const result = await running

  assert.equal(result.error.code, 'SSH_CHANNEL_CLOSED')
  assert.deepEqual(closed, { status: 'passed', failures: [] })
  assert.deepEqual(events, [
    'SIGTERM:4502',
    'remote-close',
    'master-exit',
  ])
})

test('post-KILL cleanup is bounded even when the child never emits close', async () => {
  const master = fakeChild(4601)
  const remote = fakeChild(4602)
  let alive = true
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-no-close/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 10,
    terminationGraceMs: 5,
    killReapTimeoutMs: 5,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(_pid, signal) {
      if (signal === 'SIGKILL') alive = false
    },
    probeProcessGroup: () => alive,
    removeControlSocket: () => {},
  })

  const result = await channel.run('/usr/bin/no-close')

  assert.equal(result.error.code, 'SSH_COMMAND_TIMEOUT')
  assert.equal(result.signal, 'SIGKILL')
  assert.equal(result.termination.status, 'passed')
  assert.deepEqual(result.termination.failures, [])
  await channel.close()
})

test('kill and probe failures are contained as bounded cleanup evidence', async () => {
  const master = fakeChild(4701)
  const remote = fakeChild(4702)
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-kill-failure/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 10,
    terminationGraceMs: 5,
    killReapTimeoutMs: 5,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup() {
      throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
    },
    probeProcessGroup: (pid) => pid === remote.pid,
    removeControlSocket: () => {},
  })

  const result = await channel.run('/usr/bin/unkillable-fake')

  assert.equal(result.error.code, 'SSH_COMMAND_TIMEOUT')
  assert.equal(result.termination.status, 'failed')
  assert.deepEqual(
    result.termination.failures.map(({ code, systemCode }) => ({ code, systemCode })),
    [
      { code: 'SSH_PROCESS_SIGNAL_FAILED', systemCode: 'EPERM' },
      { code: 'SSH_PROCESS_SIGNAL_FAILED', systemCode: 'EPERM' },
      { code: 'SSH_PROCESS_GROUP_SURVIVED', systemCode: null },
    ],
  )
  await channel.close()
})

test('close records a fulfilled active termination failure before master cleanup', async () => {
  const master = fakeChild(4751)
  const remote = fakeChild(4752)
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-close-active-failure/control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'control.sock'], env: {} },
    commandTimeoutMs: 500,
    terminationGraceMs: 5,
    killReapTimeoutMs: 5,
    closeTimeoutMs: 20,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup() {
      throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
    },
    probeProcessGroup: (pid) => pid === remote.pid,
  })

  const running = channel.run('/usr/bin/unkillable')
  const close = await channel.close()
  await running

  assert.equal(close.status, 'failed')
  assert.deepEqual(
    close.failures.map(({ code }) => code),
    ['SSH_PROCESS_SIGNAL_FAILED', 'SSH_PROCESS_SIGNAL_FAILED', 'SSH_PROCESS_GROUP_SURVIVED'],
  )
})

test('owns stdin EPIPE before the first archive byte and cleans the command group', async () => {
  const master = fakeChild(4801)
  const remote = fakeChild(4802)
  let listenersAtFirstWrite
  remote.stdin = new Writable({
    write(_chunk, _encoding, callback) {
      listenersAtFirstWrite = remote.stdin.listenerCount('error')
      callback(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
    },
  })
  let spawnCount = 0
  let remoteAlive = true
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-epipe/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 10,
    killReapTimeoutMs: 10,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(_pid, signal) {
      if (signal === 'SIGTERM') {
        remoteAlive = false
        setImmediate(() => remote.emit('close', 255, null))
      }
    },
    probeProcessGroup: (pid) => pid === remote.pid && remoteAlive,
    removeControlSocket: () => {},
  })

  const result = await channel.run('/bin/cat', {
    input: Readable.from(Buffer.from('gzip-bytes')),
  })

  assert.ok(listenersAtFirstWrite >= 1)
  assert.equal(result.error.code, 'EPIPE')
  assert.equal(result.termination.status, 'passed')
  await channel.close()
})

test('never-settling input pipe is aborted within a bound and returned as lifecycle failure', async () => {
  const master = fakeChild(4821)
  const remote = fakeChild(4822)
  class StubbornReadable extends Readable {
    _read() {}
    _destroy(_error, _callback) {}
  }
  const input = new StubbornReadable()
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: `/private/tmp/icon-edge-upload-pipe-timeout-${process.pid}/control.sock`,
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 5,
    killReapTimeoutMs: 5,
    closeTimeoutMs: 20,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      if (spawnCount === 1) return master
      setImmediate(() => remote.emit('close', 0, null))
      return remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    probeProcessGroup: () => false,
  })

  const result = await channel.run('/bin/cat', { input })

  assert.equal(result.status, 'failed')
  assert.equal(result.error.code, 'SSH_PIPE_CLEANUP_TIMEOUT')
  assert.equal(result.lifecycleCleanup.failures[0].code, 'SSH_PIPE_CLEANUP_TIMEOUT')
  assert.equal(result.lifecycleCleanup.failures[1].code, 'SSH_PIPE_ABORT_REAP_TIMEOUT')
  assert.equal(input.destroyed, true)
  for (const eventName of ['close', 'error', 'end', 'finish']) {
    assert.equal(input.listenerCount(eventName), 0, `input retained ${eventName} listeners`)
    assert.equal(remote.stdin.listenerCount(eventName), 0, `stdin retained ${eventName} listeners`)
  }
  assert.equal(remote.stdin.destroyed, true)
  assert.deepEqual(await channel.close(), { status: 'passed', failures: [] })
})

test('contains a synchronous remote spawn failure and still closes the channel', async () => {
  const master = fakeChild(4851)
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-spawn-failure/ssh-control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 10,
    killReapTimeoutMs: 10,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      if (spawnCount === 1) return master
      throw Object.assign(new Error('spawn failed'), { code: 'ENOENT' })
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    removeControlSocket: () => {},
  })

  const running = channel.run('/usr/bin/true')
  const closing = channel.close()

  assert.equal((await running).error.code, 'ENOENT')
  assert.deepEqual(await closing, { status: 'passed', failures: [] })
})

test('contains a synchronous post-spawn setup failure and still cleans child, master, and root', async () => {
  const master = fakeChild(4871)
  const remote = fakeChild(4872)
  const signals = []
  let spawnCount = 0
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-setup-failure/control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 10,
    killReapTimeoutMs: 10,
  }, {
    spawnProcess: () => {
      spawnCount += 1
      return spawnCount === 1 ? master : remote
    },
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => master.emit('close', 0, null))
      return { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\n' }
    },
    killProcessGroup(pid, signal) {
      signals.push({ pid, signal })
      if (pid === remote.pid && signal === 'SIGTERM') setImmediate(() => remote.emit('close', null, 'SIGTERM'))
    },
    probeProcessGroup: () => false,
  })
  const options = {}
  Object.defineProperty(options, 'input', {
    get() { throw Object.assign(new Error('pipeline setup failed'), { code: 'PIPE_SETUP_FAILED' }) },
  })

  const running = channel.run('/bin/cat', options)
  const closing = channel.close()
  const result = await running

  assert.equal(result.error.code, 'PIPE_SETUP_FAILED')
  assert.equal(result.lifecycleCleanup.termination.status, 'passed')
  assert.deepEqual(await closing, { status: 'passed', failures: [] })
  assert.deepEqual(signals, [{ pid: 4872, signal: 'SIGTERM' }])
})

test('does not delete an unproven same-uid socket after control-check stderr', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'icon-issue45-unproven-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const master = fakeChild(4881)
  const unrelated = net.createServer()
  let listening
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
        session: { executable: 'ssh', args: ['-S', controlPath], env: {} },
        connectReadyTimeoutMs: 200,
        commandTimeoutMs: 100,
        terminationGraceMs: 5,
        killReapTimeoutMs: 5,
        closeTimeoutMs: 5,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => {
          listening ??= listen(unrelated, controlPath)
          return master
        },
        runControlOperation: async () => {
          await listening
          return { exitCode: 0, signal: null, stdout: '', stderr: 'unexpected check diagnostic\n' }
        },
        probeControlProcessIdentity: () => ({
          pid: 4881,
          parentPid: 1,
          processGroupId: 4881,
          startedAt: 'launcher-start',
          executable: 'sshpass',
        }),
        probeProcessGroup: () => false,
      }),
      (error) => {
        assert.equal(error.name, 'AggregateError')
        assert.equal(error.errors[0].code, 'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID')
        assert.equal(error.errors[1].code, 'SSH_CONTROL_SOCKET_UNPROVEN')
        assert.deepEqual(serializeCliError(error).errors[0].cause.sshPhase, {
          id: 'control-readiness-check',
          result: {
            status: 'failed',
            exitCode: null,
            signal: null,
            stdout: '',
            stderr: '',
            error: {
              code: 'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
              message: 'SSH control check diagnostic is not canonical.',
            },
            termination: {
              status: 'passed',
              termSent: false,
              killSent: false,
              graceMs: 5,
              reapMs: 5,
              failures: [],
            },
          },
        })
        return true
      },
    )
    await listening
    assert.equal(lstatSync(controlPath).isSocket(), true)
  } finally {
    await closeServer(unrelated)
    rmSync(parent, { recursive: true, force: true })
  }
})

test('revalidates the frozen socket before run and never moves or deletes a replacement', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'icon-issue45-replacement-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const master = fakeChild(4891)
  const original = net.createServer()
  const replacement = net.createServer()
  let originalReady
  let spawnCount = 0
  try {
    const channel = await createTartSshControlChannel({
      controlRoot,
      controlPath,
      master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
      session: { executable: 'ssh', args: ['-S', controlPath], env: {} },
      commandTimeoutMs: 100,
      terminationGraceMs: 5,
      killReapTimeoutMs: 5,
      closeTimeoutMs: 5,
    }, {
      spawnProcess: () => {
        spawnCount += 1
        if (spawnCount === 1) {
          originalReady = listen(original, controlPath)
          return master
        }
        return fakeChild(4891 + spawnCount)
      },
      waitForControlReady: async () => {
        await originalReady
        const metadata = lstatSync(controlPath)
        return { dev: metadata.dev, ino: metadata.ino }
      },
      probeProcessGroup: () => false,
    })
    await closeServer(original)
    await listen(replacement, controlPath)
    const replacementIdentity = lstatSync(controlPath)

    const result = await channel.run('/usr/bin/true')
    const close = await channel.close()

    assert.equal(result.error.code, 'SSH_CONTROL_SOCKET_CHANGED')
    assert.equal(spawnCount, 1)
    assert.equal(close.status, 'failed')
    assert.ok(close.failures.some(({ code }) => code === 'SSH_CONTROL_SOCKET_CHANGED'))
    const after = lstatSync(controlPath)
    assert.deepEqual(
      { dev: after.dev, ino: after.ino },
      { dev: replacementIdentity.dev, ino: replacementIdentity.ino },
    )
  } finally {
    await closeServer(replacement)
    rmSync(parent, { recursive: true, force: true })
  }
})

test('records noncanonical control-exit acknowledgement and graceful master terminal failure before cleanup', async () => {
  const master = fakeChild(4899)
  const channel = await createTartSshControlChannel({
    controlPath: '/private/tmp/icon-edge-upload-close-diagnostics/control.sock',
    master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
    session: { executable: 'ssh', args: ['-S', 'control.sock'], env: {} },
    commandTimeoutMs: 100,
    terminationGraceMs: 5,
    killReapTimeoutMs: 5,
    closeTimeoutMs: 20,
  }, {
    spawnProcess: () => master,
    waitForControlReady: async () => {},
    runControlOperation: async () => {
      setImmediate(() => {
        master.stderr.end('master close diagnostic\n')
        master.emit('close', 23, null)
      })
      return { exitCode: 0, signal: null, stdout: '', stderr: 'control exit diagnostic\n' }
    },
    probeProcessGroup: () => false,
  })

  const close = await channel.close()

  assert.equal(close.status, 'failed')
  assert.deepEqual(close.failures.map(({ code }) => code), ['SSH_CONTROL_EXIT_ACK_INVALID', 'REMOTE_EXIT'])
  assert.deepEqual(
    close.failures.map((failure) => serializeCliError(failure).cause.sshPhase.id),
    ['control-exit', 'control-master-close'],
  )
  assert.equal(serializeCliError(close.failures[0]).cause.sshPhase.result.stderr, 'control exit diagnostic\n')
  assert.equal(serializeCliError(close.failures[1]).cause.sshPhase.result.exitCode, 23)
})

test('classifies control-master authentication and host-key failures before channel readiness', async () => {
  let failureIndex = 0
  const createFailure = async ({ exitCode, stderr }) => {
    const master = fakeChild(4900 + exitCode)
    setImmediate(() => {
      master.stderr.end(stderr)
      master.emit('close', exitCode, null)
    })
    return createTartSshControlChannel({
      controlPath: `/private/tmp/icon-edge-upload-create-${process.pid}-${exitCode}-${failureIndex += 1}/control.sock`,
      master: { executable: 'sshpass', args: ['ssh-master'], env: { SSHPASS: 'admin' } },
      session: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
      control: { executable: 'ssh', args: ['-S', 'ssh-control.sock'], env: {} },
      connectReadyTimeoutMs: 50,
      commandTimeoutMs: 100,
      terminationGraceMs: 5,
      killReapTimeoutMs: 5,
      closeTimeoutMs: 5,
      pollIntervalMs: 1,
    }, {
      spawnProcess: () => master,
      removeControlSocket: () => {},
    })
  }

  await assert.rejects(
    createFailure({ exitCode: 5, stderr: 'Permission denied, please try again.\n' }),
    (error) => {
      assert.equal(error.code, 'SSH_AUTH_FAILED')
      assert.deepEqual(serializeCliError(error).cause.sshPhase, {
        id: 'control-master',
        result: {
          status: 'failed',
          exitCode: 5,
          signal: null,
          stdout: '',
          stderr: 'Permission denied, please try again.\n',
          error: {
            code: 'SSH_AUTH_FAILED',
            message: 'SSH authentication failed.',
          },
          termination: {
            status: 'passed',
            termSent: false,
            killSent: false,
            graceMs: 5,
            reapMs: 5,
            failures: [],
          },
        },
      })
      return true
    },
  )
  await assert.rejects(
    createFailure({ exitCode: 255, stderr: 'Host key verification failed.\n' }),
    (error) => error.code === 'SSH_HOST_KEY_MISMATCH',
  )
})
