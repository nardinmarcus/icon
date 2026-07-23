import { spawn } from 'node:child_process'
import { lstatSync, mkdirSync, rmSync, rmdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pipeline } from 'node:stream/promises'
import { createSshPhaseError, withSshPhaseTerminalResult } from './cli-error.mjs'

const DEFAULT_LIMITS = Object.freeze({
  connectReadyTimeoutMs: 20_000,
  commandTimeoutMs: 120_000,
  terminationGraceMs: 2_000,
  killReapTimeoutMs: 2_000,
  closeTimeoutMs: 5_000,
  pollIntervalMs: 25,
})

function protocolError(code, message, cause) {
  const error = new Error(message, cause === undefined ? undefined : { cause })
  error.name = code
  error.code = code
  return error
}

function normalizeConfig(config) {
  if (!config || typeof config !== 'object') {
    throw protocolError('SSH_CONTROL_CONFIG_INVALID', 'A Tart SSH control configuration is required.')
  }
  if (typeof config.controlPath !== 'string' || !config.controlPath.startsWith('/')) {
    throw protocolError('SSH_CONTROL_CONFIG_INVALID', 'controlPath must be absolute.')
  }
  const controlRoot = config.controlRoot ?? path.dirname(config.controlPath)
  if (
    typeof controlRoot !== 'string'
    || !controlRoot.startsWith('/')
    || path.dirname(config.controlPath) !== controlRoot
  ) {
    throw protocolError('SSH_CONTROL_CONFIG_INVALID', 'controlRoot must be the direct parent of controlPath.')
  }
  for (const key of ['master', 'session']) {
    const command = config[key]
    if (
      !command
      || typeof command.executable !== 'string'
      || !Array.isArray(command.args)
      || !command.args.every((argument) => typeof argument === 'string')
      || !command.env
      || typeof command.env !== 'object'
    ) {
      throw protocolError('SSH_CONTROL_CONFIG_INVALID', `${key} command is invalid.`)
    }
  }
  const normalized = { ...DEFAULT_LIMITS, ...config, controlRoot }
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (!Number.isSafeInteger(normalized[key]) || normalized[key] <= 0 || normalized[key] > 300_000) {
      throw protocolError('SSH_CONTROL_CONFIG_INVALID', `${key} must be a bounded positive integer.`)
    }
  }
  return normalized
}

function collectChild(child) {
  const stdoutChunks = []
  const stderrChunks = []
  let settled = false
  let terminalResult
  let resolveTerminal
  const terminal = new Promise((resolve) => {
    resolveTerminal = resolve
  })
  const finish = (value) => {
    if (settled) return
    settled = true
    terminalResult = value
    resolveTerminal(value)
  }
  const onError = (error) => finish({ error, exitCode: null, signal: null })
  const onClose = (exitCode, signal) => finish({ error: null, exitCode, signal })
  child.stdout.on('data', (chunk) => stdoutChunks.push(Buffer.from(chunk)))
  child.stderr.on('data', (chunk) => stderrChunks.push(Buffer.from(chunk)))
  child.once('error', onError)
  child.once('close', onClose)
  return {
    terminal,
    get settled() { return settled },
    get terminalResult() { return terminalResult },
    output() {
      return {
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      }
    },
    settleWithoutClose(signal = null) {
      child.stdin?.destroy()
      child.stdout?.destroy()
      child.stderr?.destroy()
      finish({ error: null, exitCode: null, signal })
    },
  }
}

async function waitBounded(promise, timeoutMs) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ settled: false }), timeoutMs)
  })
  const result = await Promise.race([
    promise.then((value) => ({ settled: true, value })),
    timeout,
  ])
  clearTimeout(timer)
  return result
}

function sleep(timeoutMs) {
  return new Promise((resolve) => setTimeout(resolve, timeoutMs))
}

function listenerSnapshot(emitter) {
  if (
    typeof emitter?.eventNames !== 'function'
    || typeof emitter?.rawListeners !== 'function'
  ) return null
  const snapshot = new Map()
  for (const eventName of emitter.eventNames()) {
    snapshot.set(eventName, [...emitter.rawListeners(eventName)])
  }
  return snapshot
}

function listenersAddedSince(emitter, snapshot) {
  if (
    !snapshot
    || typeof emitter?.eventNames !== 'function'
    || typeof emitter?.rawListeners !== 'function'
  ) return []
  const additions = []
  for (const eventName of emitter.eventNames()) {
    const baseline = [...(snapshot.get(eventName) ?? [])]
    for (const listener of emitter.rawListeners(eventName)) {
      const baselineIndex = baseline.indexOf(listener)
      if (baselineIndex >= 0) {
        baseline.splice(baselineIndex, 1)
      } else {
        additions.push({ emitter, eventName, listener })
      }
    }
  }
  return additions
}

