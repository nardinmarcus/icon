import { spawn, spawnSync } from 'node:child_process'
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
const PROCESS_IDENTITY_KEYS = Object.freeze([
  'pid',
  'parentPid',
  'processGroupId',
  'startedAt',
  'executable',
])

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

async function waitForProcessGroupsExit(probeProcessGroup, groupIds, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (true) {
    if (!groupIds.some((groupId) => probeProcessGroup(groupId))) return true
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
  const ownedProcessGroups = [pid]
  let terminationPromise

  const sendSignal = (signal, failures) => {
    let sent = false
    for (const groupId of ownedProcessGroups) {
      try {
        killProcessGroup(groupId, signal)
        sent = true
      } catch (error) {
        if (error?.code === 'ESRCH') continue
        failures.push(cleanupFailure(
          'SSH_PROCESS_SIGNAL_FAILED',
          `${label} process group rejected ${signal}.`,
          error,
        ))
      }
    }
    return sent
  }

  const terminate = ({ graceMs, reapMs }) => {
    if (terminationPromise) return terminationPromise
    terminationPromise = (async () => {
      const failures = []
      const termSent = sendSignal('SIGTERM', failures)
      let groupGone = false
      try {
        groupGone = await waitForProcessGroupsExit(
          probeProcessGroup,
          ownedProcessGroups,
          graceMs,
        )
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
          groupGone = await waitForProcessGroupsExit(
            probeProcessGroup,
            ownedProcessGroups,
            reapMs,
          )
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

  const processGroupAlive = () => ownedProcessGroups.some((groupId) => probeProcessGroup(groupId))
  const adoptProcessGroup = (groupId) => {
    if (
      terminationPromise
      || !Number.isSafeInteger(groupId)
      || groupId <= 0
    ) {
      throw protocolError(
        'SSH_PROCESS_OWNERSHIP_FAILED',
        `${label} could not adopt a proven descendant process group.`,
      )
    }
    if (!ownedProcessGroups.includes(groupId)) ownedProcessGroups.unshift(groupId)
  }

  return { child, pid, state, terminate, processGroupAlive, adoptProcessGroup }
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
    operation === 'check'
      ? controlCheckProcessResult
      : (operation === 'exit' ? controlExitProcessResult : commandResult),
  )
  return {
    ...result,
    termination: termination ?? result.lifecycleCleanup?.termination ?? null,
  }
}

function failedControlExitResult(value, code, message) {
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

function normalizeControlExitResult(value) {
  if (!value || typeof value !== 'object') {
    return failedControlExitResult(
      value,
      'SSH_CONTROL_EXIT_RESULT_INVALID',
      'SSH control exit returned an invalid result.',
    )
  }
  if (value.timedOut === true) {
    return failedControlExitResult(
      value,
      'SSH_CONTROL_EXIT_TIMEOUT',
      'SSH control exit operation timed out.',
    )
  }
  if (value.cancelled === true) {
    return failedControlExitResult(
      value,
      'SSH_CONTROL_EXIT_CANCELLED',
      'SSH control exit operation was cancelled.',
    )
  }
  if (value.lifecycleCleanup !== null && value.lifecycleCleanup !== undefined) {
    return failedControlExitResult(
      value,
      value.lifecycleCleanup.error?.code ?? 'SSH_CONTROL_EXIT_LIFECYCLE_FAILED',
      value.lifecycleCleanup.error?.message ?? 'SSH control exit returned unexpected lifecycle cleanup.',
    )
  }
  if (value.status !== undefined && value.status !== 'passed') {
    return failedControlExitResult(
      value,
      value.error?.code ?? 'SSH_CONTROL_EXIT_RESULT_INVALID',
      value.error?.message ?? 'SSH control exit returned an unknown or failed status.',
    )
  }
  if (value.termination !== null && value.termination !== undefined) {
    return failedControlExitResult(
      value,
      value.termination?.status === 'failed'
        ? (value.termination.error?.code ?? 'SSH_CONTROL_EXIT_LIFECYCLE_FAILED')
        : 'SSH_CONTROL_EXIT_LIFECYCLE_FAILED',
      value.termination?.status === 'failed'
        ? (value.termination.error?.message ?? 'SSH control exit termination failed.')
        : 'SSH control exit required process termination.',
    )
  }
  if (value.error) {
    return failedControlExitResult(
      value,
      value.error.code ?? 'SSH_CONTROL_EXIT_FAILED',
      value.error.message ?? 'SSH control exit failed.',
    )
  }
  if (value.signal !== null || value.exitCode !== 0) {
    return commandResult(
      { error: null, exitCode: value.exitCode ?? null, signal: value.signal ?? null },
      { stdout: value.stdout ?? '', stderr: value.stderr ?? '' },
    )
  }
  if (value.stdout !== '') {
    return failedControlExitResult(
      value,
      'SSH_CONTROL_EXIT_ACK_INVALID',
      'SSH control exit stdout must be empty.',
    )
  }
  if (
    typeof value.stderr !== 'string'
    || Buffer.byteLength(value.stderr, 'utf8') > 32
    || !/^Exit request sent\.\r?\n$/.test(value.stderr)
  ) {
    return failedControlExitResult(
      value,
      'SSH_CONTROL_EXIT_ACK_INVALID',
      'SSH control exit acknowledgement is not canonical.',
    )
  }
  return Object.freeze({
    status: 'passed',
    classification: 'control-exit-acknowledged',
    exitCode: 0,
    signal: null,
    stdout: '',
    stderr: value.stderr,
    error: null,
    termination: null,
  })
}

function controlExitProcessResult(terminal, output) {
  if (terminal.error || terminal.signal || terminal.exitCode !== 0) {
    return commandResult(terminal, output)
  }
  return normalizeControlExitResult({
    exitCode: terminal.exitCode,
    signal: terminal.signal,
    ...output,
  })
}

function controlMasterCloseProcessResult(terminal, output) {
  if (
    terminal.error
    || terminal.signal
    || ![0, 255].includes(terminal.exitCode)
    || output.stdout !== ''
    || output.stderr !== ''
  ) {
    return commandResult(terminal, output)
  }
  return Object.freeze({
    status: 'passed',
    classification: 'control-master-closed',
    exitCode: terminal.exitCode,
    signal: null,
    stdout: '',
    stderr: '',
    error: null,
  })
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

function controlCheckNormalization(result, masterPid = null) {
  return { result, masterPid }
}

function normalizeControlCheckResult(value) {
  if (!value || typeof value !== 'object') {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_RESULT_INVALID',
      'SSH control check returned an invalid result.',
    ))
  }
  if (value.status === 'failed') {
    const lifecycleError = value.lifecycleCleanup?.status === 'failed'
      ? value.lifecycleCleanup.error
      : null
    return controlCheckNormalization(
      value.error || !lifecycleError ? value : { ...value, error: lifecycleError },
    )
  }
  if (value.status !== undefined && value.status !== 'passed') {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_RESULT_INVALID',
      'SSH control check returned an unknown status.',
    ))
  }
  if (value.lifecycleCleanup?.status === 'failed') {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      value.lifecycleCleanup.error?.code ?? 'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      value.lifecycleCleanup.error?.message ?? 'SSH control check lifecycle cleanup failed.',
    ))
  }
  if (value.termination?.status === 'failed') {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      value.termination.error?.code ?? 'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      value.termination.error?.message ?? 'SSH control check termination failed.',
    ))
  }
  if (value.termination !== null && value.termination !== undefined) {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_LIFECYCLE_FAILED',
      'SSH control check required termination.',
    ))
  }
  if (value.error) {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      value.error.code ?? 'SSH_CONTROL_CHECK_FAILED',
      value.error.message ?? 'SSH control check failed.',
    ))
  }
  if (value.signal !== null || value.exitCode !== 0) {
    return controlCheckNormalization(commandResult(
      { error: null, exitCode: value.exitCode ?? null, signal: value.signal ?? null },
      { stdout: value.stdout ?? '', stderr: value.stderr ?? '' },
    ))
  }
  if (value.stdout !== '') {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check stdout must be empty.',
    ))
  }
  if (typeof value.stderr !== 'string' || Buffer.byteLength(value.stderr, 'utf8') > 96) {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check diagnostic is invalid or exceeds its bound.',
    ))
  }
  const match = /^Master running \(pid=([1-9][0-9]*)\)\r?\n$/.exec(value.stderr)
  if (!match) {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check diagnostic is not canonical.',
    ))
  }
  const masterPid = Number(match[1])
  if (!Number.isSafeInteger(masterPid)) {
    return controlCheckNormalization(failedControlCheckResult(
      value,
      'SSH_CONTROL_CHECK_DIAGNOSTIC_INVALID',
      'SSH control check diagnostic PID exceeds its bound.',
    ))
  }
  return controlCheckNormalization(
    Object.freeze({
      status: 'passed',
      classification: 'control-check-readiness',
      exitCode: 0,
      signal: null,
      stdout: '',
      stderr: value.stderr,
      error: null,
      termination: null,
    }),
    masterPid,
  )
}

