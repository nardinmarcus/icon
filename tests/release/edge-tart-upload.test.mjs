import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { serializeCliError } from '../../scripts/cli-error.mjs'
import {
  buildRemoteCleanupCommand,
  buildRemoteUploadCommand,
  buildTartSshControlConfig,
  cleanupRemoteUpload,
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

function channelBinding(uploadRequest = request()) {
  const guest = resolveTartGuest(uploadRequest, {
    runCommand: () => ({ status: 0, signal: null, stdout: '192.168.64.5\n', stderr: '' }),
  })
  return buildTartSshControlConfig(uploadRequest, guest, {}).binding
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
  assert.match(cleanupCommand, /\/usr\/bin\/find "\$staging" -type d -exec \/bin\/chmod u\+rwx \{\} \+/)
  assert.match(cleanupCommand, /test ! -L "\$run_root"/)
  assert.match(cleanupCommand, /\/bin\/rm -f "\$archive"/)
  assert.match(cleanupCommand, /\/bin\/rm -rf "\$staging"/)
  assert.match(cleanupCommand, /\/bin\/rmdir "\$run_root"/)
  assert.doesNotMatch(cleanupCommand, /\/bin\/rm -rf "\$run_root"/)
  assert.doesNotMatch(cleanupCommand, /\/bin\/zsh -s/)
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

test('builds one no-fallback authenticated control master and credential-free multiplexed sessions', () => {
  const uploadRequest = request()
  const guest = resolveTartGuest(uploadRequest, {
    runCommand: () => ({ status: 0, signal: null, stdout: '192.168.64.5\n', stderr: '' }),
  })
  const config = buildTartSshControlConfig(uploadRequest, guest, {
    PATH: '/usr/bin',
    SSHPASS: 'ambient-secret',
    SSH_ASKPASS: '/tmp/prompt',
    SSH_ASKPASS_REQUIRE: 'force',
  })

  assert.equal(config.master.executable, '/opt/homebrew/bin/sshpass')
  assert.ok(config.master.args.includes('/usr/bin/ssh'))
  assert.deepEqual(config.master.args.slice(2, 4), ['-F', '/dev/null'])
  assert.ok(config.master.args.includes('ControlMaster=yes'))
  assert.ok(config.master.args.includes('ControlPersist=no'))
  assert.ok(config.master.args.includes('PreferredAuthentications=password'))
  assert.ok(config.master.args.includes('StrictHostKeyChecking=yes'))
  assert.ok(config.master.args.includes('NumberOfPasswordPrompts=1'))
  assert.ok(config.master.args.includes('ProxyCommand=none'))
  assert.equal(config.master.env.SSHPASS, 'admin')
  assert.equal('SSH_ASKPASS' in config.master.env, false)
  assert.equal('SSH_ASKPASS_REQUIRE' in config.master.env, false)
  assert.equal(config.session.executable, '/usr/bin/ssh')
  assert.deepEqual(config.session.args.slice(0, 2), ['-F', '/dev/null'])
  assert.ok(config.session.args.includes('ControlMaster=no'))
  assert.ok(config.session.args.includes('BatchMode=yes'))
  assert.ok(config.session.args.includes('PasswordAuthentication=no'))
  assert.ok(config.session.args.includes('ProxyCommand=/usr/bin/false'))
  assert.ok(config.session.args.includes(config.controlPath))
  assert.ok(config.control.args.includes(config.controlPath))
  assert.deepEqual(config.control.args.slice(0, 2), ['-F', '/dev/null'])
  assert.equal('SSHPASS' in config.session.env, false)
  assert.equal('SSH_ASKPASS' in config.session.env, false)
  assert.match(config.controlRoot, /^\/private\/tmp\/icon-edge-ssh-[0-9a-f]{24}$/)
  assert.equal(config.controlPath, `${config.controlRoot}/control.sock`)
})

test('streams the archive through the transaction-owned reusable channel', async () => {
  const commands = []
  const result = await streamArchiveToRemote(request(), {
    channel: {
      binding: channelBinding(),
      async run(command, options) {
        commands.push({ command, input: options.input })
        let bytes = ''
        for await (const chunk of options.input) bytes += chunk.toString('utf8')
        assert.equal(bytes, 'gzip-bytes')
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '', error: null }
      },
    },
    openArchiveStream: () => Readable.from(Buffer.from('gzip-bytes')),
    verifyHostPaths: () => {},
  })

  assert.equal(result.status, 'passed')
  assert.equal(commands.length, 1)
  assert.match(commands[0].command, /^\/bin\/zsh -c /)
})

test('removes only the exact owned guest paths and preserves outer-root refusal', async () => {
  const commands = []
  const uploadRequest = request()
  const result = await cleanupRemoteUpload(uploadRequest, {
    binding: channelBinding(uploadRequest),
    async run(command) {
      commands.push(command)
      return {
        status: 'failed',
        exitCode: 1,
        signal: null,
        stdout: '',
        stderr: 'rmdir: run root: Directory not empty\n',
        error: { code: 'REMOTE_EXIT', message: 'Remote command exited with 1.' },
      }
    },
  })

  assert.equal(result.error.code, 'REMOTE_EXIT')
  assert.match(result.stderr, /Directory not empty/)
  assert.equal(commands.length, 1)
  assert.match(commands[0], /\/bin\/rm -f "\$archive"/)
  assert.match(commands[0], /\/bin\/rm -rf "\$staging"/)
  assert.match(commands[0], /\/bin\/rmdir "\$run_root"/)
  assert.doesNotMatch(commands[0], /\/bin\/rm -rf "\$run_root"/)
  await assert.rejects(
    cleanupRemoteUpload(uploadRequest, { binding: 'another-run', run: async () => ({}) }),
    /bound to this request/,
  )
})

test('executes the real cleanup program and refuses to remove a non-empty outer root', () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'icon-issue45-cleanup-'))
  const relocatedUsers = path.join(parent, 'u')
  const relocatedAdmin = path.join(relocatedUsers, 'a')
  const relocatedLibrary = path.join(relocatedAdmin, 'l')
  const relocatedCaches = path.join(relocatedLibrary, 'c')
  const relocatedIcon = path.join(relocatedCaches, 'i')
  const relocatedBase = path.join(relocatedIcon, 'e')
  const uploadRequest = request()
  const runRoot = path.join(relocatedBase, uploadRequest.runId)
  const staging = path.join(runRoot, `edge-${uploadRequest.version}`)
  const archive = path.join(staging, 'payload.tar.gz')
  const unexpected = path.join(runRoot, 'unexpected.txt')
  mkdirSync(staging, { recursive: true })
  writeFileSync(archive, 'archive')
  writeFileSync(unexpected, 'preserve-me')

  const replacements = [
    ['/Users/admin/Library/Caches/com.namooca.icon/edge-transport', relocatedBase],
    ['/Users/admin/Library/Caches/com.namooca.icon', relocatedIcon],
    ['/Users/admin/Library/Caches', relocatedCaches],
    ['/Users/admin/Library', relocatedLibrary],
    ['/Users/admin', relocatedAdmin],
    ['/Users', relocatedUsers],
  ]
  let command = buildRemoteCleanupCommand(uploadRequest)
  for (const [source, destination] of replacements) command = command.split(source).join(destination)

  try {
    const refused = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 2_000 })
    assert.equal(refused.error, undefined)
    assert.notEqual(refused.status, 0)
    assert.equal(existsSync(staging), false)
    assert.equal(existsSync(unexpected), true)
    assert.equal(existsSync(runRoot), true)

    unlinkSync(unexpected)
    const cleaned = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 2_000 })
    assert.equal(cleaned.error, undefined)
    assert.equal(cleaned.status, 0, cleaned.stderr)
    assert.equal(existsSync(runRoot), false)
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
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
      channel: {
        binding: channelBinding(uploadRequest),
        async run(_command, options) {
          try {
            for await (const _chunk of options.input) {}
            return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '', error: null }
          } catch (error) {
            return {
              status: 'failed',
              exitCode: 1,
              signal: null,
              stdout: '',
              stderr: '',
              error: { code: error.code, message: error.message },
            }
          }
        },
      },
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

