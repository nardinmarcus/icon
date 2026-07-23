import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  createReadStream,
  lstatSync,
  openSync,
  realpathSync,
} from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createTartSshControlChannel } from './tart-ssh-control.mjs'

const guestStagingBase = '/Users/admin/Library/Caches/com.namooca.icon/edge-transport'
const repositoryRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const supportedVersions = Object.freeze(['150.0.4078.83', '149.0.4022.98'])
const validatedRequestBrand = Symbol('validatedEdgeTartUploadRequest')
const tartGuestBrand = Symbol('resolvedTartGuest')
const requestKeys = new Set([
  'archiveBytes',
  'archiveMembers',
  'archivePath',
  'archiveSha256',
  'hostWorkingRoot',
  'injectFailure',
  'repositoryRoot',
  'runId',
  'version',
  'vmName',
])

const uploadControlScript = String.raw`set -euo pipefail
base="$1"
run_root="$2"
staging="$3"
archive="$4"
expected_bytes="$5"
expected_sha="$6"
injected_failure="$7"
test "$base" = /Users/admin/Library/Caches/com.namooca.icon/edge-transport
for directory in \
  /Users \
  /Users/admin \
  /Users/admin/Library \
  /Users/admin/Library/Caches \
  /Users/admin/Library/Caches/com.namooca.icon \
  /Users/admin/Library/Caches/com.namooca.icon/edge-transport
do
  test ! -L "$directory"
  if [[ ! -e "$directory" ]]; then /bin/mkdir "$directory"; fi
  test -d "$directory"
  test ! -L "$directory"
done
test ! -e "$run_root"
test ! -L "$run_root"
/bin/mkdir "$run_root"
test -d "$run_root"
test ! -L "$run_root"
test ! -e "$staging"
test ! -L "$staging"
/bin/mkdir "$staging"
test -d "$staging"
test ! -L "$staging"
/bin/cat > "$archive.tmp"
actual_bytes=$(/usr/bin/stat -f '%z' "$archive.tmp")
actual_sha=$(/usr/bin/shasum -a 256 "$archive.tmp" | /usr/bin/cut -c 1-64)
test "$actual_bytes" = "$expected_bytes"
test "$actual_sha" = "$expected_sha"
/bin/mv "$archive.tmp" "$archive"
if [[ "$injected_failure" = after-upload ]]; then
  /usr/bin/printf 'injected upload failure\n' >&2
  exit 97
fi`

