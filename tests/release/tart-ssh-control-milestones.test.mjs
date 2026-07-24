import assert from 'node:assert/strict'
import { spawn as spawnChild } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createSshPhaseError, serializeCliError } from '../../scripts/cli-error.mjs'
import * as openSshDiagnosticApi from '../../scripts/open-ssh-control-diagnostic.mjs'
import {
  OPENSSH_AUTHENTICATION_BOUNDARIES,
  OPENSSH_CONTROL_MILESTONES,
  createOpenSshControlMilestoneParser,
  createTartSshControlChannel,
} from '../../scripts/tart-ssh-control.mjs'

const CHILD = 'actual-ssh-child-observed'
const TCP = 'tcp-connected'
const HOST_KEY = 'host-key-verified'
const AUTHENTICATED = 'authenticated'
const SOCKET = 'control-socket-observed'
const {
  OPENSSH_CONTROL_INVALIDATION_REASONS,
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES,
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES,
} = openSshDiagnosticApi

const diagnosticLines = Object.freeze({
  tcp: 'debug1: Connection established.\r\n',
  hostKey: "debug1: Host '192.0.2.10' is known and matches the ED25519 host key.\r\n",
  methods: 'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
  passwordAttempt: 'debug1: Next authentication method: password\r\n',
  passwordRejected: 'Permission denied, please try again.\r\n',
  exhausted: 'debug1: No more authentication methods to try.\r\n',
  finalDenied: 'fixture@192.0.2.10: Permission denied (publickey,password,keyboard-interactive).\r\n',
  authenticated: 'Authenticated to 192.0.2.10 ([192.0.2.10]:22) using "password".\r\n',
})
const openSsh102p1Line = 'debug1: OpenSSH_10.2p1, LibreSSL 3.3.6\r\n'
const strictKexSendResetLine = 'debug1: ssh_packet_send2_wrapped: resetting send seqnr 3\r\n'
const directExtInfoSendLine = 'debug1: Sending SSH2_MSG_EXT_INFO\r\n'
const strictKexReadResetLine = 'debug1: ssh_packet_read_poll2: resetting read seqnr 3\r\n'

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

function parse({ chunks = [], observed = [], maxBytes = 32_768 } = {}) {
  const parser = createOpenSshControlMilestoneParser({ maxBytes })
  for (const milestone of observed) parser.observe(milestone)
  for (const chunk of chunks) parser.write(chunk)
  return parser.finish()
}

test('exports one frozen closed OpenSSH control-master milestone vocabulary', () => {
  assert.deepEqual(OPENSSH_CONTROL_MILESTONES, [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET])
  assert.ok(Object.isFrozen(OPENSSH_CONTROL_MILESTONES))
})

test('exports one frozen closed post-host-key authentication-boundary vocabulary', () => {
  assert.deepEqual(OPENSSH_AUTHENTICATION_BOUNDARIES, [
    'unproven',
    'method-attempted',
    'rejected-exhausted',
    'authenticated',
    'unknown',
  ])
  assert.ok(Object.isFrozen(OPENSSH_AUTHENTICATION_BOUNDARIES))
})

test('exports one frozen closed invalidation-reason vocabulary', () => {
  assert.deepEqual(OPENSSH_CONTROL_INVALIDATION_REASONS, [
    'unsupported-diagnostic',
    'warning-mixed-output',
    'evidence-sequence-invalid',
    'diagnostic-stream-invalid',
    'authentication-method-mismatch',
    'post-finish-diagnostic-mutation',
    'lifecycle-invalidated',
    'incomplete-terminal-envelope',
  ])
  assert.ok(Object.isFrozen(OPENSSH_CONTROL_INVALIDATION_REASONS))
})

test('exports closed unsupported-diagnostic parser-stage and line-class vocabularies', () => {
  assert.deepEqual(OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES, [
    'pre-child',
    'post-child',
    'post-tcp',
    'post-host-key',
    'authentication-method',
    'authenticated',
  ])
  assert.deepEqual(OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES, [
    'debug1',
    'debug2',
    'debug3',
    'banner',
    'other',
  ])
  assert.ok(Object.isFrozen(OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES))
  assert.ok(Object.isFrozen(OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES))
})

test('exposes no provenance minting capability and rejects adversarial identities', () => {
  assert.deepEqual(Object.keys(openSshDiagnosticApi).sort(), [
    'OPENSSH_AUTHENTICATION_BOUNDARIES',
    'OPENSSH_CONTROL_INVALIDATION_REASONS',
    'OPENSSH_CONTROL_MILESTONES',
    'OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES',
    'OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES',
    'createOpenSshControlMilestoneParser',
    'isParserProducedSshControlDiagnostic',
  ])
  for (const name of Object.keys(openSshDiagnosticApi)) {
    assert.doesNotMatch(name, /bind|brand|factory|mark|mint|register/i)
  }

  const forged = Object.freeze({
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'method-attempted',
    invalidationReason: null,
    milestones: Object.freeze([CHILD, TCP, HOST_KEY]),
    byteCount: 1,
    sha256: sha256(Buffer.from('x')),
  })
  assert.equal(openSshDiagnosticApi.isParserProducedSshControlDiagnostic(forged), false)
  assert.equal(openSshDiagnosticApi.isParserProducedSshControlDiagnostic({ ...forged }), false)
  assert.equal(openSshDiagnosticApi.isParserProducedSshControlDiagnostic(new Proxy(forged, {})), false)

  const parser = openSshDiagnosticApi.createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write([
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    diagnosticLines.methods,
    diagnosticLines.passwordAttempt,
  ].join(''))
  const produced = parser.finish()
  assert.equal(openSshDiagnosticApi.isParserProducedSshControlDiagnostic(produced), true)
  assert.equal(openSshDiagnosticApi.isParserProducedSshControlDiagnostic({ ...produced }), false)
})

test('accepts only the exact OpenSSH 10.2p1 strict-KEX outgoing seqnr-3 reset at post-host-key pre-auth', () => {
  const bytes = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
  ].join(''), 'ascii')
  assert.equal(Buffer.byteLength(strictKexSendResetLine), 58)
  assert.equal(
    sha256(Buffer.from(strictKexSendResetLine, 'ascii')),
    'sha256-ecc7b262f4b6e98b130d138ac0bd5f7decefbf7170a349656339d10266225071',
  )

  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  for (const chunk of [bytes.subarray(0, 37), bytes.subarray(37, 109), bytes.subarray(109)]) {
    parser.write(chunk)
  }
  const summary = parser.finish()

  assert.deepEqual(summary, {
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'unproven',
    invalidationReason: null,
    milestones: [CHILD, TCP, HOST_KEY],
    byteCount: bytes.length,
    sha256: sha256(bytes),
  })
  const phaseError = createSshPhaseError('control-master', {
    status: 'failed',
    exitCode: 255,
    signal: null,
    stdout: '',
    stderr: '',
    diagnostic: summary,
    error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
  }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
  assert.deepEqual(serializeCliError(phaseError).cause.sshPhase.result.diagnostic, summary)
  assert.doesNotMatch(JSON.stringify(summary), /seqnr|ssh_packet|OpenSSH|debug1/)
})

test('never authorizes the strict-KEX template from a version envelope observed before child proof', () => {
  const cases = [
    {
      name: 'pre-child version followed by later proven transport',
      beforeChild: openSsh102p1Line,
      afterChild: `${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`,
    },
    {
      name: 'pre-child version duplicated after child proof',
      beforeChild: openSsh102p1Line,
      afterChild: `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`,
    },
    {
      name: 'pre-child version replayed only after host-key proof',
      beforeChild: openSsh102p1Line,
      afterChild: `${diagnosticLines.tcp}${diagnosticLines.hostKey}${openSsh102p1Line}${strictKexSendResetLine}`,
    },
  ]

  for (const scenario of cases) {
    const parser = createOpenSshControlMilestoneParser()
    parser.write(scenario.beforeChild)
    parser.observe(CHILD)
    parser.write(scenario.afterChild)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown', scenario.name)
    assert.equal(summary.authenticationBoundary, 'unknown', scenario.name)
    assert.doesNotMatch(JSON.stringify(summary), /seqnr|ssh_packet|OpenSSH|debug1/, scenario.name)
  }
})

test('fails the strict-KEX template closed on termination, direction, value, drift, version, stage, duplicate, and mixed output', () => {
  const prefix = `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}`
  const cases = [
    ['LF-only termination', `${prefix}${strictKexSendResetLine.replace('\r\n', '\n')}`],
    ...[0, 1, 2, 4, 30].map((sequenceNumber) => [
      `other sequence number ${sequenceNumber}`,
      `${prefix}${strictKexSendResetLine.replace('seqnr 3', `seqnr ${sequenceNumber}`)}`,
    ]),
    ['incoming read reset', `${prefix}debug1: ssh_packet_read_poll2: resetting read seqnr 3\r\n`],
    ['spacing drift', `${prefix}${strictKexSendResetLine.replace('seqnr 3', 'seqnr  3')}`],
    ['case drift', `${prefix}${strictKexSendResetLine.replace('resetting', 'Resetting')}`],
    ['prefix drift', `${prefix}prefix ${strictKexSendResetLine}`],
    ['suffix drift', `${prefix}${strictKexSendResetLine.replace('\r\n', ' suffix\r\n')}`],
    ['version drift', `${openSsh102p1Line.replace('10.2p1', '10.1p1')}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`],
    ['missing version envelope', `${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`],
    ['late version proof after host key', `${diagnosticLines.tcp}${diagnosticLines.hostKey}${openSsh102p1Line}${strictKexSendResetLine}`],
    ['duplicate version envelope', `${openSsh102p1Line}${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`],
    ['mixed version envelopes', `${openSsh102p1Line.replace('10.2p1', '10.1p1')}${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`],
    ['version envelope after template', `${prefix}${strictKexSendResetLine}${openSsh102p1Line}`],
    ['duplicate', `${prefix}${strictKexSendResetLine}${strictKexSendResetLine}`],
    ['pre-child', `${openSsh102p1Line}${strictKexSendResetLine}`],
    ['post-child', `${openSsh102p1Line}${strictKexSendResetLine}${diagnosticLines.tcp}${diagnosticLines.hostKey}`],
    ['post-tcp', `${openSsh102p1Line}${diagnosticLines.tcp}${strictKexSendResetLine}${diagnosticLines.hostKey}`],
    ['authentication-method stage', `${prefix}${diagnosticLines.methods}${strictKexSendResetLine}`],
    ['authenticated stage', `${prefix}${diagnosticLines.authenticated}${strictKexSendResetLine}`],
    ['warning mixed', `${prefix}${strictKexSendResetLine}Warning: later-private-warning\r\n`],
    ['unknown mixed', `${prefix}${strictKexSendResetLine}debug2: later-private-unknown\r\n`],
  ]

  for (const [name, bytes] of cases) {
    const parser = createOpenSshControlMilestoneParser()
    if (name !== 'pre-child') parser.observe(CHILD)
    parser.write(bytes)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown', name)
    assert.equal(summary.authenticationBoundary, 'unknown', name)
    assert.doesNotMatch(JSON.stringify(summary), /later-private|resetting send|resetting read|seqnr/, name)
  }

  for (const bytes of [
    Buffer.concat([Buffer.from(prefix), Buffer.from('debug1: ssh_packet_send2_wrapped: resetting send seqnr '), Buffer.from([0xff, 0x0a])]),
    Buffer.from(`${prefix}debug1: ssh_packet_send2_wrapped: resetting send seqnr 3\u0001\n`),
  ]) {
    const summary = parse({ observed: [CHILD], chunks: [bytes] })
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
    assert.equal(Object.hasOwn(summary, 'unsupportedDiagnosticFingerprint'), false)
  }
})

test('hands the first unsupported fingerprint to the exact later line after the neutral strict-KEX template', () => {
  const laterUnsupported = Buffer.from('debug2: later-private-unsupported\r\n', 'ascii')
  const accepted = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
  ].join(''), 'ascii')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(accepted)
  parser.write(laterUnsupported)
  const summary = parser.finish()

  assert.equal(summary.classification, 'unknown')
  assert.equal(summary.authenticationBoundary, 'unknown')
  assert.equal(summary.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(summary.milestones, [CHILD, TCP, HOST_KEY])
  assert.equal(summary.byteCount, accepted.length + laterUnsupported.length)
  assert.equal(summary.sha256, sha256(Buffer.concat([accepted, laterUnsupported])))
  assert.deepEqual(summary.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: laterUnsupported.length,
    sha256: sha256(laterUnsupported),
  })
  assert.doesNotMatch(JSON.stringify(summary), /later-private|resetting send|seqnr/)
})