function detachOwnedListeners(ownedListeners) {
  for (const { emitter, eventName, listener } of ownedListeners) {
    emitter.removeListener(eventName, listener)
  }
}

async function waitForProcessGroupExit(probeProcessGroup, pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (true) {
    if (!probeProcessGroup(pid)) return true
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    await sleep(Math.min(25, remaining))
  }
}

function defaultKillProcessGroup(pid, signal) {
  process.kill(-pid, signal)
}

function defaultProbeProcessGroup(pid) {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    if (error?.code === 'ESRCH') return false
    throw error
  }
}

function cleanupFailure(code, message, error) {
  return {
    code,
    message,
    systemCode: typeof error?.code === 'string' ? error.code : null,
  }
}

function spawnOwnedProcess(command, dependencies, label) {
  const spawnProcess = dependencies.spawnProcess ?? spawn
  const child = spawnProcess(command.executable, [...command.args], {
    detached: true,
    env: command.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const state = collectChild(child)
  const pid = child.pid
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    state.settleWithoutClose(null)
    throw protocolError('SSH_PROCESS_OWNERSHIP_FAILED', `${label} did not expose an owned process-group id.`)
  }
  const killProcessGroup = dependencies.killProcessGroup ?? defaultKillProcessGroup
  const probeProcessGroup = dependencies.probeProcessGroup ?? defaultProbeProcessGroup
  let terminationPromise

  const sendSignal = (signal, failures) => {
    try {
      killProcessGroup(pid, signal)
      return true
    } catch (error) {
      if (error?.code === 'ESRCH') return false
      failures.push(cleanupFailure(
        'SSH_PROCESS_SIGNAL_FAILED',
        `${label} process group rejected ${signal}.`,
        error,
      ))
      return false
    }
  }

  const terminate = ({ graceMs, reapMs }) => {
    if (terminationPromise) return terminationPromise
    terminationPromise = (async () => {
      const failures = []
      const termSent = sendSignal('SIGTERM', failures)
      let groupGone = false
      try {
        groupGone = await waitForProcessGroupExit(probeProcessGroup, pid, graceMs)
      } catch (error) {
        failures.push(cleanupFailure(
          'SSH_PROCESS_PROBE_FAILED',
          `${label} process group could not be checked after TERM.`,
          error,
        ))
      }
      let killSent = false
      if (!groupGone) {
        killSent = sendSignal('SIGKILL', failures)
        try {
          groupGone = await waitForProcessGroupExit(probeProcessGroup, pid, reapMs)
        } catch (error) {
          failures.push(cleanupFailure(
            'SSH_PROCESS_PROBE_FAILED',
            `${label} process group could not be checked after KILL.`,
            error,
          ))
        }
      }
      if (!groupGone) {
        failures.push(cleanupFailure(
          'SSH_PROCESS_GROUP_SURVIVED',
          `${label} process group survived bounded TERM/KILL cleanup.`,
        ))
      }
      if (!state.settled) {
        await waitBounded(state.terminal, reapMs)
      }
      if (!state.settled) {
        state.settleWithoutClose(killSent ? 'SIGKILL' : (termSent ? 'SIGTERM' : null))
      }
      return {
        status: failures.length === 0 ? 'passed' : 'failed',
        termSent,
        killSent,
        graceMs,
        reapMs,
        failures,
      }
    })()
    return terminationPromise
  }

  const processGroupAlive = () => probeProcessGroup(pid)

  return { child, pid, state, terminate, processGroupAlive }
}

function sshExitFailure(exitCode, stderr) {
  if (
    exitCode === 255
    && /(?:^|\n)(?:Permission denied, please try again\.|[^\n]+: Permission denied \(publickey,password,keyboard-interactive\)\.)(?:\n|$)/.test(stderr)
  ) {
    return { code: 'SSH_AUTH_FAILED', message: 'SSH authentication failed.' }
  }
  if (
    exitCode === 255
    && /(?:Host key verification failed\.|WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!)/.test(stderr)
  ) {
    return { code: 'SSH_HOST_KEY_MISMATCH', message: 'SSH host-key verification failed.' }
  }
  if (exitCode === 255) {
    return { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' }
  }
  return { code: 'REMOTE_EXIT', message: `Remote command exited with ${exitCode ?? 'unknown'}.` }
}

function commandResult(terminal, output) {
  if (terminal.error) {
    return {
      status: 'failed',
      exitCode: 1,
      signal: null,
      ...output,
      error: {
        code: terminal.error.code ?? 'SSH_SPAWN_FAILED',
        message: terminal.error.message,
      },
    }
  }
  if (terminal.signal) {
    return {
      status: 'failed',
      exitCode: 1,
      signal: terminal.signal,
      ...output,
      error: { code: 'SSH_SIGNAL', message: `SSH command terminated by ${terminal.signal}.` },
    }
  }
  if (terminal.exitCode !== 0) {
    return {
      status: 'failed',
      exitCode: terminal.exitCode ?? 1,
      signal: null,
      ...output,
      error: sshExitFailure(terminal.exitCode, output.stderr),
    }
  }
  if (output.stderr !== '') {
    return {
      status: 'failed',
      exitCode: 1,
      signal: null,
      ...output,
      error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
    }
  }
  return { status: 'passed', exitCode: 0, signal: null, ...output, error: null }
}

function attachLifecycleFailure(original, error, termination = null, failures = []) {
  return {
    ...original,
    status: 'failed',
    exitCode: original.exitCode === 0 ? 1 : original.exitCode,
    error: original.error ?? error,
    lifecycleCleanup: {
      status: 'failed',
      error,
      termination,
      failures,
      command: original,
    },
  }
}

async function finalizeOwnedTerminal(owned, terminal, output, config, normalize = commandResult) {
  const original = normalize(terminal, output)
  let residualAlive = false
  let probeError
  try {
    residualAlive = owned.processGroupAlive()
  } catch (error) {
    probeError = error
    residualAlive = true
  }
  if (!residualAlive) return original
  const cleanup = await owned.terminate({
    graceMs: config.terminationGraceMs,
    reapMs: config.killReapTimeoutMs,
  })
  const lifecycleError = {
    code: probeError ? 'SSH_PROCESS_PROBE_FAILED' : 'SSH_PROCESS_GROUP_SURVIVED',
    message: probeError
      ? 'Owned process-group liveness could not be verified after wrapper exit.'
      : 'Owned wrapper exited while a descendant survived.',
  }
  return attachLifecycleFailure(original, lifecycleError, cleanup)
}

function controlMasterResult(terminal, output) {
  if (
    terminal.exitCode === 5
    || /(?:^|\n)Permission denied, please try again\.(?:\n|$)/.test(output.stderr)
  ) {
    return {
      status: 'failed',
      exitCode: terminal.exitCode ?? 1,
      signal: terminal.signal,
      ...output,
      error: { code: 'SSH_AUTH_FAILED', message: 'SSH authentication failed.' },
    }
  }
  if (terminal.exitCode === 6 || terminal.exitCode === 7) {
    return {
      status: 'failed',
      exitCode: terminal.exitCode,
      signal: terminal.signal,
      ...output,
      error: { code: 'SSH_HOST_KEY_MISMATCH', message: 'SSH host-key verification failed.' },
    }
  }
  return commandResult(terminal, output)
}

function readPathIdentity(targetPath, expectedType) {
  try {
    const metadata = lstatSync(targetPath)
    const expected = expectedType === 'socket' ? metadata.isSocket() : metadata.isDirectory()
    if (metadata.isSymbolicLink() || !expected) {
      throw protocolError(
        expectedType === 'socket' ? 'SSH_CONTROL_SOCKET_INVALID' : 'SSH_CONTROL_ROOT_INVALID',
        expectedType === 'socket'
          ? 'Control path is not an owned Unix socket.'
          : 'Control root is not an owned real directory.',
      )
    }
    if (typeof process.getuid === 'function' && metadata.uid !== process.getuid()) {
      throw protocolError(
        expectedType === 'socket' ? 'SSH_CONTROL_SOCKET_INVALID' : 'SSH_CONTROL_ROOT_INVALID',
        expectedType === 'socket'
          ? 'Control socket is not owned by the current user.'
          : 'Control root is not owned by the current user.',
      )
    }
    return { dev: metadata.dev, ino: metadata.ino }
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

function sameIdentity(left, right) {
  return Boolean(left && right && left.dev === right.dev && left.ino === right.ino)
}

function readSocketIdentity(controlPath) {
  return readPathIdentity(controlPath, 'socket')
}

function assertControlRoot(controlRoot, identity) {
  const current = readPathIdentity(controlRoot, 'directory')
  if (!sameIdentity(current, identity)) {
    throw protocolError('SSH_CONTROL_ROOT_CHANGED', 'Control root identity changed during channel ownership.')
  }
}

function assertOwnedSocket(controlPath, identity) {
  const current = readSocketIdentity(controlPath)
  if (!current) {
    throw protocolError('SSH_CONTROL_SOCKET_LOST', 'Owned control socket disappeared.')
  }
  if (!sameIdentity(current, identity)) {
    throw protocolError('SSH_CONTROL_SOCKET_CHANGED', 'Control socket identity changed during channel ownership.')
  }
}

async function runDefaultControlOperation(operation, config, dependencies) {
  if (!config.control) {
    throw protocolError('SSH_CONTROL_CONFIG_INVALID', 'A local control command is required.')
  }
  const owned = spawnOwnedProcess({
    ...config.control,
    args: [...config.control.args, '-O', operation, ...(config.control.suffixArgs ?? [])],
  }, dependencies, `SSH control ${operation}`)
  owned.child.stdin.end()
  const bounded = await waitBounded(owned.state.terminal, config.closeTimeoutMs)
  let termination = null
  if (!bounded.settled) {
    termination = await owned.terminate({
      graceMs: config.terminationGraceMs,
      reapMs: config.killReapTimeoutMs,
    })
  }
  const terminal = owned.state.terminalResult ?? await owned.state.terminal
  const result = await finalizeOwnedTerminal(
    owned,
    terminal,
    owned.state.output(),
    config,
    operation === 'check' ? controlCheckProcessResult : commandResult,
  )
  return {
    ...result,
    termination: termination ?? result.lifecycleCleanup?.termination ?? null,
  }
}

function normalizeControlOperationResult(value) {
  if (value?.status === 'passed' || value?.status === 'failed') return value
  return commandResult(value, { stdout: value?.stdout ?? '', stderr: value?.stderr ?? '' })
}

function controlCheckProcessResult(terminal, output) {
  if (terminal.error || terminal.signal || terminal.exitCode !== 0) {
    return commandResult(terminal, output)
  }
  return {
    status: 'passed',
    exitCode: 0,
    signal: null,
    ...output,
    error: null,
  }
}

function failedControlCheckResult(value, code, message) {
  return {
    status: 'failed',
    exitCode: value?.exitCode ?? null,
    signal: value?.signal ?? null,
    stdout: value?.stdout ?? '',
    stderr: value?.stderr ?? '',
    error: { code, message },
    termination: value?.termination ?? value?.lifecycleCleanup?.termination ?? null,
    ...(value?.lifecycleCleanup ? { lifecycleCleanup: value.lifecycleCleanup } : {}),
  }
}

function normalizeControlCheckResult(value, ownedMasterPid) {
  if (!value || typeof value !== 'object') {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_RESULT_INVALID',
      'SSH control check returned an invalid result.',
    )
  }
  if (value.status === 'failed') {
    const lifecycleError = value.lifecycleCleanup?.status === 'failed'
      ? value.lifecycleCleanup.error
      : null
    if (value.error || !lifecycleError) return value
    return { ...value, error: lifecycleError }
  }
  if (value.status !== undefined && value.status !== 'passed') {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_RESULT_INVALID',
      'SSH control check returned an unknown status.',
    )
  }
  if (value.lifecycleCleanup?.status === 'failed') {
    return failedControlCheckResult(
      value,
      value.lifecycleCleanup.error?.code ?? 'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      value.lifecycleCleanup.error?.message ?? 'SSH control check lifecycle cleanup failed.',
    )
  }
  if (value.termination?.status === 'failed') {
    return failedControlCheckResult(
      value,
      value.termination.error?.code ?? 'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      value.termination.error?.message ?? 'SSH control check termination failed.',
    )
  }
  if (value.termination !== null && value.termination !== undefined) {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      'SSH control check required termination.',
    )
  }
  if (value.error) {
    return failedControlCheckResult(
      value,
      value.error.code ?? 'SSH_CONTROL_CHECK_FAILED',
      value.error.message ?? 'SSH control check failed.',
    )
  }
  if (value.signal !== null || value.exitCode !== 0) {
    return commandResult(
      { error: null, exitCode: value.exitCode ?? null, signal: value.signal ?? null },
      { stdout: value.stdout ?? '', stderr: value.stderr ?? '' },
    )
  }
  if (value.stdout !== '') {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check stdout must be empty.',
    )
  }
  if (typeof value.stderr !== 'string' || Buffer.byteLength(value.stderr, 'utf8') > 96) {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check diagnostic is invalid or exceeds its bound.',
    )
  }
  const match = /^Master running \(pid=([1-9][0-9]*)\)\r?\n$/.exec(value.stderr)
  if (!match) {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check diagnostic is not canonical.',
    )
  }
  if (match[1] !== String(ownedMasterPid)) {
    return failedControlCheckResult(
      value,
      'SSH_CONTROL_MASTER_PID_MISMATCH',
      'SSH control check diagnostic does not name the owned master PID.',
    )
  }
  return Object.freeze({
    status: 'passed',
    classification: 'control-check-readiness',
    exitCode: 0,
    signal: null,
    stdout: '',
    stderr: value.stderr,
    error: null,
    termination: null,
  })
}