const cleanupControlScript = String.raw`set -euo pipefail
run_root="$1"
staging="$2"
archive="$3"
case "$run_root" in /Users/admin/Library/Caches/com.namooca.icon/edge-transport/*) ;; *) exit 92 ;; esac
case "$staging" in "$run_root"/edge-*) ;; *) exit 93 ;; esac
test "$archive" = "$staging/payload.tar.gz"
for directory in \
  /Users \
  /Users/admin \
  /Users/admin/Library \
  /Users/admin/Library/Caches \
  /Users/admin/Library/Caches/com.namooca.icon \
  /Users/admin/Library/Caches/com.namooca.icon/edge-transport
do
  test -d "$directory"
  test ! -L "$directory"
done
test ! -L "$run_root"
test ! -L "$staging"
if [[ -e "$archive" || -L "$archive" ]]; then
  test -f "$archive"
  test ! -L "$archive"
  /bin/rm -f "$archive"
fi
if [[ -e "$archive.tmp" || -L "$archive.tmp" ]]; then
  test -f "$archive.tmp"
  test ! -L "$archive.tmp"
  /bin/rm -f "$archive.tmp"
fi
if [[ -e "$staging" || -L "$staging" ]]; then
  test -d "$staging"
  test ! -L "$staging"
  /usr/bin/find "$staging" -type d -exec /bin/chmod u+rwx {} +
  /bin/rm -rf "$staging"
fi
if [[ -e "$run_root" || -L "$run_root" ]]; then
  /bin/rmdir "$run_root"
fi
test ! -e "$run_root"`

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`
}

function assertSafeName(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) {
    throw new Error(`${label} must be a single safe name.`)
  }
}

export function validateEdgeTartUploadRequest(request) {
  if (request?.[validatedRequestBrand] === true) return request
  if (!request || typeof request !== 'object') throw new Error('An Edge upload request is required.')
  const unexpectedKey = Object.keys(request).find((key) => !requestKeys.has(key))
  if (unexpectedKey) throw new Error(`Unexpected Edge upload option: ${unexpectedKey}.`)
  assertSafeName(request.vmName, 'vmName')
  assertSafeName(request.runId, 'runId')
  if (!supportedVersions.includes(request.version)) {
    throw new Error('version must be an exact supported Edge row.')
  }
  for (const [label, value] of [
    ['repositoryRoot', request.repositoryRoot],
    ['hostWorkingRoot', request.hostWorkingRoot],
    ['archivePath', request.archivePath],
  ]) {
    if (typeof value !== 'string' || !path.isAbsolute(value) || path.resolve(value) !== value) {
      throw new Error(`${label} must be an absolute normalized path.`)
    }
  }
  if (request.repositoryRoot !== repositoryRoot) {
    throw new Error('repositoryRoot must be the current exact Icon worktree.')
  }
  const expectedHostWorkingRoot = `/private/tmp/icon-edge-upload-${request.runId}`
  if (request.hostWorkingRoot !== expectedHostWorkingRoot) {
    throw new Error(`hostWorkingRoot must be ${expectedHostWorkingRoot}.`)
  }
  const repositoryRelative = path.relative(request.repositoryRoot, request.hostWorkingRoot)
  if (repositoryRelative === '' || (!repositoryRelative.startsWith(`..${path.sep}`) && repositoryRelative !== '..')) {
    throw new Error('hostWorkingRoot must remain outside the repository and candidate/evidence paths.')
  }
  const expectedArchivePath = path.join(request.hostWorkingRoot, `edge-${request.version}.tar.gz`)
  if (request.archivePath !== expectedArchivePath) {
    throw new Error(`archivePath must be ${expectedArchivePath}.`)
  }
  if (!Number.isSafeInteger(request.archiveBytes) || request.archiveBytes <= 0) {
    throw new Error('archiveBytes must be a positive safe integer.')
  }
  if (!/^[0-9a-f]{64}$/.test(request.archiveSha256 ?? '')) {
    throw new Error('archiveSha256 must be a lowercase SHA-256 digest.')
  }
  if (request.archiveMembers !== 1169) {
    throw new Error('archiveMembers must be the exact 1169-entry Edge payload closure.')
  }
  if (!['none', 'after-upload'].includes(request.injectFailure ?? 'none')) {
    throw new Error('injectFailure must be none or after-upload.')
  }
  const guestRunRoot = path.posix.join(guestStagingBase, request.runId)
  const stagingRoot = path.posix.join(guestRunRoot, `edge-${request.version}`)
  const validated = {
    ...request,
    injectFailure: request.injectFailure ?? 'none',
    guestRunRoot,
    stagingRoot,
    remoteArchive: path.posix.join(stagingRoot, 'payload.tar.gz'),
  }
  Object.defineProperty(validated, validatedRequestBrand, { value: true })
  return Object.freeze(validated)
}

export function buildRemoteUploadCommand(request) {
  const validated = validateEdgeTartUploadRequest(request)
  const args = [
    guestStagingBase,
    validated.guestRunRoot,
    validated.stagingRoot,
    validated.remoteArchive,
    String(validated.archiveBytes),
    validated.archiveSha256,
    validated.injectFailure,
  ]
  return `/bin/zsh -c ${shellQuote(uploadControlScript)} icon-edge-upload ${args.map(shellQuote).join(' ')}`
}

function assertRealPath(pathname, expectedType, label) {
  const metadata = lstatSync(pathname)
  if (metadata.isSymbolicLink() || (expectedType === 'directory' ? !metadata.isDirectory() : !metadata.isFile())) {
    throw new Error(`${label} must be a real ${expectedType}, not a symlink.`)
  }
  if (realpathSync(pathname) !== pathname) {
    throw new Error(`${label} must resolve to its exact validated path.`)
  }
  return metadata
}

export function verifyHostTransportPaths(request) {
  const validated = validateEdgeTartUploadRequest(request)
  assertRealPath('/private', 'directory', 'private root')
  assertRealPath('/private/tmp', 'directory', 'temporary root')
  const root = assertRealPath(validated.hostWorkingRoot, 'directory', 'hostWorkingRoot')
  if (typeof process.getuid === 'function' && root.uid !== process.getuid()) {
    throw new Error('hostWorkingRoot must be owned by the current user.')
  }
  if ((root.mode & 0o022) !== 0) {
    throw new Error('hostWorkingRoot must not be group- or world-writable.')
  }
  assertRealPath(validated.archivePath, 'file', 'archivePath')
  assertRealPath(path.join(validated.hostWorkingRoot, 'known_hosts'), 'file', 'known_hosts')
  const descriptor = openSync(validated.archivePath, constants.O_RDONLY | constants.O_NOFOLLOW)
  closeSync(descriptor)
  return validated
}

export function buildRemoteCleanupCommand(request) {
  const validated = validateEdgeTartUploadRequest(request)
  return `/bin/zsh -c ${shellQuote(cleanupControlScript)} icon-edge-cleanup ${[
    validated.guestRunRoot,
    validated.stagingRoot,
    validated.remoteArchive,
  ].map(shellQuote).join(' ')}`
}

function requestBinding(request) {
  return JSON.stringify([
    request.vmName,
    request.runId,
    request.hostWorkingRoot,
    request.version,
  ])
}

function canonicalIpv4(value) {
  const octets = typeof value === 'string' && /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)
    ? value.split('.').map(Number)
    : []
  return octets.length === 4 && octets.every((octet) => octet <= 255) ? value : null
}

export function resolveTartGuest(request, dependencies = {}) {
  const validated = validateEdgeTartUploadRequest(request)
  const runCommand = dependencies.runCommand ?? spawnSync
  const result = runCommand(
    '/opt/homebrew/bin/tart',
    ['ip', validated.vmName, '--wait', '120'],
    { encoding: 'utf8' },
  )
  if (result.error || result.status !== 0 || result.signal || result.stderr !== '') {
    throw new Error(`Tart guest resolution failed for ${validated.vmName}.`)
  }
  const guestIp = canonicalIpv4(result.stdout.trim())
  if (!guestIp) throw new Error('Tart guest resolution returned an invalid IPv4 address.')
  const guest = {
    vmName: validated.vmName,
    guestIp,
    requestBinding: requestBinding(validated),
  }
  Object.defineProperty(guest, tartGuestBrand, { value: true })
  return Object.freeze(guest)
}

export function buildTartSshControlConfig(request, guest, inheritedEnvironment = process.env) {
  const validated = validateEdgeTartUploadRequest(request)
  if (
    guest?.[tartGuestBrand] !== true
    || guest.vmName !== validated.vmName
    || guest.requestBinding !== requestBinding(validated)
  ) {
    throw new Error('A Tart-resolved guest bound to this upload request is required.')
  }
  const binding = requestBinding(validated)
  const controlId = createHash('sha256').update(binding).digest('hex').slice(0, 24)
  const controlRoot = `/private/tmp/icon-edge-ssh-${controlId}`
  const controlPath = `${controlRoot}/control.sock`
  const knownHosts = path.join(validated.hostWorkingRoot, 'known_hosts')
  const target = `admin@${guest.guestIp}`
  const hostBoundaryArgs = [
    '-F', '/dev/null',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${knownHosts}`,
    '-o', 'GlobalKnownHostsFile=/dev/null',
    '-o', 'LogLevel=ERROR',
    '-o', 'ConnectTimeout=15',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'PubkeyAuthentication=no',
    '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'GSSAPIAuthentication=no',
  ]
  const sessionEnvironment = { ...inheritedEnvironment }
  delete sessionEnvironment.SSHPASS
  delete sessionEnvironment.SSH_ASKPASS
  delete sessionEnvironment.SSH_ASKPASS_REQUIRE
  const masterEnvironment = { ...sessionEnvironment, SSHPASS: 'admin' }
  const sessionBoundaryArgs = [
    ...hostBoundaryArgs,
    '-o', 'ControlMaster=no',
    '-S', controlPath,
    '-o', 'BatchMode=yes',
    '-o', 'PreferredAuthentications=none',
    '-o', 'PasswordAuthentication=no',
    '-o', 'NumberOfPasswordPrompts=0',
    '-o', 'ProxyCommand=/usr/bin/false',
  ]
  return Object.freeze({
    binding,
    controlRoot,
    controlPath,
    master: Object.freeze({
      executable: '/opt/homebrew/bin/sshpass',
      args: Object.freeze([
        '-e',
        '/usr/bin/ssh',
        ...hostBoundaryArgs,
        '-o', 'ControlMaster=yes',
        '-o', 'ControlPersist=no',
        '-o', 'BatchMode=no',
        '-o', 'PreferredAuthentications=password',
        '-o', 'PasswordAuthentication=yes',
        '-o', 'NumberOfPasswordPrompts=1',
        '-o', 'ProxyCommand=none',
        '-o', 'ServerAliveInterval=5',
        '-o', 'ServerAliveCountMax=1',
        '-N',
        '-S', controlPath,
        target,
      ]),
      env: Object.freeze(masterEnvironment),
    }),
    session: Object.freeze({
      executable: '/usr/bin/ssh',
      args: Object.freeze([...sessionBoundaryArgs, target]),
      env: Object.freeze(sessionEnvironment),
    }),
    control: Object.freeze({
      executable: '/usr/bin/ssh',
      args: Object.freeze(sessionBoundaryArgs),
      suffixArgs: Object.freeze([target]),
      env: Object.freeze(sessionEnvironment),
    }),
    connectReadyTimeoutMs: 20_000,
    commandTimeoutMs: 120_000,
    terminationGraceMs: 2_000,
    killReapTimeoutMs: 2_000,
    closeTimeoutMs: 5_000,
    pollIntervalMs: 25,
  })
}