function processIdentityError(code, message, cause) {
  return protocolError(code, message, cause)
}

function normalizeProcessIdentity(value, expectedPid) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_INVALID',
      'Process identity probe returned an invalid record.',
    )
  }
  const keys = Object.keys(value).sort()
  if (JSON.stringify(keys) !== JSON.stringify([...PROCESS_IDENTITY_KEYS].sort())) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_INVALID',
      'Process identity probe returned unknown or missing fields.',
    )
  }
  if (
    value.pid !== expectedPid
    || !Number.isSafeInteger(value.pid)
    || value.pid <= 0
    || !Number.isSafeInteger(value.parentPid)
    || value.parentPid < 0
    || !Number.isSafeInteger(value.processGroupId)
    || value.processGroupId <= 0
    || typeof value.startedAt !== 'string'
    || value.startedAt.length === 0
    || Buffer.byteLength(value.startedAt, 'utf8') > 64
    || /[\r\n\0]/.test(value.startedAt)
    || typeof value.executable !== 'string'
    || value.executable.length === 0
    || Buffer.byteLength(value.executable, 'utf8') > 1_024
    || /[\r\n\0]/.test(value.executable)
  ) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_INVALID',
      'Process identity probe returned malformed allowlisted fields.',
    )
  }
  return Object.freeze({
    pid: value.pid,
    parentPid: value.parentPid,
    processGroupId: value.processGroupId,
    startedAt: value.startedAt,
    executable: value.executable,
  })
}

