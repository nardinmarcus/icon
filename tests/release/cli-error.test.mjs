import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CLI_ERROR_LIMITS,
  canonicalizeSshPhaseError,
  createSshCollectedCommandResult,
  createSshPhaseError,
  createSshPhaseErrorFromCollectedOutput,
  serializeCliError,
} from '../../scripts/cli-error.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const harness = path.join(repositoryRoot, 'tests/release/fixtures/cli-error-harness.mjs')

function runScenario(scenario) {
  const result = spawnSync(process.execPath, [harness, scenario], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {},
    timeout: 5_000,
  })
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 1)
  assert.equal(result.signal, null)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^\{.*\}\n$/s)
  const envelope = JSON.parse(result.stderr)
  assert.deepEqual(Object.keys(envelope), ['schemaVersion', 'status', 'error'])
  assert.equal(envelope.schemaVersion, 1)
  assert.equal(envelope.status, 'failed')
  return { envelope, raw: result.stderr }
}

test('real CLI preserves ordered AggregateError entries and cause chains', () => {
  const { envelope, raw } = runScenario('ordered')
  assert.equal(runScenario('ordered').raw, raw)
  const outer = envelope.error

  assert.deepEqual(
    { name: outer.name, message: outer.message, stack: outer.stack },
    {
      name: 'AggregateError',
      message: 'Edge transport and cleanup failed',
      stack: 'AggregateError: Edge transport and cleanup failed\n    at checked-in-cli-error-harness',
    },
  )
  assert.equal(outer.cause.name, 'TransactionError')
  assert.equal(outer.cause.message, 'transaction failed closed')
  assert.deepEqual(
    outer.errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'TransportError', message: 'primary transport failed' },
      { name: 'AggregateError', message: 'guest cleanup failed' },
      { name: 'HostCleanupError', message: 'host cleanup failed' },
    ],
  )
  assert.equal(outer.errors[0].cause.name, 'SocketError')
  assert.deepEqual(
    outer.errors[1].errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'GuestUnmountError', message: 'guest unmount failed' },
      { name: 'GuestRemovalError', message: 'guest removal failed' },
    ],
  )
})

test('real CLI marks cycles and excessive depth without recursion failure', () => {
  const cycle = runScenario('cycle').envelope.error
  assert.deepEqual(cycle.cause, { truncated: { reason: 'cycle' } })

  let node = runScenario('depth').envelope.error
  const messages = []
  while (node.message) {
    messages.push(node.message)
    node = node.cause
  }
  assert.deepEqual(messages, Array.from({ length: 9 }, (_, index) => `depth-${index}`))
  assert.deepEqual(node, { truncated: { reason: 'depth' } })
})

test('real CLI bounds AggregateError children and total graph nodes explicitly', () => {
  const children = runScenario('child-count').envelope.error
  assert.equal(children.errors.length, 16)
  assert.deepEqual(
    children.errors.map(({ message }) => message),
    Array.from({ length: 16 }, (_, index) => `child-${index}`),
  )
  assert.deepEqual(children.errorsTruncated, {
    reason: 'child-count',
    omitted: 3,
  })

  const graph = runScenario('node-count').envelope.error
  let actualNodes = 0
  let nodeCountTruncations = 0
  const visit = (value) => {
    if (value.truncated) return
    actualNodes += 1
    if (value.cause) visit(value.cause)
    for (const child of value.errors ?? []) visit(child)
    if (value.errorsTruncated?.reason === 'node-count') nodeCountTruncations += 1
  }
  visit(graph)
  assert.equal(actualNodes, 64)
  assert.ok(nodeCountTruncations >= 1)
})

test('real CLI handles non-Error values without reflecting secret-bearing properties', () => {
  const { envelope, raw } = runScenario('secrets')
  const errors = envelope.error.errors

  assert.deepEqual(
    errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'NonError', message: 'plain failure' },
      { name: 'NonError', message: '42' },
      { name: 'NonError', message: 'true' },
      { name: 'NonError', message: 'null' },
      { name: 'NonError', message: 'undefined' },
      { name: 'NonError', message: '7n' },
      { name: 'NonError', message: 'Thrown non-Error object.' },
      { name: 'HostileStackError', message: 'safe message' },
    ],
  )
  assert.equal(errors.some((error) => 'stack' in error), false)
  for (const forbidden of [
    'credential-must-not-appear',
    'environment-must-not-appear',
    'archive-bytes-must-not-appear',
    'browser-payload-must-not-appear',
    'candidate-evidence-must-not-appear',
    'arbitrary enumerable getters must not run',
    'stack-getter-secret-must-not-appear',
  ]) {
    assert.doesNotMatch(raw, new RegExp(forbidden))
  }
  assert.deepEqual(Object.keys(envelope.error), ['name', 'message', 'errors'])
  assert.equal('stack' in errors.at(-1), false)
})