test('accepts only the exact OpenSSH 10.2p1 direct initial-KEX EXT_INFO send after the strict reset', () => {
  const bytes = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
    directExtInfoSendLine,
  ].join(''), 'ascii')
  assert.equal(Buffer.byteLength(directExtInfoSendLine), 35)
  assert.equal(
    sha256(Buffer.from(directExtInfoSendLine, 'ascii')),
    'sha256-567d11794ac18f3131cd0a932396f0de66738bf04e3d1d26779e046d71b32368',
  )

  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  for (const chunk of [bytes.subarray(0, 19), bytes.subarray(19, 151), bytes.subarray(151)]) {
    parser.write(chunk)
  }
  const summary = parser.finish()

  assert.deepEqual(summary, {
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'unproven',
    invalidationReason: null,
    milestones: [CHILD, TCP, HOST_KEY],
    byteCount: bytes.length,
    sha256: sha256(bytes),
  })
  const phaseError = createSshPhaseError('control-master', {
    status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '',
    diagnostic: summary,
    error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
  }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
  assert.deepEqual(serializeCliError(phaseError).cause.sshPhase.result.diagnostic, summary)
  assert.doesNotMatch(JSON.stringify(summary), /EXT_INFO|Sending|OpenSSH|debug1/)
})

test('fails direct EXT_INFO send closed on termination, source, order, stage, duplicate, drift, and mixed output', () => {
  const acceptedPrefix = `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`
  const cases = [
    ['LF-only termination', `${acceptedPrefix}${directExtInfoSendLine.replace('\r\n', '\n')}`],
    ['server update function variant', `${acceptedPrefix}debug1: kex_server_update_ext_info: Sending SSH2_MSG_EXT_INFO\r\n`],
    ['maybe-send function variant', `${acceptedPrefix}debug1: kex_maybe_send_ext_info: Sending SSH2_MSG_EXT_INFO\r\n`],
    ['missing strict reset', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${directExtInfoSendLine}`],
    ['before strict reset', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${directExtInfoSendLine}${strictKexSendResetLine}`],
    ['duplicate', `${acceptedPrefix}${directExtInfoSendLine}${directExtInfoSendLine}`],
    ['duplicate version envelope', `${openSsh102p1Line}${acceptedPrefix}${directExtInfoSendLine}`],
    ['before host key', `${openSsh102p1Line}${diagnosticLines.tcp}${strictKexSendResetLine}${directExtInfoSendLine}${diagnosticLines.hostKey}`],
    ['authentication-method stage', `${acceptedPrefix}${diagnosticLines.methods}${directExtInfoSendLine}`],
    ['authenticated stage', `${acceptedPrefix}${diagnosticLines.authenticated}${directExtInfoSendLine}`],
    ['version drift', `${openSsh102p1Line.replace('10.2p1', '10.1p1')}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}`],
    ['spacing drift', `${acceptedPrefix}${directExtInfoSendLine.replace('Sending ', 'Sending  ')}`],
    ['case drift', `${acceptedPrefix}${directExtInfoSendLine.replace('Sending', 'sending')}`],
    ['prefix drift', `${acceptedPrefix}prefix ${directExtInfoSendLine}`],
    ['suffix drift', `${acceptedPrefix}${directExtInfoSendLine.replace('\r\n', ' suffix\r\n')}`],
    ['warning mixed', `${acceptedPrefix}${directExtInfoSendLine}Warning: later-private-warning\r\n`],
    ['unknown mixed', `${acceptedPrefix}${directExtInfoSendLine}debug2: later-private-unknown\r\n`],
  ]

  for (const [name, bytes] of cases) {
    const parser = createOpenSshControlMilestoneParser()
    parser.observe(CHILD)
    parser.write(bytes)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown', name)
    assert.equal(summary.authenticationBoundary, 'unknown', name)
    assert.doesNotMatch(JSON.stringify(summary), /later-private|EXT_INFO|Sending|OpenSSH/, name)
  }

  for (const bytes of [
    Buffer.concat([Buffer.from(acceptedPrefix), Buffer.from('debug1: Sending SSH2_MSG_EXT_INF'), Buffer.from([0xff, 0x0a])]),
    Buffer.from(`${acceptedPrefix}debug1: Sending SSH2_MSG_EXT_INFO\u0001\n`),
  ]) {
    const summary = parse({ observed: [CHILD], chunks: [bytes] })
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
    assert.equal(Object.hasOwn(summary, 'unsupportedDiagnosticFingerprint'), false)
  }
})

test('never authorizes direct EXT_INFO from a client version observed before child proof', () => {
  const parser = createOpenSshControlMilestoneParser()
  parser.write(openSsh102p1Line)
  parser.observe(CHILD)
  parser.write(`${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}`)
  const summary = parser.finish()
  assert.equal(summary.classification, 'unknown')
  assert.equal(summary.authenticationBoundary, 'unknown')
  assert.doesNotMatch(JSON.stringify(summary), /EXT_INFO|Sending|OpenSSH/)
})

test('never replays direct EXT_INFO after fail-closed or a sealed parser boundary', () => {
  const prefix = `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}`
  for (const seal of [
    (parser) => parser.failClosed(),
    (parser) => parser.finish(),
  ]) {
    const parser = createOpenSshControlMilestoneParser()
    parser.observe(CHILD)
    parser.write(prefix)
    seal(parser)
    parser.write(directExtInfoSendLine)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.authenticationBoundary, 'unknown')
    assert.doesNotMatch(JSON.stringify(summary), /EXT_INFO|Sending|OpenSSH/)
  }
})

test('hands the first later unsupported fingerprint through the neutral direct EXT_INFO send', () => {
  const laterUnsupported = Buffer.from('debug2: later-private-after-ext-info\r\n', 'ascii')
  const accepted = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
    directExtInfoSendLine,
  ].join(''), 'ascii')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(accepted)
  parser.write(laterUnsupported)
  const summary = parser.finish()

  assert.equal(summary.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(summary.milestones, [CHILD, TCP, HOST_KEY])
  assert.equal(summary.byteCount, accepted.length + laterUnsupported.length)
  assert.equal(summary.sha256, sha256(Buffer.concat([accepted, laterUnsupported])))
  assert.deepEqual(summary.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: laterUnsupported.length,
    sha256: sha256(laterUnsupported),
  })
  assert.doesNotMatch(JSON.stringify(summary), /later-private|EXT_INFO|Sending|OpenSSH|debug1/)
})

test('accepts only the exact OpenSSH 10.2p1 strict-KEX incoming seqnr-3 reset after direct EXT_INFO', () => {
  const bytes = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
    directExtInfoSendLine,
    strictKexReadResetLine,
  ].join(''), 'ascii')
  assert.equal(Buffer.byteLength(strictKexReadResetLine), 55)
  assert.equal(
    sha256(Buffer.from(strictKexReadResetLine, 'ascii')),
    'sha256-bfb353d2b413555f426df6630c0e4bafef61ed55e90cefb0395c0b9ba218a273',
  )

  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  for (const chunk of [bytes.subarray(0, 23), bytes.subarray(23, 174), bytes.subarray(174)]) {
    parser.write(chunk)
  }
  const summary = parser.finish()

  assert.deepEqual(summary, {
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'unproven',
    invalidationReason: null,
    milestones: [CHILD, TCP, HOST_KEY],
    byteCount: bytes.length,
    sha256: sha256(bytes),
  })
  const phaseError = createSshPhaseError('control-master', {
    status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '',
    diagnostic: summary,
    error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
  }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
  assert.deepEqual(serializeCliError(phaseError).cause.sshPhase.result.diagnostic, summary)
  assert.doesNotMatch(JSON.stringify(summary), /seqnr|ssh_packet|EXT_INFO|Sending|OpenSSH|debug1/)
})