function defaultProbeControlProcessIdentity(pid) {
  const probe = spawnSync('/bin/ps', [
    '-p', String(pid),
    '-o', 'pid=',
    '-o', 'ppid=',
    '-o', 'pgid=',
    '-o', 'lstart=',
    '-o', 'comm=',
  ], {
    encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' },
    timeout: 1_000,
    maxBuffer: 4_096,
  })
  if (
    probe.error
    || probe.status !== 0
    || probe.signal !== null
    || probe.stderr !== ''
    || typeof probe.stdout !== 'string'
    || Buffer.byteLength(probe.stdout, 'utf8') > 2_048
  ) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_PROBE_FAILED',
      'Bounded process identity probe failed.',
      probe.error,
    )
  }
  const match = /^\s*([1-9][0-9]*)\s+([0-9]+)\s+([1-9][0-9]*)\s+([A-Z][a-z]{2} [A-Z][a-z]{2} [ 0-9][0-9] [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4})\s+(\S+)\n$/.exec(probe.stdout)
  if (!match) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_INVALID',
      'Process identity probe output was not canonical.',
    )
  }
  return normalizeProcessIdentity({
    pid: Number(match[1]),
    parentPid: Number(match[2]),
    processGroupId: Number(match[3]),
    startedAt: match[4],
    executable: match[5],
  }, pid)
}

function sameProcessIdentity(left, right) {
  return Boolean(
    left
    && right
    && left.pid === right.pid
    && left.parentPid === right.parentPid
    && left.processGroupId === right.processGroupId
    && left.startedAt === right.startedAt
    && left.executable === right.executable
  )
}

function probeBoundedProcessIdentity(pid, probeProcessIdentity) {
  try {
    return normalizeProcessIdentity(probeProcessIdentity(pid), pid)
  } catch (error) {
    if (error?.code?.startsWith('SSH_PROCESS_IDENTITY_')) throw error
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_PROBE_FAILED',
      'Bounded process identity probe failed.',
      error,
    )
  }
}

function captureOwnedLauncherIdentity(launcherPid, launcherExecutable, probeProcessIdentity) {
  const identity = probeBoundedProcessIdentity(launcherPid, probeProcessIdentity)
  if (identity.processGroupId !== launcherPid) {
    throw processIdentityError(
      'SSH_CONTROL_LAUNCHER_GROUP_MISMATCH',
      'Owned launcher no longer leads its detached process group.',
    )
  }
  if (identity.executable !== launcherExecutable) {
    throw processIdentityError(
      'SSH_CONTROL_LAUNCHER_EXECUTABLE_MISMATCH',
      'Owned launcher executable identity changed.',
    )
  }
  return identity
}