test('real CLI contains Proxy-backed AggregateError metadata failures', () => {
  const { envelope, raw } = runScenario('proxy-errors')
  assert.equal(envelope.error.name, 'AggregateError')
  assert.equal(envelope.error.message, 'proxy errors must fail closed')
  assert.equal(envelope.error.stack, 'AggregateError: proxy errors must fail closed')
  assert.deepEqual(envelope.error.errorsTruncated, { reason: 'unavailable' })
  assert.doesNotMatch(raw, /proxy-length-secret-must-not-appear/)

  for (const scenario of ['transparent-proxy-errors', 'revoked-proxy-errors']) {
    const proxy = runScenario(scenario).envelope.error
    assert.deepEqual(proxy.errorsTruncated, { reason: 'unavailable' })
    assert.equal('errors' in proxy, false)
  }
})

test('serializes only closed SSH phase evidence and bounded allowlisted result fields', () => {
  const { envelope, raw } = runScenario('ssh-phase-security')
  const sshPhase = envelope.error.cause.sshPhase

  assert.equal(sshPhase.id, 'guest-baseline')
  assert.equal(sshPhase.result.status, 'failed')
  assert.equal(sshPhase.result.exitCode, 1)
  assert.equal(sshPhase.result.signal, null)
  assert.equal(sshPhase.result.error.code, 'REMOTE_STDERR')
  assert.equal(sshPhase.result.stderr.length, 8_192)
  assert.deepEqual(sshPhase.result.stderrTruncated, {
    reason: 'string-length',
    omitted: 20,
  })
  assert.deepEqual(sshPhase.result.lifecycleCleanup, {
    status: 'failed',
    error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'descendant survived' },
    failures: [{ code: 'SSH_PIPE_ABORT_REAP_TIMEOUT', message: 'pipe survived' }],
    termination: {
      status: 'failed',
      failures: [],
      failuresTruncated: { reason: 'unavailable' },
    },
  })
  for (const forbidden of [
    'raw-command-must-not-appear',
    'raw-args-must-not-appear',
    'raw-credential-must-not-appear',
    'raw-host-path-must-not-appear',
    'result-getter-must-not-run',
    'lifecycle-command-must-not-appear',
    'lifecycle-credential-must-not-appear',
    'lifecycle-getter-must-not-run',
    'proxy-failure-must-not-appear',
    'phase-proxy-trap-must-not-run',
  ]) assert.doesNotMatch(raw, new RegExp(forbidden))

  assert.throws(
    () => createSshPhaseError(
      'guest-command-text-must-not-become-a-phase',
      {},
      'TEST_FAILURE',
      'test failure',
    ),
    /closed phase identifier/,
  )
})

test('bounds diagnostic control-exit output evidence before serialization', () => {
  const stdout = 'x'.repeat(70_000)
  const stderr = 'Warning: /Users/admin/.ssh/private-control\n'
  const bounded = Buffer.from(stdout).subarray(0, 65_537)
  const failure = createSshPhaseError('control-exit', {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout,
    stderr,
    outputDiagnostic: {
      schemaVersion: 1,
      classification: 'opaque',
      byteCount: 0,
      sha256: 'sha256-e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
    diagnostic: {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'authenticated',
      invalidationReason: null,
      milestones: [
        'actual-ssh-child-observed',
        'tcp-connected',
        'host-key-verified',
        'authenticated',
        'control-socket-observed',
      ],
      byteCount: 1,
      sha256: `sha256-${createHash('sha256').update('d').digest('hex')}`,
    },
    error: {
      code: 'SSH_CONTROL_EXIT_ACK_INVALID',
      message: 'SSH control exit acknowledgement is not canonical.',
    },
  }, 'SSH_CONTROL_EXIT_ACK_INVALID', 'SSH control exit acknowledgement is not canonical.')
  const result = serializeCliError(failure).cause.sshPhase.result
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
  assert.deepEqual(result.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: 65_537,
    sha256: `sha256-${createHash('sha256').update(bounded).digest('hex')}`,
  })
  assert.equal(JSON.stringify(result).includes('/Users/admin'), false)
  const canonical = canonicalizeSshPhaseError(failure)
  assert.ok(canonical)
  assert.deepEqual(
    serializeCliError(canonical).cause.sshPhase.result.outputDiagnostic,
    result.outputDiagnostic,
  )
})