test('fails strict-KEX incoming reset closed on termination, direction, order, stage, drift, and mixed output', () => {
  const acceptedPrefix = `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}`
  const cases = [
    ['LF-only termination', `${acceptedPrefix}${strictKexReadResetLine.replace('\r\n', '\n')}`],
    ...[0, 1, 2, 4, 30].map((sequenceNumber) => [
      `other sequence number ${sequenceNumber}`,
      `${acceptedPrefix}${strictKexReadResetLine.replace('seqnr 3', `seqnr ${sequenceNumber}`)}`,
    ]),
    ['send direction', `${acceptedPrefix}${strictKexSendResetLine}`],
    ['missing direct EXT_INFO', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${strictKexReadResetLine}`],
    ['before direct EXT_INFO', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${strictKexReadResetLine}${directExtInfoSendLine}`],
    ['missing outgoing reset', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${directExtInfoSendLine}${strictKexReadResetLine}`],
    ['before outgoing reset', `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexReadResetLine}${strictKexSendResetLine}${directExtInfoSendLine}`],
    ['duplicate', `${acceptedPrefix}${strictKexReadResetLine}${strictKexReadResetLine}`],
    ['pre-child', `${openSsh102p1Line}${strictKexReadResetLine}`],
    ['before host key', `${openSsh102p1Line}${diagnosticLines.tcp}${strictKexSendResetLine}${directExtInfoSendLine}${strictKexReadResetLine}${diagnosticLines.hostKey}`],
    ['authentication-method stage', `${acceptedPrefix}${diagnosticLines.methods}${strictKexReadResetLine}`],
    ['authenticated stage', `${acceptedPrefix}${diagnosticLines.authenticated}${strictKexReadResetLine}`],
    ['version drift', `${openSsh102p1Line.replace('10.2p1', '10.1p1')}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}${strictKexReadResetLine}`],
    ['spacing drift', `${acceptedPrefix}${strictKexReadResetLine.replace('read seqnr', 'read  seqnr')}`],
    ['case drift', `${acceptedPrefix}${strictKexReadResetLine.replace('resetting', 'Resetting')}`],
    ['prefix drift', `${acceptedPrefix}prefix ${strictKexReadResetLine}`],
    ['suffix drift', `${acceptedPrefix}${strictKexReadResetLine.replace('\r\n', ' suffix\r\n')}`],
    ['warning mixed', `${acceptedPrefix}${strictKexReadResetLine}Warning: later-private-warning\r\n`],
    ['unknown mixed', `${acceptedPrefix}${strictKexReadResetLine}debug2: later-private-unknown\r\n`],
  ]

  for (const [name, bytes] of cases) {
    const parser = createOpenSshControlMilestoneParser()
    if (name !== 'pre-child') parser.observe(CHILD)
    parser.write(bytes)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown', name)
    assert.equal(summary.authenticationBoundary, 'unknown', name)
    assert.doesNotMatch(JSON.stringify(summary), /later-private|resetting read|resetting send|seqnr|EXT_INFO|OpenSSH/, name)
  }

  for (const bytes of [
    Buffer.concat([Buffer.from(acceptedPrefix), Buffer.from('debug1: ssh_packet_read_poll2: resetting read seqnr '), Buffer.from([0xff, 0x0a])]),
    Buffer.from(`${acceptedPrefix}debug1: ssh_packet_read_poll2: resetting read seqnr 3\u0001\n`),
  ]) {
    const summary = parse({ observed: [CHILD], chunks: [bytes] })
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
    assert.equal(Object.hasOwn(summary, 'unsupportedDiagnosticFingerprint'), false)
  }
})

test('never authorizes strict-KEX incoming reset from pre-child or replayed version provenance', () => {
  const cases = [
    {
      beforeChild: openSsh102p1Line,
      afterChild: `${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}${strictKexReadResetLine}`,
    },
    {
      beforeChild: openSsh102p1Line,
      afterChild: `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}${strictKexReadResetLine}`,
    },
    {
      beforeChild: '',
      afterChild: `${diagnosticLines.tcp}${diagnosticLines.hostKey}${openSsh102p1Line}${strictKexSendResetLine}${directExtInfoSendLine}${strictKexReadResetLine}`,
    },
  ]
  for (const scenario of cases) {
    const parser = createOpenSshControlMilestoneParser()
    parser.write(scenario.beforeChild)
    parser.observe(CHILD)
    parser.write(scenario.afterChild)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.authenticationBoundary, 'unknown')
    assert.doesNotMatch(JSON.stringify(summary), /resetting|seqnr|EXT_INFO|OpenSSH/)
  }
})

test('never replays strict-KEX incoming reset after fail-closed or sealed parser boundaries', () => {
  const prefix = `${openSsh102p1Line}${diagnosticLines.tcp}${diagnosticLines.hostKey}${strictKexSendResetLine}${directExtInfoSendLine}`
  for (const seal of [
    (parser) => parser.failClosed(),
    (parser) => parser.finish(),
  ]) {
    const parser = createOpenSshControlMilestoneParser()
    parser.observe(CHILD)
    parser.write(prefix)
    seal(parser)
    parser.write(strictKexReadResetLine)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown')
    assert.equal(summary.authenticationBoundary, 'unknown')
    assert.doesNotMatch(JSON.stringify(summary), /resetting|seqnr|EXT_INFO|OpenSSH/)
  }
})

test('hands the first later unsupported fingerprint through the neutral strict-KEX incoming reset', () => {
  const laterUnsupported = Buffer.from('debug2: later-private-after-read-reset\r\n', 'ascii')
  const accepted = Buffer.from([
    openSsh102p1Line,
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    strictKexSendResetLine,
    directExtInfoSendLine,
    strictKexReadResetLine,
  ].join(''), 'ascii')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(accepted)
  parser.write(laterUnsupported)
  const summary = parser.finish()

  assert.equal(summary.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(summary.milestones, [CHILD, TCP, HOST_KEY])
  assert.equal(summary.byteCount, accepted.length + laterUnsupported.length)
  assert.equal(summary.sha256, sha256(Buffer.concat([accepted, laterUnsupported])))
  assert.deepEqual(summary.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: laterUnsupported.length,
    sha256: sha256(laterUnsupported),
  })
  assert.doesNotMatch(JSON.stringify(summary), /later-private|resetting read|seqnr|EXT_INFO|OpenSSH|debug1/)
})

test('fingerprints the exact first unsupported raw line with original LF or CRLF termination', () => {
  for (const terminator of ['\n', '\r\n']) {
    const rawLine = Buffer.from(`debug2: private-dynamic-token${terminator}`, 'ascii')
    const parser = createOpenSshControlMilestoneParser()
    parser.observe(CHILD)
    parser.write(rawLine.subarray(0, 9))
    parser.write(rawLine.subarray(9))
    const summary = parser.finish()

    assert.equal(summary.invalidationReason, 'unsupported-diagnostic')
    assert.deepEqual(summary.unsupportedDiagnosticFingerprint, {
      schemaVersion: 1,
      parserStage: 'post-child',
      lineClass: 'debug2',
      byteCount: rawLine.length,
      sha256: sha256(rawLine),
    })
    assert.ok(Object.isFrozen(summary.unsupportedDiagnosticFingerprint))
    assert.deepEqual(Object.keys(summary.unsupportedDiagnosticFingerprint).sort(), [
      'byteCount', 'lineClass', 'parserStage', 'schemaVersion', 'sha256',
    ])
    assert.doesNotMatch(JSON.stringify(summary), /private-dynamic-token|debug2:/)
  }
})

test('derives unsupported parser stage only from state proven before the invalid line', () => {
  const cases = [
    ['pre-child', () => {}],
    ['post-child', (parser) => parser.observe(CHILD)],
    ['post-tcp', (parser) => { parser.observe(CHILD); parser.write(diagnosticLines.tcp) }],
    ['post-host-key', (parser) => {
      parser.observe(CHILD)
      parser.write(`${diagnosticLines.tcp}${diagnosticLines.hostKey}`)
    }],
    ['authentication-method', (parser) => {
      parser.observe(CHILD)
      parser.write(`${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.methods}`)
    }],
    ['authenticated', (parser) => {
      parser.observe(CHILD)
      parser.write(`${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`)
    }],
  ]
  const producedStages = []
  for (const [stage, arrange] of cases) {
    const parser = createOpenSshControlMilestoneParser()
    arrange(parser)
    parser.write('debug3: unsupported-stage-secret\n')
    const produced = parser.finish().unsupportedDiagnosticFingerprint.parserStage
    assert.equal(produced, stage, stage)
    producedStages.push(produced)
  }
  assert.deepEqual(producedStages, OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES)
})

test('classifies only unambiguous case-sensitive ASCII prefixes and never reflects them', () => {
  const cases = [
    ['debug1', 'debug1: first-secret\n'],
    ['debug2', 'debug2: second-secret\n'],
    ['debug3', 'debug3: third-secret\n'],
    ['banner', 'SSH-2.0-private-banner\n'],
    ['other', 'Debug1: unknown-case-secret\n'],
    ['other', 'debug1: debug2: mixed-prefix-secret\n'],
    ['other', 'debug1: [debug2: bracket-mixed-secret]\n'],
    ['other', 'debug1: x(debug2: paren-mixed-secret)\n'],
    ['other', 'debug1: xdebug1: repeated-same-secret\n'],
    ['other', 'debug1: xdebug3: repeated-different-secret\n'],
    ['other', 'debug1: xWarning:concatenated-warning-secret\n'],
    ['other', 'debug1: [Warning:bracket-warning-secret]\n'],
    ['other', 'debug1: xWarning:first-warningWarning:second-warning-secret\n'],
    ['other', 'SSH-2.0-product [debug1: banner-mixed-secret]\n'],
    ['other', 'SSH-2.0-product [Warning:banner-warning-secret]\n'],
    ['other', 'SSH-2.0-productSSH-2.0-repeated-banner-secret\n'],
    ['other', 'plain other secret\n'],
  ]
  const producedClasses = []
  for (const [lineClass, raw] of cases) {
    const summary = parse({ chunks: [raw], observed: [CHILD] })
    assert.equal(summary.invalidationReason, 'unsupported-diagnostic', raw)
    assert.equal(summary.unsupportedDiagnosticFingerprint.lineClass, lineClass, raw)
    assert.equal(summary.unsupportedDiagnosticFingerprint.byteCount, Buffer.byteLength(raw), raw)
    assert.equal(summary.unsupportedDiagnosticFingerprint.sha256, sha256(Buffer.from(raw, 'ascii')), raw)
    producedClasses.push(summary.unsupportedDiagnosticFingerprint.lineClass)
    assert.doesNotMatch(JSON.stringify(summary), /secret|debug[123]:|SSH-2\.0|Debug1:/)
  }
  assert.deepEqual(
    [...new Set(producedClasses)],
    OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES,
  )

  for (const raw of [
    Buffer.from([0xff, 0x0a]),
    Buffer.from('debug1: control\u0001secret\n', 'utf8'),
  ]) {
    const summary = parse({ chunks: [raw], observed: [CHILD] })
    assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
    assert.equal(Object.hasOwn(summary, 'unsupportedDiagnosticFingerprint'), false)
  }
})

test('assigns one closed first-invalidating reason for every parser and lifecycle boundary', () => {
  const prefix = `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.methods}`
  const cases = [
    {
      name: 'unsupported diagnostic line',
      build(parser) { parser.observe(CHILD); parser.write('debug1: version-drifted line\n') },
      reason: 'unsupported-diagnostic',
    },
    {
      name: 'warning mixed output',
      build(parser) { parser.observe(CHILD); parser.write('Warning: bounded but unsupported warning\n') },
      reason: 'warning-mixed-output',
    },
    {
      name: 'duplicate or out-of-order evidence',
      build(parser) { parser.observe(CHILD); parser.write(`${diagnosticLines.tcp}${diagnosticLines.tcp}`) },
      reason: 'evidence-sequence-invalid',
    },
    {
      name: 'byte line or encoding overflow',
      build(parser) { parser.observe(CHILD); parser.write(Buffer.from([0xff, 0x0a])) },
      reason: 'diagnostic-stream-invalid',
    },
    {
      name: 'authentication method mismatch',
      build(parser) {
        parser.observe(CHILD)
        parser.write(`${prefix}${diagnosticLines.passwordAttempt}Authenticated to 192.0.2.10 ([192.0.2.10]:22) using "publickey".\r\n`)
      },
      reason: 'authentication-method-mismatch',
    },
    {
      name: 'post-finish diagnostic mutation',
      build(parser) { parser.finish(); parser.write('late diagnostic bytes\n') },
      reason: 'post-finish-diagnostic-mutation',
    },
    {
      name: 'process socket or identity lifecycle invalidation',
      build(parser) { parser.failClosed('unsupported-diagnostic') },
      reason: 'lifecycle-invalidated',
    },
    {
      name: 'incomplete terminal envelope',
      build(parser) {
        parser.observe(CHILD)
        parser.write(`${prefix}${diagnosticLines.passwordAttempt}${diagnosticLines.methods}${diagnosticLines.exhausted}`)
      },
      reason: 'incomplete-terminal-envelope',
    },
  ]
  for (const scenario of cases) {
    const parser = createOpenSshControlMilestoneParser()
    scenario.build(parser)
    const summary = parser.finish()
    assert.equal(summary.classification, 'unknown', scenario.name)
    assert.equal(summary.authenticationBoundary, 'unknown', scenario.name)
    assert.equal(summary.invalidationReason, scenario.reason, scenario.name)
    assert.equal(OPENSSH_CONTROL_INVALIDATION_REASONS.includes(summary.invalidationReason), true)
  }
})

test('keeps the first invalidating boundary while later bytes update only the bounded byte proof', () => {
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write('debug1: first unsupported shape\n')
  const first = parser.finish()
  parser.write('Warning: later cleanup warning\n')
  parser.failClosed()
  const final = parser.finish()

  assert.equal(first.invalidationReason, 'unsupported-diagnostic')
  assert.equal(final.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(final.unsupportedDiagnosticFingerprint, first.unsupportedDiagnosticFingerprint)
  assert.ok(final.byteCount > first.byteCount)
  assert.notEqual(final.sha256, first.sha256)
})

test('serializer requires one exact trusted fingerprint only for unsupported-diagnostic', () => {
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write('debug1: unsupported-private-line\r\n')
  const diagnostic = parser.finish()
  const serializeDiagnostic = (value) => {
    const error = createSshPhaseError('control-master', {
      status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '', diagnostic: value,
      error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
    }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
    return serializeCliError(error).cause.sshPhase.result.diagnostic
  }

  assert.deepEqual(
    serializeDiagnostic(diagnostic)?.unsupportedDiagnosticFingerprint,
    diagnostic.unsupportedDiagnosticFingerprint,
  )
  assert.equal(serializeDiagnostic({ ...diagnostic }), undefined)
  assert.equal(serializeDiagnostic(new Proxy(diagnostic, {})), undefined)
  assert.equal(serializeDiagnostic({
    ...diagnostic,
    unsupportedDiagnosticFingerprint: {
      ...diagnostic.unsupportedDiagnosticFingerprint,
      sha256: sha256(Buffer.from('forged')),
    },
  }), undefined)

  const validParser = createOpenSshControlMilestoneParser()
  validParser.observe(CHILD)
  validParser.write(diagnosticLines.tcp)
  const valid = validParser.finish()
  assert.equal(serializeDiagnostic({
    ...valid,
    unsupportedDiagnosticFingerprint: diagnostic.unsupportedDiagnosticFingerprint,
  }), undefined)
  assert.throws(() => {
    diagnostic.unsupportedDiagnosticFingerprint.lineClass = 'other'
  }, TypeError)
})

test('classifies a chunk-split multibyte line as a stream failure with exact private byte proof', () => {
  const splitMultibyte = Buffer.from('é\n', 'utf8')
  const laterRawLine = Buffer.from('Warning: later raw-multibyte-secret\n', 'utf8')
  const exactBytes = Buffer.concat([splitMultibyte, laterRawLine])
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(splitMultibyte.subarray(0, 1))
  parser.write(splitMultibyte.subarray(1))
  parser.write(laterRawLine)
  const summary = parser.finish()

  assert.equal(summary.classification, 'unknown')
  assert.equal(summary.authenticationBoundary, 'unknown')
  assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
  assert.equal(summary.byteCount, exactBytes.length)
  assert.equal(summary.sha256, sha256(exactBytes))
  assert.doesNotMatch(JSON.stringify(summary), /é|raw-multibyte-secret|Warning:/)
})

test('classifies a chunk-split overlong line as a stream failure and preserves its first reason', () => {
  const overlongLine = Buffer.from(`${'A'.repeat(4_097)}\n`, 'ascii')
  const laterRawLine = Buffer.from('debug1: later-unsupported-secret\n', 'ascii')
  const exactBytes = Buffer.concat([overlongLine, laterRawLine])
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(overlongLine.subarray(0, 4_096))
  parser.write(overlongLine.subarray(4_096))
  parser.write(laterRawLine)
  const summary = parser.finish()

  assert.equal(summary.classification, 'unknown')
  assert.equal(summary.authenticationBoundary, 'unknown')
  assert.equal(summary.invalidationReason, 'diagnostic-stream-invalid')
  assert.equal(summary.byteCount, exactBytes.length)
  assert.equal(summary.sha256, sha256(exactBytes))
  assert.doesNotMatch(JSON.stringify(summary), /AAAA|later-unsupported-secret|debug1:/)
})

test('uses null invalidation reason outside unknown authentication evidence', () => {
  const completeParser = createOpenSshControlMilestoneParser()
  completeParser.observe(CHILD)
  completeParser.write(`${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`)
  completeParser.observe(SOCKET)
  const complete = completeParser.finish()
  const partial = parse({ observed: [CHILD], chunks: [diagnosticLines.tcp] })
  const empty = parse()
  assert.equal(complete.invalidationReason, null)
  assert.equal(partial.invalidationReason, null)
  assert.equal(empty.invalidationReason, null)
})

test('serializes invalidation reasons only from exact parser-produced identities', () => {
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write('debug1: unsupported line\n')
  const diagnostic = parser.finish()
  const serializeDiagnostic = (value) => {
    const error = createSshPhaseError('control-master', {
      status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '', diagnostic: value,
      error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
    }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
    return serializeCliError(error).cause.sshPhase.result.diagnostic
  }

  assert.equal(serializeDiagnostic(diagnostic)?.invalidationReason, 'unsupported-diagnostic')
  assert.equal(serializeDiagnostic({ ...diagnostic }), undefined)
  assert.equal(serializeDiagnostic(new Proxy(diagnostic, {})), undefined)
  assert.equal(serializeDiagnostic(Object.freeze({ ...diagnostic })), undefined)
  assert.equal(serializeDiagnostic({ ...diagnostic, invalidationReason: undefined }), undefined)
  assert.equal(serializeDiagnostic({ ...diagnostic, invalidationReason: 'raw-token' }), undefined)
  assert.equal(serializeDiagnostic({
    ...diagnostic,
    classification: 'partial',
    authenticationBoundary: 'unproven',
  }), undefined)
})

test('streams chunked CRLF diagnostics into only ordered milestone identity plus byte count and hash', () => {
  const bytes = Buffer.from(
    `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
    'utf8',
  )
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  for (const chunk of [bytes.subarray(0, 7), bytes.subarray(7, 41), bytes.subarray(41)]) {
    parser.write(chunk)
  }
  parser.observe(SOCKET)
  const summary = parser.finish()

  assert.deepEqual(summary, {
    schemaVersion: 1,
    classification: 'complete',
    authenticationBoundary: 'authenticated',
    invalidationReason: null,
    milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET],
    byteCount: bytes.length,
    sha256: sha256(bytes),
  })
  assert.ok(Object.isFrozen(summary))
  assert.ok(Object.isFrozen(summary.milestones))
  const serialized = JSON.stringify(summary)
  for (const forbidden of ['192.0.2.10', 'password', 'debug1', 'host key']) {
    assert.equal(serialized.includes(forbidden), false)
  }
})