export async function createEdgeTartSshControlChannel(request, guest, dependencies = {}) {
  const validated = verifyHostTransportPaths(request)
  const createControlChannel = dependencies.createControlChannel ?? createTartSshControlChannel
  const { createControlChannel: _createControlChannel, ...lifecycleDependencies } = dependencies
  return createControlChannel(
    buildTartSshControlConfig(validated, guest),
    lifecycleDependencies,
  )
}

function assertBoundControlChannel(channel, request) {
  if (
    typeof channel?.run !== 'function'
    || channel.binding !== requestBinding(request)
  ) {
    throw new Error('A transaction-owned Tart SSH control channel bound to this request is required.')
  }
  return channel
}

export async function streamArchiveToRemote(request, dependencies = {}) {
  const validated = validateEdgeTartUploadRequest(request)
  const channel = assertBoundControlChannel(dependencies.channel, validated)
  const verifyHostPaths = dependencies.verifyHostPaths ?? verifyHostTransportPaths
  const openArchiveStream = dependencies.openArchiveStream
    ?? ((archivePath) => createReadStream(archivePath, { flags: constants.O_RDONLY | constants.O_NOFOLLOW }))
  verifyHostPaths(validated)
  return channel.run(buildRemoteUploadCommand(validated), {
    input: openArchiveStream(validated.archivePath),
  })
}

