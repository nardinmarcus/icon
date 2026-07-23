import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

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