test('reports each proven pre-readiness boundary without inferring a later milestone', () => {
  const cases = [
    { observed: [CHILD], chunks: [], expected: [CHILD] },
    { observed: [CHILD], chunks: [diagnosticLines.tcp], expected: [CHILD, TCP] },
    {
      observed: [CHILD],
      chunks: [diagnosticLines.tcp, diagnosticLines.hostKey],
      expected: [CHILD, TCP, HOST_KEY],
    },
    {
      observed: [CHILD],
      chunks: [diagnosticLines.tcp, diagnosticLines.hostKey, diagnosticLines.authenticated],
      expected: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
    },
  ]
  for (const scenario of cases) {
    const summary = parse(scenario)
    assert.equal(summary.classification, 'partial')
    assert.deepEqual(summary.milestones, scenario.expected)
  }
})

test('empty diagnostics remain bounded unknown and do not infer an exit-255 root cause', () => {
  assert.deepEqual(parse(), {
    schemaVersion: 1,
    classification: 'unknown',
    authenticationBoundary: 'unproven',
    invalidationReason: null,
    milestones: [],
    byteCount: 0,
    sha256: sha256(Buffer.alloc(0)),
  })
})

test('classifies only exact post-host-key authentication boundaries without claiming credential submission', () => {
  const prefix = `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.methods}`
  const cases = [
    {
      name: 'no supported attempt evidence',
      chunks: [prefix],
      expectedBoundary: 'unproven',
    },
    {
      name: 'password method attempt reached',
      chunks: [prefix, diagnosticLines.passwordAttempt],
      expectedBoundary: 'method-attempted',
    },
    {
      name: 'server rejection after the method attempt does not claim exhaustion',
      chunks: [prefix, diagnosticLines.passwordAttempt, diagnosticLines.methods],
      expectedBoundary: 'method-attempted',
    },
    {
      name: 'authentication methods explicitly exhausted',
      chunks: [
        prefix,
        diagnosticLines.passwordAttempt,
        diagnosticLines.methods,
        diagnosticLines.exhausted,
        diagnosticLines.finalDenied,
      ],
      expectedBoundary: 'rejected-exhausted',
    },
    {
      name: 'authenticated success',
      chunks: [prefix, diagnosticLines.passwordAttempt, diagnosticLines.authenticated],
      expectedBoundary: 'authenticated',
    },
  ]

  for (const scenario of cases) {
    const bytes = Buffer.from(scenario.chunks.join(''))
    const parser = createOpenSshControlMilestoneParser()
    parser.observe(CHILD)
    for (const chunk of [bytes.subarray(0, 11), bytes.subarray(11, 79), bytes.subarray(79)]) {
      parser.write(chunk)
    }
    const summary = parser.finish()
    assert.equal(summary.classification, 'partial', scenario.name)
    assert.equal(summary.authenticationBoundary, scenario.expectedBoundary, scenario.name)
    assert.equal(summary.byteCount, bytes.length, scenario.name)
    assert.equal(summary.sha256, sha256(bytes), scenario.name)
    const serialized = JSON.stringify(summary)
    for (const forbidden of ['password', 'fixture', '192.0.2.10', 'Permission denied', 'debug1']) {
      assert.equal(serialized.includes(forbidden), false, `${scenario.name}: ${forbidden}`)
    }
  }
})

test('fails post-host-key authentication evidence closed on mixed, duplicate, conflict, order, prompt, version drift, and raw-byte ambiguity', () => {
  const prefix = `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.methods}`
  const cases = [
    ['rejection before attempt', `${prefix}${diagnosticLines.passwordRejected}`],
    ['retry prompt after rejection', `${prefix}${diagnosticLines.passwordAttempt}${diagnosticLines.methods}${diagnosticLines.passwordRejected}`],
    ['duplicate attempt', `${prefix}${diagnosticLines.passwordAttempt}${diagnosticLines.passwordAttempt}`],
    ['mixed attempted and successful method', `${prefix}${diagnosticLines.passwordAttempt}Authenticated to 192.0.2.10 ([192.0.2.10]:22) using "publickey".\r\n`],
    ['conflicting success after rejection', `${prefix}${diagnosticLines.passwordAttempt}${diagnosticLines.passwordRejected}${diagnosticLines.authenticated}`],
    ['unreviewed method', `${prefix}debug1: Next authentication method: keyboard-interactive\r\n`],
    ['prompt ambiguity', `${prefix}${diagnosticLines.passwordAttempt}fixture@host's password: \r\n`],
    ['warning mixed', `${prefix}${diagnosticLines.passwordAttempt}Warning: password expired\r\n`],
    ['invalid utf8', Buffer.concat([Buffer.from(prefix), Buffer.from([0xff, 0x0a])])],
  ]
  for (const [name, bytes] of cases) {
    const summary = parse({ chunks: [bytes], observed: [CHILD] })
    assert.equal(summary.classification, 'unknown', name)
    assert.equal(summary.authenticationBoundary, 'unknown', name)
    const serialized = JSON.stringify(summary)
    for (const forbidden of ['keyboard-interactive', "host's password", 'expired', 'Permission denied']) {
      assert.equal(serialized.includes(forbidden), false, `${name}: ${forbidden}`)
    }
  }
})

test('post-finish invalidation atomically forces an unknown authentication boundary', () => {
  const parser = createOpenSshControlMilestoneParser()
  const early = parser.finish()
  assert.equal(early.classification, 'unknown')
  assert.equal(early.authenticationBoundary, 'unproven')

  const invalidated = parser.failClosed()
  assert.equal(invalidated.classification, 'unknown')
  assert.equal(invalidated.authenticationBoundary, 'unknown')
  assert.notEqual(invalidated, early)
})

test('serializes positive authentication boundaries only from exact parser-produced identities', () => {
  const attemptedParser = createOpenSshControlMilestoneParser()
  attemptedParser.observe(CHILD)
  attemptedParser.write([
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    diagnosticLines.methods,
    diagnosticLines.passwordAttempt,
  ].join(''))
  const attempted = attemptedParser.finish()
  assert.equal(attempted.authenticationBoundary, 'method-attempted')

  const bytes = [
    diagnosticLines.tcp,
    diagnosticLines.hostKey,
    diagnosticLines.methods,
    diagnosticLines.passwordAttempt,
    diagnosticLines.methods,
    diagnosticLines.exhausted,
    diagnosticLines.finalDenied,
  ].join('')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(bytes)
  const diagnostic = parser.finish()
  assert.equal(diagnostic.authenticationBoundary, 'rejected-exhausted')

  const serializeDiagnostic = (value) => {
    const error = createSshPhaseError('control-master', {
      status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '', diagnostic: value,
      error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
    }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
    return serializeCliError(error).cause.sshPhase.result.diagnostic
  }

  assert.equal(serializeDiagnostic(attempted)?.authenticationBoundary, 'method-attempted')
  assert.equal(serializeDiagnostic({ ...attempted }), undefined)
  assert.equal(serializeDiagnostic({
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'method-attempted',
    milestones: [CHILD, TCP, HOST_KEY],
    byteCount: 1,
    sha256: sha256(Buffer.from('x')),
  }), undefined)
  assert.equal(serializeDiagnostic(diagnostic)?.authenticationBoundary, 'rejected-exhausted')
  assert.equal(serializeDiagnostic({ ...diagnostic }), undefined)
  assert.equal(serializeDiagnostic({
    ...diagnostic,
    sha256: sha256(Buffer.from('forged evidence')),
  }), undefined)
  assert.equal(serializeDiagnostic({
    schemaVersion: 1,
    classification: 'partial',
    authenticationBoundary: 'rejected-exhausted',
    milestones: [CHILD, TCP, HOST_KEY],
    byteCount: 1,
    sha256: sha256(Buffer.from('x')),
  }), undefined)
})

test('fails closed on overflow, unknown output, warning-mixed output, duplicates, and ambiguous ordering', () => {
  const cases = [
    {
      name: 'overflow',
      maxBytes: 8,
      observed: [CHILD],
      chunks: [diagnosticLines.tcp],
    },
    {
      name: 'unknown line',
      observed: [CHILD],
      chunks: ['debug1: unreviewed diagnostic shape\n'],
    },
    {
      name: 'warning mixed',
      observed: [CHILD],
      chunks: [diagnosticLines.tcp, 'Warning: private path /Users/admin/.ssh/config\n'],
    },
    {
      name: 'duplicate',
      observed: [CHILD],
      chunks: [diagnosticLines.tcp, diagnosticLines.tcp],
    },
    {
      name: 'missing child',
      chunks: [diagnosticLines.tcp],
    },
    {
      name: 'socket before auth',
      observed: [CHILD, SOCKET],
      chunks: [],
    },
    {
      name: 'host key before TCP',
      observed: [CHILD],
      chunks: [diagnosticLines.hostKey],
    },
  ]

  for (const scenario of cases) {
    const summary = parse(scenario)
    assert.equal(summary.classification, 'unknown', scenario.name)
    const expectedKeys = [
      'authenticationBoundary', 'byteCount', 'classification', 'invalidationReason', 'milestones', 'schemaVersion', 'sha256',
      ...(summary.invalidationReason === 'unsupported-diagnostic'
        ? ['unsupportedDiagnosticFingerprint']
        : []),
    ].sort()
    assert.deepEqual(Object.keys(summary).sort(), expectedKeys)
    const serialized = JSON.stringify(summary)
    assert.equal(serialized.includes('/Users/admin'), false, scenario.name)
    assert.equal(serialized.includes('unreviewed'), false, scenario.name)
  }
})

test('accepts only a reviewed neutral OpenSSH debug1 line set and never persists those raw lines', () => {
  const neutral = [
    'debug1: Reading configuration data /dev/null\n',
    'debug1: Connecting to 192.0.2.10 [192.0.2.10] port 22.\n',
    'debug1: Local version string SSH-2.0-OpenSSH_9.9\n',
    'debug1: SSH2_MSG_KEXINIT sent\n',
    'debug1: SSH2_MSG_KEXINIT received\n',
    'debug1: kex: host key algorithm: ssh-ed25519\n',
    'debug1: Server host key: ssh-ed25519 SHA256:secret-host-fingerprint\n',
    'debug1: Found key in /private/tmp/owned-known-hosts:1\n',
    'debug1: SSH2_MSG_SERVICE_ACCEPT received\n',
  ].join('')
  const bytes = `${neutral}${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.methods}${diagnosticLines.passwordAttempt}${diagnosticLines.authenticated}`
  const summary = parse({ chunks: [bytes], observed: [CHILD] })
  assert.equal(summary.classification, 'partial')
  assert.deepEqual(summary.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED])
  const serialized = JSON.stringify(summary)
  for (const forbidden of [
    '192.0.2.10', '/dev/null', 'secret-host-fingerprint', 'owned-known-hosts', 'password',
  ]) {
    assert.equal(serialized.includes(forbidden), false)
  }
})