export async function cleanupRemoteUpload(request, channel) {
  const validated = validateEdgeTartUploadRequest(request)
  return assertBoundControlChannel(channel, validated).run(buildRemoteCleanupCommand(validated))
}

function failureRecord(phase, failure, fallbackCode) {
  const error = failure?.error ?? failure
  return {
    phase,
    code: error?.code ?? fallbackCode,
    message: error?.message ?? String(error ?? `${phase} failed`),
  }
}

function failureError(failure) {
  const error = new Error(failure.message)
  error.name = failure.code
  return error
}

function failureGraph(error, record) {
  if (error instanceof AggregateError) return error
  if (error?.error instanceof AggregateError) return error.error
  if (error instanceof Error || error?.error instanceof Error) {
    const source = error instanceof Error ? error : error.error
    const normalized = failureError(record)
    if (source.cause !== undefined) normalized.cause = source.cause
    return normalized
  }
  return failureError(record)
}

function lifecycleFailureGraphs(result, fallbackCode) {
  const values = []
  const collect = (cleanup) => {
    if (!cleanup || cleanup.status !== 'failed') return
    if (cleanup.error) values.push(cleanup.error)
    if (Array.isArray(cleanup.failures)) values.push(...cleanup.failures)
  }
  collect(result?.termination)
  collect(result?.lifecycleCleanup)
  collect(result?.lifecycleCleanup?.termination)
  const seen = new Set()
  return values.flatMap((value) => {
    const record = failureRecord('lifecycle-cleanup', value, fallbackCode)
    const key = `${record.code}\0${record.message}`
    if (seen.has(key)) return []
    seen.add(key)
    return [failureGraph(value, record)]
  })
}

