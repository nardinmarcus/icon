import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { closeSync, constants, openSync, readFileSync } from 'node:fs'
import { PassThrough, Writable } from 'node:stream'
import test from 'node:test'
import {
  BWRAP_EXECUTABLE,
  runTrustedExternalTest,
} from '../../scripts/trusted-external-test-executor.mjs'

const fixturePath = new URL('./fixtures/trusted-external-test-executor/linux-adversary.mjs', import.meta.url)
const outputPrefix = Buffer.alloc(65_536, 0x61)

function digest(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function fakeBwrapHandle() {
  const descriptor = openSync('/dev/null', constants.O_RDONLY)
  let closed = false
  return {
    descriptor,
    close() {
      if (closed) return
      closed = true
      closeSync(descriptor)
    },
  }
}

function inputStream({ stall = false, error = null } = {}) {
  const stream = new EventEmitter()
  stream.chunks = []
  stream.destroyed = false
  stream.end = (chunk, callback) => {
    stream.chunks.push(Buffer.from(chunk))
    if (error) throw error
    if (!stall) {
      stream.emit('finish')
      callback?.()
    }
    return stream
  }
  stream.destroy = () => {
    stream.destroyed = true
    return stream
  }
  return stream
}

function fakeChild({
  exitCode = 0,
  signal = null,
  closeOnKill = true,
  closeOnInputs = true,
  stallModule = false,
  stallRuntime = false,
  moduleError = null,
  runtimeError = null,
  closedBeforeReturn = false,
  outputChunks = [],
  outputOnClose = false,
} = {}) {
  const child = new EventEmitter()
  const stdin = new Writable({ write(_chunk, _encoding, callback) { callback() } })
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const moduleData = inputStream({ stall: stallModule, error: moduleError })
  const runtimeData = inputStream({ stall: stallRuntime, error: runtimeError })
  const killed = []
  let finishedInputs = 0
  let closed = false

  const emitOutput = () => {
    for (const chunk of outputChunks) stdout.write(chunk)
  }

  const publishClose = (resultCode, resultSignal) => {
    child.closed = true
    child.exitCode = resultCode
    child.signalCode = resultSignal
    if (outputOnClose) emitOutput()
    stdout.end('sandbox-ok\n')
    stderr.end()
  }

  const close = (resultCode = exitCode, resultSignal = signal) => {
    if (closed) return
    closed = true
    if (closedBeforeReturn) {
      publishClose(resultCode, resultSignal)
      return
    }
    setImmediate(() => {
      publishClose(resultCode, resultSignal)
      child.emit('close', resultCode, resultSignal)
    })
  }
  for (const input of [moduleData, runtimeData]) {
    input.once('finish', () => {
      finishedInputs += 1
      if (finishedInputs === 2 && closeOnInputs) close()
    })
  }

  child.stdio = [stdin, stdout, stderr, moduleData, runtimeData]
  child.stdout = stdout
  child.stderr = stderr
  child.closed = false
  child.exitCode = null
  child.signalCode = null
  child.killedSignals = killed
  child.kill = (killSignal) => {
    killed.push(killSignal)
    if (closeOnKill) close(null, killSignal)
    return true
  }
  if (!outputOnClose && outputChunks.length > 0) queueMicrotask(emitOutput)
  if (closedBeforeReturn) close(exitCode, signal)
  return { child, moduleData, runtimeData, killed, close }
}

function overflowOutput() {
  return [outputPrefix, Buffer.from('overflow')]
}

function assertOutputOverflow(receipt) {
  assert.equal(receipt.failureCode, 'OUTPUT_LIMIT_EXCEEDED')
  assert.equal(receipt.output.stdout.byteLength, outputPrefix.length)
  assert.equal(receipt.output.stdout.sha256, digest(outputPrefix))
}

async function settleWithin(promise, timeoutMs = 100) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  const result = await Promise.race([promise, timeout])
  clearTimeout(timer)
  return result
}