test('accepts the exact sanitized host OpenSSH 10.2p1 pre-host-key transcript', () => {
  const transcript = [
    'debug1: OpenSSH_10.2p1, LibreSSL 3.3.6',
    'debug1: Reading configuration data /dev/null',
    'debug1: Authenticator provider $SSH_SK_PROVIDER did not resolve; disabling',
    'debug1: Connecting to 192.0.2.53 [192.0.2.53] port 22.',
    'debug1: fd 3 clearing O_NONBLOCK',
    'debug1: Connection established.',
    'debug1: no pubkey loaded from /Users/fixture/.ssh/id_rsa',
    'debug1: identity file /Users/fixture/.ssh/id_rsa type -1',
    'debug1: no identity pubkey loaded from /Users/fixture/.ssh/id_rsa',
    'debug1: no pubkey loaded from /Users/fixture/.ssh/id_ecdsa',
    'debug1: identity file /Users/fixture/.ssh/id_ecdsa type -1',
    'debug1: no identity pubkey loaded from /Users/fixture/.ssh/id_ecdsa',
    'debug1: no pubkey loaded from /Users/fixture/.ssh/id_ecdsa_sk',
    'debug1: identity file /Users/fixture/.ssh/id_ecdsa_sk type -1',
    'debug1: no identity pubkey loaded from /Users/fixture/.ssh/id_ecdsa_sk',
    'debug1: loaded pubkey from /Users/fixture/.ssh/id_ed25519: ED25519 SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'debug1: identity file /Users/fixture/.ssh/id_ed25519 type 2',
    'debug1: no identity pubkey loaded from /Users/fixture/.ssh/id_ed25519',
    'debug1: no pubkey loaded from /Users/fixture/.ssh/id_ed25519_sk',
    'debug1: identity file /Users/fixture/.ssh/id_ed25519_sk type -1',
    'debug1: no identity pubkey loaded from /Users/fixture/.ssh/id_ed25519_sk',
    'debug1: Local version string SSH-2.0-OpenSSH_10.2',
    'debug1: Remote protocol version 2.0, remote software version OpenSSH_10.2',
    'debug1: compat_banner: match: OpenSSH_10.2 pat OpenSSH* compat 0x04000000',
    "debug1: Authenticating to 192.0.2.53:22 as 'fixture-user'",
    'debug1: SSH2_MSG_KEXINIT sent',
    'debug1: SSH2_MSG_KEXINIT received',
    'debug1: kex: algorithm: mlkem768x25519-sha256',
    'debug1: kex: host key algorithm: ssh-ed25519',
    'debug1: kex: server->client cipher: chacha20-poly1305@openssh.com MAC: <implicit> compression: none',
    'debug1: kex: client->server cipher: chacha20-poly1305@openssh.com MAC: <implicit> compression: none',
    'debug1: expecting SSH2_MSG_KEX_ECDH_REPLY',
    'debug1: SSH2_MSG_KEX_ECDH_REPLY received',
    'debug1: Server host key: ssh-ed25519 SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.",
    'Authenticated to 192.0.2.53 ([192.0.2.53]:22) using "password".',
  ].join('\r\n') + '\r\n'
  const parser = createOpenSshControlMilestoneParser()
  parser.observe(CHILD)
  parser.write(Buffer.from(transcript))
  parser.observe(SOCKET)
  const summary = parser.finish()
  assert.equal(summary.classification, 'complete')
  assert.deepEqual(summary.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET])
  const serialized = JSON.stringify(summary)
  for (const secret of ['/Users/fixture', '192.0.2.53', 'fixture-user', 'AAAA', 'BBBB']) {
    assert.equal(serialized.includes(secret), false)
  }
})

function fakeChild(pid) {
  const child = new EventEmitter()
  child.pid = pid
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  return child
}

function identity(pid, parentPid, processGroupId, startedAt, executable) {
  return { pid, parentPid, processGroupId, startedAt, executable }
}

async function openDiagnosticFixture({
  diagnostics = `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
  finder,
  probe,
  exitAfterSocket = false,
  settleOnFirstSocketAssert = false,
  settleOnPidRead = null,
  settleOnPidReadDelayMs = 0,
  delayOnPidRead = null,
  pidReadDelayMs = 0,
  diagnosticsDuringCheck = null,
  diagnosticsOnExit = null,
  stdoutOnExit = null,
  controlCheckDelayMs = 0,
  connectReadyTimeoutMs = 200,
  controlCheckResult,
  controlCheckError,
  controlExitResult,
} = {}) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-control-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const launcherPid = 53101
  const masterPid = 53102
  const launcher = identity(launcherPid, 1, launcherPid, 'launcher-start', 'sshpass')
  const actualMaster = identity(masterPid, launcherPid, masterPid, 'master-start', '/usr/bin/ssh')
  const child = fakeChild(launcherPid)
  const pidReadSettleTarget = settleOnPidRead ?? (settleOnFirstSocketAssert ? 2 : null)
  if (pidReadSettleTarget !== null || delayOnPidRead !== null) {
    let pidReads = 0
    const waitBuffer = new Int32Array(new SharedArrayBuffer(4))
    Object.defineProperty(child, 'pid', {
      configurable: true,
      get() {
        pidReads += 1
        if (pidReads === delayOnPidRead && pidReadDelayMs > 0) {
          Atomics.wait(waitBuffer, 0, 0, pidReadDelayMs)
        }
        if (pidReads === pidReadSettleTarget) {
          if (settleOnPidReadDelayMs > 0) {
            Atomics.wait(waitBuffer, 0, 0, settleOnPidReadDelayMs)
          }
          child.emit('close', 255, null)
        }
        return launcherPid
      },
    })
  }
  const server = net.createServer()
  const order = []
  let listening
  try {
    const channel = await createTartSshControlChannel({
      controlRoot,
      controlPath,
      master: { executable: 'sshpass', args: ['-e', '/usr/bin/ssh'], env: { SSHPASS: 'secret' } },
      masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
      masterChildExecutable: '/usr/bin/ssh',
      session: { executable: '/usr/bin/ssh', args: ['-S', controlPath], env: {} },
      control: { executable: '/usr/bin/ssh', args: ['-S', controlPath], env: {} },
      connectReadyTimeoutMs,
      commandTimeoutMs: 100,
      terminationGraceMs: 5,
      killReapTimeoutMs: 5,
      closeTimeoutMs: 20,
      pollIntervalMs: 1,
    }, {
      spawnProcess() {
        listening ??= new Promise((resolve, reject) => {
          setImmediate(() => {
            child.stderr.write(diagnostics)
            server.once('error', reject)
            server.listen(controlPath, resolve)
          })
        })
        if (exitAfterSocket) {
          void listening.then(() => setTimeout(() => child.emit('close', 255, null), 20))
        }
        return child
      },
      findControlMasterProcessIdentity(pid) {
        order.push('find-child')
        return finder ? finder(pid, actualMaster) : { ...actualMaster }
      },
      probeControlProcessIdentity(pid) {
        order.push(`probe-${pid}`)
        if (probe) return probe(pid, { launcher, actualMaster })
        if (pid === launcherPid) return { ...launcher }
        if (pid === masterPid) return { ...actualMaster }
        throw Object.assign(new Error('missing'), { code: 'ESRCH' })
      },
      async runControlOperation(operation) {
        order.push(operation)
        await listening
        if (operation === 'check') {
          if (diagnosticsDuringCheck !== null) child.stderr.write(diagnosticsDuringCheck)
          if (controlCheckError) throw controlCheckError
          if (controlCheckDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, controlCheckDelayMs))
          }
          if (controlCheckResult) return controlCheckResult
          return { exitCode: 0, signal: null, stdout: '', stderr: `Master running (pid=${masterPid})\r\n` }
        }
        if (diagnosticsOnExit !== null) child.stderr.write(diagnosticsOnExit)
        if (stdoutOnExit !== null) child.stdout.write(stdoutOnExit)
        await new Promise((resolve) => server.close(resolve))
        setImmediate(() => child.emit('close', 0, null))
        return controlExitResult
          ?? { exitCode: 0, signal: null, stdout: '', stderr: 'Exit request sent.\r\n' }
      },
      killProcessGroup() {},
      probeProcessGroup() { return false },
    })
    return {
      channel,
      order,
      async cleanup() {
        await channel.close()
        if (server.listening) await new Promise((resolve) => server.close(resolve))
        rmSync(parent, { recursive: true, force: true })
      },
    }
  } catch (error) {
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    rmSync(parent, { recursive: true, force: true })
    throw error
  }
}

async function runDefaultDiagnosticControlExit(exitStdoutChunks, exitStderrChunks) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-raw-exit-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const masterPid = 54301
  const master = fakeChild(masterPid)
  const server = net.createServer()
  let spawnCount = 0
  try {
    const channel = await createTartSshControlChannel({
      controlRoot,
      controlPath,
      master: { executable: '/usr/bin/ssh', args: ['master'], env: {} },
      masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
      masterChildExecutable: '/usr/bin/ssh',
      session: { executable: '/usr/bin/ssh', args: [], env: {} },
      control: { executable: '/usr/bin/ssh', args: [], env: {} },
      connectReadyTimeoutMs: 200,
      commandTimeoutMs: 100,
      terminationGraceMs: 5,
      killReapTimeoutMs: 5,
      closeTimeoutMs: 20,
      pollIntervalMs: 1,
    }, {
      spawnProcess() {
        spawnCount += 1
        if (spawnCount === 1) {
          setImmediate(() => {
            master.stderr.write(
              `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
            )
            server.listen(controlPath)
          })
          return master
        }
        const control = fakeChild(masterPid + spawnCount)
        if (spawnCount === 2) {
          setImmediate(() => {
            control.stderr.write(`Master running (pid=${masterPid})\r\n`)
            control.emit('close', 0, null)
          })
          return control
        }
        setImmediate(() => {
          for (const chunk of exitStdoutChunks) control.stdout.write(chunk)
          for (const chunk of exitStderrChunks) control.stderr.write(chunk)
          server.close(() => {
            control.emit('close', 0, null)
            master.emit('close', 0, null)
          })
        })
        return control
      },
      probeControlProcessIdentity(pid) {
        if (pid !== masterPid) throw Object.assign(new Error('missing'), { code: 'ESRCH' })
        return identity(masterPid, 1, masterPid, 'raw-exit-master', '/usr/bin/ssh')
      },
      killProcessGroup() {},
      probeProcessGroup() { return false },
    })
    const close = await channel.close()
    assert.equal(close.status, 'failed')
    const failure = close.failures
      .map((error) => serializeCliError(error))
      .find((error) => error.cause?.sshPhase?.id === 'control-exit')
    assert.ok(failure)
    return failure.cause.sshPhase.result
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    rmSync(parent, { recursive: true, force: true })
  }
}

