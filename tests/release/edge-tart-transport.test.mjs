import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { serializeCliError } from '../../scripts/cli-error.mjs'
import {
  buildGuestBaselineCommand,
  buildGuestCleanupCommand,
  buildGuestUploadCommand,
  buildGuestTransportCommand,
  classifyGuestBaselineResult,
  createEdgeTartTransportOperations,
  establishEdgeTartHostOwnership,
  buildHostArchiveCommand,
  buildHostInventoryCommand,
  buildHostManifestCommand,
  cleanupEdgeTartAuthorityHost,
  runEdgeTartTransport,
  runOwnedHostCommand,
  validateEdgeTartTransportPlan,
  verifyEdgeTartAuthorityHostPostflight,
} from '../../scripts/edge-tart-transport.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const cliHarness = path.join(repositoryRoot, 'tests/release/fixtures/edge-tart-transport-cli-harness.mjs')
const ownershipToken = '12345678-1234-4123-8123-123456789abc'
const guestBaselineSuccess = '{"user":"admin","uid":501,"architecture":"arm64","macos":"15.6","build":"24G84","edgeLaunchServices":0}\n'
const guestBaselineCheckpoints = [
  ['admin-user', 'GUEST_BASELINE_ADMIN_USER'],
  ['admin-uid', 'GUEST_BASELINE_ADMIN_UID'],
  ['architecture', 'GUEST_BASELINE_ARCHITECTURE'],
  ['macos-version', 'GUEST_BASELINE_MACOS_VERSION'],
  ['macos-build', 'GUEST_BASELINE_MACOS_BUILD'],
  ['run-root-absent', 'GUEST_BASELINE_RUN_ROOT_ABSENT'],
  ['run-root-not-symlink', 'GUEST_BASELINE_RUN_ROOT_NOT_SYMLINK'],
  ['final-150-absent', 'GUEST_BASELINE_FINAL_150_ABSENT'],
  ['final-150-not-symlink', 'GUEST_BASELINE_FINAL_150_NOT_SYMLINK'],
  ['final-149-absent', 'GUEST_BASELINE_FINAL_149_ABSENT'],
  ['final-149-not-symlink', 'GUEST_BASELINE_FINAL_149_NOT_SYMLINK'],
  ['final-base-absent', 'GUEST_BASELINE_FINAL_BASE_ABSENT'],
  ['final-base-not-symlink', 'GUEST_BASELINE_FINAL_BASE_NOT_SYMLINK'],
  ['run-root-scope', 'GUEST_BASELINE_RUN_ROOT_SCOPE'],
  ['ownership-path', 'GUEST_BASELINE_OWNERSHIP_PATH'],
  ['edge-ls-query', 'GUEST_BASELINE_EDGE_LS_QUERY'],
  ['edge-ls-zero', 'GUEST_BASELINE_EDGE_LS_ZERO'],
  ...['users', 'admin-home', 'library', 'caches', 'namespace', 'staging-base'].flatMap((name) => [
    [`${name}-not-symlink`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_NOT_SYMLINK`],
    [`${name}-create`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_CREATE`],
    [`${name}-directory`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_DIRECTORY`],
  ]),
  ['run-root-create', 'GUEST_BASELINE_RUN_ROOT_CREATE'],
  ['ownership-marker-create', 'GUEST_BASELINE_OWNERSHIP_MARKER_CREATE'],
]

function finalEvidence() {
  const rows = validateEdgeTartTransportPlan(plan()).rows
  return {
    preFinalLaunchServices: 0,
    rows: rows.map((row, index) => ({
      version: row.version,
      postFinalPreRegistrationLaunchServices: index + 1,
      finalClosureValidated: true,
      entryCount: 1169,
      relativeSymlinkCount: 9,
      signedUnitCount: 10,
      writableCount: 0,
      teamIdentifier: 'UBF8T346G9',
      transportManifestSha256: row.transportManifestSha256,
      vendorManifestSha256: row.vendorManifestSha256,
      executableSha256: row.executableSha256,
      frameworkSha256: row.frameworkSha256,
      architectures: ['arm64', 'x86_64'],
      allSliceSignatures: true,
    })),
  }
}

function hostInventoryEvidence(row) {
  return {
    version: row.version,
    entryCount: 1169,
    relativeSymlinkCount: 9,
    signedUnitCount: 10,
    writableCount: 0,
    provenanceCount: 1169,
    transportManifestSha256: row.transportManifestSha256,
    vendorManifestSha256: row.vendorManifestSha256,
    teamIdentifier: 'UBF8T346G9',
    executableSha256: row.executableSha256,
    frameworkSha256: row.frameworkSha256,
    architectures: ['arm64', 'x86_64'],
    allSliceSignatures: true,
  }
}

function embeddedZshProgram(command, label) {
  const prefix = "/bin/zsh -c '"
  const boundary = command.lastIndexOf(`' ${label} `)
  assert.equal(command.startsWith(prefix), true)
  assert.equal(boundary > prefix.length, true)
  return command.slice(prefix.length, boundary).replaceAll(`'\"'\"'`, `'`)
}

function plan(overrides = {}) {
  return {
    repositoryRoot,
    runId: 'issue42-20260723t040300z',
    vmName: 'icon-issue42-edge-transport-sequoia-20260723T040300Z',
    rows: [
      {
        version: '150.0.4078.83',
        sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-150.0.4078.83-macos-universal-846f6322/expanded/MicrosoftEdge-150.0.4078.83.pkg/MicrosoftEdge-150.0.4078.83.pkg/Payload/Microsoft Edge.app',
      },
      {
        version: '149.0.4022.98',
        sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-149.0.4022.98-macos-universal-0165f110/expanded/MicrosoftEdge-149.0.4022.98.pkg/MicrosoftEdge-149.0.4022.98.pkg/Payload/Microsoft Edge.app',
      },
    ],
    ...overrides,
  }
}

function guestBaselineFixture(context, name, options = {}) {
  const root = `/private/tmp/icon-edge-baseline-${name}-${process.pid}`
  const bin = `${root}/bin`
  const users = `${root}/guest-users`
  const adminHome = `${users}/admin`
  const library = `${adminHome}/Library`
  const caches = `${library}/Caches`
  const namespace = `${caches}/com.namooca.icon`
  const stagingBase = `${namespace}/edge-transport`
  const finalBase = `${root}/Applications/com.namooca.icon.edge-transport`
  const runRoot = `${stagingBase}/fixture-run`
  const ownership = `${runRoot}/.icon-edge-owned`
  const final1 = `${finalBase}/Microsoft Edge 150.0.4078.83.app`
  const final2 = `${finalBase}/Microsoft Edge 149.0.4022.98.app`
  context.after(() => rmSync(root, { recursive: true, force: true }))
  rmSync(root, { recursive: true, force: true })
  mkdirSync(bin, { recursive: true })
  const executable = (filename, body) => {
    const target = `${bin}/${filename}`
    writeFileSync(target, `#!/bin/zsh\n${body}\n`, 'utf8')
    chmodSync(target, 0o700)
    return target
  }
  const id = executable('id', options.probeFailure
    ? 'if [[ "$1" = -un ]]; then print -u2 probe-secret; exit 19; fi; print 501'
    : 'if [[ "$1" = -un ]]; then print admin; else print 501; fi')
  const uname = executable('uname', 'print arm64')
  const swVers = executable('sw-vers', 'if [[ "$1" = -productVersion ]]; then print 15.6; else print 24G84; fi')
  const lsregister = executable('lsregister', 'exit 0')
  const failCreate = executable('fail-create', 'print -u2 create-secret; exit 20')
  let program = embeddedZshProgram(buildGuestBaselineCommand(plan(), ownershipToken), 'icon-edge-baseline')
    .replaceAll('/usr/bin/id', id)
    .replaceAll('/usr/bin/uname', uname)
    .replaceAll('/usr/bin/sw_vers', swVers)
    .replaceAll('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', lsregister)
    .replaceAll('/Users/admin/Library/Caches/com.namooca.icon/edge-transport', stagingBase)
    .replaceAll('/Users/admin/Library/Caches/com.namooca.icon', namespace)
    .replaceAll('/Users/admin/Library/Caches', caches)
    .replaceAll('/Users/admin/Library', library)
    .replaceAll('/Users/admin', adminHome)
    .replaceAll('/Users', users)
  if (options.createFailure) {
    program = program.replace(`/bin/mkdir ${users}`, `${failCreate} ${users}`)
  }
  if (options.markerFailure) {
    program = program.replace('> "$ownership"', '> /dev/null/icon-edge-owned')
  }
  return {
    program,
    args: [runRoot, ownership, finalBase, final1, final2, ownershipToken],
  }
}

test('accepts only the exact ordered Edge 150 then 149 transport plan', () => {
  const validated = validateEdgeTartTransportPlan(plan())

  assert.deepEqual(validated.rows.map(({ version }) => version), [
    '150.0.4078.83',
    '149.0.4022.98',
  ])
  assert.deepEqual(validated.rows.map(({ transportManifestSha256, vendorManifestSha256 }) => ({
    transportManifestSha256,
    vendorManifestSha256,
  })), [
    {
      transportManifestSha256: '202b542d869c5e406225e44680ef1b1e6048b7e01c095b7e7bea38aca93df763',
      vendorManifestSha256: 'fbcabc2bf0265dee0e737d80bcc1aedb907fe703b2290eb2bc8fdc228d03b263',
    },
    {
      transportManifestSha256: '187743aaed0b2fa0f62536a56badd2f2558ba41741fae8207de1b50d8a073ce0',
      vendorManifestSha256: '8184af639363f333f6b0d67d999af5334cbff946a3e0e527029c9c6a5dd88338',
    },
  ])
  assert.equal(validated.hostWorkingRoot, '/private/tmp/icon-edge-upload-issue42-20260723t040300z')
  assert.throws(() => validateEdgeTartTransportPlan(plan({ rows: [...plan().rows].reverse() })))
  assert.throws(() => validateEdgeTartTransportPlan(plan({ runId: '../candidate-evidence' })))
  assert.throws(() => validateEdgeTartTransportPlan(plan({ hostWorkingRoot: `${repositoryRoot}/evidence` })))
})

test('accepts only the exact module-derived internal authority plan identity', () => {
  const publicPlan = plan({ runId: 'issue46-plan-boundary' })
  const authorityPlan = validateEdgeTartTransportPlan(publicPlan)

  assert.equal(validateEdgeTartTransportPlan(authorityPlan), authorityPlan)
  assert.deepEqual(Object.keys(authorityPlan), [
    'repositoryRoot',
    'runId',
    'vmName',
    'hostWorkingRoot',
    'rows',
  ])
  assert.deepEqual(Object.keys(authorityPlan.rows[0]), [
    'version',
    'sourceApp',
    'executableSha256',
    'frameworkSha256',
    'transportManifestSha256',
    'vendorManifestSha256',
  ])
  assert.equal(Object.isFrozen(authorityPlan), true)
  assert.equal(Object.isFrozen(authorityPlan.rows), true)
  assert.equal(Object.isFrozen(authorityPlan.rows[0]), true)
  assert.throws(() => validateEdgeTartTransportPlan({ ...authorityPlan }), /hostWorkingRoot/)

  publicPlan.runId = 'caller-mutated'
  publicPlan.rows.reverse()
  assert.equal(authorityPlan.runId, 'issue46-plan-boundary')
  assert.equal(authorityPlan.hostWorkingRoot, '/private/tmp/icon-edge-upload-issue46-plan-boundary')
  assert.deepEqual(authorityPlan.rows.map(({ version }) => version), ['150.0.4078.83', '149.0.4022.98'])
})

test('uses one owned channel for the exact Edge 150 then 149 transaction', async () => {
  const events = []
  const channel = {
    async close() {
      events.push('close-channel')
      return { status: 'passed', failures: [] }
    },
  }
  const result = await runEdgeTartTransport(plan(), {
    prepareHost: async () => events.push('prepare-host'),
    openChannel: async () => {
      events.push('open-channel')
      return channel
    },
    assertInitialGuest: async (_plan, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('initial-guest')
    },
    transportRow: async (row, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push(`transport-${row.version}`)
      return { version: row.version, status: 'passed' }
    },
    cleanupGuest: async (_plan, actualChannel) => {
      assert.equal(actualChannel, channel)
      events.push('cleanup-guest')
      return { status: 'passed' }
    },
    cleanupHost: async () => {
      events.push('cleanup-host')
      return { status: 'passed' }
    },
  })

  assert.deepEqual(events, [
    'prepare-host',
    'open-channel',
    'initial-guest',
    'transport-150.0.4078.83',
    'transport-149.0.4022.98',
    'cleanup-guest',
    'close-channel',
    'cleanup-host',
  ])
  assert.equal(result.status, 'passed')
  assert.deepEqual(result.rows.map(({ version }) => version), ['150.0.4078.83', '149.0.4022.98'])
})

test('keeps payload hidden until every identity and pre-final LaunchServices gate passes', () => {
  const built = buildGuestTransportCommand(plan(), validateEdgeTartTransportPlan(plan()).rows, ownershipToken)

  assert.equal(built.rows[0].hiddenPayload.endsWith('.app'), false)
  assert.equal(built.rows[0].finalApp, '/Users/admin/Applications/com.namooca.icon.edge-transport/Microsoft Edge 150.0.4078.83.app')
  assert.match(built.command, /--no-xattrs --no-mac-metadata/)
  assert.match(built.command, /test "\$entry_count" = 1169/)
  assert.match(built.command, /test "\$symlink_count" = 9/)
  assert.match(built.command, /test -z "\$unexpected_flags"/)
  assert.match(built.command, /test -z "\$unexpected_xattrs"/)
  assert.match(built.command, /verify_codesign --verify --deep --strict --verbose=4/)
  assert.match(built.command, /codesign_output=.*\/usr\/bin\/codesign.*2>&1/)
  assert.match(built.command, /--architecture arm64/)
  assert.match(built.command, /--architecture x86_64/)
  assert.match(built.command, /TeamIdentifier=UBF8T346G9/)
  assert.match(built.command, /pre_final_ls_count/)
  assert.match(built.command, /post_final_pre_registration_ls_count/)
  assert.match(built.command, /\/bin\/mv -n "\$hidden_1" "\$final_1"/)
  assert.match(built.command, /hidden_1_identity.*final_1_identity/)
  assert.match(built.command, /ownership/)
  assert.ok(built.command.indexOf('test "$pre_final_ls_count" = 0') < built.command.indexOf('/bin/mv -n "$hidden_1" "$final_1"'))
  assert.ok(built.command.indexOf("/usr/bin/printf 'final\\t%s\\t%s\\n' \"$final_1\"") < built.command.indexOf('/bin/mv -n "$hidden_1" "$final_1"'))
  assert.ok(built.command.indexOf("/usr/bin/printf 'base\\t%s\\t%s\\n'") < built.command.indexOf('/bin/mv -n "$hidden_final_base" "$final_base"'))
  assert.match(built.command, /verify_payload "\$version_1" "\$final_1"/)
  assert.match(built.command, /verify_payload "\$version_2" "\$final_2"/)
  assert.ok(built.command.indexOf('verify_payload "$version_2" "$final_2"') < built.command.indexOf('/usr/bin/chflags uchg'))
  assert.ok(built.command.indexOf('/bin/mv -n "$hidden_1" "$final_1"') < built.command.indexOf('/usr/bin/chflags uchg'))
  assert.doesNotMatch(built.command, /lsregister -(?:f|u|delete|gc)/)
  assert.doesNotMatch(built.command, /"\$executable"\s+--version|playwright|\/node(?:\s|')/i)
  assert.throws(() => buildGuestTransportCommand(plan(), [
    { ...validateEdgeTartTransportPlan(plan()).rows[0], vendorManifestSha256: 'a'.repeat(64) },
    validateEdgeTartTransportPlan(plan()).rows[1],
  ], ownershipToken))
})

test('fails closed once and preserves primary then channel guest and host cleanup causes', async () => {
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
  const result = await runEdgeTartTransport(plan(), {
    prepareHost: async () => {},
    openChannel: async () => channel,
    assertInitialGuest: async () => {},
    transportRow: async (row) => {
      events.push(`transport-${row.version}`)
      throw Object.assign(new Error('identity mismatch'), { code: 'IDENTITY_MISMATCH' })
    },
    cleanupGuest: async () => {
      events.push('cleanup-guest')
      throw Object.assign(new Error('guest cleanup failed'), { code: 'GUEST_CLEANUP_FAILED' })
    },
    cleanupHost: async () => {
      events.push('cleanup-host')
      throw Object.assign(new Error('host cleanup failed'), { code: 'HOST_CLEANUP_FAILED' })
    },
  })

  assert.deepEqual(events, [
    'transport-150.0.4078.83',
    'cleanup-guest',
    'close-channel',
    'cleanup-host',
  ])
  assert.equal(result.status, 'failed')
  assert.deepEqual(
    serializeCliError(result.failure).errors.map(({ name, message }) => ({ name, message })),
    [
      { name: 'IDENTITY_MISMATCH', message: 'identity mismatch' },
      { name: 'CHANNEL_CLOSE_FAILED', message: 'channel close failed' },
      { name: 'GUEST_CLEANUP_FAILED', message: 'guest cleanup failed' },
      { name: 'HOST_CLEANUP_FAILED', message: 'host cleanup failed' },
    ],
  )
})

test('streams both archives into distinct hidden staging paths without sharing control stdin', () => {
  const metadata = { archiveBytes: 123, archiveSha256: 'c'.repeat(64), archiveMembers: 1169 }
  const first = buildGuestUploadCommand(plan(), plan().rows[0], 0, metadata, ownershipToken)
  const second = buildGuestUploadCommand(plan(), plan().rows[1], 1, metadata, ownershipToken)

  assert.match(first.command, /^\/bin\/zsh -c /)
  assert.match(first.command, /set -o noclobber/)
  assert.match(first.command, /\/bin\/cat > "\$archive\.tmp"/)
  assert.match(first.command, /\/bin\/mv -n "\$archive\.tmp" "\$archive"/)
  assert.match(first.command, /temporary_identity.*archive_identity/)
  assert.match(first.command, /test -d "\$run_root"/)
  assert.doesNotMatch(first.command, /\/bin\/mkdir "\$run_root"/)
  assert.match(second.command, /test -d "\$run_root"/)
  assert.doesNotMatch(second.command, /test ! -e "\$run_root"/)
  assert.doesNotMatch(first.command, /\/bin\/zsh -s|lsregister|\.app/)
  assert.notEqual(first.stagingRoot, second.stagingRoot)
})

test('proves the clean guest oracle and cleans only exact transaction paths', () => {
  const baseline = buildGuestBaselineCommand(plan(), ownershipToken)
  const cleanup = buildGuestCleanupCommand(plan(), ownershipToken)

  assert.match(baseline, /sw_vers -productVersion/)
  assert.match(baseline, /uname -m/)
  assert.match(baseline, /id -u/)
  assert.match(baseline, /lsregister.*-dump/)
  assert.match(baseline, /\[\[ "\$edge_ls_count" = 0 \]\]/)
  assert.match(baseline, /\[\[ ! -e "\$run_root" \]\]/)
  assert.ok(baseline.indexOf('[[ "$edge_ls_count" = 0 ]]') < baseline.indexOf('/bin/mkdir "$run_root"'))
  assert.match(baseline, /set -o noclobber/)
  assert.match(baseline, /ownership/)
  assert.match(cleanup, /test "\$ownership" = "\$run_root\/\.icon-edge-owned"/)
  assert.doesNotMatch(cleanup, /\.icon-edge-transport-ownership/)
  assert.match(cleanup, /chflags -R nouchg "\$final"/)
  assert.match(cleanup, /\/bin\/rm -rf "\$final"/)
  assert.match(cleanup, /for staging in "\$staging_1" "\$staging_2"/)
  assert.match(cleanup, /\/bin\/rm -rf "\$staging"/)
  assert.match(cleanup, /\/bin\/rmdir "\$run_root"/)
  assert.match(cleanup, /current_identity.*expected_identity/)
  assert.match(cleanup, /\/bin\/rmdir "\$final_base"/)
  assert.doesNotMatch(cleanup, /\/bin\/rm -rf "\$(?:run_root|final_base)"|lsregister -(?:f|u|delete|gc)|--version/)
})

test('assigns every guest baseline prerequisite one exact allowlisted checkpoint', () => {
  const baseline = buildGuestBaselineCommand(plan(), ownershipToken)
  const declared = [...baseline.matchAll(/baseline_fail "([a-z0-9-]+)"/g)].map((match) => match[1])

  assert.deepEqual(declared, guestBaselineCheckpoints.map(([checkpoint]) => checkpoint))
  assert.equal(new Set(declared).size, declared.length)
  assert.equal((baseline.match(/icon-edge-baseline/g) ?? []).length, 1)
  assert.doesNotMatch(baseline, /credential|environment|process table|\/bin\/zsh -s/)
})

test('keeps probe create and marker diagnostics out of actual generated checkpoint results', (context) => {
  const scenarios = [
    ['probe', { probeFailure: true }, 'admin-user'],
    ['create', { createFailure: true }, 'users-create'],
    ['marker', { markerFailure: true }, 'ownership-marker-create'],
  ]
  for (const [name, options, checkpoint] of scenarios) {
    const fixture = guestBaselineFixture(context, name, options)
    const result = spawnSync('/bin/zsh', ['-c', fixture.program, 'baseline-fixture', ...fixture.args], {
      encoding: 'utf8',
      timeout: 10_000,
    })
    assert.equal(result.error, undefined)
    assert.equal(result.status, 86)
    assert.equal(result.signal, null)
    assert.equal(result.stdout, `{"schemaVersion":1,"checkpoint":"${checkpoint}"}\n`)
    assert.equal(result.stderr, '')
    assert.throws(
      () => classifyGuestBaselineResult({
        status: 'failed',
        exitCode: result.status,
        signal: result.signal,
        stdout: result.stdout,
        stderr: result.stderr,
        error: { code: 'REMOTE_EXIT', message: 'Remote command exited with 86.' },
      }),
      { name: guestBaselineCheckpoints.find(([candidate]) => candidate === checkpoint)[1] },
    )
  }
})

test('maps every exact guest baseline checkpoint to one stable bounded SSH phase error', () => {
  for (const [checkpoint, code] of guestBaselineCheckpoints) {
    const line = `{"schemaVersion":1,"checkpoint":"${checkpoint}"}\n`
    assert.throws(
      () => classifyGuestBaselineResult({
        status: 'failed',
        exitCode: 86,
        signal: null,
        stdout: line,
        stderr: '',
        error: { code: 'REMOTE_EXIT', message: 'Remote command exited with 86.' },
      }),
      (error) => {
        const serialized = serializeCliError(error)
        assert.equal(serialized.name, code)
        assert.equal(serialized.cause.sshPhase.id, 'guest-baseline')
        assert.deepEqual(serialized.cause.sshPhase.result, {
          status: 'failed',
          exitCode: 86,
          signal: null,
          stdout: '',
          stderr: '',
          error: { code, message: 'Guest baseline prerequisite failed.' },
        })
        assert.equal(JSON.stringify(serialized).includes(checkpoint), false)
        return true
      },
    )
  }
})

test('keeps the generated successful guest baseline line byte-compatible and rejects contradictory success', (context) => {
  const fixture = guestBaselineFixture(context, 'success')
  const generated = spawnSync('/bin/zsh', ['-c', fixture.program, 'baseline-fixture', ...fixture.args], {
    encoding: 'utf8',
    timeout: 10_000,
  })
  assert.equal(generated.error, undefined)
  assert.equal(generated.status, 0)
  assert.equal(generated.signal, null)
  assert.equal(generated.stdout, guestBaselineSuccess)
  assert.equal(generated.stderr, '')
  assert.deepEqual(classifyGuestBaselineResult({
    status: 'passed',
    exitCode: generated.status,
    signal: generated.signal,
    stdout: generated.stdout,
    stderr: generated.stderr,
  }), {
    user: 'admin',
    uid: 501,
    architecture: 'arm64',
    macos: '15.6',
    build: '24G84',
    edgeLaunchServices: 0,
  })

  for (const contradictory of [
    { status: 'failed', exitCode: 1, signal: null, stdout: guestBaselineSuccess, stderr: '' },
    { status: 'passed', exitCode: 0, signal: null, stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n', stderr: '' },
  ]) {
    assert.throws(() => classifyGuestBaselineResult(contradictory), { name: 'GUEST_BASELINE_OUTPUT_INVALID' })
  }
})

test('rejects unknown duplicate reordered malformed oversized and warning-mixed baseline output without reflection', () => {
  const invalidResults = [
    { stdout: '{"schemaVersion":1,"checkpoint":"unknown-secret"}\n' },
    { stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n{"schemaVersion":1,"checkpoint":"admin-user"}\n' },
    { stdout: '{"checkpoint":"admin-user","schemaVersion":1}\n' },
    { stdout: '{"schemaVersion":1,"checkpoint":"admin-user"' },
    { stdout: `{"schemaVersion":1,"checkpoint":"${'x'.repeat(5_000)}"}\n` },
    { stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n', stderr: 'guest-warning-secret\n' },
    { stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n', signal: 'SIGTERM' },
    { stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n', exitCode: 87 },
    {
      stdout: '{"schemaVersion":1,"checkpoint":"admin-user"}\n',
      error: { code: 'SSH_AUTH_FAILED', message: 'credential-secret' },
    },
  ]

  for (const override of invalidResults) {
    assert.throws(
      () => classifyGuestBaselineResult({
        status: 'failed', exitCode: 86, signal: null, stdout: '', stderr: '', ...override,
      }),
      (error) => {
        const serialized = JSON.stringify(serializeCliError(error))
        assert.equal(error.name, 'GUEST_BASELINE_OUTPUT_INVALID')
        assert.doesNotMatch(serialized, /unknown-secret|guest-warning-secret|credential-secret|xxxxx/)
        assert.equal(serializeCliError(error).cause.sshPhase.result.status, 'failed')
        assert.equal(serializeCliError(error).cause.sshPhase.result.stdout, '')
        assert.equal(serializeCliError(error).cause.sshPhase.result.stderr, '')
        assert.deepEqual(serializeCliError(error).cause.sshPhase.result.error, {
          code: 'GUEST_BASELINE_OUTPUT_INVALID',
          message: 'Guest baseline result violated the closed checkpoint protocol.',
        })
        return true
      },
    )
  }
})

test('executes guest cleanup to preserve a nonce collision and remove one write-ahead partial final', (context) => {
  const fixtureRoot = `/private/tmp/icon-edge-cleanup-fixture-${process.pid}`
  const stagingBase = `${fixtureRoot}/staging`
  const finalBase = `${fixtureRoot}/final`
  const runRoot = `${stagingBase}/run`
  const ownership = `${runRoot}/.icon-edge-owned`
  const staging1 = `${runRoot}/edge-150.0.4078.83`
  const staging2 = `${runRoot}/edge-149.0.4022.98`
  const final1 = `${finalBase}/Microsoft Edge 150.0.4078.83.app`
  const final2 = `${finalBase}/Microsoft Edge 149.0.4022.98.app`
  context.after(() => rmSync(fixtureRoot, { recursive: true, force: true }))
  rmSync(fixtureRoot, { recursive: true, force: true })
  const authorityProgram = embeddedZshProgram(
    buildGuestCleanupCommand(plan(), ownershipToken),
    'icon-edge-cleanup',
  )
  const program = authorityProgram
    .replaceAll('/Users/admin/Library/Caches/com.namooca.icon/edge-transport', stagingBase)
    .replaceAll('/Users/admin/Applications/com.namooca.icon.edge-transport', finalBase)
  const args = [runRoot, finalBase, ownership, staging1, staging2, final1, final2, ownershipToken]

  mkdirSync(runRoot, { recursive: true })
  writeFileSync(ownership, 'different-nonce\n', 'utf8')
  writeFileSync(`${runRoot}/pre-existing`, 'keep\n', 'utf8')
  const collision = spawnSync('/bin/zsh', ['-c', program, 'cleanup-fixture', ...args], { encoding: 'utf8' })
  assert.notEqual(collision.status, 0)
  assert.equal(existsSync(`${runRoot}/pre-existing`), true)

  rmSync(fixtureRoot, { recursive: true, force: true })
  mkdirSync(`${runRoot}/.final-base`, { recursive: true })
  writeFileSync(ownership, `${ownershipToken}\n`, 'utf8')
  const preLedger = spawnSync('/bin/zsh', ['-c', program, 'cleanup-fixture', ...args], { encoding: 'utf8' })
  assert.equal(preLedger.status, 0, preLedger.stderr)
  assert.equal(existsSync(runRoot), false)

  mkdirSync(staging1, { recursive: true })
  mkdirSync(staging2, { recursive: true })
  mkdirSync(final1, { recursive: true })
  writeFileSync(`${staging1}/archive.tmp`, 'partial\n', 'utf8')
  writeFileSync(`${final1}/owned`, 'partial-final\n', 'utf8')
  const baseMetadata = statSync(finalBase)
  const finalMetadata = statSync(final1)
  writeFileSync(ownership, [
    ownershipToken,
    `base\t${finalBase}\t${baseMetadata.dev}:${baseMetadata.ino}`,
    `final\t${final1}\t${finalMetadata.dev}:${finalMetadata.ino}`,
    '',
  ].join('\n'), 'utf8')
  const owned = spawnSync('/bin/zsh', ['-c', program, 'cleanup-fixture', ...args], { encoding: 'utf8' })
  assert.equal(owned.status, 0, owned.stderr)
  assert.equal(owned.stdout, '')
  assert.equal(owned.stderr, '')
  assert.equal(existsSync(runRoot), false)
  assert.equal(existsSync(finalBase), false)
})

test('preserves an initial guest collision because cleanup has no ownership', async () => {
  const commands = []
  const channel = {
    async run(command) {
      commands.push(command)
      return {
        status: 'failed', exitCode: 1, signal: null, stdout: '', stderr: 'collision\n',
        error: { code: 'SSH_EXIT', message: 'Initial guest collision.' },
      }
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => {},
  })

  const result = await runEdgeTartTransport(plan(), operations)

  assert.equal(result.status, 'failed')
  assert.equal(commands.length, 2)
  assert.match(commands[0], /icon-edge-baseline/)
  assert.match(commands[1], /icon-edge-cleanup/)
})

test('uses the same run-bound guest nonce to clean a lost baseline response', async () => {
  const commands = []
  const channel = {
    async run(command) {
      commands.push(command)
      if (command.includes('icon-edge-cleanup')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      return {
        status: 'failed', exitCode: 1, signal: null, stdout: '', stderr: 'response lost\n',
        error: { code: 'SSH_EXIT', message: 'Baseline response was lost after remote mutation.' },
      }
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => {},
  })

  const result = await runEdgeTartTransport(plan(), operations)

  assert.equal(result.status, 'failed')
  assert.equal(commands.length, 2)
  const noncePattern = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g
  assert.deepEqual(commands.map((command) => command.match(noncePattern)), [
    [commands[0].match(noncePattern)[0]],
    [commands[0].match(noncePattern)[0]],
  ])
})

test('connects real-operation boundaries to one channel and requires zero-stderr results', async () => {
  const events = []
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const channel = {
    async run(command, options = {}) {
      if (options.input) {
        events.push(`upload-${command.includes('150.0.4078.83') ? '150' : '149'}-${options.input}`)
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      if (command.includes('icon-edge-baseline')) {
        events.push('baseline')
        return { status: 'passed', exitCode: 0, signal: null, stdout: guestBaselineSuccess, stderr: '' }
      }
      if (command.includes('icon-edge-cleanup')) {
        events.push('cleanup-guest')
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      if (command.includes('icon-edge-transport')) {
        events.push('identity-finalize')
        return {
          status: 'passed', exitCode: 0, signal: null, stderr: '',
          stdout: `${JSON.stringify(finalEvidence())}\n`,
        }
      }
      assert.fail(`unexpected command: ${command}`)
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: (archivePath) => `stream:${archivePath}`,
    cleanupAuthorityHost: async () => events.push('cleanup-host'),
  })
  const validated = validateEdgeTartTransportPlan(plan())
  await operations.prepareHost(validated)
  assert.equal(await operations.openChannel(validated), channel)
  await operations.assertInitialGuest(validated, channel)
  await operations.transportRow(validated.rows[0], channel)
  const final = await operations.transportRow(validated.rows[1], channel)
  await operations.cleanupGuest(validated, channel)
  await operations.cleanupHost(validated)

  assert.equal(final.version, '149.0.4022.98')
  assert.equal(final.preFinalLaunchServices, 0)
  assert.deepEqual(events, [
    'baseline',
    `upload-150-stream:${preparedRows[0].archivePath}`,
    `upload-149-stream:${preparedRows[1].archivePath}`,
    'identity-finalize',
    'cleanup-guest',
    'cleanup-host',
  ])
})

test('forwards production-adapter host postflight evidence into the transaction result', async () => {
  const authorityRows = validateEdgeTartTransportPlan(plan()).rows
  const preparedRows = authorityRows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
  }))
  const postflight = authorityRows.map(hostInventoryEvidence)
  const channel = {
    async run(command, options = {}) {
      if (options.input) return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      if (command.includes('icon-edge-baseline')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: guestBaselineSuccess, stderr: '' }
      }
      if (command.includes('icon-edge-transport')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: `${JSON.stringify(finalEvidence())}\n`, stderr: '' }
      }
      if (command.includes('icon-edge-cleanup')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      assert.fail(`unexpected command: ${command}`)
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => postflight,
  })

  const result = await runEdgeTartTransport(plan(), operations)

  assert.equal(result.status, 'passed')
  assert.deepEqual(result.hostPostflight, postflight)
})

test('rejects incomplete final-path closure evidence and still runs exact-nonce cleanup', async () => {
  const events = []
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const incomplete = finalEvidence()
  incomplete.rows[1].signedUnitCount = 9
  const channel = {
    async run(command, options = {}) {
      if (options.input) return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      if (command.includes('icon-edge-baseline')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: guestBaselineSuccess, stderr: '' }
      }
      if (command.includes('icon-edge-transport')) {
        events.push('final-response')
        return { status: 'passed', exitCode: 0, signal: null, stdout: `${JSON.stringify(incomplete)}\n`, stderr: '' }
      }
      if (command.includes('icon-edge-cleanup')) {
        events.push('cleanup')
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      assert.fail(`unexpected command: ${command}`)
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => {},
  })

  const result = await runEdgeTartTransport(plan(), operations)

  assert.equal(result.status, 'failed')
  assert.equal(result.failure.errors[0].name, 'REMOTE_OUTPUT_INVALID')
  assert.deepEqual(events, ['final-response', 'cleanup'])
})

test('propagates a remote warning and nonzero exit without starting the second row', async () => {
  const events = []
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const channel = {
    async run(command) {
      if (command.includes('icon-edge-baseline')) {
        events.push('baseline')
        return { status: 'passed', exitCode: 0, signal: null, stdout: guestBaselineSuccess, stderr: '' }
      }
      if (command.includes('icon-edge-upload')) {
        events.push('upload-150')
        return {
          status: 'failed', exitCode: 97, signal: null, stdout: '', stderr: 'metadata warning\n',
          error: { code: 'SSH_EXIT', message: 'Remote command exited with status 97.' },
        }
      }
      if (command.includes('icon-edge-cleanup')) {
        events.push('cleanup-guest')
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      assert.fail(`unexpected command: ${command}`)
    },
    async close() { events.push('close-channel'); return { status: 'passed', failures: [] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => events.push('cleanup-host'),
  })

  const result = await runEdgeTartTransport(plan(), operations)

  assert.equal(result.status, 'failed')
  assert.equal(serializeCliError(result.failure).errors[0].name, 'SSH_EXIT')
  assert.deepEqual(events, ['baseline', 'upload-150', 'cleanup-guest', 'close-channel', 'cleanup-host'])
})

test('preserves the complete nested control-channel result in the CLI error graph', async () => {
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const channel = {
    async run(command) {
      if (command.includes('icon-edge-baseline')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: guestBaselineSuccess, stderr: '' }
      }
      if (command.includes('icon-edge-cleanup')) {
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      return {
        status: 'failed', exitCode: 143, signal: 'SIGTERM', stdout: 'partial', stderr: 'remote stderr\n',
        error: { code: 'SSH_COMMAND_TIMEOUT', message: 'deadline exceeded' },
        termination: {
          status: 'failed', termSent: true, killSent: true, groupGone: true,
          failures: [{ code: 'SSH_PROCESS_SIGNAL_FAILED', message: 'TERM failed', systemCode: 'EPERM' }],
        },
        lifecycleCleanup: {
          status: 'failed',
          error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'descendant survived' },
          failures: [{ code: 'SSH_PIPE_ABORT_REAP_TIMEOUT', message: 'pipe survived' }],
        },
      }
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => {},
  })

  const result = await runEdgeTartTransport(plan(), operations)
  const serialized = serializeCliError(result.failure)
  const sshPhase = serialized.errors[0].cause.sshPhase

  assert.equal(sshPhase.id, 'guest-upload')
  assert.deepEqual(sshPhase.result, {
    status: 'failed',
    exitCode: 143,
    signal: 'SIGTERM',
    stdout: 'partial',
    stderr: 'remote stderr\n',
    error: { code: 'SSH_COMMAND_TIMEOUT', message: 'deadline exceeded' },
    termination: {
      status: 'failed', termSent: true, killSent: true, groupGone: true,
      failures: [{ code: 'SSH_PROCESS_SIGNAL_FAILED', message: 'TERM failed', systemCode: 'EPERM' }],
    },
    lifecycleCleanup: {
      status: 'failed',
      error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'descendant survived' },
      failures: [{ code: 'SSH_PIPE_ABORT_REAP_TIMEOUT', message: 'pipe survived' }],
    },
  })
})

test('preserves stable guest phases, bounded command results, lifecycle cleanup, and outer cleanup order', async () => {
  const preparedRows = plan().rows.map((row, index) => ({
    ...row,
    archivePath: `/private/tmp/icon-edge-upload-issue42-20260723t040300z/edge-${row.version}.tar.gz`,
    archiveBytes: 100 + index,
    archiveSha256: String(index + 1).repeat(64),
    archiveMembers: 1169,
    transportManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].transportManifestSha256,
    vendorManifestSha256: validateEdgeTartTransportPlan(plan()).rows[index].vendorManifestSha256,
  }))
  const baselineResult = {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout: 'partial baseline',
    stderr: 'guest baseline warning\n',
    error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
    lifecycleCleanup: {
      status: 'failed',
      error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'baseline descendant survived' },
      termination: {
        status: 'failed', termSent: true, killSent: true, graceMs: 5, reapMs: 5,
        failures: [{ code: 'SSH_PROCESS_SIGNAL_FAILED', message: 'baseline TERM failed', systemCode: 'EPERM' }],
      },
      failures: [{ code: 'SSH_PIPE_ABORT_REAP_TIMEOUT', message: 'baseline pipe survived' }],
    },
  }
  const cleanupResult = {
    status: 'failed',
    exitCode: 23,
    signal: null,
    stdout: '',
    stderr: 'guest cleanup failed\n',
    error: { code: 'REMOTE_EXIT', message: 'Remote command exited with 23.' },
  }
  const channelCloseFailure = Object.assign(new Error('control exit failed'), { code: 'SSH_CONTROL_EXIT_FAILED' })
  const channel = {
    async run(command) {
      if (command.includes('icon-edge-baseline')) return baselineResult
      if (command.includes('icon-edge-cleanup')) return cleanupResult
      assert.fail(`unexpected command: ${command}`)
    },
    async close() { return { status: 'failed', failures: [channelCloseFailure] } },
  }
  const operations = createEdgeTartTransportOperations(plan(), {
    prepareAuthorityHost: async () => ({ guest: { guestIp: '192.168.64.8' }, rows: preparedRows }),
    createControlChannel: async () => channel,
    openArchiveStream: () => 'archive-stream',
    cleanupAuthorityHost: async () => {
      throw Object.assign(new Error('host cleanup failed'), { code: 'HOST_CLEANUP_FAILED' })
    },
  })

  const result = await runEdgeTartTransport(plan(), operations)
  const serialized = serializeCliError(result.failure)

  assert.deepEqual(serialized.errors.map(({ name }) => name), [
    'GUEST_BASELINE_OUTPUT_INVALID',
    'SSH_CONTROL_EXIT_FAILED',
    'REMOTE_EXIT',
    'HOST_CLEANUP_FAILED',
  ])
  assert.deepEqual(serialized.errors[0].cause.sshPhase, {
    id: 'guest-baseline',
    result: {
      ...baselineResult,
      stdout: '',
      stderr: '',
      error: {
        code: 'GUEST_BASELINE_OUTPUT_INVALID',
        message: 'Guest baseline result violated the closed checkpoint protocol.',
      },
    },
  })
  assert.deepEqual(serialized.errors[2].cause.sshPhase, {
    id: 'guest-cleanup',
    result: cleanupResult,
  })
})

test('emits one real CLI JSON result with strict stdout stderr separation', () => {
  const failed = spawnSync(process.execPath, [cliHarness, 'failed'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(failed.error, undefined)
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.equal(failed.stderr.endsWith('\n'), true)
  assert.equal(failed.stderr.slice(0, -1).includes('\n'), false)
  const failure = JSON.parse(failed.stderr)
  assert.equal(failure.schemaVersion, 1)
  assert.equal(failure.status, 'failed')
  assert.equal(failure.error.errors[0].name, 'AUTHORITY_FAILED')

  const passed = spawnSync(process.execPath, [cliHarness, 'passed'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(passed.error, undefined)
  assert.equal(passed.status, 0)
  assert.equal(passed.stderr, '')
  assert.deepEqual(JSON.parse(passed.stdout), {
    status: 'passed',
    rows: ['150.0.4078.83', '149.0.4022.98'],
    launchServices: {
      preFinal: 0,
      postFinalPreRegistration: [
        { version: '150.0.4078.83', count: 1 },
        { version: '149.0.4022.98', count: 2 },
      ],
    },
    finalClosures: finalEvidence().rows.map((row) => ({
      version: row.version,
      entryCount: row.entryCount,
      relativeSymlinkCount: row.relativeSymlinkCount,
      signedUnitCount: row.signedUnitCount,
      writableCount: row.writableCount,
      teamIdentifier: row.teamIdentifier,
      transportManifestSha256: row.transportManifestSha256,
      vendorManifestSha256: row.vendorManifestSha256,
      executableSha256: row.executableSha256,
      frameworkSha256: row.frameworkSha256,
      architectures: row.architectures,
      allSliceSignatures: true,
      validated: true,
    })),
    hostPostflight: validateEdgeTartTransportPlan(plan()).rows.map(hostInventoryEvidence),
  })

  const lossy = spawnSync(process.execPath, [cliHarness, 'lossy-success'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(lossy.error, undefined)
  assert.equal(lossy.status, 1)
  assert.equal(lossy.stdout, '')
  assert.equal(JSON.parse(lossy.stderr).error.name, 'TRANSPORT_EVIDENCE_MISSING')

  const missingHostPostflight = spawnSync(process.execPath, [cliHarness, 'missing-host-postflight'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(missingHostPostflight.error, undefined)
  assert.equal(missingHostPostflight.status, 1)
  assert.equal(missingHostPostflight.stdout, '')
  assert.equal(JSON.parse(missingHostPostflight.stderr).error.name, 'HOST_POSTFLIGHT_EVIDENCE_MISSING')
})

test('runs the actual default production assembly through a real Node child at the external-effects seam', () => {
  const result = spawnSync(process.execPath, [cliHarness, 'default-production-assembly'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })

  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr.endsWith('\n'), true)
  assert.equal(result.stderr.slice(0, -1).includes('\n'), false)
  const failure = JSON.parse(result.stderr)
  assert.equal(failure.schemaVersion, 1)
  assert.equal(failure.status, 'failed')
  assert.equal(failure.error.errors[0].name, 'DEFAULT_PREPARE_HOST_ENTERED')
  assert.equal(result.stderr.includes('Unexpected Edge transport plan option: hostWorkingRoot'), false)
})

test('preserves one distinct baseline checkpoint through the actual default production CLI graph', () => {
  const result = spawnSync(process.execPath, [cliHarness, 'default-production-baseline-checkpoint'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })

  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr.endsWith('\n'), true)
  assert.equal(result.stderr.slice(0, -1).includes('\n'), false)
  const failure = JSON.parse(result.stderr)
  assert.equal(failure.schemaVersion, 1)
  assert.equal(failure.status, 'failed')
  assert.equal(failure.error.errors[0].name, 'GUEST_BASELINE_MACOS_BUILD')
  assert.deepEqual(failure.error.errors[0].cause.sshPhase, {
    id: 'guest-baseline',
    result: {
      status: 'failed',
      exitCode: 86,
      signal: null,
      stdout: '',
      stderr: '',
      error: {
        code: 'GUEST_BASELINE_MACOS_BUILD',
        message: 'Guest baseline prerequisite failed.',
      },
    },
  })
  assert.doesNotMatch(result.stderr, /macos-build|archive|Microsoft Edge|LaunchServices|credential/)
})

test('advances canonical control readiness inside the actual default Edge assembly using only the existing seam', () => {
  const result = spawnSync(process.execPath, [cliHarness, 'default-production-readiness'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 7_000,
  })

  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 0)
  assert.equal(result.signal, null)
  assert.equal(result.stderr, '')
  const readiness = JSON.parse(result.stdout)
  assert.equal(readiness.status, 'passed')
  assert.equal(readiness.classification, 'control-master-ready')
  assert.notEqual(readiness.masterPid, readiness.launcherPid)
  assert.equal(readiness.masterProcessGroupId, readiness.masterPid)
  assert.equal(readiness.masterPid, readiness.masterPidBefore)
  assert.equal(readiness.masterPid, readiness.masterPidAfter)
  assert.equal(readiness.launcherIdentityBefore.pid, readiness.launcherPid)
  assert.deepEqual(readiness.launcherIdentityAfter, readiness.launcherIdentityBefore)
  assert.equal(readiness.masterIdentityBefore.pid, readiness.masterPid)
  assert.equal(readiness.masterIdentityBefore.parentPid, readiness.launcherPid)
  assert.equal(readiness.masterIdentityBefore.processGroupId, readiness.masterPid)
  assert.deepEqual(readiness.masterIdentityAfter, readiness.masterIdentityBefore)
  assert.deepEqual(readiness.ancestryBefore.map(({ pid }) => pid), [
    readiness.masterPid,
    readiness.launcherPid,
  ])
  assert.deepEqual(readiness.ancestryAfter, readiness.ancestryBefore)
  assert.equal(readiness.result.classification, 'control-check-readiness')
  assert.equal(readiness.result.exitCode, 0)
  assert.equal(readiness.result.signal, null)
  assert.equal(readiness.result.stdout, '')
  assert.equal(readiness.result.stderr, `Master running (pid=${readiness.masterPid})\r\n`)
  assert.equal(readiness.result.error, null)
  assert.equal(readiness.result.termination, null)
  assert.deepEqual(readiness.socketIdentityAfter, readiness.socketIdentityBefore)
})

test('emits byte-identical bounded SSH phase evidence through the actual default production assembly', () => {
  const run = () => spawnSync(process.execPath, [cliHarness, 'default-production-observability'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  const first = run()
  const second = run()

  for (const result of [first, second]) {
    assert.equal(result.error, undefined)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr.endsWith('\n'), true)
    assert.equal(result.stderr.slice(0, -1).includes('\n'), false)
  }
  assert.equal(second.stderr, first.stderr)
  const failure = JSON.parse(first.stderr)
  assert.equal(failure.schemaVersion, 1)
  assert.equal(failure.status, 'failed')
  assert.equal(failure.error.errors[0].name, 'REMOTE_STDERR')
  assert.deepEqual(failure.error.errors[0].cause.sshPhase, {
    id: 'guest-baseline',
    result: {
      status: 'failed',
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: 'remote verifier rejected archive\n',
      error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
    },
  })
  assert.doesNotMatch(first.stderr, /raw-command-must-not-appear|raw-credential-must-not-appear/)
})

test('normalizes a missing host executable once without a delayed unhandled child error', () => {
  const result = spawnSync(process.execPath, [cliHarness, 'missing-host-command'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(result.error, undefined)
  assert.equal(result.status, 0)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout), {
    status: 'failed',
    code: 'HOST_COMMAND_SPAWN_FAILED',
    message: 'spawn /private/tmp/icon-definitely-missing-host-command ENOENT',
  })
})

test('builds atomic metadata-free host archives from the exact immutable sources', () => {
  const hostOwnership = {
    rootIdentity: '1:2',
    markerIdentity: '1:3',
    markerPath: '/private/tmp/icon-edge-upload-issue42-20260723t040300z/.icon-edge-owned',
    token: ownershipToken,
  }
  const first = buildHostArchiveCommand(plan(), plan().rows[0], 0, hostOwnership)
  const second = buildHostArchiveCommand(plan(), plan().rows[1], 1, hostOwnership)

  assert.doesNotMatch(first.command, /\/bin\/mkdir -m 700 "\$host_root"/)
  assert.match(first.command, /test "\$ownership" = "\$host_root\/\.icon-edge-owned"/)
  assert.match(first.command, /expected_root_identity/)
  assert.match(first.command, /expected_ownership_identity/)
  assert.match(first.command, /ownership_token/)
  assert.match(second.command, /test -d "\$host_root"/)
  assert.match(first.command, /vendor_manifest "\$source"/)
  assert.ok(first.command.indexOf('set -o noclobber') < first.command.indexOf('test ! -e "$archive.tmp"'))
  assert.match(first.command, /set -o noclobber/)
  assert.match(first.command, /tar --no-xattrs --no-mac-metadata -czf - -C "\$source" \.\/ > "\$archive\.tmp"/)
  assert.match(first.command, /pre_source_record/)
  assert.match(first.command, /post_source_record/)
  assert.match(first.command, /expected_transport_manifest/)
  assert.match(first.command, /expected_vendor_manifest/)
  assert.match(first.command, /test "\$archive_members" = 1169/)
  assert.match(first.command, /\/bin\/mv -n "\$archive\.tmp" "\$archive"/)
  assert.equal(first.archivePath.endsWith('edge-150.0.4078.83.tar.gz'), true)
  assert.equal(second.archivePath.endsWith('edge-149.0.4022.98.tar.gz'), true)
  assert.match(buildHostManifestCommand(plan(), plan().rows[0], 0, 'transport'), /transport_manifest "\$1"/)
  assert.match(buildHostManifestCommand(plan(), plan().rows[1], 1, 'vendor'), /vendor_manifest "\$1"/)
  assert.match(buildHostInventoryCommand(plan(), plan().rows[0], 0), /icon-edge-host-inventory/)
  assert.throws(() => buildHostManifestCommand(plan(), plan().rows[0], 0, 'runtime'))
})

test('fails host postflight behavior on late full-inventory drift', async () => {
  const validated = validateEdgeTartTransportPlan(plan())
  const prepared = {
    hostOwnership: { token: 'test-owned' },
    rows: validated.rows.map((row) => ({ ...row, sourceAncestors: ['stable-source'] })),
  }
  let commandIndex = 0

  await assert.rejects(
    verifyEdgeTartAuthorityHostPostflight(plan(), prepared, {
      verifyOwnership: () => {},
      snapshotSource: () => ['stable-source'],
      runHostCommand: async () => {
        const row = validated.rows[commandIndex]
        const record = hostInventoryEvidence(row)
        commandIndex += 1
        if (commandIndex === 2) record.transportManifestSha256 = '0'.repeat(64)
        return {
          status: 0,
          signal: null,
          stderr: '',
          stdout: `${JSON.stringify(record)}\n`,
        }
      },
    }),
    { code: 'HOST_POSTFLIGHT_DRIFT' },
  )
  assert.equal(commandIndex, 2)
})

test('preserves a colliding host root when no transaction ownership was established', async (context) => {
  const collisionPlan = plan({ runId: `test-host-collision-${process.pid}` })
  const hostRoot = validateEdgeTartTransportPlan(collisionPlan).hostWorkingRoot
  mkdirSync(hostRoot, { mode: 0o700 })
  writeFileSync(path.join(hostRoot, 'known_hosts'), 'pre-existing\n', 'utf8')
  context.after(() => rmSync(hostRoot, { recursive: true, force: true }))

  await cleanupEdgeTartAuthorityHost(collisionPlan)

  assert.equal(
    spawnSync('/usr/bin/stat', ['-f', '%N', path.join(hostRoot, 'known_hosts')], { encoding: 'utf8' }).status,
    0,
  )
})

test('rolls back only the held host marker identity after post-open write or validation failure', () => {
  for (const phase of ['write', 'validation']) {
    const failurePlan = plan({ runId: `test-host-ownership-${phase}-${process.pid}` })
    const hostRoot = validateEdgeTartTransportPlan(failurePlan).hostWorkingRoot
    rmSync(hostRoot, { recursive: true, force: true })
    const dependencies = phase === 'write'
      ? {
          writeOwnership(descriptor, value, encoding) {
            writeFileSync(descriptor, value, encoding)
            throw Object.assign(new Error('injected post-open write failure'), { code: 'INJECTED_WRITE' })
          },
        }
      : {
          afterOwnershipValidation() {
            throw Object.assign(new Error('injected post-validation failure'), { code: 'INJECTED_VALIDATION' })
          },
        }

    assert.throws(
      () => establishEdgeTartHostOwnership(failurePlan, dependencies),
      { code: phase === 'write' ? 'INJECTED_WRITE' : 'INJECTED_VALIDATION' },
    )
    assert.equal(existsSync(hostRoot), false)
  }
})


test('bounds the complete host command process group and reaps TERM-ignoring descendants', async () => {
  const childScript = [
    "const { spawn } = require('node:child_process')",
    "const descendant = spawn(process.execPath, ['-e', 'process.on(\\\"SIGTERM\\\",()=>{});setInterval(()=>{},1000)'], { stdio: 'ignore' })",
    "process.stdout.write(String(descendant.pid) + '\\n')",
    "process.on('SIGTERM', () => {})",
    "setInterval(() => {}, 1000)",
  ].join(';')
  let failure
  try {
    await runOwnedHostCommand(process.execPath, ['-e', childScript], {
      timeoutMs: 100,
      terminationGraceMs: 50,
      killReapTimeoutMs: 1_000,
    })
  } catch (error) {
    failure = error
  }
  assert.equal(failure?.code, 'HOST_COMMAND_TIMEOUT')
  const descendantPid = Number(failure.stdout.trim())
  assert.equal(Number.isSafeInteger(descendantPid), true)
  assert.throws(() => process.kill(descendantPid, 0), { code: 'ESRCH' })
})

test('keeps timeout primary and records an EPERM process-group probe as lifecycle evidence', async () => {
  const childScript = [
    "const { spawn } = require('node:child_process')",
    "const descendant = spawn(process.execPath, ['-e', 'process.on(\\\"SIGTERM\\\",()=>{});setInterval(()=>{},1000)'], { stdio: 'ignore' })",
    "process.stdout.write(String(descendant.pid) + '\\n')",
    "process.on('SIGTERM', () => {})",
    "setInterval(() => {}, 1000)",
  ].join(';')
  let probeCount = 0
  const probeProcessGroup = (pid) => {
    probeCount += 1
    if (probeCount === 1) {
      throw Object.assign(new Error('process-group visibility denied'), { code: 'EPERM' })
    }
    try {
      process.kill(-pid, 0)
      return true
    } catch (error) {
      if (error?.code === 'ESRCH') return false
      throw error
    }
  }
  let failure
  try {
    await runOwnedHostCommand(process.execPath, ['-e', childScript], {
      timeoutMs: 100,
      terminationGraceMs: 50,
      killReapTimeoutMs: 1_000,
    }, { probeProcessGroup })
  } catch (error) {
    failure = error
  }

  assert.equal(failure?.code, 'HOST_COMMAND_TIMEOUT')
  assert.equal(failure?.termination?.status, 'failed')
  assert.equal(failure?.termination?.failures?.[0]?.code, 'EPERM')
  assert.equal(failure?.cause?.errors?.[0]?.code, 'EPERM')
  const descendantPid = Number(failure.stdout.trim())
  assert.equal(Number.isSafeInteger(descendantPid), true)
  assert.throws(() => process.kill(descendantPid, 0), { code: 'ESRCH' })
})

test('rejects a zero-exit host wrapper that leaves a descendant', async () => {
  const childScript = [
    "const { spawn } = require('node:child_process')",
    "const descendant = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' })",
    "process.stdout.write(String(descendant.pid) + '\\n')",
    "process.exit(0)",
  ].join(';')
  await assert.rejects(
    runOwnedHostCommand(process.execPath, ['-e', childScript], {
      timeoutMs: 2_000,
      terminationGraceMs: 500,
      killReapTimeoutMs: 1_000,
    }),
    { code: 'HOST_PROCESS_GROUP_RESIDUAL' },
  )
})