test('fails closed on unsupported hosts before bwrap preflight', async () => {
  let spawnCount = 0
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    platform: 'darwin',
    spawnProcess: () => {
      spawnCount += 1
      throw new Error('spawn must not run on unsupported hosts')
    },
  })

  assert.deepEqual(receipt, {
    schemaVersion: 1,
    status: 'failed',
    attemptConsumed: true,
    failureCode: 'UNSUPPORTED_PLATFORM',
    exitCode: null,
    signal: null,
    timedOut: false,
    containment: {
      backend: 'bwrap',
      pidNamespace: true,
      networkNamespace: true,
      dieWithParent: true,
      residual: 'not-started',
    },
    output: {
      stdout: { byteLength: 0, sha256: digest(Buffer.alloc(0)) },
      stderr: { byteLength: 0, sha256: digest(Buffer.alloc(0)) },
    },
  })
  assert.equal(spawnCount, 0)
})

test('consumes the attempt before missing fixed bwrap fails closed', async () => {
  const observed = []
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    platform: 'linux',
    probeExecutable(executable) {
      observed.push(executable)
      return false
    },
    spawnProcess: () => {
      throw new Error('spawn must not run when bwrap is unavailable')
    },
  })

  assert.equal(receipt.status, 'failed')
  assert.equal(receipt.attemptConsumed, true)
  assert.equal(receipt.failureCode, 'BWRAP_UNAVAILABLE')
  assert.equal(receipt.containment.residual, 'not-started')
  assert.deepEqual(observed, [BWRAP_EXECUTABLE])
})

test('passes only descriptor-bound snapshots through the fixed bwrap contract', async () => {
  const runtimePath = '/bin/sh'
  const captured = {}
  const fake = fakeChild()
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath,
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess(executable, args, options) {
      captured.executable = executable
      captured.args = args
      captured.options = options
      captured.child = fake.child
      return fake.child
    },
  })

  assert.equal(receipt.status, 'passed')
  assert.equal(receipt.failureCode, null)
  assert.equal(receipt.containment.residual, 'sandbox-reaped')
  assert.equal(captured.executable, '/proc/self/fd/5')
  assert.equal(captured.options.shell, false)
  assert.equal(captured.options.detached, false)
  assert.deepEqual(captured.options.stdio.slice(0, 5), ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'])
  assert.equal(typeof captured.options.stdio[5], 'number')
  assert.ok(captured.args.includes('--unshare-pid'))
  assert.ok(captured.args.includes('--unshare-net'))
  assert.ok(captured.args.includes('--die-with-parent'))
  assert.ok(captured.args.includes('--new-session'))
  assert.deepEqual(captured.args.slice(captured.args.indexOf('--ro-bind-data'), captured.args.indexOf('--chdir')), [
    '--ro-bind-data', '3', '/runner/module.mjs',
    '--perms', '0755',
    '--file', '4', '/runner/node',
    '--remount-ro', '/runner',
  ])
  assert.equal(captured.args.some((value, index) => value === '--ro-bind-data' && captured.args[index + 1] === '4'), false)
  assert.equal(captured.args.includes('--chmod'), false)
  assert.equal(captured.args.includes(fixturePath.pathname), false)
  assert.equal(captured.args.includes(runtimePath), false)
  assert.deepEqual(Buffer.concat(fake.moduleData.chunks), readFileSync(fixturePath))
  assert.deepEqual(Buffer.concat(fake.runtimeData.chunks), readFileSync(runtimePath))
})

test('returns a non-PASS receipt for a non-zero sandbox result', async () => {
  const fake = fakeChild({ exitCode: 23 })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assert.equal(receipt.status, 'failed')
  assert.equal(receipt.failureCode, 'CHILD_EXITED_NONZERO')
  assert.equal(receipt.exitCode, 23)
  assert.equal(receipt.signal, null)
  assert.equal(receipt.containment.residual, 'sandbox-reaped')
})