test('binds the actual SSH child before socket readiness and exposes only a complete summary', async () => {
  const fixture = await openDiagnosticFixture()
  try {
    const { readiness } = fixture.channel
    assert.equal(fixture.order.indexOf('find-child') < fixture.order.indexOf('check'), true)
    assert.deepEqual(readiness.diagnostic, {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'authenticated',
      invalidationReason: null,
      milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET],
      byteCount: Buffer.byteLength(
        `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
      ),
      sha256: sha256(Buffer.from(
        `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
      )),
    })
    const serialized = JSON.stringify(readiness)
    assert.equal(serialized.includes('192.0.2.10'), false)
    assert.equal(serialized.includes('secret'), false)
  } finally {
    await fixture.cleanup()
  }
})

test('fails closed when a socket appears before authentication is proven', async () => {
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        diagnostics: `${diagnosticLines.tcp}${diagnosticLines.hostKey}`,
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      assert.equal(primary.code, 'SSH_CONTROL_DIAGNOSTIC_UNKNOWN')
      const serialized = serializeCliError(primary)
      assert.equal(serialized.cause.sshPhase.result.diagnostic.classification, 'unknown')
      assert.deepEqual(serialized.cause.sshPhase.result.diagnostic.milestones, [CHILD, TCP, HOST_KEY])
      return true
    },
  )
})

test('fails closed when the pre-socket SSH child identity changes', async () => {
  let masterProbeCount = 0
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        probe(pid, { launcher, actualMaster }) {
          if (pid === launcher.pid) return { ...launcher }
          masterProbeCount += 1
          return {
            ...actualMaster,
            startedAt: masterProbeCount === 1 ? actualMaster.startedAt : 'replacement-start',
          }
        },
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      assert.equal(primary.code, 'SSH_CONTROL_MASTER_IDENTITY_CHANGED')
      const diagnostic = serializeCliError(primary).cause.sshPhase.result.diagnostic
      assert.equal(diagnostic.classification, 'unknown')
      assert.deepEqual(diagnostic.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED])
      return true
    },
  )
})

test('fails closed on parent, process-group, and executable drift with an unknown diagnostic', async () => {
  const cases = [
    {
      name: 'parent drift',
      mutate: (actualMaster) => ({ ...actualMaster, parentPid: actualMaster.parentPid + 20 }),
    },
    {
      name: 'process-group drift',
      mutate: (actualMaster) => ({ ...actualMaster, processGroupId: actualMaster.parentPid }),
    },
    {
      name: 'executable drift',
      mutate: (actualMaster) => ({ ...actualMaster, executable: '/usr/bin/false' }),
    },
  ]
  for (const scenario of cases) {
    let masterProbeCount = 0
    await assert.rejects(
      async () => {
        const unexpected = await openDiagnosticFixture({
          probe(pid, { launcher, actualMaster }) {
            if (pid === launcher.pid) return { ...launcher }
            masterProbeCount += 1
            return masterProbeCount === 1
              ? { ...actualMaster }
              : scenario.mutate(actualMaster)
          },
        })
        await unexpected.cleanup()
      },
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        const diagnostic = serializeCliError(primary).cause.sshPhase.result.diagnostic
        assert.equal(diagnostic.classification, 'unknown', scenario.name)
        assert.deepEqual(
          diagnostic.milestones,
          [CHILD, TCP, HOST_KEY, AUTHENTICATED],
          scenario.name,
        )
        return true
      },
    )
  }
})

test('first socket-before-auth stays unknown when the master then exits', async () => {
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        diagnostics: `${diagnosticLines.tcp}${diagnosticLines.hostKey}`,
        exitAfterSocket: true,
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      const diagnostic = serializeCliError(primary).cause.sshPhase.result.diagnostic
      assert.equal(diagnostic.classification, 'unknown')
      assert.deepEqual(diagnostic.milestones, [CHILD, TCP, HOST_KEY])
      return true
    },
  )
})

test('missing child and post-socket control-check failures retain an unknown diagnostic', async () => {
  const cases = [
    {
      name: 'missing child',
      options: {
        finder() {
          throw Object.assign(new Error('missing'), { code: 'SSH_CONTROL_MASTER_CHILD_MISSING' })
        },
      },
      expectedMilestones: [],
    },
    {
      name: 'noncanonical control check',
      options: {
        controlCheckResult: {
          exitCode: 0,
          signal: null,
          stdout: '',
          stderr: 'unexpected control output\n',
        },
      },
      expectedMilestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
    },
    {
      name: 'control check PID replacement',
      options: {
        controlCheckResult: {
          exitCode: 0,
          signal: null,
          stdout: '',
          stderr: 'Master running (pid=53999)\r\n',
        },
      },
      expectedMilestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
    },
    {
      name: 'control check throws',
      options: {
        controlCheckError: Object.assign(new Error('secret /Users/admin/.ssh/config'), {
          code: 'SSH_CONTROL_CHECK_ADAPTER_FAILED',
        }),
      },
      expectedMilestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
    },
  ]
  for (const scenario of cases) {
    await assert.rejects(
      async () => {
        const unexpected = await openDiagnosticFixture(scenario.options)
        await unexpected.cleanup()
      },
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        const serialized = serializeCliError(primary)
        const diagnostic = serialized.cause?.sshPhase?.result?.diagnostic
        assert.equal(diagnostic?.classification, 'unknown', scenario.name)
        assert.deepEqual(diagnostic?.milestones, scenario.expectedMilestones, scenario.name)
        assert.equal(JSON.stringify(serialized).includes('/Users/admin'), false, scenario.name)
        return true
      },
    )
  }
})

test('post-socket master identity drift retains an unknown diagnostic', async () => {
  let masterProbeCount = 0
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        probe(pid, { launcher, actualMaster }) {
          if (pid === launcher.pid) return { ...launcher }
          masterProbeCount += 1
          return masterProbeCount < 3
            ? { ...actualMaster }
            : { ...actualMaster, startedAt: 'post-socket-replacement' }
        },
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      const diagnostic = serializeCliError(primary).cause.sshPhase.result.diagnostic
      assert.equal(diagnostic.classification, 'unknown')
      assert.deepEqual(diagnostic.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED])
      return true
    },
  )
})