test('preserves primary then channel, guest, and host cleanup failures for the CLI serializer', async () => {
  const events = []
  const channel = {
    async close() {
      events.push('close-channel')
      return {
        status: 'failed',
        failures: [Object.assign(new Error('channel close failed'), { code: 'CHANNEL_CLOSE_FAILED' })],
      }
    },
  }
  const result = await runHiddenArchiveTransaction(request(), {
    openChannel: async () => {
      events.push('open-channel')
      return channel
    },
    uploadArchive: async (_request, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('upload')
      return {
        status: 'failed',
        exitCode: 255,
        signal: 'SIGPIPE',
        stdout: 'remote-prefix',
        stderr: 'write failed',
        error: { code: 'EPIPE', message: 'write EPIPE' },
        termination: {
          status: 'failed',
          failures: [
            { code: 'SSH_PROCESS_SIGNAL_FAILED', message: 'remote group rejected SIGKILL' },
            { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'remote group survived cleanup' },
          ],
        },
      }
    },
    extractAndVerify: async () => assert.fail('extraction must not run'),
    cleanupGuest: async (_request, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('cleanup-guest')
      throw Object.assign(new Error('guest cleanup failed'), { code: 'GUEST_DENIED' })
    },
    cleanupHost: async () => {
      events.push('cleanup-host')
      throw Object.assign(new Error('host cleanup failed'), { code: 'HOST_DENIED' })
    },
  })

  assert.deepEqual(events, [
    'open-channel',
    'upload',
    'cleanup-guest',
    'close-channel',
    'cleanup-host',
  ])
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
      { phase: 'channel-cleanup', code: 'CHANNEL_CLOSE_FAILED' },
      { phase: 'guest-cleanup', code: 'GUEST_DENIED' },
      { phase: 'host-cleanup', code: 'HOST_DENIED' },
    ],
  )
  assert.deepEqual(
    serializeCliError(result.failure).errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'EPIPE', message: 'write EPIPE' },
      { name: 'SSH_PROCESS_SIGNAL_FAILED', message: 'remote group rejected SIGKILL' },
      { name: 'SSH_PROCESS_GROUP_SURVIVED', message: 'remote group survived cleanup' },
      { name: 'CHANNEL_CLOSE_FAILED', message: 'channel close failed' },
      { name: 'GUEST_DENIED', message: 'guest cleanup failed' },
      { name: 'HOST_DENIED', message: 'host cleanup failed' },
    ],
  )
})

