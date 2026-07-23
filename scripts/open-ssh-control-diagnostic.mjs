import { createHash } from 'node:crypto'

const parserProducedDiagnostics = new WeakSet()

export const OPENSSH_CONTROL_MILESTONES = Object.freeze([
  'actual-ssh-child-observed',
  'tcp-connected',
  'host-key-verified',
  'authenticated',
  'control-socket-observed',
])

export const OPENSSH_AUTHENTICATION_BOUNDARIES = Object.freeze([
  'unproven',
  'method-attempted',
  'rejected-exhausted',
  'authenticated',
  'unknown',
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
  /^debug1: setting up multiplex master socket$/,
  /^debug1: channel [0-9]+: new mux listener \[[^\]\r\n]{1,1024}\] \(inactive timeout: [0-9]+\)$/,
  /^debug1: control_persist_detach: backgrounding master process$/,
  /^debug1: forking to background$/,
  /^debug1: Entering interactive session\.$/,
  /^debug1: pledge: [a-z ]+$/,
  /^debug1: muxserver_listen: temporary control path \S+$/,
])

function protocolError(code, message) {
  const error = new Error(message)
  error.name = code
  error.code = code
  return error
}

function freezeMilestoneSummary(
  classification,
  authenticationBoundary,
  milestones,
  byteCount,
  sha256,
) {
  const summary = Object.freeze({
    schemaVersion: 1,
    classification,
    authenticationBoundary,
    milestones: Object.freeze([...milestones]),
    byteCount,
    sha256,
  })
  parserProducedDiagnostics.add(summary)
  return summary
}

export function isParserProducedSshControlDiagnostic(diagnostic) {
  return parserProducedDiagnostics.has(diagnostic)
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
  let authenticationState = 'unproven'
  let attemptedMethod = null
  let methodsAdvertised = false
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
    const authenticated = line.match(/^Authenticated to \S{1,255} \(\[[0-9a-fA-F:.]+\]:[1-9][0-9]{0,4}\) using "(password|publickey|keyboard-interactive)"\.$/)
    if (authenticated) {
      if (
        diagnosticMilestones.at(-1) !== 'host-key-verified'
        || !['unproven', 'method-attempted'].includes(authenticationState)
        || (attemptedMethod !== null && authenticated[1] !== attemptedMethod)
      ) {
        invalid = true
        return
      }
      authenticationState = 'authenticated'
      recordDiagnostic('authenticated')
      return
    }
    if (line === 'debug1: Authentications that can continue: publickey,password,keyboard-interactive') {
      if (diagnosticMilestones.at(-1) !== 'host-key-verified') {
        invalid = true
        return
      }
      if (authenticationState === 'unproven' && !methodsAdvertised) {
        methodsAdvertised = true
        return
      }
      if (authenticationState === 'method-attempted' && methodsAdvertised) {
        authenticationState = 'method-rejected'
        return
      }
      invalid = true
      return
    }
    if (line === 'debug1: Next authentication method: password') {
      if (
        diagnosticMilestones.at(-1) !== 'host-key-verified'
        || !methodsAdvertised
        || authenticationState !== 'unproven'
      ) {
        invalid = true
        return
      }
      authenticationState = 'method-attempted'
      attemptedMethod = 'password'
      return
    }
    if (line === 'debug1: No more authentication methods to try.') {
      if (authenticationState !== 'method-rejected') {
        invalid = true
        return
      }
      authenticationState = 'exhaustion-observed'
      return
    }
    if (/^[^@\s\r\n]{1,255}@\S{1,255}: Permission denied \(publickey,password,keyboard-interactive\)\.$/.test(line)) {
      if (authenticationState !== 'exhaustion-observed') {
        invalid = true
        return
      }
      authenticationState = 'rejected-exhausted'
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
    const authenticationBoundary = invalid
      ? 'unknown'
      : (['method-rejected', 'exhaustion-observed'].includes(authenticationState)
          ? 'method-attempted'
          : authenticationState)
    summary = freezeMilestoneSummary(
      classification,
      authenticationBoundary,
      milestones,
      byteCount,
      `sha256-${hash.copy().digest('hex')}`,
    )
    pending = Buffer.alloc(0)
    return summary
  }

  const failClosed = () => {
    invalid = true
    if (summary) {
      const milestones = summary.milestones.at(-1) === 'control-socket-observed'
        ? summary.milestones.slice(0, -1)
        : summary.milestones
      summary = freezeMilestoneSummary(
        'unknown',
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