test('late warning, unknown, and overflow during control check invalidate the live diagnostic', async () => {
  const baselineBytes = Buffer.from(
    `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
  )
  const cases = [
    {
      name: 'warning',
      bytes: 'Warning: late private path /Users/admin/.ssh/config\n',
    },
    {
      name: 'unknown',
      bytes: 'debug1: late unreviewed diagnostic shape\n',
    },
    {
      name: 'overflow',
      bytes: Buffer.alloc(33_000, 0x41),
    },
  ]
  for (const scenario of cases) {
    await assert.rejects(
      async () => {
        const unexpected = await openDiagnosticFixture({ diagnosticsDuringCheck: scenario.bytes })
        await unexpected.cleanup()
      },
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        const serialized = serializeCliError(primary)
        const diagnostic = serialized.cause?.sshPhase?.result?.diagnostic
        assert.equal(diagnostic?.classification, 'unknown', scenario.name)
        assert.deepEqual(
          diagnostic?.milestones,
          [CHILD, TCP, HOST_KEY, AUTHENTICATED],
          scenario.name,
        )
        const lateBytes = Buffer.isBuffer(scenario.bytes)
          ? scenario.bytes
          : Buffer.from(scenario.bytes)
        assert.equal(
          diagnostic?.byteCount,
          scenario.name === 'overflow' ? 32_769 : baselineBytes.length + lateBytes.length,
          scenario.name,
        )
        assert.notEqual(diagnostic?.sha256, sha256(baselineBytes), scenario.name)
        assert.equal(JSON.stringify(serialized).includes('/Users/admin'), false, scenario.name)
        return true
      },
    )
  }
})

test('launcher exit in the first post-socket assertion keeps an unknown diagnostic', async () => {
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({ settleOnFirstSocketAssert: true })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      const diagnostic = serializeCliError(primary).cause?.sshPhase?.result?.diagnostic
      assert.equal(diagnostic?.classification, 'unknown')
      assert.deepEqual(diagnostic?.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED])
      return true
    },
  )
})

test('post-readiness master stderr fails close with only an updated bounded diagnostic', async () => {
  const lateBytes = 'Warning: close leaked /Users/admin/.ssh/config\n'
  const fixture = await openDiagnosticFixture({ diagnosticsOnExit: lateBytes })
  try {
    const readinessDiagnostic = fixture.channel.readiness.diagnostic
    assert.equal(readinessDiagnostic.classification, 'complete')
    const close = await fixture.channel.close()
    assert.equal(close.status, 'failed')
    const serializedFailures = close.failures.map((error) => serializeCliError(error))
    const diagnostic = serializedFailures
      .map((error) => error.cause?.sshPhase?.result?.diagnostic)
      .find(Boolean)
    assert.equal(diagnostic?.classification, 'unknown')
    assert.deepEqual(diagnostic?.milestones, [CHILD, TCP, HOST_KEY, AUTHENTICATED])
    assert.equal(
      diagnostic?.byteCount,
      readinessDiagnostic.byteCount + Buffer.byteLength(lateBytes),
    )
    assert.notEqual(diagnostic?.sha256, readinessDiagnostic.sha256)
    const serialized = JSON.stringify(serializedFailures)
    assert.equal(serialized.includes('/Users/admin'), false)
    assert.equal(serialized.includes('Warning:'), false)
  } finally {
    await fixture.cleanup()
  }
})

test('diagnostic close brands control-exit failure with only bounded opaque output evidence', async () => {
  const stdoutSecret = 'credential=control-exit-secret\n'
  const stderrSecret = 'Warning: /Users/admin/.ssh/private-control\n'
  const fixture = await openDiagnosticFixture({
    controlExitResult: {
      status: 'failed',
      exitCode: 1,
      signal: null,
      stdout: stdoutSecret,
      stderr: stderrSecret,
      error: {
        code: 'SSH_CONTROL_EXIT_ACK_INVALID',
        message: 'SSH control exit acknowledgement is not canonical.',
      },
    },
  })
  try {
    const close = await fixture.channel.close()
    assert.equal(close.status, 'failed')
    const controlExit = close.failures
      .map((error) => serializeCliError(error))
      .find((error) => error.cause?.sshPhase?.id === 'control-exit')
    assert.ok(controlExit)
    const result = controlExit.cause.sshPhase.result
    assert.equal(result.error.code, 'SSH_CONTROL_EXIT_ACK_INVALID')
    assert.equal(result.exitCode, 1)
    assert.equal(result.signal, null)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr, '')
    const opaqueBytes = Buffer.from(`${stdoutSecret}${stderrSecret}`)
    assert.deepEqual(result.outputDiagnostic, {
      schemaVersion: 1,
      classification: 'opaque',
      byteCount: opaqueBytes.length,
      sha256: sha256(opaqueBytes),
    })
    assert.equal(result.diagnostic.classification, 'complete')
    const serialized = JSON.stringify(result)
    assert.equal(serialized.includes('control-exit-secret'), false)
    assert.equal(serialized.includes('/Users/admin'), false)
  } finally {
    await fixture.cleanup()
  }
})

test('production control-exit hashes distinct invalid UTF-8 bytes without lossy decoding', async () => {
  const ff = await runDefaultDiagnosticControlExit([], [Buffer.from([0xff])])
  const fe = await runDefaultDiagnosticControlExit([], [Buffer.from([0xfe])])
  assert.deepEqual(ff.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: 1,
    sha256: sha256(Buffer.from([0xff])),
  })
  assert.deepEqual(fe.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: 1,
    sha256: sha256(Buffer.from([0xfe])),
  })
  assert.notEqual(ff.outputDiagnostic.sha256, fe.outputDiagnostic.sha256)
  assert.equal(ff.stdout, '')
  assert.equal(ff.stderr, '')
})

test('production control-exit hashes the exact raw multibyte byte-prefix boundary', async () => {
  const prefix = Buffer.alloc(65_536, 0x61)
  const multibyte = Buffer.from('💩')
  const result = await runDefaultDiagnosticControlExit([prefix, multibyte], [])
  const expected = Buffer.concat([prefix, multibyte.subarray(0, 1)])
  assert.deepEqual(result.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: 65_537,
    sha256: sha256(expected),
  })
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
})

test('diagnostic master early-exit stdout fails with a fixed private error and no raw bytes', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-stdout-exit-'))
  const child = fakeChild(53601)
  const secret = 'credential=/Users/admin/.ssh/id_ed25519\nsecond private line\n'
  setImmediate(() => {
    child.stdout.write(secret)
    child.emit('close', 255, null)
  })
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot: path.join(parent, 'control'),
        controlPath: path.join(parent, 'control', 'control.sock'),
        master: { executable: '/usr/bin/ssh', args: [], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 50,
        commandTimeoutMs: 50,
        terminationGraceMs: 5,
        killReapTimeoutMs: 5,
        closeTimeoutMs: 5,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => child,
        probeControlProcessIdentity(pid) {
          return identity(pid, 1, pid, 'stdout-exit-start', '/usr/bin/ssh')
        },
        killProcessGroup() {},
        probeProcessGroup() { return false },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_MASTER_STDOUT_INVALID')
        const serialized = serializeCliError(primary)
        const result = serialized.cause?.sshPhase?.result
        assert.equal(result?.stdout, '')
        assert.equal(result?.diagnostic?.classification, 'unknown')
        assert.equal(result?.diagnostic?.byteCount, Buffer.byteLength(secret))
        const json = JSON.stringify(serialized)
        assert.equal(json.includes('/Users/admin'), false)
        assert.equal(json.includes('credential='), false)
        assert.equal(json.includes('second private line'), false)
        return true
      },
    )
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
})

async function runDiagnosticTimeoutTermination(signal) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-term-diag-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const pid = signal === 'SIGTERM' ? 53701 : 53702
  const child = fakeChild(pid)
  const initialBytes = diagnosticLines.tcp
  const lateBytes = `Warning: ${signal} leaked /Users/admin/.ssh/config\n`
  let alive = true
  setImmediate(() => child.stderr.write(initialBytes))
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: '/usr/bin/ssh', args: [], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 20,
        commandTimeoutMs: 20,
        terminationGraceMs: 5,
        killReapTimeoutMs: 20,
        closeTimeoutMs: 20,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => child,
        probeControlProcessIdentity() {
          return identity(pid, 1, pid, 'timeout-start', '/usr/bin/ssh')
        },
        killProcessGroup(_groupId, sentSignal) {
          if (sentSignal !== signal) return
          child.stderr.write(lateBytes)
          alive = false
          setImmediate(() => child.emit('close', null, sentSignal))
        },
        probeProcessGroup() { return alive },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        const serialized = serializeCliError(primary)
        const result = serialized.cause?.sshPhase?.result
        assert.equal(result?.timedOut, true)
        assert.equal(result?.diagnostic?.classification, 'unknown')
        assert.deepEqual(result?.diagnostic?.milestones, [CHILD, TCP])
        assert.equal(
          result?.diagnostic?.byteCount,
          Buffer.byteLength(initialBytes) + Buffer.byteLength(lateBytes),
        )
        assert.notEqual(result?.diagnostic?.sha256, sha256(Buffer.from(initialBytes)))
        assert.equal(result?.termination?.termSent, true)
        assert.equal(result?.termination?.killSent, signal === 'SIGKILL')
        const json = JSON.stringify(serialized)
        assert.equal(json.includes('/Users/admin'), false)
        assert.equal(json.includes('Warning:'), false)
        return true
      },
    )
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
}

test('readiness-timeout TERM stderr refreshes the final bounded diagnostic', async () => {
  await runDiagnosticTimeoutTermination('SIGTERM')
})

test('readiness-timeout forced-KILL stderr refreshes the final bounded diagnostic', async () => {
  await runDiagnosticTimeoutTermination('SIGKILL')
})

async function runNonTimeoutDiagnosticTermination(signal, lateStream = 'stderr') {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-nontimeout-diag-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const launcherPid = signal === 'SIGTERM' ? 53711 : 53712
  const masterPid = launcherPid + 100
  const child = fakeChild(launcherPid)
  const server = net.createServer()
  const initialBytes = diagnosticLines.tcp
  const lateBytes = `Warning: ${signal} cleanup leaked /Users/admin/.ssh/config\n`
  let alive = true
  setImmediate(() => {
    child.stderr.write(initialBytes)
    server.listen(controlPath)
  })
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: 'sshpass', args: ['-e', '/usr/bin/ssh'], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 100,
        commandTimeoutMs: 20,
        terminationGraceMs: 5,
        killReapTimeoutMs: 20,
        closeTimeoutMs: 20,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => child,
        findControlMasterProcessIdentity() {
          return identity(masterPid, launcherPid, masterPid, 'non-timeout-master', '/usr/bin/ssh')
        },
        probeControlProcessIdentity(pid) {
          if (pid === launcherPid) {
            return identity(launcherPid, 1, launcherPid, 'non-timeout-launcher', 'sshpass')
          }
          return identity(masterPid, launcherPid, masterPid, 'non-timeout-master', '/usr/bin/ssh')
        },
        killProcessGroup(_groupId, sentSignal) {
          if (!alive || sentSignal !== signal) return
          child[lateStream].write(lateBytes)
          alive = false
          server.close(() => child.emit('close', null, sentSignal))
        },
        probeProcessGroup() { return alive },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_DIAGNOSTIC_UNKNOWN')
        const result = serializeCliError(primary).cause?.sshPhase?.result
        assert.equal(result?.timedOut, undefined)
        assert.equal(result?.diagnostic?.classification, 'unknown')
        assert.deepEqual(result?.diagnostic?.milestones, [CHILD, TCP])
        assert.equal(
          result?.diagnostic?.byteCount,
          Buffer.byteLength(initialBytes) + Buffer.byteLength(lateBytes),
        )
        assert.equal(result?.termination?.termSent, true)
        assert.equal(result?.termination?.killSent, signal === 'SIGKILL')
        const json = JSON.stringify(result)
        assert.equal(json.includes('/Users/admin'), false)
        assert.equal(json.includes('Warning:'), false)
        return true
      },
    )
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    rmSync(parent, { recursive: true, force: true })
  }
}

test('non-timeout readiness failure refreshes TERM cleanup diagnostics and termination', async () => {
  await runNonTimeoutDiagnosticTermination('SIGTERM')
})

test('non-timeout readiness failure refreshes forced-KILL cleanup diagnostics and termination', async () => {
  await runNonTimeoutDiagnosticTermination('SIGKILL')
})

test('non-timeout readiness primary survives TERM cleanup stdout while diagnostic refreshes', async () => {
  await runNonTimeoutDiagnosticTermination('SIGTERM', 'stdout')
})

test('non-timeout readiness primary survives forced-KILL cleanup stdout while diagnostic refreshes', async () => {
  await runNonTimeoutDiagnosticTermination('SIGKILL', 'stdout')
})

test('socket and complete diagnostics arriving during the final sleep remain an unproven timeout', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-deadline-race-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const launcherPid = 53721
  const masterPid = 53821
  const child = fakeChild(launcherPid)
  const server = net.createServer()
  let alive = true
  let controlOperationCalled = false
  setTimeout(() => {
    child.stderr.write(
      `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
    )
    server.listen(controlPath)
  }, 1)
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: 'sshpass', args: ['-e', '/usr/bin/ssh'], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 5,
        commandTimeoutMs: 20,
        terminationGraceMs: 5,
        killReapTimeoutMs: 20,
        closeTimeoutMs: 20,
        pollIntervalMs: 20,
      }, {
        spawnProcess: () => child,
        findControlMasterProcessIdentity() {
          return identity(masterPid, launcherPid, masterPid, 'deadline-master', '/usr/bin/ssh')
        },
        probeControlProcessIdentity(pid) {
          if (pid === launcherPid) {
            return identity(launcherPid, 1, launcherPid, 'deadline-launcher', 'sshpass')
          }
          return identity(masterPid, launcherPid, masterPid, 'deadline-master', '/usr/bin/ssh')
        },
        runControlOperation() {
          controlOperationCalled = true
          throw new Error('deadline-expired control operation must not run')
        },
        killProcessGroup(_groupId, sentSignal) {
          if (!alive || sentSignal !== 'SIGTERM') return
          alive = false
          server.close(() => child.emit('close', null, 'SIGTERM'))
        },
        probeProcessGroup() { return alive },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
        const result = serializeCliError(primary).cause?.sshPhase?.result
        assert.equal(result?.timedOut, true)
        assert.equal(result?.diagnostic?.classification, 'unknown')
        assert.deepEqual(
          result?.diagnostic?.milestones,
          [CHILD, TCP, HOST_KEY, AUTHENTICATED],
        )
        assert.equal(result?.diagnostic?.milestones.includes(SOCKET), false)
        assert.equal(controlOperationCalled, false)
        return true
      },
    )
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    rmSync(parent, { recursive: true, force: true })
  }
})

test('a control check crossing the absolute readiness deadline cannot return success', async () => {
  const startedAt = Date.now()
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        connectReadyTimeoutMs: 15,
        controlCheckDelayMs: 60,
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
      const result = serializeCliError(primary).cause?.sshPhase?.result
      assert.equal(result?.timedOut, true)
      assert.equal(result?.diagnostic?.classification, 'unknown')
      assert.deepEqual(
        result?.diagnostic?.milestones,
        [CHILD, TCP, HOST_KEY, AUTHENTICATED],
      )
      assert.equal(result?.diagnostic?.milestones.includes(SOCKET), false)
      assert.ok(Date.now() - startedAt < 100, 'control check cleanup exceeded its bounded tail')
      return true
    },
  )
})

test('a rejecting post-socket identity probe crossing the readiness deadline remains a timeout', async () => {
  let masterProbeCount = 0
  const waitBuffer = new Int32Array(new SharedArrayBuffer(4))
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        connectReadyTimeoutMs: 15,
        probe(pid, { launcher, actualMaster }) {
          if (pid === launcher.pid) return { ...launcher }
          masterProbeCount += 1
          if (masterProbeCount === 2) {
            Atomics.wait(waitBuffer, 0, 0, 30)
            throw new Error('late post-socket identity probe rejection')
          }
          return { ...actualMaster }
        },
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
      const result = serializeCliError(primary).cause?.sshPhase?.result
      assert.equal(result?.timedOut, true)
      assert.equal(result?.diagnostic?.classification, 'unknown')
      assert.deepEqual(
        result?.diagnostic?.milestones,
        [CHILD, TCP, HOST_KEY, AUTHENTICATED],
      )
      assert.equal(JSON.stringify(result).includes('late post-socket'), false)
      return true
    },
  )
  assert.equal(masterProbeCount, 2)
})

test('successful first post-socket liveness crossing the deadline precedes a missing-child failure', async () => {
  await assert.rejects(
    async () => {
      const unexpected = await openDiagnosticFixture({
        connectReadyTimeoutMs: 15,
        delayOnPidRead: 2,
        pidReadDelayMs: 30,
        finder() {
          throw Object.assign(new Error('missing child after deadline'), { code: 'ESRCH' })
        },
      })
      await unexpected.cleanup()
    },
    (error) => {
      const primary = error instanceof AggregateError ? error.errors[0] : error
      assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
      const result = serializeCliError(primary).cause?.sshPhase?.result
      assert.equal(result?.timedOut, true)
      assert.equal(result?.diagnostic?.classification, 'unknown')
      assert.equal(result?.diagnostic?.milestones.includes(SOCKET), false)
      assert.equal(JSON.stringify(result).includes('missing child after deadline'), false)
      return true
    },
  )
})