test('bounds timeout through the bwrap boundary without PGID fallback', async () => {
  const fake = fakeChild({ closeOnKill: true, closeOnInputs: false })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    timeoutMs: 10,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assert.equal(receipt.status, 'failed')
  assert.equal(receipt.failureCode, 'TIMEOUT')
  assert.equal(receipt.timedOut, true)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM'])
  assert.equal(receipt.containment.residual, 'sandbox-reaped')
})

test('never claims residual closure when the bwrap process cannot be reaped', async () => {
  const fake = fakeChild({ closeOnKill: false, closeOnInputs: false })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    timeoutMs: 10,
    terminationGraceMs: 1,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assert.equal(receipt.status, 'failed')
  assert.equal(receipt.failureCode, 'TIMEOUT_SANDBOX_REAP_UNPROVEN')
  assert.equal(receipt.containment.residual, 'unproven')
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM', 'SIGKILL'])
})

test('observes an asynchronous spawn error before fd handoff can stall', async () => {
  const fake = fakeChild({ stallModule: true, stallRuntime: true })
  let unobservedError = false
  const emit = fake.child.emit.bind(fake.child)
  fake.child.emit = (event, ...args) => {
    if (event === 'error' && fake.child.listenerCount('error') === 0) {
      unobservedError = true
      return false
    }
    return emit(event, ...args)
  }

  const result = runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => {
      queueMicrotask(() => fake.child.emit('error', new Error('bwrap setup failed')))
      return fake.child
    },
  })
  const receipt = await settleWithin(result)

  assert.ok(receipt)
  assert.equal(unobservedError, false)
  assert.equal(receipt.failureCode, 'BWRAP_PROCESS_ERROR')
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM'])
})

test('reconciles a close that happened before lifecycle listeners were attached', async () => {
  const fake = fakeChild({
    exitCode: 19,
    closeOnInputs: false,
    stallModule: true,
    stallRuntime: true,
    closedBeforeReturn: true,
  })
  const receipt = await settleWithin(runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  }))

  assert.ok(receipt)
  assert.equal(receipt.failureCode, 'BWRAP_CLOSED_BEFORE_INPUT')
  assert.equal(receipt.exitCode, 19)
  assert.equal(receipt.containment.residual, 'sandbox-reaped')
})

test('applies the absolute deadline while fd input is stalled', async () => {
  const fake = fakeChild({ stallModule: true })
  const receipt = await settleWithin(runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    timeoutMs: 10,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  }), 200)

  assert.ok(receipt)
  assert.equal(receipt.failureCode, 'TIMEOUT')
  assert.equal(receipt.timedOut, true)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM'])
  assert.equal(receipt.containment.residual, 'sandbox-reaped')
})

test('escalates an input-pipe failure from SIGTERM to SIGKILL', async () => {
  const fake = fakeChild({
    closeOnKill: false,
    closeOnInputs: false,
    moduleError: new Error('module fd failed'),
  })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    terminationGraceMs: 1,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assert.equal(receipt.failureCode, 'INPUT_PIPE_FAILED')
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM', 'SIGKILL'])
  assert.equal(receipt.containment.residual, 'unproven')
})

test('does not let a stalled peer mask a known input-pipe failure', async () => {
  const fake = fakeChild({
    closeOnKill: false,
    closeOnInputs: false,
    moduleError: new Error('module fd failed'),
    stallRuntime: true,
  })
  let overallDeadlineReached = false
  const deadlineTimer = setTimeout(() => { overallDeadlineReached = true }, 50)
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    timeoutMs: 200,
    terminationGraceMs: 1,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })
  clearTimeout(deadlineTimer)

  assert.equal(receipt.failureCode, 'INPUT_PIPE_FAILED')
  assert.equal(overallDeadlineReached, false)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM', 'SIGKILL'])
  assert.equal(fake.runtimeData.destroyed, true)
})

