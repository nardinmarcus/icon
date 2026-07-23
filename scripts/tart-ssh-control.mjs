import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, rmSync, rmdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pipeline } from 'node:stream/promises'
import {
  createSshCollectedCommandResult,
  createSshPhaseError,
  createSshPhaseErrorFromCollectedOutput,
  withSshPhaseTerminalResult,
} from './cli-error.mjs'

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

export const OPENSSH_CONTROL_MILESTONES = Object.freeze([
  'actual-ssh-child-observed',
  'tcp-connected',
  'host-key-verified',
  'authenticated',
  'control-socket-observed',
])

const OPENSSH_NEUTRAL_DIAGNOSTICS = Object.freeze([
  /^debug1: OpenSSH_[A-Za-z0-9._-]+, (?:LibreSSL|OpenSSL) [A-Za-z0-9._-]+$/,
  /^debug1: Reading configuration data \S+$/,
  /^debug1: Authenticator provider \$SSH_SK_PROVIDER did not resolve; disabling$/,
  /^debug1: Connecting to \S+ \[[0-9a-fA-F:.]+\] port [1-9][0-9]{0,4}\.$/,
  /^debug1: fd [0-9]+ clearing O_NONBLOCK$/,
  /^debug1: no pubkey loaded from \S+$/,
  /^debug1: no identity pubkey loaded from \S+$/,
  /^debug1: loaded pubkey from \S+: (?:ED25519|ECDSA|RSA) SHA256:[A-Za-z0-9+/=_-]+$/,
  /^debug1: identity file \S+ type -?[0-9]+$/,
  /^debug1: identity file \S+ cert type -?[0-9]+$/,
  /^debug1: Local version string SSH-2\.0-OpenSSH_[A-Za-z0-9._-]+$/,
  /^debug1: Remote protocol version 2\.0, remote software version \S+$/,
  /^debug1: compat_banner: match: \S+ pat \S+ compat 0x[0-9a-fA-F]+$/,
  /^debug1: Authenticating to \S+ as '[^'\r\n]{1,255}'$/,
  /^debug1: load_hostkeys: fopen \S+: No such file or directory$/,
  /^debug1: SSH2_MSG_KEXINIT (?:sent|received)$/,
  /^debug1: kex: algorithm: [A-Za-z0-9@._,+-]+$/,
  /^debug1: kex: host key algorithm: [A-Za-z0-9@._,+-]+$/,
  /^debug1: kex: server->client cipher: [A-Za-z0-9@._,+-]+ MAC: (?:[A-Za-z0-9@._,+-]+|<implicit>) compression: [A-Za-z0-9@._,+-]+$/,
  /^debug1: kex: client->server cipher: [A-Za-z0-9@._,+-]+ MAC: (?:[A-Za-z0-9@._,+-]+|<implicit>) compression: [A-Za-z0-9@._,+-]+$/,
  /^debug1: expecting SSH2_MSG_KEX_[A-Z0-9_]+$/,
  /^debug1: SSH2_MSG_KEX_[A-Z0-9_]+ received$/,
  /^debug1: Server host key: [A-Za-z0-9@._,+-]+ SHA256:[A-Za-z0-9+/=_-]+$/,
  /^debug1: Found key in \S+:[1-9][0-9]*$/,
  /^debug1: rekey (?:in|out) after [0-9]+ blocks$/,
  /^debug1: SSH2_MSG_NEWKEYS (?:sent|received)$/,
  /^debug1: expecting SSH2_MSG_NEWKEYS$/,
  /^debug1: SSH2_MSG_EXT_INFO received$/,
  /^debug1: kex_input_ext_info: server-sig-algs=<[A-Za-z0-9@._,+-]+>$/,
  /^debug1: kex_ext_info_check_ver: [A-Za-z0-9@._,+-]+=<[0-9]+>$/,
  /^debug1: SSH2_MSG_SERVICE_ACCEPT received$/,
  /^debug1: Authentications that can continue: [a-z,-]+$/,
  /^debug1: Next authentication method: [a-z-]+$/,
  /^debug1: setting up multiplex master socket$/,
  /^debug1: channel [0-9]+: new mux listener \[[^\]\r\n]{1,1024}\] \(inactive timeout: [0-9]+\)$/,
  /^debug1: control_persist_detach: backgrounding master process$/,
  /^debug1: forking to background$/,
  /^debug1: Entering interactive session\.$/,
  /^debug1: pledge: [a-z ]+$/,
  /^debug1: muxserver_listen: temporary control path \S+$/,
])

