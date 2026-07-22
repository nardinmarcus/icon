import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough, Readable, Writable } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildRemoteCleanupCommand,
  buildRemoteUploadCommand,
  buildTartSshInvocation,
  resolveTartGuest,
  runHiddenArchiveTransaction,
  streamArchiveToRemote,
  validateEdgeTartUploadRequest,
  verifyHostTransportPaths,
} from '../../scripts/edge-tart-upload.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))

function request(overrides = {}) {
  const version = overrides.version ?? '150.0.4078.83'
  const hostWorkingRoot = overrides.hostWorkingRoot ?? '/private/tmp/icon-edge-upload-issue43-upload-test'
  return {
    vmName: 'icon-issue43-edge-upload-test',
    runId: 'issue43-upload-test',
    repositoryRoot,
    hostWorkingRoot,
    archivePath: `${hostWorkingRoot}/edge-${version}.tar.gz`,
    archiveBytes: 416_882_146,
    archiveSha256: 'f79e729d829e7b28c0692197148162455e46ab83a777397e2317f1ad5b790163',
    archiveMembers: 1169,
    version,
    ...overrides,
  }
}

function terminalChild({ exitCode = 0, signal = null, stdout = '', stderr = '' } = {}) {
  const child = new EventEmitter()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.kill = () => {
    setImmediate(() => child.emit('close', 1, 'SIGTERM'))
    return true
  }
  child.stdin.once('finish', () => {
    child.stdout.end(stdout)
    child.stderr.end(stderr)
    setImmediate(() => child.emit('close', exitCode, signal))
  })
  return child
}

function invocation(uploadRequest = request()) {
  const guest = resolveTartGuest(uploadRequest, {
    runCommand: () => ({ status: 0, signal: null, stdout: '192.168.64.5\n', stderr: '' }),
  })
  return buildTartSshInvocation(uploadRequest, guest, {})
}

test('supplies fixed remote control through zsh -c while cat exclusively owns binary stdin', () => {
  const legacy = spawnSync('/bin/zsh', ['-s', '--'], {
    input: Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x45, 0x44, 0x47, 0x45, 0x00]),
    encoding: 'utf8',
  })
  assert.notEqual(legacy.status, 0)
  assert.notEqual(legacy.stderr, '')

  const command = buildRemoteUploadCommand(request())

  assert.match(command, /^\/bin\/zsh -c /)
  assert.match(command, /\/bin\/cat > "\$archive\.tmp"/)
  assert.match(command, /test ! -L "\$run_root"/)
  assert.match(command, /\/bin\/mkdir "\$run_root"/)
  assert.match(command, /\/bin\/mkdir "\$staging"/)
  assert.doesNotMatch(command, /\/bin\/mkdir -p/)
  assert.match(command, /\/usr\/bin\/shasum -a 256 .* \| \/usr\/bin\/cut -c 1-64/)
  assert.doesNotMatch(command, /\/bin\/zsh -s/)
  assert.doesNotMatch(command, /\\\$\{/)
  assert.doesNotMatch(command, /archive bytes|gzip source/i)
})