test('preserves a channel-open AggregateError graph before later cleanup failures', async () => {
  const primary = Object.assign(new Error('control authentication failed'), { code: 'SSH_AUTH_FAILED' })
  const channelCleanup = Object.assign(new Error('master cleanup failed'), {
    code: 'SSH_CONTROL_MASTER_CLEANUP_FAILED',
  })
  const openFailure = new AggregateError(
    [primary, channelCleanup],
    'SSH control creation and cleanup failed.',
  )
  openFailure.code = 'SSH_AUTH_FAILED'

  const result = await runHiddenArchiveTransaction(request(), {
    openChannel: async () => { throw openFailure },
    uploadArchive: async () => assert.fail('upload must not run'),
    extractAndVerify: async () => assert.fail('extraction must not run'),
    cleanupGuest: async () => assert.fail('guest cleanup must not run'),
    cleanupHost: async () => ({ status: 'passed' }),
  })

  const serialized = serializeCliError(result.failure)
  assert.equal(serialized.errors[0].name, 'AggregateError')
  assert.deepEqual(
    serialized.errors[0].errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'Error', message: 'control authentication failed' },
      { name: 'Error', message: 'master cleanup failed' },
    ],
  )
})

test('owns one channel across the hidden transaction and cleans guest, channel, then host', async () => {
  const events = []
  const channel = {
    async close() {
      events.push('close-channel')
      return { status: 'passed', failures: [] }
    },
  }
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
    openChannel: async () => {
      events.push('open-channel')
      return channel
    },
    uploadArchive: async (_request, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('upload')
      return upload
    },
    extractAndVerify: async (_request, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('extract')
      return integrity
    },
    cleanupGuest: async (_request, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('cleanup-guest')
    },
    cleanupHost: async () => events.push('cleanup-host'),
  })

  assert.deepEqual(events, [
    'open-channel',
    'upload',
    'extract',
    'cleanup-guest',
    'close-channel',
    'cleanup-host',
  ])
  assert.equal(result.status, 'passed')
  assert.equal(result.exitCode, 0)
  assert.deepEqual(result.integrity, integrity)
  assert.deepEqual(result.cleanup, { channel: 'passed', guest: 'passed', host: 'passed' })
})