function assertOwnedMasterPid(master, expectedPid) {
  if (master.pid !== expectedPid || master.child.pid !== expectedPid) {
    throw protocolError(
      'SSH_CONTROL_MASTER_PID_CHANGED',
      'Owned SSH control-master PID changed during readiness proof.',
    )
  }
  if (master.state.settled) {
    throw protocolError(
      'SSH_CONTROL_MASTER_EXIT',
      'Owned SSH control master exited during readiness proof.',
    )
  }
}

async function waitForDefaultControlReady(config, master, runControlOperation) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < config.connectReadyTimeoutMs) {
    if (master.state.settled) {
      const output = master.state.output()
      const result = controlMasterResult(master.state.terminalResult, output)
      throw createSshPhaseError(
        'control-master',
        result,
        'SSH_CONTROL_MASTER_EXIT',
        'SSH control master exited.',
      )
    }
    const identity = readSocketIdentity(config.controlPath)
    if (identity) {
      const ownedMasterPid = master.pid
      assertOwnedMasterPid(master, ownedMasterPid)
      const check = await runControlOperation('check')
      let result = normalizeControlCheckResult(check, ownedMasterPid)
      try {
        assertOwnedMasterPid(master, ownedMasterPid)
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
      }
      if (result.status !== 'passed') {
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          'SSH_CONTROL_CHECK_FAILED',
          'SSH control check failed.',
        )
      }
      const confirmed = readSocketIdentity(config.controlPath)
      if (!sameIdentity(identity, confirmed)) {
        const socketCode = confirmed ? 'SSH_CONTROL_SOCKET_CHANGED' : 'SSH_CONTROL_SOCKET_LOST'
        result = failedControlCheckResult(
          check,
          socketCode,
          confirmed
            ? 'Control socket changed during readiness proof.'
            : 'Control socket disappeared during readiness proof.',
        )
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      try {
        assertOwnedMasterPid(master, ownedMasterPid)
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      const socketIdentityBefore = Object.freeze({ ...identity })
      const socketIdentityAfter = Object.freeze({ ...confirmed })
      return Object.freeze({
        socketIdentity: socketIdentityAfter,
        readiness: Object.freeze({
          status: 'passed',
          classification: 'control-master-ready',
          masterPid: ownedMasterPid,
          masterPidBefore: ownedMasterPid,
          masterPidAfter: ownedMasterPid,
          socketIdentityBefore,
          socketIdentityAfter,
          result,
        }),
      })
    }
    await sleep(config.pollIntervalMs)
  }
  throw createSshPhaseError(
    'control-readiness-check',
    {
      status: 'failed',
      exitCode: null,
      signal: null,
      ...master.state.output(),
      timedOut: true,
      error: {
        code: 'SSH_CONTROL_READY_TIMEOUT',
        message: 'SSH control master did not become ready.',
      },
    },
    'SSH_CONTROL_READY_TIMEOUT',
    'SSH control master did not become ready.',
  )
}