function assertIntegrityResult(result, request) {
  if (!result || result.stderr !== '') {
    throw Object.assign(new Error('Hidden extraction emitted stderr or returned no result.'), {
      code: 'EXTRACTION_STDERR',
    })
  }
  for (const key of ['archiveBytes', 'archiveSha256', 'archiveMembers']) {
    if (result[key] !== request[key]) {
      throw Object.assign(new Error(`Hidden extraction ${key} mismatch.`), {
        code: 'EXTRACTION_IDENTITY_MISMATCH',
      })
    }
  }
  if (result.finalAppPresent !== false) {
    throw Object.assign(new Error('Hidden extraction exposed a final Edge app path.'), {
      code: 'FINAL_APP_EXPOSED',
    })
  }
  if (!Array.isArray(result.edgeLaunchServicesRegistrations) || result.edgeLaunchServicesRegistrations.length > 0) {
    throw Object.assign(new Error('Hidden extraction contaminated Edge LaunchServices authority.'), {
      code: 'EDGE_LAUNCH_SERVICES_CONTAMINATED',
    })
  }
}

export async function runHiddenArchiveTransaction(request, operations) {
  const validated = validateEdgeTartUploadRequest(request)
  const primaryFailures = []
  const channelFailures = []
  const guestFailures = []
  const hostFailures = []
  const primaryGraphs = []
  const channelGraphs = []
  const guestGraphs = []
  const hostGraphs = []
  const cleanup = { channel: 'pending', guest: 'pending', host: 'pending' }
  let primary
  let integrity
  let channel
  let activePhase = 'channel-open'

  try {
    channel = await operations.openChannel(validated)
    if (!channel || typeof channel.close !== 'function') {
      throw Object.assign(new Error('Channel factory returned no owned close operation.'), {
        code: 'SSH_CONTROL_CHANNEL_INVALID',
      })
    }
    activePhase = 'upload'
    const upload = await operations.uploadArchive(validated, channel)
    if (!upload || upload.status !== 'passed' || upload.exitCode !== 0 || upload.stderr !== '') {
      primary = {
        ...failureRecord('upload', upload, 'UPLOAD_FAILED'),
        exitCode: upload?.exitCode === 0 ? 1 : (upload?.exitCode ?? 1),
        signal: upload?.signal ?? null,
        stdout: upload?.stdout ?? '',
        stderr: upload?.stderr ?? '',
      }
      primaryGraphs.push(
        failureGraph(upload, primary),
        ...lifecycleFailureGraphs(upload, 'SSH_COMMAND_CLEANUP_FAILED'),
      )
    } else {
      activePhase = 'extraction'
      integrity = await operations.extractAndVerify(validated, channel)
      assertIntegrityResult(integrity, validated)
    }
  } catch (error) {
    const fallbackCode = activePhase === 'channel-open'
      ? 'SSH_CONTROL_OPEN_FAILED'
      : (activePhase === 'upload' ? 'UPLOAD_FAILED' : 'EXTRACTION_FAILED')
    primary = { ...failureRecord(activePhase, error, fallbackCode), exitCode: 1 }
    primaryGraphs.push(failureGraph(error, primary))
  }

  if (primary) {
    primaryFailures.push(primary)
    if (primaryGraphs.length === 0) primaryGraphs.push(failureError(primary))
  }
  if (channel) {
    try {
      const result = await operations.cleanupGuest(validated, channel)
      if (result?.status === 'failed' || (result?.exitCode !== undefined && result.exitCode !== 0)) {
        cleanup.guest = 'failed'
        const record = failureRecord('guest-cleanup', result, 'GUEST_CLEANUP_FAILED')
        guestFailures.push(record)
        guestGraphs.push(
          failureGraph(result, record),
          ...lifecycleFailureGraphs(result, 'GUEST_CLEANUP_LIFECYCLE_FAILED'),
        )
      } else {
        cleanup.guest = 'passed'
      }
    } catch (error) {
      cleanup.guest = 'failed'
      const record = failureRecord('guest-cleanup', error, 'GUEST_CLEANUP_FAILED')
      guestFailures.push(record)
      guestGraphs.push(failureGraph(error, record))
    }
    try {
      const result = await channel.close()
      if (result?.status === 'failed') {
        cleanup.channel = 'failed'
        const closeFailures = result.failures?.length > 0 ? result.failures : [result]
        for (const failure of closeFailures) {
          const record = failureRecord('channel-cleanup', failure, 'SSH_CONTROL_CLOSE_FAILED')
          channelFailures.push(record)
          channelGraphs.push(failureGraph(failure, record))
        }
      } else {
        cleanup.channel = 'passed'
      }
    } catch (error) {
      cleanup.channel = 'failed'
      const record = failureRecord('channel-cleanup', error, 'SSH_CONTROL_CLOSE_FAILED')
      channelFailures.push(record)
      channelGraphs.push(failureGraph(error, record))
    }
  } else {
    cleanup.guest = 'skipped'
    cleanup.channel = 'passed'
  }
  try {
    const result = await operations.cleanupHost(validated)
    if (result?.status === 'failed' || (result?.exitCode !== undefined && result.exitCode !== 0)) {
      cleanup.host = 'failed'
      const record = failureRecord('host-cleanup', result, 'HOST_CLEANUP_FAILED')
      hostFailures.push(record)
      hostGraphs.push(failureGraph(result, record))
    } else {
      cleanup.host = 'passed'
    }
  } catch (error) {
    cleanup.host = 'failed'
    const record = failureRecord('host-cleanup', error, 'HOST_CLEANUP_FAILED')
    hostFailures.push(record)
    hostGraphs.push(failureGraph(error, record))
  }

  const failures = [
    ...primaryFailures,
    ...channelFailures,
    ...guestFailures,
    ...hostFailures,
  ]
  if (failures.length > 0) {
    const first = failures[0]
    return {
      status: 'failed',
      exitCode: primary?.exitCode ?? 1,
      error: { code: first.code, message: first.message },
      failure: new AggregateError(
        [...primaryGraphs, ...channelGraphs, ...guestGraphs, ...hostGraphs],
        'Edge transport and cleanup failed.',
      ),
      failures,
      cleanup,
    }
  }
  return { status: 'passed', exitCode: 0, error: null, failures: [], integrity, cleanup }
}