test('post-socket liveness failures cannot replace an expired readiness timeout', async () => {
  const observations = []
  for (const scenario of [
    { name: 'confirmed socket liveness', settleOnPidRead: 4 },
    { name: 'final socket liveness', settleOnPidRead: 5 },
  ]) {
    let caught = null
    let unexpected = null
    try {
      unexpected = await openDiagnosticFixture({
        connectReadyTimeoutMs: 15,
        settleOnPidRead: scenario.settleOnPidRead,
        settleOnPidReadDelayMs: 30,
      })
    } catch (error) {
      caught = error
    } finally {
      if (unexpected) await unexpected.cleanup()
    }
    assert.ok(caught, `${scenario.name} unexpectedly returned readiness`)
    const primary = caught instanceof AggregateError ? caught.errors[0] : caught
    observations.push({
      ...scenario,
      code: primary.code,
      result: serializeCliError(primary).cause?.sshPhase?.result,
    })
  }
  assert.deepEqual(
    observations.map(({ code }) => code),
    ['SSH_CONTROL_READY_TIMEOUT', 'SSH_CONTROL_READY_TIMEOUT'],
  )
  for (const observation of observations) {
    assert.equal(observation.result?.timedOut, true, observation.name)
    assert.equal(observation.result?.diagnostic?.classification, 'unknown', observation.name)
    assert.deepEqual(
      observation.result?.diagnostic?.milestones,
      [CHILD, TCP, HOST_KEY, AUTHENTICATED],
      observation.name,
    )
  }
})

test('near-deadline default control check finishes owned cleanup before namespace teardown', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-default-check-deadline-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const launcherPid = 53921
  const masterPid = 53922
  const child = fakeChild(launcherPid)
  const server = net.createServer()
  let masterAlive = true
  let controlPid = null
  setImmediate(() => {
    child.stderr.write(
      `${diagnosticLines.tcp}${diagnosticLines.hostKey}${diagnosticLines.authenticated}`,
    )
    server.listen(controlPath)
  })
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: 'sshpass', args: ['-e', process.execPath], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: process.execPath,
        session: { executable: process.execPath, args: [], env: {} },
        control: {
          executable: process.execPath,
          args: ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],
          env: {},
        },
        connectReadyTimeoutMs: 30,
        commandTimeoutMs: 20,
        terminationGraceMs: 10,
        killReapTimeoutMs: 30,
        closeTimeoutMs: 100,
        pollIntervalMs: 1,
      }, {
        spawnProcess(executable, args, options) {
          if (executable === 'sshpass') return child
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15)
          const spawned = spawnChild(executable, args, options)
          controlPid = spawned.pid
          return spawned
        },
        findControlMasterProcessIdentity() {
          return identity(masterPid, launcherPid, masterPid, 'default-deadline-master', process.execPath)
        },
        probeControlProcessIdentity(pid) {
          if (pid === launcherPid) {
            return identity(launcherPid, 1, launcherPid, 'default-deadline-launcher', 'sshpass')
          }
          return identity(masterPid, launcherPid, masterPid, 'default-deadline-master', process.execPath)
        },
        killProcessGroup(groupId, signal) {
          if (groupId === masterPid) {
            if (!masterAlive || signal !== 'SIGTERM') return
            masterAlive = false
            server.close(() => child.emit('close', null, signal))
            return
          }
          process.kill(-groupId, signal)
        },
        probeProcessGroup(groupId) {
          if (groupId === masterPid) return masterAlive
          try {
            process.kill(-groupId, 0)
            return true
          } catch (error) {
            if (error.code === 'ESRCH') return false
            throw error
          }
        },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
        assert.ok(controlPid)
        assert.equal(processExists(controlPid), false)
        assert.equal(existsSync(controlRoot), false)
        return true
      },
    )
  } finally {
    if (controlPid && processExists(controlPid)) {
      try { process.kill(controlPid, 'SIGKILL') } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    rmSync(parent, { recursive: true, force: true })
  }
})

async function runDiagnosticStdoutTimeoutTermination(signal, lateBytes) {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-stdout-timeout-'))
  const controlRoot = path.join(parent, 'control')
  const controlPath = path.join(controlRoot, 'control.sock')
  const pid = signal === 'SIGTERM' ? 53801 : 53802
  const child = fakeChild(pid)
  const initialBytes = diagnosticLines.tcp
  let alive = true
  setImmediate(() => child.stderr.write(initialBytes))
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot,
        controlPath,
        master: { executable: '/usr/bin/ssh', args: [], env: {} },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 20,
        commandTimeoutMs: 20,
        terminationGraceMs: 5,
        killReapTimeoutMs: 20,
        closeTimeoutMs: 20,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => child,
        probeControlProcessIdentity() {
          return identity(pid, 1, pid, 'stdout-timeout-start', '/usr/bin/ssh')
        },
        killProcessGroup(_groupId, sentSignal) {
          if (sentSignal !== signal) return
          child.stdout.write(lateBytes)
          alive = false
          setImmediate(() => child.emit('close', null, sentSignal))
        },
        probeProcessGroup() { return alive },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CONTROL_READY_TIMEOUT')
        const serialized = serializeCliError(primary)
        const result = serialized.cause?.sshPhase?.result
        assert.equal(serialized.cause?.sshPhase?.id, 'control-readiness-check')
        assert.equal(result?.timedOut, true)
        assert.equal(result?.error?.code, 'SSH_CONTROL_READY_TIMEOUT')
        assert.equal(result?.stdout, '')
        assert.equal(result?.stderr, '')
        assert.equal(result?.diagnostic?.classification, 'unknown')
        assert.equal(result?.diagnostic?.byteCount, 32_769)
        assert.equal(result?.termination?.termSent, true)
        assert.equal(result?.termination?.killSent, signal === 'SIGKILL')
        const json = JSON.stringify(serialized)
        assert.equal(json.includes('/Users/admin'), false)
        assert.equal(json.includes('credential='), false)
        return true
      },
    )
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
}

test('readiness-timeout TERM stdout stays private while preserving the timeout primary', async () => {
  const prefix = 'credential=/Users/admin/.ssh/id_ed25519\n'
  await runDiagnosticStdoutTimeoutTermination(
    'SIGTERM',
    Buffer.concat([Buffer.from(prefix), Buffer.alloc(40_000, 0x41)]),
  )
})

test('readiness-timeout forced-KILL stdout stays private while preserving the timeout primary', async () => {
  const prefix = 'credential=/Users/admin/.ssh/id_ed25519\r\n'
  await runDiagnosticStdoutTimeoutTermination(
    'SIGKILL',
    Buffer.concat([Buffer.from(prefix), Buffer.alloc(40_000, 0x42)]),
  )
})

test('post-readiness stdout overflow fails close without raw master output', async () => {
  const prefix = 'credential=/Users/admin/.ssh/id_ed25519\n'
  const lateBytes = Buffer.concat([Buffer.from(prefix), Buffer.alloc(40_000, 0x43)])
  const fixture = await openDiagnosticFixture({ stdoutOnExit: lateBytes })
  try {
    const close = await fixture.channel.close()
    assert.equal(close.status, 'failed')
    const stdoutFailure = close.failures.find(
      (error) => error.code === 'SSH_CONTROL_MASTER_STDOUT_INVALID',
    )
    assert.ok(stdoutFailure)
    const serializedFailures = close.failures.map((error) => serializeCliError(error))
    const result = serializeCliError(stdoutFailure).cause?.sshPhase?.result
    assert.equal(result?.stdout, '')
    assert.equal(result?.stderr, '')
    assert.equal(result?.diagnostic?.classification, 'unknown')
    assert.equal(result?.diagnostic?.byteCount, 32_769)
    const serialized = JSON.stringify(serializedFailures)
    assert.equal(serialized.includes('/Users/admin'), false)
    assert.equal(serialized.includes('credential='), false)
  } finally {
    await fixture.cleanup()
  }
})

test('empty exit 255 persists only an unknown empty digest and no raw diagnostic or config secret', async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'i53-exit255-'))
  const child = fakeChild(53901)
  setImmediate(() => child.emit('close', 255, null))
  try {
    await assert.rejects(
      createTartSshControlChannel({
        controlRoot: path.join(parent, 'control'),
        controlPath: path.join(parent, 'control', 'control.sock'),
        master: { executable: 'sshpass', args: ['-e', '/usr/bin/ssh'], env: { SSHPASS: 'never-serialize' } },
        masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
        masterChildExecutable: '/usr/bin/ssh',
        session: { executable: '/usr/bin/ssh', args: [], env: {} },
        control: { executable: '/usr/bin/ssh', args: [], env: {} },
        connectReadyTimeoutMs: 50,
        commandTimeoutMs: 50,
        terminationGraceMs: 5,
        killReapTimeoutMs: 5,
        closeTimeoutMs: 5,
        pollIntervalMs: 1,
      }, {
        spawnProcess: () => child,
        probeControlProcessIdentity(pid) {
          return identity(pid, 1, pid, 'launcher-start', 'sshpass')
        },
        findControlMasterProcessIdentity() {
          throw Object.assign(new Error('child unavailable'), { code: 'ESRCH' })
        },
        killProcessGroup() {},
        probeProcessGroup() { return false },
      }),
      (error) => {
        const primary = error instanceof AggregateError ? error.errors[0] : error
        assert.equal(primary.code, 'SSH_CHANNEL_LOST')
        const serialized = serializeCliError(primary)
        assert.deepEqual(serialized.cause.sshPhase.result.diagnostic, {
          schemaVersion: 1,
          classification: 'unknown',
          authenticationBoundary: 'unproven',
          invalidationReason: null,
          milestones: [],
          byteCount: 0,
          sha256: sha256(Buffer.alloc(0)),
        })
        const json = JSON.stringify(serialized)
        assert.equal(json.includes('never-serialize'), false)
        assert.equal(json.includes('/usr/bin/ssh'), false)
        return true
      },
    )
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
})

test('serializer rejects contradictory milestone, authentication-boundary, and raw-byte invariants', () => {
  const impossible = [
    {
      schemaVersion: 1,
      classification: 'unknown',
      authenticationBoundary: 'unknown',
      milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'partial',
      authenticationBoundary: 'unproven',
      milestones: [],
      byteCount: 0,
      sha256: sha256(Buffer.alloc(0)),
    },
    {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'authenticated',
      milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'partial',
      authenticationBoundary: 'unproven',
      milestones: [CHILD, TCP],
      byteCount: 0,
      sha256: 'sha256-ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    },
    {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'method-attempted',
      milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED, SOCKET],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'partial',
      authenticationBoundary: 'unproven',
      milestones: [CHILD, TCP, HOST_KEY, AUTHENTICATED],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'partial',
      authenticationBoundary: 'method-attempted',
      milestones: [CHILD, TCP],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'unknown',
      authenticationBoundary: 'rejected-exhausted',
      milestones: [CHILD, TCP, HOST_KEY],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
    {
      schemaVersion: 1,
      classification: 'partial',
      milestones: [CHILD, TCP, HOST_KEY],
      byteCount: 128,
      sha256: sha256(Buffer.from('bounded raw bytes')),
    },
  ]
  for (const diagnostic of impossible) {
    const error = createSshPhaseError('control-master', {
      status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '', diagnostic,
      error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
    }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
    assert.equal(serializeCliError(error).cause.sshPhase.result.diagnostic, undefined)
  }

  const childOnly = parse({ observed: [CHILD] })
  const methodAttempted = parse({
    observed: [CHILD],
    chunks: [
      diagnosticLines.tcp,
      diagnosticLines.hostKey,
      diagnosticLines.methods,
      diagnosticLines.passwordAttempt,
    ],
  })
  const rejectedExhausted = parse({
    observed: [CHILD],
    chunks: [
      diagnosticLines.tcp,
      diagnosticLines.hostKey,
      diagnosticLines.methods,
      diagnosticLines.passwordAttempt,
      diagnosticLines.methods,
      diagnosticLines.exhausted,
      diagnosticLines.finalDenied,
    ],
  })
  for (const diagnostic of [childOnly, methodAttempted, rejectedExhausted]) {
    const valid = createSshPhaseError('control-master', {
      status: 'failed', exitCode: 255, signal: null, stdout: '', stderr: '', diagnostic,
      error: { code: 'SSH_CHANNEL_LOST', message: 'SSH control channel was lost.' },
    }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
    assert.deepEqual(serializeCliError(valid).cause.sshPhase.result.diagnostic, diagnostic)
  }
})