function freezeMilestoneSummary(classification, milestones, byteCount, sha256) {
  return Object.freeze({
    schemaVersion: 1,
    classification,
    milestones: Object.freeze([...milestones]),
    byteCount,
    sha256,
  })
}

export function createOpenSshControlMilestoneParser({ maxBytes = 32_768 } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 65_536) {
    throw protocolError(
      'SSH_CONTROL_DIAGNOSTIC_CONFIG_INVALID',
      'OpenSSH diagnostic byte limit must be a bounded positive integer.',
    )
  }
  const hash = createHash('sha256')
  const diagnosticMilestones = []
  let byteCount = 0
  let pending = Buffer.alloc(0)
  let invalid = false
  let childObserved = false
  let socketObserved = false
  let summary = null

  const recordDiagnostic = (milestone) => {
    const expected = OPENSSH_CONTROL_MILESTONES[diagnosticMilestones.length + 1]
    if (milestone !== expected) {
      invalid = true
      return
    }
    diagnosticMilestones.push(milestone)
  }

  const consumeLine = (rawLine) => {
    if (rawLine.length === 0 || rawLine.length > 4_096) {
      invalid = true
      return
    }
    let lineBytes = rawLine
    if (lineBytes.at(-1) === 0x0d) lineBytes = lineBytes.subarray(0, -1)
    if (
      lineBytes.length === 0
      || lineBytes.some((byte) => byte < 0x20 || byte > 0x7e)
    ) {
      invalid = true
      return
    }
    const line = lineBytes.toString('ascii')
    if (line === 'debug1: Connection established.') {
      recordDiagnostic('tcp-connected')
      return
    }
    if (/^debug1: Host '\S{1,255}' is known and matches the (?:ED25519|ECDSA|RSA) host key\.$/.test(line)) {
      recordDiagnostic('host-key-verified')
      return
    }
    if (/^Authenticated to \S{1,255} \(\[[0-9a-fA-F:.]+\]:[1-9][0-9]{0,4}\) using "(?:password|publickey|keyboard-interactive)"\.$/.test(line)) {
      recordDiagnostic('authenticated')
      return
    }
    if (OPENSSH_NEUTRAL_DIAGNOSTICS.some((pattern) => pattern.test(line))) return
    invalid = true
  }

  const collectBoundedBytes = (value) => {
    if (summary) {
      summary = null
      invalid = true
    }
    const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)
    const remaining = maxBytes + 1 - byteCount
    if (remaining <= 0) {
      invalid = true
      return
    }
    const bounded = bytes.subarray(0, remaining)
    hash.update(bounded)
    byteCount += bounded.length
    if (bounded.length !== bytes.length || byteCount > maxBytes) invalid = true
    return bounded
  }

  const write = (value) => {
    const bounded = collectBoundedBytes(value)
    if (!bounded || (invalid && byteCount > maxBytes)) return
    pending = Buffer.concat([pending, bounded])
    while (true) {
      const newline = pending.indexOf(0x0a)
      if (newline < 0) break
      consumeLine(pending.subarray(0, newline))
      pending = pending.subarray(newline + 1)
    }
    if (pending.length > 4_096) invalid = true
  }

  const rejectOpaque = (value) => {
    const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)
    if (bytes.length === 0) return
    invalid = true
    collectBoundedBytes(bytes)
  }

  const observe = (milestone) => {
    if (summary) return
    if (milestone === 'actual-ssh-child-observed') {
      if (childObserved || socketObserved) invalid = true
      childObserved = true
      return
    }
    if (milestone === 'control-socket-observed') {
      if (socketObserved || !childObserved || diagnosticMilestones.length !== 3) invalid = true
      socketObserved = true
      return
    }
    if (!OPENSSH_CONTROL_MILESTONES.includes(milestone)) {
      invalid = true
      return
    }
    invalid = true
  }

  const finish = () => {
    if (summary) return summary
    if (pending.length !== 0) invalid = true
    const milestones = [
      ...(childObserved ? ['actual-ssh-child-observed'] : []),
      ...(childObserved ? diagnosticMilestones : []),
      ...(socketObserved && !invalid ? ['control-socket-observed'] : []),
    ]
    const classification = invalid || milestones.length === 0
      ? 'unknown'
      : (milestones.length === OPENSSH_CONTROL_MILESTONES.length ? 'complete' : 'partial')
    summary = freezeMilestoneSummary(
      classification,
      milestones,
      byteCount,
      `sha256-${hash.copy().digest('hex')}`,
    )
    pending = Buffer.alloc(0)
    return summary
  }

  const failClosed = () => {
    invalid = true
    if (summary && summary.classification !== 'unknown') {
      const milestones = summary.milestones.at(-1) === 'control-socket-observed'
        ? summary.milestones.slice(0, -1)
        : summary.milestones
      summary = freezeMilestoneSummary(
        'unknown',
        milestones,
        summary.byteCount,
        summary.sha256,
      )
    }
    return finish()
  }

  const preSocketStatus = () => Object.freeze({
    invalid,
    ready: !invalid && childObserved && diagnosticMilestones.length === 3,
  })

  return Object.freeze({ write, rejectOpaque, observe, finish, failClosed, preSocketStatus })
}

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
  if (normalized.masterDiagnostics !== undefined) {
    const diagnostic = normalized.masterDiagnostics
    if (
      !diagnostic
      || typeof diagnostic !== 'object'
      || Array.isArray(diagnostic)
      || Object.keys(diagnostic).sort().join(',') !== 'format,maxBytes'
      || diagnostic.format !== 'openssh-control-milestones-v1'
      || !Number.isSafeInteger(diagnostic.maxBytes)
      || diagnostic.maxBytes <= 0
      || diagnostic.maxBytes > 65_536
      || typeof normalized.masterChildExecutable !== 'string'
      || !normalized.masterChildExecutable.startsWith('/')
      || /[\r\n\0]/.test(normalized.masterChildExecutable)
    ) {
      throw protocolError(
        'SSH_CONTROL_DIAGNOSTIC_CONFIG_INVALID',
        'OpenSSH control-master diagnostics require a closed format, bound, and child executable.',
      )
    }
  }
  return normalized
}