function captureOwnedMasterIdentity(
  actualMasterPid,
  launcherPid,
  launcherExecutable,
  masterExecutable,
  probeProcessIdentity,
) {
  const actualMaster = probeBoundedProcessIdentity(actualMasterPid, probeProcessIdentity)
  const launcher = actualMasterPid === launcherPid
    ? actualMaster
    : probeBoundedProcessIdentity(launcherPid, probeProcessIdentity)
  if (actualMaster.executable !== masterExecutable) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_EXECUTABLE_MISMATCH',
      'OpenSSH master executable identity did not match the expected SSH executable.',
    )
  }
  if (launcher.executable !== launcherExecutable) {
    throw processIdentityError(
      'SSH_CONTROL_LAUNCHER_EXECUTABLE_MISMATCH',
      'Owned launcher executable identity changed.',
    )
  }
  if (launcher.processGroupId !== launcherPid) {
    throw processIdentityError(
      'SSH_CONTROL_LAUNCHER_GROUP_MISMATCH',
      'Owned launcher no longer leads its detached process group.',
    )
  }
  if (
    actualMasterPid !== launcherPid
    && actualMaster.parentPid !== launcherPid
  ) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_ANCESTRY_INVALID',
      'OpenSSH master is not an exact owned launcher child.',
    )
  }
  if (![launcherPid, actualMasterPid].includes(actualMaster.processGroupId)) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_GROUP_MISMATCH',
      'OpenSSH master process group is outside the exact owned boundary.',
    )
  }
  const ancestry = actualMasterPid === launcherPid
    ? [actualMaster]
    : [actualMaster, launcher]
  return Object.freeze({
    master: actualMaster,
    launcher,
    masterProcessGroupId: actualMaster.processGroupId,
    ancestry: Object.freeze(ancestry),
  })
}

function sameMasterProof(left, right) {
  if (!sameProcessIdentity(left.master, right.master)) return false
  if (!sameProcessIdentity(left.launcher, right.launcher)) return false
  if (left.ancestry.length !== right.ancestry.length) return false
  return left.ancestry.every((identity, index) => sameProcessIdentity(identity, right.ancestry[index]))
}

function assertFrozenControlCloseProof(
  config,
  master,
  readiness,
  rootIdentity,
  socketIdentity,
  dependencies,
) {
  if (!readiness || readiness.classification !== 'control-master-ready') {
    throw protocolError(
      'SSH_CONTROL_CLOSE_OWNERSHIP_UNPROVEN',
      'SSH control close requires the frozen default readiness proof.',
    )
  }
  assertOwnedMasterPid(master, readiness.launcherPid)
  assertControlRoot(config.controlRoot, rootIdentity)
  const currentSocket = readSocketIdentity(config.controlPath)
  if (!currentSocket) {
    throw protocolError('SSH_CONTROL_SOCKET_LOST', 'Owned control socket disappeared.')
  }
  if (currentSocket && !sameIdentity(currentSocket, socketIdentity)) {
    throw protocolError('SSH_CONTROL_SOCKET_CHANGED', 'Control socket identity changed during channel ownership.')
  }
  const probeProcessIdentity = dependencies.probeControlProcessIdentity
    ?? defaultProbeControlProcessIdentity
  const current = captureOwnedMasterIdentity(
    readiness.masterPid,
    readiness.launcherPid,
    config.master.executable,
    config.control.executable,
    probeProcessIdentity,
  )
  const frozen = {
    master: readiness.masterIdentityAfter,
    launcher: readiness.launcherIdentityAfter,
    ancestry: readiness.ancestryAfter,
  }
  if (
    !sameMasterProof(frozen, current)
    || current.masterProcessGroupId !== readiness.masterProcessGroupId
  ) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
      'OpenSSH master or launcher identity changed before control close.',
    )
  }
  assertOwnedMasterPid(master, readiness.launcherPid)
  assertControlRoot(config.controlRoot, rootIdentity)
  assertOwnedSocket(config.controlPath, socketIdentity)
  return current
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

