import { spawn, spawnSync } from 'node:child_process'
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
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const guestStagingBase = '/Users/admin/Library/Caches/com.namooca.icon/edge-transport'
const repositoryRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const supportedVersions = Object.freeze(['150.0.4078.83', '149.0.4022.98'])
const validatedRequestBrand = Symbol('validatedEdgeTartUploadRequest')
const sshInvocationBrand = Symbol('validatedTartSshInvocation')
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
case "$run_root" in /Users/admin/Library/Caches/com.namooca.icon/edge-transport/*) ;; *) exit 92 ;; esac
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
if [[ -e "$run_root" || -L "$run_root" ]]; then
  /usr/bin/find "$run_root" -type d -exec /bin/chmod u+rwx {} +
  /bin/rm -rf "$run_root"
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
  return `/bin/zsh -c ${shellQuote(cleanupControlScript)} icon-edge-cleanup ${shellQuote(validated.guestRunRoot)}`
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

export function buildTartSshInvocation(request, guest, inheritedEnvironment = process.env) {
  const validated = validateEdgeTartUploadRequest(request)
  if (
    guest?.[tartGuestBrand] !== true
    || guest.vmName !== validated.vmName
    || guest.requestBinding !== requestBinding(validated)
  ) {
    throw new Error('A Tart-resolved guest bound to this upload request is required.')
  }
  const knownHosts = path.join(validated.hostWorkingRoot, 'known_hosts')
  const invocation = {
    executable: '/opt/homebrew/bin/sshpass',
    args: Object.freeze([
      '-e',
      '/usr/bin/ssh',
      '-o', 'BatchMode=no',
      '-o', 'PreferredAuthentications=password',
      '-o', 'PubkeyAuthentication=no',
      '-o', 'StrictHostKeyChecking=yes',
      '-o', `UserKnownHostsFile=${knownHosts}`,
      '-o', 'LogLevel=ERROR',
      '-o', 'ConnectTimeout=15',
      `admin@${guest.guestIp}`,
    ]),
    env: Object.freeze({ ...inheritedEnvironment, SSHPASS: 'admin' }),
    requestBinding: requestBinding(validated),
  }
  Object.defineProperty(invocation, sshInvocationBrand, { value: true })
  return Object.freeze(invocation)
}

function structuredFailure({ code, message, exitCode = 1, signal = null, stdout = '', stderr = '' }) {
  return {
    status: 'failed',
    exitCode: exitCode === 0 ? 1 : (exitCode ?? 1),
    signal,
    stdout,
    stderr,
    error: { code, message },
  }
}

export async function streamArchiveToRemote(request, dependencies = {}) {
  const validated = validateEdgeTartUploadRequest(request)
  const spawnProcess = dependencies.spawnProcess ?? spawn
  const verifyHostPaths = dependencies.verifyHostPaths ?? verifyHostTransportPaths
  const openArchiveStream = dependencies.openArchiveStream
    ?? ((archivePath) => createReadStream(archivePath, { flags: constants.O_RDONLY | constants.O_NOFOLLOW }))
  const invocation = dependencies.invocation
  if (
    invocation?.[sshInvocationBrand] !== true
    || invocation.requestBinding !== requestBinding(validated)
  ) {
    throw new Error('A validated SSH invocation is required.')
  }
  verifyHostPaths(validated)
  const child = spawnProcess(
    invocation.executable,
    [...invocation.args, buildRemoteUploadCommand(request)],
    { env: invocation.env, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  const stdoutChunks = []
  const stderrChunks = []
  let childError
  let stdinError

  child.stdout.on('data', (chunk) => stdoutChunks.push(Buffer.from(chunk)))
  child.stderr.on('data', (chunk) => stderrChunks.push(Buffer.from(chunk)))
  const terminal = new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    child.once('error', (error) => {
      childError = error
      finish({ exitCode: null, signal: null })
    })
    child.once('close', (exitCode, signal) => finish({ exitCode, signal }))
  })
  child.stdin.on('error', (error) => {
    stdinError = error
  })

  let pipeError
  try {
    const input = openArchiveStream(validated.archivePath)
    await Promise.all([
      pipeline(input, child.stdin).catch((error) => {
        pipeError = error
        child.kill?.('SIGTERM')
      }),
      terminal,
    ])
  } catch (error) {
    pipeError = error
    child.kill?.('SIGTERM')
    await terminal
  }

  const stdout = Buffer.concat(stdoutChunks).toString('utf8')
  const stderr = Buffer.concat(stderrChunks).toString('utf8')
  const { exitCode, signal } = await terminal
  const streamFailure = childError ?? stdinError ?? pipeError
  if (streamFailure) {
    return structuredFailure({
      code: streamFailure.code ?? (childError ? 'SSH_SPAWN_FAILED' : 'ARCHIVE_STREAM_FAILED'),
      message: streamFailure.message ?? String(streamFailure),
      exitCode,
      signal,
      stdout,
      stderr,
    })
  }
  if (signal) {
    return structuredFailure({
      code: 'SSH_SIGNAL',
      message: `SSH transport terminated by signal ${signal}.`,
      exitCode,
      signal,
      stdout,
      stderr,
    })
  }
  if (exitCode !== 0) {
    return structuredFailure({
      code: 'SSH_EXIT',
      message: `SSH transport exited with ${exitCode ?? 'unknown'}.`,
      exitCode,
      stdout,
      stderr,
    })
  }
  if (stderr !== '') {
    return structuredFailure({
      code: 'SSH_STDERR',
      message: 'SSH transport emitted stderr.',
      exitCode: 1,
      stdout,
      stderr,
    })
  }
  return { status: 'passed', exitCode: 0, signal: null, stdout, stderr, error: null }
}

function failureRecord(phase, failure, fallbackCode) {
  const error = failure?.error ?? failure
  return {
    phase,
    code: error?.code ?? fallbackCode,
    message: error?.message ?? String(error ?? `${phase} failed`),
  }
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
  const failures = []
  const cleanup = { guest: 'pending', host: 'pending' }
  let primary
  let integrity
  let activePhase = 'upload'

  try {
    const upload = await operations.uploadArchive(validated)
    if (!upload || upload.status !== 'passed' || upload.exitCode !== 0 || upload.stderr !== '') {
      primary = {
        ...failureRecord('upload', upload, 'UPLOAD_FAILED'),
        exitCode: upload?.exitCode === 0 ? 1 : (upload?.exitCode ?? 1),
        signal: upload?.signal ?? null,
        stdout: upload?.stdout ?? '',
        stderr: upload?.stderr ?? '',
      }
    } else {
      activePhase = 'extraction'
      integrity = await operations.extractAndVerify(validated)
      assertIntegrityResult(integrity, validated)
    }
  } catch (error) {
    const fallbackCode = activePhase === 'upload' ? 'UPLOAD_FAILED' : 'EXTRACTION_FAILED'
    primary = { ...failureRecord(activePhase, error, fallbackCode), exitCode: 1 }
  }

  if (primary) failures.push(primary)
  for (const [phase, operation, key, fallbackCode] of [
    ['guest-cleanup', operations.cleanupGuest, 'guest', 'GUEST_CLEANUP_FAILED'],
    ['host-cleanup', operations.cleanupHost, 'host', 'HOST_CLEANUP_FAILED'],
  ]) {
    try {
      const result = await operation(validated)
      if (result?.status === 'failed' || (result?.exitCode !== undefined && result.exitCode !== 0)) {
        cleanup[key] = 'failed'
        failures.push(failureRecord(phase, result, fallbackCode))
      } else {
        cleanup[key] = 'passed'
      }
    } catch (error) {
      cleanup[key] = 'failed'
      failures.push(failureRecord(phase, error, fallbackCode))
    }
  }

  if (failures.length > 0) {
    const first = failures[0]
    return {
      status: 'failed',
      exitCode: primary?.exitCode ?? 1,
      error: { code: first.code, message: first.message },
      failures,
      cleanup,
    }
  }
  return { status: 'passed', exitCode: 0, error: null, failures: [], integrity, cleanup }
}