function cleanupResultError(value, fallbackCode, fallbackMessage, phaseId = null) {
  if (phaseId !== null) {
    return createSshPhaseError(phaseId, value, fallbackCode, fallbackMessage)
  }
  if (value instanceof Error) return value
  const code = value?.code ?? value?.error?.code ?? fallbackCode
  const message = value?.message ?? value?.error?.message ?? fallbackMessage
  return protocolError(code, message)
}

function appendLifecycleCleanupFailures(target, cleanup, fallbackCode, fallbackMessage) {
  if (!cleanup || cleanup.status !== 'failed') return
  const details = Array.isArray(cleanup.failures) ? cleanup.failures : []
  if (details.length === 0) {
    target.push(cleanupResultError(cleanup.error ?? cleanup, fallbackCode, fallbackMessage))
    return
  }
  target.push(...details.map((failure) => cleanupResultError(
    failure,
    fallbackCode,
    fallbackMessage,
  )))
}

function createControlNamespace(config) {
  try {
    mkdirSync(config.controlRoot, { mode: 0o700 })
  } catch (error) {
    throw protocolError(
      'SSH_CONTROL_ROOT_CREATE_FAILED',
      'Could not exclusively create the control-channel root.',
      error,
    )
  }
  const identity = readPathIdentity(config.controlRoot, 'directory')
  if (readSocketIdentity(config.controlPath)) {
    throw protocolError('SSH_CONTROL_SOCKET_EXISTS', 'Refusing a pre-existing control socket.')
  }
  return identity
}

