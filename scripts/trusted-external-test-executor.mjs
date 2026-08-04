import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import path from 'node:path'

export const BWRAP_EXECUTABLE = '/usr/bin/bwrap'

const MODULE_FD = 3
const RUNTIME_FD = 4
const BWRAP_EXECUTION_FD = 5
const MAX_OUTPUT_BYTES = 65_536
const MAX_TIMEOUT_MS = 300_000
const DEFAULT_TERMINATION_GRACE_MS = 250
const SYSTEM_RUNTIME_ROOTS = Object.freeze(['/usr', '/lib', '/lib64'])

const CONTAINMENT = Object.freeze({
  backend: 'bwrap',
  pidNamespace: true,
  networkNamespace: true,
  dieWithParent: true,
})

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function outputReceipt(bytes) {
  return { byteLength: bytes.length, sha256: sha256(bytes) }
}

function baseReceipt({ failureCode, exitCode = null, signal = null, timedOut = false, residual = 'not-started', stdout = Buffer.alloc(0), stderr = Buffer.alloc(0) }) {
  return Object.freeze({
    schemaVersion: 1,
    status: failureCode === null ? 'passed' : 'failed',
    attemptConsumed: true,
    failureCode,
    exitCode,
    signal,
    timedOut,
    containment: Object.freeze({ ...CONTAINMENT, residual }),
    output: Object.freeze({ stdout: outputReceipt(stdout), stderr: outputReceipt(stderr) }),
  })
}

function invalidReceipt(failureCode) {
  return baseReceipt({ failureCode })
}

function sameFileIdentity(before, after) {
  return ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].every((field) => before[field] === after[field])
}

function openBoundExecutable(filePath) {
  const descriptor = openSync(filePath, constants.O_RDONLY | (constants.O_CLOEXEC ?? 0))
  try {
    const identity = fstatSync(descriptor, { bigint: true })
    if (!identity.isFile() || (identity.mode & 0o111n) === 0n) throw new Error('executable file required')
    let closed = false
    return {
      descriptor,
      close() {
        if (closed) return
        closed = true
        closeSync(descriptor)
      },
    }
  } catch (error) {
    closeSync(descriptor)
    throw error
  }
}

function snapshotFile(filePath) {
  if (!path.isAbsolute(filePath)) throw new Error('absolute path required')
  const descriptor = openSync(filePath, constants.O_RDONLY | (constants.O_CLOEXEC ?? 0))
  try {
    const before = fstatSync(descriptor, { bigint: true })
    if (!before.isFile()) throw new Error('regular file required')
    const bytes = readFileSync(descriptor)
    const after = fstatSync(descriptor, { bigint: true })
    if (!sameFileIdentity(before, after)) throw new Error('file changed while reading')
    return bytes
  } finally {
    closeSync(descriptor)
  }
}

function validateOptions({ modulePath, runtimePath, args, timeoutMs, terminationGraceMs }) {
  if (typeof modulePath !== 'string' || !path.isAbsolute(modulePath)) return false
  if (typeof runtimePath !== 'string' || !path.isAbsolute(runtimePath)) return false
  if (!Array.isArray(args) || args.length > 64 || args.some((value) => typeof value !== 'string' || value.includes('\0'))) return false
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) return false
  if (!Number.isInteger(terminationGraceMs) || terminationGraceMs < 1 || terminationGraceMs > 5_000) return false
  return true
}

function createArguments(args) {
  return [
    '--unshare-pid',
    '--unshare-net',
    '--new-session',
    '--die-with-parent',
    '--clearenv',
    '--setenv', 'PATH', '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    '--setenv', 'HOME', '/tmp',
    ...SYSTEM_RUNTIME_ROOTS.flatMap((root) => ['--ro-bind', root, root]),
    '--proc', '/proc',
    '--dev', '/dev',
    '--tmpfs', '/tmp',
    '--tmpfs', '/runner',
    '--ro-bind-data', String(MODULE_FD), '/runner/module.mjs',
    '--ro-bind-data', String(RUNTIME_FD), '/runner/node',
    '--chmod', '0755', '/runner/node',
    '--chdir', '/runner',
    '--',
    '/runner/node', '/runner/module.mjs',
    ...args,
  ]
}

function collectOutput(stream) {
  const chunks = []
  let byteLength = 0
  let overflow = false
  stream?.on('data', (chunk) => {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    if (byteLength + bytes.length > MAX_OUTPUT_BYTES) {
      overflow = true
      return
    }
    chunks.push(bytes)
    byteLength += bytes.length
  })
  return {
    bytes() { return Buffer.concat(chunks) },
    overflowed() { return overflow },
  }
}