test('preserves overflow semantics before timeout termination', async () => {
  const fake = fakeChild({
    closeOnInputs: false,
    stallModule: true,
    stallRuntime: true,
    outputChunks: overflowOutput(),
  })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    timeoutMs: 10,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assertOutputOverflow(receipt)
  assert.equal(receipt.timedOut, true)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM'])
})

test('preserves overflow semantics before process-error termination', async () => {
  const fake = fakeChild({
    closeOnInputs: false,
    outputChunks: overflowOutput(),
  })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => {
      queueMicrotask(() => fake.child.emit('error', new Error('bwrap setup failed')))
      return fake.child
    },
  })

  assertOutputOverflow(receipt)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM'])
})

test('preserves overflow semantics before input-pipe failure termination', async () => {
  const fake = fakeChild({
    closeOnKill: false,
    closeOnInputs: false,
    moduleError: new Error('module fd failed'),
    runtimeError: new Error('runtime fd failed'),
    outputChunks: overflowOutput(),
  })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    terminationGraceMs: 1,
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assertOutputOverflow(receipt)
  assert.deepEqual(fake.child.killedSignals, ['SIGTERM', 'SIGKILL'])
})

test('preserves overflow semantics before an early close receipt', async () => {
  const fake = fakeChild({
    closeOnInputs: false,
    stallModule: true,
    stallRuntime: true,
    closedBeforeReturn: true,
    outputChunks: overflowOutput(),
    outputOnClose: true,
  })
  const receipt = await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess: () => fake.child,
  })

  assertOutputOverflow(receipt)
  assert.equal(receipt.exitCode, 0)
  assert.equal(receipt.signal, null)
})

test('uses only the minimal read-only runtime mounts', async () => {
  const fake = fakeChild()
  let args
  await runTrustedExternalTest({
    modulePath: fixturePath.pathname,
    runtimePath: '/bin/sh',
    platform: 'linux',
    openExecutable: fakeBwrapHandle,
    probeExecutable: () => true,
    spawnProcess(_executable, childArgs) {
      args = childArgs
      return fake.child
    },
  })

  const readOnlyMounts = []
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--ro-bind') readOnlyMounts.push([args[index + 1], args[index + 2]])
  }
  assert.deepEqual(readOnlyMounts, [['/usr', '/usr'], ['/lib', '/lib'], ['/lib64', '/lib64']])
  assert.equal(readOnlyMounts.some(([source, target]) => source === '/' && target === '/'), false)
})

test('executes the fstat-proven bwrap file through the inherited descriptor', () => {
  const source = readFileSync(new URL('../../scripts/trusted-external-test-executor.mjs', import.meta.url), 'utf8')
  assert.match(source, /openExecutable = openBoundExecutable/)
  assert.match(source, /openExecutable\(BWRAP_EXECUTABLE\)/)
  assert.match(source, /const descriptor = openSync\(filePath/)
  assert.match(source, /fstatSync\(descriptor, \{ bigint: true \}\)/)
  assert.match(source, /const BWRAP_EXECUTION_FD = 5/)
  assert.match(source, /`\/proc\/self\/fd\/\$\{BWRAP_EXECUTION_FD\}`/)
  assert.match(source, /stdio: \['ignore', 'pipe', 'pipe', 'pipe', 'pipe', bwrapHandle\.descriptor\]/)
  assert.match(source, /bwrapHandle\.close\(\)/)
  assert.doesNotMatch(source, /accessSync\(/)
})

test('uses the checked-in Linux adversary fixture as a self-contained module', () => {
  const source = readFileSync(fixturePath, 'utf8')
  assert.match(source, /linux-adversary-fixture/)
  assert.doesNotMatch(source, /from ['"](?:\.\.?\/|(?!node:)[^'"]+)['"]/)
})