function cleanupControlNamespace(config, rootIdentity, socketIdentity, dependencies) {
  assertControlRoot(config.controlRoot, rootIdentity)
  const current = readSocketIdentity(config.controlPath)
  if (current) {
    if (!socketIdentity) {
      throw protocolError(
        'SSH_CONTROL_SOCKET_UNPROVEN',
        'Refusing to remove a control socket that never completed its ownership proof.',
      )
    }
    if (!sameIdentity(current, socketIdentity)) {
      throw protocolError('SSH_CONTROL_SOCKET_CHANGED', 'Refusing to remove a replacement control socket.')
    }
    if (dependencies.removeControlSocket) {
      dependencies.removeControlSocket(config.controlPath, socketIdentity)
    } else {
      // The exclusively-created, inode-frozen control root is this channel's deletion namespace.
      rmSync(config.controlPath)
    }
    if (readSocketIdentity(config.controlPath)) {
      throw protocolError('SSH_CONTROL_SOCKET_SURVIVED', 'Control socket survived cleanup.')
    }
  }
  assertControlRoot(config.controlRoot, rootIdentity)
  rmdirSync(config.controlRoot)
}

export async function createTartSshControlChannel(inputConfig, dependencies = {}) {
  const config = normalizeConfig(inputConfig)
  const customReady = dependencies.waitForControlReady
  const rootIdentity = createControlNamespace(config)
  let master
  try {
    master = spawnOwnedProcess(
      config.master,
      dependencies,
      'SSH control master',
    )
  } catch (error) {
    try {
      cleanupControlNamespace(config, rootIdentity, null, dependencies)
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'SSH control creation and cleanup failed.')
    }
    throw error
  }
  master.child.stdin.end()
  const runControlOperation = dependencies.runControlOperation
    ? (operation) => dependencies.runControlOperation(operation, config, master.child)
    : (operation) => runDefaultControlOperation(operation, config, dependencies)
  let socketIdentity
  let readiness = null
  try {
    if (customReady) {
      socketIdentity = await customReady(config.controlPath, master.child, master.state.terminal)
    } else {
      const ready = await waitForDefaultControlReady(config, master, runControlOperation)
      socketIdentity = ready.socketIdentity
      readiness = ready.readiness
    }
  } catch (primary) {
    const termination = await master.terminate({
      graceMs: config.terminationGraceMs,
      reapMs: config.killReapTimeoutMs,
    })
    const primaryWithTermination = withSshPhaseTerminalResult(
      primary,
      master.state.terminalResult,
      master.state.output(),
      termination,
    )
    const cleanupErrors = termination.failures.map((failure) => cleanupResultError(
      failure,
      'SSH_CONTROL_MASTER_CLEANUP_FAILED',
      'SSH control master cleanup failed.',
    ))
    try {
      cleanupControlNamespace(config, rootIdentity, socketIdentity, dependencies)
    } catch (error) {
      cleanupErrors.push(error)
    }
    if (cleanupErrors.length > 0) {
      const aggregate = new AggregateError(
        [primaryWithTermination, ...cleanupErrors],
        'SSH control creation and cleanup failed.',
      )
      aggregate.code = primaryWithTermination?.code ?? 'SSH_CONTROL_CREATE_FAILED'
      throw aggregate
    }
    throw primaryWithTermination
  }

  let closed = false
  let closePromise
  const activeRuns = new Set()

  const runSession = (command, options = {}) => {
    if (closed) throw protocolError('SSH_CHANNEL_CLOSED', 'Tart SSH control channel is closed.')
    if (typeof command !== 'string' || command.length === 0 || command.includes('\0')) {
      throw protocolError('SSH_REMOTE_COMMAND_INVALID', 'Remote command must be a non-empty NUL-free string.')
    }
    if (
      options.signal
      && (
        typeof options.signal.addEventListener !== 'function'
        || typeof options.signal.removeEventListener !== 'function'
      )
    ) {
      throw protocolError('SSH_ABORT_SIGNAL_INVALID', 'signal must implement the AbortSignal event contract.')
    }
    const active = { terminate: async () => {} }
    const execution = (async () => {
      try {
        assertControlRoot(config.controlRoot, rootIdentity)
        if (socketIdentity) assertOwnedSocket(config.controlPath, socketIdentity)
      } catch (error) {
        return commandResult(
          { error, exitCode: null, signal: null },
          { stdout: '', stderr: '' },
        )
      }
      let owned
      try {
        owned = spawnOwnedProcess({
          ...config.session,
          args: [...config.session.args, command],
        }, dependencies, 'SSH remote command')
      } catch (error) {
        return commandResult(
          { error, exitCode: null, signal: null },
          { stdout: '', stderr: '' },
        )
      }
      let terminationReason = null
      let termination
      let pipeError
      let stdinError
      let pipePromise
      let pipeController
      let pipeCleanupRequested = false
      let ownedPipeListeners = []
      const requestTermination = async (reason) => {
        if (!terminationReason) terminationReason = reason
        termination ??= owned.terminate({
          graceMs: config.terminationGraceMs,
          reapMs: config.killReapTimeoutMs,
        })
        return termination
      }
      active.terminate = () => requestTermination('channel-close')
      const onAbort = () => requestTermination('cancelled')
      const onStdinError = (error) => {
        stdinError = error
      }
      let timeoutTimer
      let signalListenerInstalled = false
      owned.child.stdin.on('error', onStdinError)
      try {
        if (options.signal) {
          options.signal.addEventListener('abort', onAbort, { once: true })
          signalListenerInstalled = true
          if (options.signal.aborted) onAbort()
        }
        if (options.input) {
          pipeController = new AbortController()
          const inputListeners = listenerSnapshot(options.input)
          const stdinListeners = listenerSnapshot(owned.child.stdin)
          try {
            pipePromise = pipeline(
              options.input,
              owned.child.stdin,
              { signal: pipeController.signal },
            ).catch(async (error) => {
              if (!pipeCleanupRequested) {
                pipeError = error
                await requestTermination('stream-error')
              }
            })
          } finally {
            ownedPipeListeners = [
              ...listenersAddedSince(options.input, inputListeners),
              ...listenersAddedSince(owned.child.stdin, stdinListeners),
            ]
          }
        } else {
          owned.child.stdin.end()
          pipePromise = Promise.resolve()
        }
        timeoutTimer = setTimeout(() => {
          requestTermination('timeout')
        }, config.commandTimeoutMs)
        const terminal = await owned.state.terminal
        const pipe = await waitBounded(pipePromise, config.killReapTimeoutMs)
        const pipeCleanupFailures = []
        if (!pipe.settled) {
          pipeCleanupRequested = true
          pipeController?.abort()
          try {
            options.input?.destroy?.()
          } catch (error) {
            pipeCleanupFailures.push(cleanupFailure(
              'SSH_PIPE_DESTROY_FAILED',
              'SSH input stream rejected bounded cleanup.',
              error,
            ))
          }
          owned.child.stdin.destroy()
          pipeCleanupFailures.push(cleanupFailure(
            'SSH_PIPE_CLEANUP_TIMEOUT',
            'SSH input pipe did not settle within its cleanup deadline.',
          ))
          const abortedPipe = await waitBounded(pipePromise, config.killReapTimeoutMs)
          if (!abortedPipe.settled) {
            pipeCleanupFailures.push(cleanupFailure(
              'SSH_PIPE_ABORT_REAP_TIMEOUT',
              'Aborted SSH input pipe did not settle within its reap deadline.',
            ))
          }
        }
        const cleanup = termination ? await termination : null
        const output = owned.state.output()
        const streamFailure = stdinError ?? pipeError
        if (terminationReason) {
          const codes = {
            cancelled: 'SSH_COMMAND_CANCELLED',
            'channel-close': 'SSH_CHANNEL_CLOSED',
            'lifecycle-error': 'SSH_COMMAND_LIFECYCLE_FAILED',
            'stream-error': streamFailure?.code ?? 'ARCHIVE_STREAM_FAILED',
            timeout: 'SSH_COMMAND_TIMEOUT',
          }
          return {
            status: 'failed',
            exitCode: terminal.exitCode ?? 1,
            signal: terminal.signal,
            ...output,
            timedOut: terminationReason === 'timeout',
            cancelled: terminationReason === 'cancelled',
            termination: cleanup
              ? {
                  status: cleanup.status,
                  termSent: cleanup.termSent,
                  killSent: cleanup.killSent,
                  graceMs: cleanup.graceMs,
                  reapMs: cleanup.reapMs,
                  failures: [...cleanup.failures, ...pipeCleanupFailures],
                }
              : null,
            error: {
              code: codes[terminationReason],
              message: terminationReason === 'timeout'
                ? `SSH command exceeded its ${config.commandTimeoutMs}ms post-connect deadline.`
                : (terminationReason === 'cancelled'
                    ? 'SSH command was cancelled by its caller.'
                    : (terminationReason === 'channel-close'
                        ? 'SSH command was terminated because its control channel closed.'
                        : (streamFailure?.message ?? 'SSH command lifecycle failed.'))),
            },
          }
        }
        if (streamFailure && pipeCleanupFailures.length === 0) {
          return {
            status: 'failed',
            exitCode: terminal.exitCode ?? 1,
            signal: terminal.signal,
            ...output,
            error: {
              code: streamFailure.code ?? 'ARCHIVE_STREAM_FAILED',
              message: streamFailure.message ?? String(streamFailure),
            },
          }
        }
        const finalized = await finalizeOwnedTerminal(owned, terminal, output, config)
        if (pipeCleanupFailures.length === 0) return finalized
        const pipeLifecycleError = {
          code: 'SSH_PIPE_CLEANUP_TIMEOUT',
          message: 'SSH input pipe exceeded its bounded cleanup deadline.',
        }
        return attachLifecycleFailure(
          finalized,
          pipeLifecycleError,
          finalized.lifecycleCleanup?.termination ?? null,
          pipeCleanupFailures,
        )
      } catch (error) {
        const cleanup = await requestTermination('lifecycle-error')
        return {
          status: 'failed',
          exitCode: 1,
          signal: owned.state.terminalResult?.signal ?? null,
          ...owned.state.output(),
          error: {
            code: error?.code ?? 'SSH_COMMAND_LIFECYCLE_FAILED',
            message: error?.message ?? String(error),
          },
          lifecycleCleanup: { status: cleanup.status, termination: cleanup },
        }
      } finally {
        if (timeoutTimer) clearTimeout(timeoutTimer)
        if (signalListenerInstalled) options.signal.removeEventListener('abort', onAbort)
        owned.child.stdin.removeListener('error', onStdinError)
        detachOwnedListeners(ownedPipeListeners)
        owned.child.stdin.destroy()
      }
    })()
    active.done = execution.finally(() => activeRuns.delete(active))
    activeRuns.add(active)
    return active.done
  }

  const closeChannel = () => {
    if (closePromise) return closePromise
    closed = true
    closePromise = (async () => {
      const failures = []
      const running = [...activeRuns]
      const terminationSettlements = await Promise.allSettled(
        running.map((active) => active.terminate()),
      )
      for (const settlement of terminationSettlements) {
        if (settlement.status === 'rejected') {
          failures.push(cleanupResultError(
            settlement.reason,
            'SSH_ACTIVE_RUN_CLEANUP_FAILED',
            'An active SSH run could not be terminated.',
          ))
        } else {
          appendLifecycleCleanupFailures(
            failures,
            settlement.value,
            'SSH_ACTIVE_RUN_CLEANUP_FAILED',
            'An active SSH run process group survived cleanup.',
          )
        }
      }
      const runSettlements = await Promise.allSettled(running.map((active) => active.done))
      for (const settlement of runSettlements) {
        if (settlement.status === 'rejected') {
          failures.push(cleanupResultError(
            settlement.reason,
            'SSH_ACTIVE_RUN_FAILED',
            'An active SSH run rejected during channel cleanup.',
          ))
        } else {
          appendLifecycleCleanupFailures(
            failures,
            settlement.value?.lifecycleCleanup,
            'SSH_ACTIVE_RUN_LIFECYCLE_FAILED',
            'An active SSH run reported lifecycle cleanup failure.',
          )
        }
      }
      let controlExit
      try {
        assertControlRoot(config.controlRoot, rootIdentity)
        if (socketIdentity) assertOwnedSocket(config.controlPath, socketIdentity)
        controlExit = await runControlOperation('exit')
        const result = normalizeControlOperationResult(controlExit)
        if (result.status !== 'passed') {
          failures.push(cleanupResultError(
            result,
            'SSH_CONTROL_EXIT_FAILED',
            'SSH control exit operation failed.',
            'control-exit',
          ))
        }
      } catch (error) {
        failures.push(error)
      }
      const graceful = await waitBounded(master.state.terminal, config.closeTimeoutMs)
      if (!graceful.settled) {
        const termination = await master.terminate({
          graceMs: config.terminationGraceMs,
          reapMs: config.killReapTimeoutMs,
        })
        const terminal = master.state.terminalResult
        failures.push(createSshPhaseError(
          'control-master-close',
          {
            status: 'failed',
            exitCode: terminal?.exitCode ?? null,
            signal: terminal?.signal ?? null,
            ...master.state.output(),
            timedOut: true,
            termination,
            error: {
              code: 'SSH_CONTROL_CLOSE_TIMEOUT',
              message: 'SSH control master did not close within its graceful deadline.',
            },
          },
          'SSH_CONTROL_CLOSE_TIMEOUT',
          'SSH control master did not close within its graceful deadline.',
        ))
        failures.push(...termination.failures.map((failure) => cleanupResultError(
          failure,
          'SSH_CONTROL_MASTER_CLEANUP_FAILED',
          'SSH control master cleanup failed.',
        )))
      } else {
        const masterResult = await finalizeOwnedTerminal(
          master,
          master.state.terminalResult,
          master.state.output(),
          config,
        )
        if (masterResult.status !== 'passed') {
          failures.push(cleanupResultError(
            masterResult,
            'SSH_CONTROL_MASTER_CLOSE_FAILED',
            'SSH control master closed with a terminal failure.',
            'control-master-close',
          ))
        }
      }
      try {
        cleanupControlNamespace(config, rootIdentity, socketIdentity, dependencies)
      } catch (error) {
        failures.push(error)
      }
      return failures.length === 0
        ? { status: 'passed', failures: [] }
        : { status: 'failed', failures }
    })()
    return closePromise
  }

  return Object.freeze({
    binding: config.binding ?? null,
    readiness,
    run: runSession,
    close: closeChannel,
  })
}