async function waitForDefaultControlReady(config, master, runControlOperation, dependencies) {
  const probeProcessIdentity = dependencies.probeControlProcessIdentity
    ?? defaultProbeControlProcessIdentity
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
      const launcherPid = master.pid
      assertOwnedMasterPid(master, launcherPid)
      let frozenLauncherIdentity
      try {
        frozenLauncherIdentity = captureOwnedLauncherIdentity(
          launcherPid,
          config.master.executable,
          probeProcessIdentity,
        )
      } catch (error) {
        const result = failedControlCheckResult(null, error.code, error.message)
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      const check = await runControlOperation('check')
      const normalized = normalizeControlCheckResult(check)
      let result = normalized.result
      try {
        assertOwnedMasterPid(master, launcherPid)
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
      let processIdentityBefore
      try {
        processIdentityBefore = captureOwnedMasterIdentity(
          normalized.masterPid,
          launcherPid,
          config.master.executable,
          config.control.executable,
          probeProcessIdentity,
        )
        if (!sameProcessIdentity(frozenLauncherIdentity, processIdentityBefore.launcher)) {
          throw processIdentityError(
            'SSH_CONTROL_LAUNCHER_IDENTITY_CHANGED',
            'Owned launcher identity changed during readiness check.',
          )
        }
        master.adoptProcessGroup(processIdentityBefore.masterProcessGroupId)
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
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
        assertOwnedMasterPid(master, launcherPid)
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      let processIdentityAfter
      try {
        processIdentityAfter = captureOwnedMasterIdentity(
          normalized.masterPid,
          launcherPid,
          config.master.executable,
          config.control.executable,
          probeProcessIdentity,
        )
        if (!sameMasterProof(processIdentityBefore, processIdentityAfter)) {
          throw processIdentityError(
            'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
            'OpenSSH master or launcher identity changed during readiness proof.',
          )
        }
        if (!sameProcessIdentity(frozenLauncherIdentity, processIdentityAfter.launcher)) {
          throw processIdentityError(
            'SSH_CONTROL_LAUNCHER_IDENTITY_CHANGED',
            'Owned launcher identity changed during readiness proof.',
          )
        }
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      const finalSocket = readSocketIdentity(config.controlPath)
      if (!sameIdentity(confirmed, finalSocket)) {
        const socketCode = finalSocket ? 'SSH_CONTROL_SOCKET_CHANGED' : 'SSH_CONTROL_SOCKET_LOST'
        result = failedControlCheckResult(
          check,
          socketCode,
          finalSocket
            ? 'Control socket changed during final readiness validation.'
            : 'Control socket disappeared during final readiness validation.',
        )
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      try {
        assertOwnedMasterPid(master, launcherPid)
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
      const socketIdentityAfter = Object.freeze({ ...finalSocket })
      return Object.freeze({
        socketIdentity: socketIdentityAfter,
        readiness: Object.freeze({
          status: 'passed',
          classification: 'control-master-ready',
          launcherPid,
          masterPid: normalized.masterPid,
          masterProcessGroupId: processIdentityAfter.masterProcessGroupId,
          masterPidBefore: processIdentityBefore.master.pid,
          masterPidAfter: processIdentityAfter.master.pid,
          launcherIdentityBefore: processIdentityBefore.launcher,
          launcherIdentityAfter: processIdentityAfter.launcher,
          masterIdentityBefore: processIdentityBefore.master,
          masterIdentityAfter: processIdentityAfter.master,
          ancestryBefore: processIdentityBefore.ancestry,
          ancestryAfter: processIdentityAfter.ancestry,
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
      const ready = await waitForDefaultControlReady(config, master, runControlOperation, dependencies)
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
      let controlExitAcknowledged = false
      try {
        assertControlRoot(config.controlRoot, rootIdentity)
        if (socketIdentity) assertOwnedSocket(config.controlPath, socketIdentity)
        if (readiness) {
          assertFrozenControlCloseProof(
            config,
            master,
            readiness,
            rootIdentity,
            socketIdentity,
            dependencies,
          )
        }
        controlExit = await runControlOperation('exit')
        const result = normalizeControlExitResult(controlExit)
        if (result.status !== 'passed') {
          failures.push(cleanupResultError(
            result,
            'SSH_CONTROL_EXIT_FAILED',
            'SSH control exit operation failed.',
            'control-exit',
          ))
        } else {
          controlExitAcknowledged = true
          assertControlRoot(config.controlRoot, rootIdentity)
          const currentSocket = readSocketIdentity(config.controlPath)
          if (currentSocket && !sameIdentity(currentSocket, socketIdentity)) {
            throw protocolError(
              'SSH_CONTROL_SOCKET_CHANGED',
              'Control socket identity changed during channel close.',
            )
          }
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
          controlExitAcknowledged && readiness
            ? controlMasterCloseProcessResult
            : commandResult,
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