test('derives fixed guest paths and rejects every caller-controlled path or shell escape', () => {
  const validated = validateEdgeTartUploadRequest(request())
  assert.equal(
    validated.stagingRoot,
    '/Users/admin/Library/Caches/com.namooca.icon/edge-transport/issue43-upload-test/edge-150.0.4078.83',
  )
  assert.equal(
    validated.guestRunRoot,
    '/Users/admin/Library/Caches/com.namooca.icon/edge-transport/issue43-upload-test',
  )
  assert.equal(validated.remoteArchive, `${validated.stagingRoot}/payload.tar.gz`)
  const cleanupCommand = buildRemoteCleanupCommand(request())
  assert.match(cleanupCommand, /^\/bin\/zsh -c /)
  assert.match(cleanupCommand, /\/usr\/bin\/find "\$run_root" -type d -exec \/bin\/chmod u\+rwx \{\} \+/)
  assert.match(cleanupCommand, /test ! -L "\$run_root"/)
  assert.match(cleanupCommand, /\/bin\/rm -rf "\$run_root"/)
  assert.doesNotMatch(cleanupCommand, /\/bin\/zsh -s/)
  const ssh = invocation()
  assert.equal(ssh.executable, '/opt/homebrew/bin/sshpass')
  assert.ok(ssh.args.includes('admin@192.168.64.5'))
  assert.ok(ssh.args.includes('UserKnownHostsFile=/private/tmp/icon-edge-upload-issue43-upload-test/known_hosts'))
  assert.throws(() => buildTartSshInvocation(request(), '192.168.64.5', {}))
  assert.throws(() => resolveTartGuest(request(), {
    runCommand: () => ({ status: 0, signal: null, stdout: '999.1.1.1\n', stderr: '' }),
  }))

  const invalidRequests = [
    { vmName: '-oProxyCommand=bad' },
    { vmName: 'vm\ncommand' },
    { runId: '../candidate-evidence' },
    { runId: 'run\0id' },
    { version: '150.0.4078.83; touch /tmp/pwned' },
    { repositoryRoot: 'relative/repository' },
    { repositoryRoot: '/private/tmp/not-the-current-icon-worktree' },
    { hostWorkingRoot: `${repositoryRoot}/tasks/release-evidence/upload` },
    { archivePath: '/private/tmp/elsewhere/archive.tar.gz' },
    { archiveBytes: 0 },
    { archiveSha256: 'A'.repeat(64) },
    { archiveMembers: 1168 },
    { injectFailure: 'exit 0; arbitrary shell' },
    { remoteScript: 'touch /tmp/pwned' },
  ]

  for (const override of invalidRequests) {
    assert.throws(() => validateEdgeTartUploadRequest(request(override)))
  }
})

test('installs process and stdin listeners before piping and returns EPIPE as structured failure', async () => {
  let listenersAtFirstWrite
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.kill = () => true
  child.stdin = new Writable({
    write(_chunk, _encoding, callback) {
      listenersAtFirstWrite = {
        childClose: child.listenerCount('close'),
        childError: child.listenerCount('error'),
        stdinError: child.stdin.listenerCount('error'),
      }
      const error = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
      callback(error)
      setImmediate(() => child.emit('close', 255, null))
    },
  })

  const result = await streamArchiveToRemote(request(), {
    spawnProcess: () => child,
    openArchiveStream: () => Readable.from(Buffer.from('gzip-bytes')),
    invocation: invocation(),
    verifyHostPaths: () => {},
  })

  assert.ok(Object.values(listenersAtFirstWrite).every((count) => count >= 1))
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 255)
  assert.equal(result.error.code, 'EPIPE')
  assert.match(result.error.message, /write EPIPE/)
})

test('returns a nonzero SSH exit and its stderr as one structured failure', async () => {
  const result = await streamArchiveToRemote(request(), {
    spawnProcess: () => terminalChild({ exitCode: 23, stderr: 'remote upload failed\n' }),
    openArchiveStream: () => Readable.from(Buffer.from('gzip-bytes')),
    invocation: invocation(),
    verifyHostPaths: () => {},
  })

  assert.deepEqual(
    { status: result.status, exitCode: result.exitCode, code: result.error.code, stderr: result.stderr },
    { status: 'failed', exitCode: 23, code: 'SSH_EXIT', stderr: 'remote upload failed\n' },
  )
})

test('returns signal termination as a structured nonzero failure', async () => {
  const result = await streamArchiveToRemote(request(), {
    spawnProcess: () => terminalChild({ exitCode: null, signal: 'SIGTERM' }),
    openArchiveStream: () => Readable.from(Buffer.from('gzip-bytes')),
    invocation: invocation(),
    verifyHostPaths: () => {},
  })

  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 1)
  assert.equal(result.signal, 'SIGTERM')
  assert.equal(result.error.code, 'SSH_SIGNAL')
})