test('collected control-exit evidence overrides mismatched public raw fields atomically', () => {
  const collectedBytes = Buffer.from([0xff, 0x00, 0xfe])
  const collected = createSshCollectedCommandResult({
    status: 'failed', exitCode: 1, signal: null,
  }, [collectedBytes], [])
  const failure = createSshPhaseErrorFromCollectedOutput('control-exit', {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout: 'credential=mismatched-secret',
    stderr: '/Users/admin/.ssh/private-control',
    diagnostic: {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'authenticated',
      invalidationReason: null,
      milestones: [
        'actual-ssh-child-observed', 'tcp-connected', 'host-key-verified',
        'authenticated', 'control-socket-observed',
      ],
      byteCount: 1,
      sha256: `sha256-${createHash('sha256').update('d').digest('hex')}`,
    },
    error: {
      code: 'SSH_CONTROL_EXIT_ACK_INVALID',
      message: 'SSH control exit acknowledgement is not canonical.',
    },
  }, collected, 'SSH_CONTROL_EXIT_ACK_INVALID', 'SSH control exit acknowledgement is not canonical.')
  assert.ok(failure)
  const result = serializeCliError(failure).cause.sshPhase.result
  assert.deepEqual(result.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: collectedBytes.length,
    sha256: `sha256-${createHash('sha256').update(collectedBytes).digest('hex')}`,
  })
  const serialized = JSON.stringify(result)
  assert.equal(serialized.includes('mismatched-secret'), false)
  assert.equal(serialized.includes('/Users/admin'), false)
})

test('public control-exit fallback hashes the exact UTF-8 byte prefix at a multibyte boundary', () => {
  const prefix = 'a'.repeat(65_536)
  const multibyte = Buffer.from('💩')
  const failure = createSshPhaseError('control-exit', {
    status: 'failed', exitCode: 1, signal: null,
    stdout: `${prefix}💩`, stderr: '',
    diagnostic: {
      schemaVersion: 1,
      classification: 'complete',
      authenticationBoundary: 'authenticated',
      invalidationReason: null,
      milestones: [
        'actual-ssh-child-observed', 'tcp-connected', 'host-key-verified',
        'authenticated', 'control-socket-observed',
      ],
      byteCount: 1,
      sha256: `sha256-${createHash('sha256').update('d').digest('hex')}`,
    },
    error: {
      code: 'SSH_CONTROL_EXIT_ACK_INVALID',
      message: 'SSH control exit acknowledgement is not canonical.',
    },
  }, 'SSH_CONTROL_EXIT_ACK_INVALID', 'SSH control exit acknowledgement is not canonical.')
  const expected = Buffer.concat([Buffer.from(prefix), multibyte.subarray(0, 1)])
  assert.deepEqual(serializeCliError(failure).cause.sshPhase.result.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: 65_537,
    sha256: `sha256-${createHash('sha256').update(expected).digest('hex')}`,
  })
})

test('charges every structured SSH evidence record to the shared graph budget', () => {
  const long = 'x'.repeat(CLI_ERROR_LIMITS.maxStringLength + 64)
  const failures = Array.from(
    { length: CLI_ERROR_LIMITS.maxAggregateErrors },
    (_, index) => ({ code: `FAILURE_${index}`, message: long, systemCode: 'EPERM' }),
  )
  const commandResult = {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout: long,
    stderr: long,
    error: { code: 'REMOTE_STDERR', message: long },
    termination: { status: 'failed', termSent: true, killSent: true, failures },
    lifecycleCleanup: {
      status: 'failed',
      error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: long },
      failures,
      termination: { status: 'failed', termSent: true, killSent: true, failures },
    },
  }
  const serialized = serializeCliError(new AggregateError(
    Array.from(
      { length: CLI_ERROR_LIMITS.maxAggregateErrors },
      () => createSshPhaseError(
        'guest-baseline',
        commandResult,
        'GUEST_BASELINE_FAILED',
        'Clean guest baseline failed.',
      ),
    ),
    'bounded SSH phase graph',
  ))
  const countRecords = (value) => {
    if (!value || typeof value !== 'object') return 0
    if (Array.isArray(value)) return value.reduce((total, child) => total + countRecords(child), 0)
    if ('truncated' in value || ('reason' in value && Object.keys(value).every((key) => ['reason', 'omitted'].includes(key)))) {
      return 0
    }
    return 1 + Object.values(value).reduce((total, child) => total + countRecords(child), 0)
  }
  const encoded = JSON.stringify(serialized)

  assert.ok(countRecords(serialized) <= CLI_ERROR_LIMITS.maxNodes)
  assert.ok(encoded.length < 2_000_000)
  assert.match(encoded, /node-count/)
})