function collectChild(child, diagnosticParser = null) {
  const stdoutChunks = []
  const stderrChunks = []
  let diagnosticStdoutInvalid = false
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
  child.stdout.on('data', (chunk) => {
    if (diagnosticParser) {
      const bytes = Buffer.from(chunk)
      if (bytes.length > 0) {
        diagnosticStdoutInvalid = true
        diagnosticParser.rejectOpaque(bytes)
      }
    } else {
      stdoutChunks.push(Buffer.from(chunk))
    }
  })
  child.stderr.on('data', (chunk) => {
    if (diagnosticParser) diagnosticParser.write(chunk)
    else stderrChunks.push(Buffer.from(chunk))
  })
  child.once('error', onError)
  child.once('close', onClose)
  return {
    terminal,
    get settled() { return settled },
    get terminalResult() { return terminalResult },
    get diagnosticStdoutInvalid() { return diagnosticStdoutInvalid },
    output() {
      return {
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      }
    },
    diagnostic() {
      return diagnosticParser?.finish() ?? null
    },
    collectedResult(result) {
      return createSshCollectedCommandResult(result, stdoutChunks, stderrChunks)
    },
    settleWithoutClose(signal = null) {
      child.stdin?.destroy()
      child.stdout?.destroy()
      child.stderr?.destroy()
      finish({ error: null, exitCode: null, signal })
    },
  }
}

