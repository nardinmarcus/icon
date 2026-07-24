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

export const OPENSSH_CONTROL_INVALIDATION_REASONS = Object.freeze([
  'unsupported-diagnostic',
  'warning-mixed-output',
  'evidence-sequence-invalid',
  'diagnostic-stream-invalid',
  'authentication-method-mismatch',
  'post-finish-diagnostic-mutation',
  'lifecycle-invalidated',
  'incomplete-terminal-envelope',
])

export const OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES = Object.freeze([
  'pre-child',
  'post-child',
  'post-tcp',
  'post-host-key',
  'authentication-method',
  'authenticated',
])

export const OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES = Object.freeze([
  'debug1',
  'debug2',
  'debug3',
  'banner',
  'other',
])

const OPENSSH_NEUTRAL_DIAGNOSTICS = Object.freeze([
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

const OPENSSH_CLIENT_VERSION_DIAGNOSTIC = /^debug1: OpenSSH_([A-Za-z0-9._-]+), (?:LibreSSL|OpenSSL) [A-Za-z0-9._-]+$/
const OPENSSH_10_2_P1_STRICT_KEX_SEND_RESET = 'debug1: ssh_packet_send2_wrapped: resetting send seqnr 3'
const OPENSSH_10_2_P1_DIRECT_EXT_INFO_SEND = 'debug1: Sending SSH2_MSG_EXT_INFO'
const OPENSSH_10_2_P1_STRICT_KEX_READ_RESET = 'debug1: ssh_packet_read_poll2: resetting read seqnr 3'

function protocolError(code, message) {
  const error = new Error(message)
  error.name = code
  error.code = code
  return error
}

function freezeMilestoneSummary(
  classification,
  authenticationBoundary,
  invalidationReason,
  milestones,
  byteCount,
  sha256,
  unsupportedDiagnosticFingerprint = null,
) {
  const summary = Object.freeze({
    schemaVersion: 1,
    classification,
    authenticationBoundary,
    invalidationReason,
    milestones: Object.freeze([...milestones]),
    byteCount,
    sha256,
    ...(unsupportedDiagnosticFingerprint === null
      ? {}
      : { unsupportedDiagnosticFingerprint }),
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
  let invalidationReason = null
  let childObserved = false
  let socketObserved = false
  let authenticationState = 'unproven'
  let attemptedMethod = null
  let methodsAdvertised = false
  let clientVersion = null
  let clientVersionEnvelopeCount = 0
  let clientVersionEnvelopeProven = false
  let strictKexSendResetSeen = false
  let directExtInfoSendSeen = false
  let strictKexReadResetSeen = false
  let summary = null
  let unsupportedDiagnosticFingerprint = null

  const invalidate = (reason, fingerprint = null) => {
    invalid = true
    if (invalidationReason === null) {
      invalidationReason = reason
      if (reason === 'unsupported-diagnostic') {
        unsupportedDiagnosticFingerprint = fingerprint
      }
    }
  }

  const parserStage = () => {
    if (!childObserved) return 'pre-child'
    if (authenticationState === 'authenticated') return 'authenticated'
    if (methodsAdvertised || authenticationState !== 'unproven') return 'authentication-method'
    if (diagnosticMilestones.at(-1) === 'host-key-verified') return 'post-host-key'
    if (diagnosticMilestones.at(-1) === 'tcp-connected') return 'post-tcp'
    return 'post-child'
  }

  const unsupportedLineClass = (lineBytes) => {
    const line = lineBytes.toString('ascii')
    const recognizedPrefixCount = line.match(/debug[123]: |Warning:|SSH-2\.0-/g)?.length ?? 0
    const debug = line.match(/^(debug[123]): ([\x20-\x7e]+)$/)
    if (debug && recognizedPrefixCount === 1) return debug[1]
    if (
      /^SSH-2\.0-[A-Za-z0-9._+-]+(?: [\x20-\x7e]+)?$/.test(line)
      && recognizedPrefixCount === 1
    ) return 'banner'
    return 'other'
  }

  const fingerprintUnsupportedLine = (rawLine, lineBytes) => {
    const terminatedRawLine = Buffer.concat([rawLine, Buffer.from([0x0a])])
    return Object.freeze({
      schemaVersion: 1,
      parserStage: parserStage(),
      lineClass: unsupportedLineClass(lineBytes),
      byteCount: terminatedRawLine.length,
      sha256: `sha256-${createHash('sha256').update(terminatedRawLine).digest('hex')}`,
    })
  }

  const recordDiagnostic = (milestone) => {
    const expected = OPENSSH_CONTROL_MILESTONES[diagnosticMilestones.length + 1]
    if (milestone !== expected) {
      invalidate('evidence-sequence-invalid')
      return
    }
    diagnosticMilestones.push(milestone)
  }

  const hasProvenOpenSsh102p1PostHostKeyPreAuthState = () => (
    clientVersionEnvelopeCount === 1
    && clientVersion === '10.2p1'
    && clientVersionEnvelopeProven
    && childObserved
    && diagnosticMilestones.length === 2
    && diagnosticMilestones.at(-1) === 'host-key-verified'
    && !methodsAdvertised
    && authenticationState === 'unproven'
  )

  const consumeLine = (rawLine) => {
    if (rawLine.length === 0 || rawLine.length > 4_096) {
      invalidate('diagnostic-stream-invalid')
      return
    }
    let lineBytes = rawLine
    if (lineBytes.at(-1) === 0x0d) lineBytes = lineBytes.subarray(0, -1)
    if (
      lineBytes.length === 0
      || lineBytes.some((byte) => byte < 0x20 || byte > 0x7e)
    ) {
      invalidate('diagnostic-stream-invalid')
      return
    }
    const line = lineBytes.toString('ascii')
    const clientVersionEnvelope = line.match(OPENSSH_CLIENT_VERSION_DIAGNOSTIC)
    if (clientVersionEnvelope) {
      clientVersionEnvelopeCount += 1
      clientVersion = clientVersionEnvelope[1]
      clientVersionEnvelopeProven = clientVersionEnvelopeCount === 1
        && childObserved
        && diagnosticMilestones.length === 0
        && !methodsAdvertised
        && authenticationState === 'unproven'
        && !strictKexSendResetSeen
      if (strictKexSendResetSeen) invalidate('evidence-sequence-invalid')
      return
    }
    if (line === OPENSSH_10_2_P1_STRICT_KEX_SEND_RESET) {
      if (
        rawLine.at(-1) !== 0x0d
        || !hasProvenOpenSsh102p1PostHostKeyPreAuthState()
        || strictKexSendResetSeen
      ) {
        invalidate('evidence-sequence-invalid')
        return
      }
      strictKexSendResetSeen = true
      return
    }
    if (line === OPENSSH_10_2_P1_DIRECT_EXT_INFO_SEND) {
      if (
        rawLine.at(-1) !== 0x0d
        || invalid
        || !hasProvenOpenSsh102p1PostHostKeyPreAuthState()
        || !strictKexSendResetSeen
        || directExtInfoSendSeen
      ) {
        invalidate('evidence-sequence-invalid')
        return
      }
      directExtInfoSendSeen = true
      return
    }
    if (line === OPENSSH_10_2_P1_STRICT_KEX_READ_RESET) {
      if (
        rawLine.at(-1) !== 0x0d
        || invalid
        || !hasProvenOpenSsh102p1PostHostKeyPreAuthState()
        || !strictKexSendResetSeen
        || !directExtInfoSendSeen
        || strictKexReadResetSeen
      ) {
        invalidate('evidence-sequence-invalid')
        return
      }
      strictKexReadResetSeen = true
      return
    }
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
      ) {
        invalidate('evidence-sequence-invalid')
        return
      }
      if (attemptedMethod !== null && authenticated[1] !== attemptedMethod) {
        invalidate('authentication-method-mismatch')
        return
      }
      authenticationState = 'authenticated'
      recordDiagnostic('authenticated')
      return
    }
    if (line === 'debug1: Authentications that can continue: publickey,password,keyboard-interactive') {
      if (diagnosticMilestones.at(-1) !== 'host-key-verified') {
        invalidate('evidence-sequence-invalid')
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
      invalidate('evidence-sequence-invalid')
      return
    }
    if (line === 'debug1: Next authentication method: password') {
      if (
        diagnosticMilestones.at(-1) !== 'host-key-verified'
        || !methodsAdvertised
        || authenticationState !== 'unproven'
      ) {
        invalidate('evidence-sequence-invalid')
        return
      }
      authenticationState = 'method-attempted'
      attemptedMethod = 'password'
      return
    }
    if (line === 'debug1: No more authentication methods to try.') {
      if (authenticationState !== 'method-rejected') {
        invalidate('evidence-sequence-invalid')
        return
      }
      authenticationState = 'exhaustion-observed'
      return
    }
    if (/^[^@\s\r\n]{1,255}@\S{1,255}: Permission denied \(publickey,password,keyboard-interactive\)\.$/.test(line)) {
      if (authenticationState !== 'exhaustion-observed') {
        invalidate('evidence-sequence-invalid')
        return
      }
      authenticationState = 'rejected-exhausted'
      return
    }
    if (OPENSSH_NEUTRAL_DIAGNOSTICS.some((pattern) => pattern.test(line))) return
    if (/^Warning:/.test(line)) {
      invalidate('warning-mixed-output')
      return
    }
    invalidate(
      'unsupported-diagnostic',
      fingerprintUnsupportedLine(rawLine, lineBytes),
    )
  }

  const collectBoundedBytes = (value) => {
    if (summary) {
      summary = null
      invalidate('post-finish-diagnostic-mutation')
    }
    const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)
    const remaining = maxBytes + 1 - byteCount
    if (remaining <= 0) {
      invalidate('diagnostic-stream-invalid')
      return
    }
    const bounded = bytes.subarray(0, remaining)
    hash.update(bounded)
    byteCount += bounded.length
    if (bounded.length !== bytes.length || byteCount > maxBytes) {
      invalidate('diagnostic-stream-invalid')
    }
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
    if (pending.length > 4_096) invalidate('diagnostic-stream-invalid')
  }

  const rejectOpaque = (value) => {
    const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)
    if (bytes.length === 0) return
    if (!summary) invalidate('diagnostic-stream-invalid')
    collectBoundedBytes(bytes)
  }

  const observe = (milestone) => {
    if (summary) {
      summary = null
      invalidate('post-finish-diagnostic-mutation')
    }
    if (milestone === 'actual-ssh-child-observed') {
      if (childObserved || socketObserved) invalidate('lifecycle-invalidated')
      childObserved = true
      return
    }
    if (milestone === 'control-socket-observed') {
      if (socketObserved || !childObserved || diagnosticMilestones.length !== 3) {
        invalidate('lifecycle-invalidated')
      }
      socketObserved = true
      return
    }
    if (!OPENSSH_CONTROL_MILESTONES.includes(milestone)) {
      invalidate('lifecycle-invalidated')
      return
    }
    invalidate('lifecycle-invalidated')
  }

  const finish = () => {
    if (summary) return summary
    if (pending.length !== 0) invalidate('diagnostic-stream-invalid')
    if (
      !invalid
      && authenticationState === 'exhaustion-observed'
    ) {
      invalidate('incomplete-terminal-envelope')
    }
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
      classification === 'unknown' && authenticationBoundary === 'unknown'
        ? invalidationReason
        : null,
      milestones,
      byteCount,
      `sha256-${hash.copy().digest('hex')}`,
      unsupportedDiagnosticFingerprint,
    )
    pending = Buffer.alloc(0)
    return summary
  }

  const failClosed = () => {
    invalidate('lifecycle-invalidated')
    if (summary) {
      const milestones = summary.milestones.at(-1) === 'control-socket-observed'
        ? summary.milestones.slice(0, -1)
        : summary.milestones
      summary = freezeMilestoneSummary(
        'unknown',
        'unknown',
        invalidationReason,
        milestones,
        summary.byteCount,
        summary.sha256,
        unsupportedDiagnosticFingerprint,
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