function endSnapshot(stream, bytes) {
  let settled = false
  let resolveResult
  let onError
  const promise = new Promise((resolve) => { resolveResult = resolve })
  const finish = (success) => {
    if (settled) return
    settled = true
    stream?.removeListener?.('error', onError)
    resolveResult(success)
  }
  if (!stream || typeof stream.end !== 'function') {
    finish(false)
    return { promise, cancel() {} }
  }
  onError = () => finish(false)
  stream.once?.('error', onError)
  try {
    stream.end(bytes, () => finish(true))
  } catch {
    finish(false)
  }
  return {
    promise,
    cancel() {
      if (settled) return
      try {
        stream.destroy?.()
      } catch {
        // The child lifecycle result remains authoritative for cleanup.
      }
      finish(false)
    },
  }
}

function observeChild(child, timeoutMs) {
  let eventSettled = false
  let closeSettled = false
  let resolveEvent
  let resolveClose
  const event = new Promise((resolve) => { resolveEvent = resolve })
  const close = new Promise((resolve) => { resolveClose = resolve })
  const onClose = (exitCode, signal) => {
    const result = { kind: 'close', exitCode, signal }
    if (!closeSettled) {
      closeSettled = true
      resolveClose(result)
    }
    if (eventSettled) return
    eventSettled = true
    resolveEvent(result)
  }
  const onError = (error) => {
    if (eventSettled) return
    eventSettled = true
    resolveEvent({ kind: 'error', error })
  }
  child.once('close', onClose)
  child.once('error', onError)
  const deadlineTimer = setTimeout(() => {
    if (eventSettled) return
    eventSettled = true
    resolveEvent({ kind: 'timeout' })
  }, timeoutMs)
  const reconcileEarlyClose = () => {
    const hasExitCode = child.exitCode !== null && child.exitCode !== undefined
    const hasSignal = child.signalCode !== null && child.signalCode !== undefined
    if (child.closed === true || hasExitCode || hasSignal) {
      onClose(child.exitCode ?? null, child.signalCode ?? null)
    }
  }
  queueMicrotask(reconcileEarlyClose)
  return {
    event,
    waitForClose(timeoutMsForClose) {
      return new Promise((resolve) => {
        let settled = false
        let timer
        const finish = (result) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(result)
        }
        timer = setTimeout(() => finish({ kind: 'timeout' }), timeoutMsForClose)
        close.then(finish)
      })
    },
    dispose() {
      clearTimeout(deadlineTimer)
      child.removeListener?.('close', onClose)
      child.removeListener?.('error', onError)
    },
  }
}

function killChild(child, signal) {
  try {
    return child.kill(signal)
  } catch {
    return false
  }
}

async function terminateChild(child, lifecycle, terminationGraceMs) {
  killChild(child, 'SIGTERM')
  const termResult = await lifecycle.waitForClose(terminationGraceMs)
  if (termResult.kind === 'close') return termResult
  killChild(child, 'SIGKILL')
  return lifecycle.waitForClose(terminationGraceMs)
}