function diagnosticMasterStdoutError(
  phaseId,
  master,
  diagnosticParser,
  { timedOut = false, termination = null } = {},
) {
  const terminal = master.state.terminalResult
  return createSshPhaseError(
    phaseId,
    {
      status: 'failed',
      exitCode: terminal?.exitCode ?? null,
      signal: terminal?.signal ?? null,
      stdout: '',
      stderr: '',
      diagnostic: diagnosticParser.failClosed(),
      ...(timedOut ? { timedOut: true } : {}),
      ...(termination ? { termination } : {}),
      error: {
        code: 'SSH_CONTROL_MASTER_STDOUT_INVALID',
        message: 'SSH control master stdout must remain empty while diagnostics are enabled.',
      },
    },
    'SSH_CONTROL_MASTER_STDOUT_INVALID',
    'SSH control master stdout must remain empty while diagnostics are enabled.',
  )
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

function spawnOwnedProcess(command, dependencies, label, diagnosticParser = null) {
  const spawnProcess = dependencies.spawnProcess ?? spawn
  const child = spawnProcess(command.executable, [...command.args], {
    detached: true,
    env: command.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const state = collectChild(child, diagnosticParser)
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

async function runDefaultControlOperation(
  operation,
  config,
  dependencies,
  timeoutMs = config.closeTimeoutMs,
) {
  if (!config.control) {
    throw protocolError('SSH_CONTROL_CONFIG_INVALID', 'A local control command is required.')
  }
  const owned = spawnOwnedProcess({
    ...config.control,
    args: [...config.control.args, '-O', operation, ...(config.control.suffixArgs ?? [])],
  }, dependencies, `SSH control ${operation}`)
  owned.child.stdin.end()
  const bounded = await waitBounded(
    owned.state.terminal,
    Math.min(config.closeTimeoutMs, timeoutMs),
  )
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
  return owned.state.collectedResult({
    ...result,
    termination: termination ?? result.lifecycleCleanup?.termination ?? null,
  })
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

function defaultFindControlMasterProcessIdentity(launcherPid) {
  const probe = spawnSync('/usr/bin/pgrep', ['-P', String(launcherPid)], {
    encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' },
    timeout: 1_000,
    maxBuffer: 4_096,
  })
  if (probe.error || probe.signal !== null || probe.stderr !== '') {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_PROBE_FAILED',
      'Bounded direct-child discovery failed.',
      probe.error,
    )
  }
  if (probe.status === 1 && probe.stdout === '') {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_CHILD_MISSING',
      'The actual OpenSSH master child was not observed.',
    )
  }
  if (probe.status !== 0 || typeof probe.stdout !== 'string') {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_PROBE_FAILED',
      'Bounded direct-child discovery returned an invalid result.',
    )
  }
  const lines = probe.stdout.trim().split('\n')
  if (lines.length !== 1 || !/^[1-9][0-9]*$/.test(lines[0])) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_CHILD_AMBIGUOUS',
      'The owned launcher did not expose exactly one direct child.',
    )
  }
  const pid = Number(lines[0])
  if (!Number.isSafeInteger(pid)) {
    throw processIdentityError(
      'SSH_PROCESS_IDENTITY_INVALID',
      'The discovered OpenSSH child PID exceeded its bound.',
    )
  }
  return defaultProbeControlProcessIdentity(pid)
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

function capturePreSocketMasterProof(config, launcherPid, dependencies) {
  const probeProcessIdentity = dependencies.probeControlProcessIdentity
    ?? defaultProbeControlProcessIdentity
  const launcher = captureOwnedLauncherIdentity(
    launcherPid,
    config.master.executable,
    probeProcessIdentity,
  )
  let discovered = launcher
  if (config.master.executable !== config.masterChildExecutable) {
    const findProcessIdentity = dependencies.findControlMasterProcessIdentity
      ?? defaultFindControlMasterProcessIdentity
    const candidate = findProcessIdentity(launcherPid)
    discovered = normalizeProcessIdentity(candidate, candidate?.pid)
  }
  const proof = captureOwnedMasterIdentity(
    discovered.pid,
    launcherPid,
    config.master.executable,
    config.masterChildExecutable,
    probeProcessIdentity,
  )
  if (!sameProcessIdentity(discovered, proof.master) || !sameProcessIdentity(launcher, proof.launcher)) {
    throw processIdentityError(
      'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
      'OpenSSH master or launcher identity changed during pre-socket binding.',
    )
  }
  return proof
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

async function waitForDefaultControlReady(
  config,
  master,
  runControlOperation,
  dependencies,
  diagnosticParser = null,
) {
  const probeProcessIdentity = dependencies.probeControlProcessIdentity
    ?? defaultProbeControlProcessIdentity
  const deadline = Date.now() + config.connectReadyTimeoutMs
  const failClosedResult = (result) => diagnosticParser
    ? { ...result, diagnostic: diagnosticParser.failClosed() }
    : result
  const readinessTimeoutError = () => createSshPhaseError(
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
      ...(diagnosticParser ? { diagnostic: diagnosticParser.failClosed() } : {}),
    },
    'SSH_CONTROL_READY_TIMEOUT',
    'SSH control master did not become ready.',
  )
  const assertReadinessDeadline = () => {
    if (Date.now() >= deadline) throw readinessTimeoutError()
  }
  const readReadinessSocket = () => {
    assertReadinessDeadline()
    try {
      const identity = readSocketIdentity(config.controlPath)
      assertReadinessDeadline()
      return identity
    } catch (error) {
      if (error?.code === 'SSH_CONTROL_READY_TIMEOUT') throw error
      assertReadinessDeadline()
      if (!diagnosticParser) throw error
      const result = failClosedResult(failedControlCheckResult(
        null,
        'SSH_CONTROL_SOCKET_INVALID',
        'Control path could not be proven as an owned Unix socket.',
      ))
      throw createSshPhaseError(
        'control-readiness-check',
        result,
        result.error.code,
        result.error.message,
      )
    }
  }
  let preSocketProof = null
  while (Date.now() < deadline) {
    if (diagnosticParser && master.state.diagnosticStdoutInvalid) {
      throw diagnosticMasterStdoutError('control-master', master, diagnosticParser)
    }
    if (master.state.settled) {
      const output = master.state.output()
      const result = {
        ...controlMasterResult(master.state.terminalResult, output),
        ...(diagnosticParser ? { diagnostic: master.state.diagnostic() } : {}),
      }
      throw createSshPhaseError(
        'control-master',
        result,
        'SSH_CONTROL_MASTER_EXIT',
        'SSH control master exited.',
      )
    }
    if (diagnosticParser && !preSocketProof) {
      try {
        preSocketProof = capturePreSocketMasterProof(config, master.pid, dependencies)
        master.adoptProcessGroup(preSocketProof.masterProcessGroupId)
        diagnosticParser.observe('actual-ssh-child-observed')
      } catch (error) {
        assertReadinessDeadline()
        if (error?.code !== 'SSH_CONTROL_MASTER_CHILD_MISSING' && error?.code !== 'ESRCH') {
          const result = failClosedResult(
            failedControlCheckResult(null, error.code, error.message),
          )
          throw createSshPhaseError(
            'control-readiness-check',
            result,
            result.error.code,
            result.error.message,
          )
        }
      }
      assertReadinessDeadline()
    }
    const identity = readReadinessSocket()
    if (identity) {
      const launcherPid = master.pid
      try {
        assertOwnedMasterPid(master, launcherPid)
      } catch (error) {
        assertReadinessDeadline()
        if (!diagnosticParser) throw error
        const result = failClosedResult(
          failedControlCheckResult(null, error.code, error.message),
        )
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
      if (diagnosticParser) {
        if (!preSocketProof) {
          const result = failClosedResult(
            failedControlCheckResult(
              null,
              'SSH_CONTROL_MASTER_CHILD_MISSING',
              'The control socket appeared before the actual OpenSSH child was bound.',
            ),
          )
          throw createSshPhaseError(
            'control-readiness-check',
            result,
            result.error.code,
            result.error.message,
          )
        }
        let currentProof
        try {
          currentProof = captureOwnedMasterIdentity(
            preSocketProof.master.pid,
            launcherPid,
            config.master.executable,
            config.masterChildExecutable,
            probeProcessIdentity,
          )
          if (!sameMasterProof(preSocketProof, currentProof)) {
            throw processIdentityError(
              'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
              'OpenSSH master or launcher identity changed before socket readiness.',
            )
          }
        } catch (error) {
          assertReadinessDeadline()
          const result = failClosedResult(
            failedControlCheckResult(null, error.code, error.message),
          )
          throw createSshPhaseError(
            'control-readiness-check',
            result,
            result.error.code,
            result.error.message,
          )
        }
        assertReadinessDeadline()
        const diagnosticStatus = diagnosticParser.preSocketStatus()
        if (diagnosticStatus.invalid) {
          const result = failClosedResult(
            failedControlCheckResult(
              null,
              'SSH_CONTROL_DIAGNOSTIC_UNKNOWN',
              'OpenSSH pre-readiness diagnostics were incomplete or ambiguous.',
            ),
          )
          throw createSshPhaseError(
            'control-readiness-check',
            result,
            result.error.code,
            result.error.message,
          )
        }
        if (!diagnosticStatus.ready) {
          const result = failClosedResult(
            failedControlCheckResult(
              null,
              'SSH_CONTROL_DIAGNOSTIC_UNKNOWN',
              'The control socket appeared before authentication diagnostics were proven.',
            ),
          )
          throw createSshPhaseError(
            'control-readiness-check',
            result,
            result.error.code,
            result.error.message,
          )
        }
        diagnosticParser.observe('control-socket-observed')
      }
      let frozenLauncherIdentity
      try {
        frozenLauncherIdentity = captureOwnedLauncherIdentity(
          launcherPid,
          config.master.executable,
          probeProcessIdentity,
        )
      } catch (error) {
        assertReadinessDeadline()
        const result = failClosedResult(
          failedControlCheckResult(null, error.code, error.message),
        )
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
      let check
      try {
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 0) throw readinessTimeoutError()
        const checkPromise = Promise.resolve().then(
          () => runControlOperation('check', remainingMs),
        )
        const boundedCheck = await waitBounded(checkPromise, remainingMs)
        if (!boundedCheck.settled) {
          try { await checkPromise } catch {
            // The absolute readiness timeout remains primary after owned operation cleanup.
          }
          throw readinessTimeoutError()
        }
        check = boundedCheck.value
        assertReadinessDeadline()
      } catch (error) {
        if (error?.code === 'SSH_CONTROL_READY_TIMEOUT') throw error
        assertReadinessDeadline()
        const result = failClosedResult(failedControlCheckResult(
          null,
          'SSH_CONTROL_CHECK_FAILED',
          'SSH control check failed.',
        ))
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      const normalized = normalizeControlCheckResult(check)
      assertReadinessDeadline()
      let result = normalized.result
      if (diagnosticParser && normalized.masterPid !== preSocketProof.master.pid) {
        result = failedControlCheckResult(
          check,
          'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
          'Control check identified a different OpenSSH master than the pre-socket binding.',
        )
      }
      try {
        assertOwnedMasterPid(master, launcherPid)
      } catch (error) {
        result = failedControlCheckResult(check, error.code, error.message)
      }
      assertReadinessDeadline()
      if (result.status !== 'passed') {
        result = failClosedResult(result)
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
        if (diagnosticParser && !sameMasterProof(preSocketProof, processIdentityBefore)) {
          throw processIdentityError(
            'SSH_CONTROL_MASTER_IDENTITY_CHANGED',
            'OpenSSH master or launcher identity changed after socket observation.',
          )
        }
        if (!sameProcessIdentity(frozenLauncherIdentity, processIdentityBefore.launcher)) {
          throw processIdentityError(
            'SSH_CONTROL_LAUNCHER_IDENTITY_CHANGED',
            'Owned launcher identity changed during readiness check.',
          )
        }
        master.adoptProcessGroup(processIdentityBefore.masterProcessGroupId)
      } catch (error) {
        assertReadinessDeadline()
        result = failClosedResult(failedControlCheckResult(check, error.code, error.message))
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
      const confirmed = readReadinessSocket()
      if (!sameIdentity(identity, confirmed)) {
        const socketCode = confirmed ? 'SSH_CONTROL_SOCKET_CHANGED' : 'SSH_CONTROL_SOCKET_LOST'
        result = failedControlCheckResult(
          check,
          socketCode,
          confirmed
            ? 'Control socket changed during readiness proof.'
            : 'Control socket disappeared during readiness proof.',
        )
        result = failClosedResult(result)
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
        assertReadinessDeadline()
        result = failClosedResult(failedControlCheckResult(check, error.code, error.message))
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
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
        assertReadinessDeadline()
        result = failClosedResult(failedControlCheckResult(check, error.code, error.message))
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
      const finalSocket = readReadinessSocket()
      if (!sameIdentity(confirmed, finalSocket)) {
        const socketCode = finalSocket ? 'SSH_CONTROL_SOCKET_CHANGED' : 'SSH_CONTROL_SOCKET_LOST'
        result = failedControlCheckResult(
          check,
          socketCode,
          finalSocket
            ? 'Control socket changed during final readiness validation.'
            : 'Control socket disappeared during final readiness validation.',
        )
        result = failClosedResult(result)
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
        assertReadinessDeadline()
        result = failClosedResult(failedControlCheckResult(check, error.code, error.message))
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      assertReadinessDeadline()
      const diagnostic = diagnosticParser ? master.state.diagnostic() : null
      assertReadinessDeadline()
      if (diagnostic && diagnostic.classification !== 'complete') {
        result = {
          ...failedControlCheckResult(
            check,
            'SSH_CONTROL_DIAGNOSTIC_UNKNOWN',
            'OpenSSH readiness diagnostics became incomplete or ambiguous.',
          ),
          diagnostic,
        }
        throw createSshPhaseError(
          'control-readiness-check',
          result,
          result.error.code,
          result.error.message,
        )
      }
      const socketIdentityBefore = Object.freeze({ ...identity })
      const socketIdentityAfter = Object.freeze({ ...finalSocket })
      assertReadinessDeadline()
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
          ...(diagnostic ? { diagnostic } : {}),
        }),
      })
    }
    await sleep(Math.min(config.pollIntervalMs, Math.max(1, deadline - Date.now())))
  }
  throw readinessTimeoutError()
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
  const diagnosticParser = config.masterDiagnostics
    ? createOpenSshControlMilestoneParser({ maxBytes: config.masterDiagnostics.maxBytes })
    : null
  let master
  try {
    master = spawnOwnedProcess(
      config.master,
      dependencies,
      'SSH control master',
      diagnosticParser,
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
    ? (operation, timeoutMs) => dependencies.runControlOperation(
        operation,
        config,
        master.child,
        timeoutMs,
      )
    : (operation, timeoutMs) => runDefaultControlOperation(
        operation,
        config,
        dependencies,
        timeoutMs,
      )
  let socketIdentity
  let readiness = null
  try {
    if (customReady) {
      socketIdentity = await customReady(config.controlPath, master.child, master.state.terminal)
    } else {
      const ready = await waitForDefaultControlReady(
        config,
        master,
        runControlOperation,
        dependencies,
        diagnosticParser,
      )
      socketIdentity = ready.socketIdentity
      readiness = ready.readiness
    }
  } catch (primary) {
    const termination = await master.terminate({
      graceMs: config.terminationGraceMs,
      reapMs: config.killReapTimeoutMs,
    })
    const primaryWithTermination = diagnosticParser
      && primary?.code === 'SSH_CONTROL_MASTER_STDOUT_INVALID'
      ? diagnosticMasterStdoutError(
          'control-master',
          master,
          diagnosticParser,
          { timedOut: primary?.code === 'SSH_CONTROL_READY_TIMEOUT', termination },
        )
      : withSshPhaseTerminalResult(
          primary,
          master.state.terminalResult,
          master.state.output(),
          termination,
          diagnosticParser ? master.state.diagnostic() : undefined,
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
        const normalizedExit = normalizeControlExitResult(controlExit)
        const result = diagnosticParser && normalizedExit.status !== 'passed'
          ? { ...normalizedExit, diagnostic: master.state.diagnostic() }
          : normalizedExit
        if (result.status !== 'passed') {
          failures.push(
            createSshPhaseErrorFromCollectedOutput(
              'control-exit',
              result,
              controlExit,
              'SSH_CONTROL_EXIT_FAILED',
              'SSH control exit operation failed.',
            )
            ?? cleanupResultError(
              result,
              'SSH_CONTROL_EXIT_FAILED',
              'SSH control exit operation failed.',
              'control-exit',
            ),
          )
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
        const stdoutInvalidBeforeTermination = diagnosticParser
          && master.state.diagnosticStdoutInvalid
        const termination = await master.terminate({
          graceMs: config.terminationGraceMs,
          reapMs: config.killReapTimeoutMs,
        })
        const terminal = master.state.terminalResult
        failures.push(stdoutInvalidBeforeTermination
          ? diagnosticMasterStdoutError(
              'control-master-close',
              master,
              diagnosticParser,
              { timedOut: true, termination },
            )
          : createSshPhaseError(
              'control-master-close',
              {
                status: 'failed',
                exitCode: terminal?.exitCode ?? null,
                signal: terminal?.signal ?? null,
                ...master.state.output(),
                ...(diagnosticParser ? { diagnostic: master.state.diagnostic() } : {}),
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
        const closeDiagnostic = diagnosticParser ? master.state.diagnostic() : null
        if (diagnosticParser && master.state.diagnosticStdoutInvalid) {
          failures.push(diagnosticMasterStdoutError(
            'control-master-close',
            master,
            diagnosticParser,
          ))
        } else if (closeDiagnostic && closeDiagnostic.classification !== 'complete') {
          failures.push(createSshPhaseError(
            'control-master-close',
            {
              status: 'failed',
              exitCode: master.state.terminalResult?.exitCode ?? null,
              signal: master.state.terminalResult?.signal ?? null,
              stdout: '',
              stderr: '',
              diagnostic: closeDiagnostic,
              error: {
                code: 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
                message: 'SSH control master emitted post-readiness diagnostic bytes.',
              },
            },
            'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
            'SSH control master emitted post-readiness diagnostic bytes.',
          ))
        }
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