test('fails closed when SSH exits zero but writes any stderr', async () => {
  const result = await streamArchiveToRemote(request(), {
    spawnProcess: () => terminalChild({ stderr: 'unexpected warning\n' }),
    openArchiveStream: () => Readable.from(Buffer.from('gzip-bytes')),
    invocation: invocation(),
    verifyHostPaths: () => {},
  })

  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 1)
  assert.equal(result.error.code, 'SSH_STDERR')
  assert.equal(result.stderr, 'unexpected warning\n')
})

test('turns a local archive read failure into a structured result and terminates SSH', async () => {
  const child = terminalChild()
  const source = new Readable({ read() {} })
  setImmediate(() => source.destroy(Object.assign(new Error('archive read failed'), { code: 'EIO' })))

  const result = await streamArchiveToRemote(request(), {
    spawnProcess: () => child,
    openArchiveStream: () => source,
    invocation: invocation(),
    verifyHostPaths: () => {},
  })

  assert.equal(result.status, 'failed')
  assert.equal(result.error.code, 'EIO')
  assert.match(result.error.message, /archive read failed/)
})

test('rejects symlinked host roots, archives, and known_hosts and opens archives with O_NOFOLLOW', async () => {
  const runId = `issue43-host-${process.pid}`
  const uploadRequest = request({
    runId,
    vmName: `icon-${runId}`,
    hostWorkingRoot: `/private/tmp/icon-edge-upload-${runId}`,
  })
  uploadRequest.archivePath = `${uploadRequest.hostWorkingRoot}/edge-${uploadRequest.version}.tar.gz`
  const root = uploadRequest.hostWorkingRoot
  const archive = uploadRequest.archivePath
  const knownHosts = `${root}/known_hosts`
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { mode: 0o700 })
  chmodSync(root, 0o700)
  writeFileSync(archive, 'gzip-bytes')
  writeFileSync(knownHosts, 'host-key')

  try {
    assert.equal(verifyHostTransportPaths(uploadRequest).archivePath, archive)

    unlinkSync(archive)
    symlinkSync('/dev/null', archive)
    assert.throws(() => verifyHostTransportPaths(uploadRequest), /archivePath.*symlink/)
    unlinkSync(archive)
    writeFileSync(archive, 'gzip-bytes')

    unlinkSync(knownHosts)
    symlinkSync('/dev/null', knownHosts)
    assert.throws(() => verifyHostTransportPaths(uploadRequest), /known_hosts.*symlink/)
    unlinkSync(knownHosts)
    writeFileSync(knownHosts, 'host-key')

    const result = await streamArchiveToRemote(uploadRequest, {
      spawnProcess: () => terminalChild(),
      invocation: invocation(uploadRequest),
      verifyHostPaths: () => {
        unlinkSync(archive)
        symlinkSync('/dev/null', archive)
      },
    })
    assert.equal(result.status, 'failed')
    assert.equal(result.error.code, 'ELOOP')

    rmSync(root, { recursive: true, force: true })
    symlinkSync('/private/tmp', root)
    assert.throws(() => verifyHostTransportPaths(uploadRequest), /hostWorkingRoot.*symlink/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('preserves the primary failure and deterministically aggregates both cleanup failures', async () => {
  const events = []
  const result = await runHiddenArchiveTransaction(request(), {
    uploadArchive: async () => {
      events.push('upload')
      return {
        status: 'failed',
        exitCode: 255,
        signal: 'SIGPIPE',
        stdout: 'remote-prefix',
        stderr: 'write failed',
        error: { code: 'EPIPE', message: 'write EPIPE' },
      }
    },
    extractAndVerify: async () => events.push('extract'),
    cleanupGuest: async () => {
      events.push('cleanup-guest')
      throw Object.assign(new Error('guest cleanup failed'), { code: 'GUEST_DENIED' })
    },
    cleanupHost: async () => {
      events.push('cleanup-host')
      throw Object.assign(new Error('host cleanup failed'), { code: 'HOST_DENIED' })
    },
  })

  assert.deepEqual(events, ['upload', 'cleanup-guest', 'cleanup-host'])
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 255)
  assert.equal(result.error.code, 'EPIPE')
  assert.deepEqual(
    {
      exitCode: result.failures[0].exitCode,
      signal: result.failures[0].signal,
      stdout: result.failures[0].stdout,
      stderr: result.failures[0].stderr,
    },
    { exitCode: 255, signal: 'SIGPIPE', stdout: 'remote-prefix', stderr: 'write failed' },
  )
  assert.deepEqual(
    result.failures.map(({ phase, code }) => ({ phase, code })),
    [
      { phase: 'upload', code: 'EPIPE' },
      { phase: 'guest-cleanup', code: 'GUEST_DENIED' },
      { phase: 'host-cleanup', code: 'HOST_DENIED' },
    ],
  )

  const thrownUpload = await runHiddenArchiveTransaction(request(), {
    uploadArchive: async () => {
      throw Object.assign(new Error('archive generation failed'), { code: 'ARCHIVE_FAILED' })
    },
    extractAndVerify: async () => assert.fail('extraction must not run'),
    cleanupGuest: async () => {},
    cleanupHost: async () => {},
  })
  assert.deepEqual(thrownUpload.failures, [
    {
      phase: 'upload',
      code: 'ARCHIVE_FAILED',
      message: 'archive generation failed',
      exitCode: 1,
    },
  ])

  const resolvedCleanupFailures = await runHiddenArchiveTransaction(request(), {
    uploadArchive: async () => ({
      status: 'failed',
      exitCode: 23,
      signal: null,
      stdout: '',
      stderr: 'primary',
      error: { code: 'SSH_EXIT', message: 'remote failed' },
    }),
    extractAndVerify: async () => assert.fail('extraction must not run'),
    cleanupGuest: async () => ({
      status: 'failed',
      exitCode: 91,
      error: { code: 'GUEST_CLEANUP_EXIT', message: 'guest cleanup failed' },
    }),
    cleanupHost: async () => ({
      status: 'failed',
      exitCode: 92,
      error: { code: 'HOST_CLEANUP_EXIT', message: 'host cleanup failed' },
    }),
  })
  assert.deepEqual(resolvedCleanupFailures.cleanup, { guest: 'failed', host: 'failed' })
  assert.deepEqual(
    resolvedCleanupFailures.failures.map(({ phase, code }) => ({ phase, code })),
    [
      { phase: 'upload', code: 'SSH_EXIT' },
      { phase: 'guest-cleanup', code: 'GUEST_CLEANUP_EXIT' },
      { phase: 'host-cleanup', code: 'HOST_CLEANUP_EXIT' },
    ],
  )
})

test('runs one hidden integrity transaction and cleans guest then host even after success', async () => {
  const events = []
  const upload = { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '', error: null }
  const integrity = {
    archiveBytes: request().archiveBytes,
    archiveSha256: request().archiveSha256,
    archiveMembers: 1169,
    finalAppPresent: false,
    edgeLaunchServicesRegistrations: [],
    stderr: '',
  }
  const result = await runHiddenArchiveTransaction(request(), {
    uploadArchive: async () => {
      events.push('upload')
      return upload
    },
    extractAndVerify: async () => {
      events.push('extract')
      return integrity
    },
    cleanupGuest: async () => events.push('cleanup-guest'),
    cleanupHost: async () => events.push('cleanup-host'),
  })

  assert.deepEqual(events, ['upload', 'extract', 'cleanup-guest', 'cleanup-host'])
  assert.equal(result.status, 'passed')
  assert.equal(result.exitCode, 0)
  assert.deepEqual(result.integrity, integrity)
  assert.deepEqual(result.cleanup, { guest: 'passed', host: 'passed' })
})