export async function runTrustedExternalTest({
  modulePath,
  runtimePath = process.execPath,
  args = [],
  timeoutMs = 30_000,
  terminationGraceMs = DEFAULT_TERMINATION_GRACE_MS,
  platform = process.platform,
  probeExecutable,
  openExecutable = openBoundExecutable,
  spawnProcess = spawn,
} = {}) {
  if (platform !== 'linux') return invalidReceipt('UNSUPPORTED_PLATFORM')
  if (!validateOptions({ modulePath, runtimePath, args, timeoutMs, terminationGraceMs })) {
    return invalidReceipt('INVALID_INPUT')
  }

  if (probeExecutable && !probeExecutable(BWRAP_EXECUTABLE)) return invalidReceipt('BWRAP_UNAVAILABLE')

  let bwrapHandle
  try {
    bwrapHandle = openExecutable(BWRAP_EXECUTABLE)
    if (!bwrapHandle || !Number.isInteger(bwrapHandle.descriptor) || typeof bwrapHandle.close !== 'function') {
      return invalidReceipt('BWRAP_UNAVAILABLE')
    }
  } catch {
    return invalidReceipt('BWRAP_UNAVAILABLE')
  }

  let moduleBytes
  let runtimeBytes
  try {
    moduleBytes = snapshotFile(modulePath)
    runtimeBytes = snapshotFile(runtimePath)
  } catch {
    bwrapHandle.close()
    return invalidReceipt('INPUT_SNAPSHOT_FAILED')
  }

  let child
  let lifecycle
  try {
    child = spawnProcess(`/proc/self/fd/${BWRAP_EXECUTION_FD}`, createArguments(args), {
      cwd: '/',
      env: {},
      shell: false,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', bwrapHandle.descriptor],
    })
    lifecycle = observeChild(child, timeoutMs)
  } catch {
    bwrapHandle.close()
    return invalidReceipt('BWRAP_LAUNCH_FAILED')
  }
  bwrapHandle.close()

  const stdout = collectOutput(child.stdout)
  const stderr = collectOutput(child.stderr)
  const inputWrites = [
    endSnapshot(child.stdio?.[MODULE_FD], moduleBytes),
    endSnapshot(child.stdio?.[RUNTIME_FD], runtimeBytes),
  ]
  try {
    const inputResult = await Promise.race([
      Promise.all(inputWrites.map(({ promise }) => promise)).then((results) => ({
        kind: 'inputs',
        ok: results.every(Boolean),
      })),
      lifecycle.event.then((result) => ({ kind: 'lifecycle', result })),
    ])

    if (inputResult.kind === 'lifecycle') {
      for (const write of inputWrites) write.cancel()
      if (inputResult.result.kind === 'timeout') {
        const terminal = await terminateChild(child, lifecycle, terminationGraceMs)
        return baseReceipt({
          failureCode: terminal.kind === 'close' ? 'TIMEOUT' : 'TIMEOUT_SANDBOX_REAP_UNPROVEN',
          exitCode: terminal.kind === 'close' ? terminal.exitCode : null,
          signal: terminal.kind === 'close' ? terminal.signal : null,
          timedOut: true,
          residual: terminal.kind === 'close' ? 'sandbox-reaped' : 'unproven',
          stdout: stdout.bytes(),
          stderr: stderr.bytes(),
        })
      }
      if (inputResult.result.kind === 'error') {
        const terminal = await terminateChild(child, lifecycle, terminationGraceMs)
        return baseReceipt({
          failureCode: 'BWRAP_PROCESS_ERROR',
          exitCode: terminal.kind === 'close' ? terminal.exitCode : null,
          signal: terminal.kind === 'close' ? terminal.signal : null,
          residual: terminal.kind === 'close' ? 'sandbox-reaped' : 'unproven',
          stdout: stdout.bytes(),
          stderr: stderr.bytes(),
        })
      }
      return baseReceipt({
        failureCode: 'BWRAP_CLOSED_BEFORE_INPUT',
        exitCode: inputResult.result.exitCode,
        signal: inputResult.result.signal,
        residual: 'sandbox-reaped',
        stdout: stdout.bytes(),
        stderr: stderr.bytes(),
      })
    }

    if (!inputResult.ok) {
      for (const write of inputWrites) write.cancel()
      const terminal = await terminateChild(child, lifecycle, terminationGraceMs)
      return baseReceipt({
        failureCode: 'INPUT_PIPE_FAILED',
        exitCode: terminal.kind === 'close' ? terminal.exitCode : null,
        signal: terminal.kind === 'close' ? terminal.signal : null,
        residual: terminal.kind === 'close' ? 'sandbox-reaped' : 'unproven',
        stdout: stdout.bytes(),
        stderr: stderr.bytes(),
      })
    }

    const result = await lifecycle.event
    if (result.kind === 'timeout') {
      const terminal = await terminateChild(child, lifecycle, terminationGraceMs)
      return baseReceipt({
        failureCode: terminal.kind === 'close' ? 'TIMEOUT' : 'TIMEOUT_SANDBOX_REAP_UNPROVEN',
        exitCode: terminal.kind === 'close' ? terminal.exitCode : null,
        signal: terminal.kind === 'close' ? terminal.signal : null,
        timedOut: true,
        residual: terminal.kind === 'close' ? 'sandbox-reaped' : 'unproven',
        stdout: stdout.bytes(),
        stderr: stderr.bytes(),
      })
    }
    if (result.kind === 'error') {
      const terminal = await terminateChild(child, lifecycle, terminationGraceMs)
      return baseReceipt({
        failureCode: 'BWRAP_PROCESS_ERROR',
        exitCode: terminal.kind === 'close' ? terminal.exitCode : null,
        signal: terminal.kind === 'close' ? terminal.signal : null,
        residual: terminal.kind === 'close' ? 'sandbox-reaped' : 'unproven',
        stdout: stdout.bytes(),
        stderr: stderr.bytes(),
      })
    }

    const stdoutBytes = stdout.bytes()
    const stderrBytes = stderr.bytes()
    if (stdout.overflowed() || stderr.overflowed()) {
      return baseReceipt({
        failureCode: 'OUTPUT_LIMIT_EXCEEDED',
        exitCode: result.exitCode,
        signal: result.signal,
        residual: 'sandbox-reaped',
        stdout: stdoutBytes,
        stderr: stderrBytes,
      })
    }
    if (result.exitCode !== 0 || result.signal !== null) {
      return baseReceipt({
        failureCode: result.signal === null ? 'CHILD_EXITED_NONZERO' : 'CHILD_TERMINATED_BY_SIGNAL',
        exitCode: result.exitCode,
        signal: result.signal,
        residual: 'sandbox-reaped',
        stdout: stdoutBytes,
        stderr: stderrBytes,
      })
    }
    return baseReceipt({
      failureCode: null,
      exitCode: result.exitCode,
      signal: result.signal,
      residual: 'sandbox-reaped',
      stdout: stdoutBytes,
      stderr: stderrBytes,
    })
  } finally {
    for (const write of inputWrites) write.cancel()
    lifecycle.dispose()
  }
}
