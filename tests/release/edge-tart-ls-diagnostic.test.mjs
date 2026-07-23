import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createSshPhaseError } from '../../scripts/cli-error.mjs'
import { createOpenSshControlMilestoneParser } from '../../scripts/tart-ssh-control.mjs'
import {
  buildGuestEdgeLaunchServicesDiagnosticCommand,
  classifyEdgeLaunchServicesDiagnosticResult,
  cleanupEdgeLaunchServicesDiagnosticHost,
  createDefaultEdgeLaunchServicesDiagnosticOperations,
  createEdgeLaunchServicesDiagnosticOperations,
  createEdgeLaunchServicesDiagnosticPlan,
  establishEdgeLaunchServicesDiagnosticHostOwnership,
  executeEdgeLaunchServicesDiagnosticCli,
  openEdgeLaunchServicesDiagnosticChannel,
  prepareEdgeLaunchServicesDiagnosticHost,
  runEdgeLaunchServicesDiagnostic,
  validateEdgeLaunchServicesDiagnosticPlan,
} from '../../scripts/edge-tart-ls-diagnostic.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const digest = 'a'.repeat(64)

function plan(overrides = {}) {
  return createEdgeLaunchServicesDiagnosticPlan(
    overrides.runId ?? 'issue52-test',
    overrides.vmName ?? 'icon-issue52-test',
    overrides.repositoryRoot ?? repositoryRoot,
  )
}

function resultLine(overrides = {}) {
  return `${JSON.stringify({
    schemaVersion: 1,
    status: 'passed',
    observation: 'registrations',
    conclusion: 'base-attributable',
    rawQuery: { bytes: 4096, sha256: digest },
    legacyMatchCount: 2,
    registrationCount: 1,
    processBoundary: {
      before: { edge: 0, lsregister: 0 },
      after: { edge: 0, lsregister: 0 },
    },
    launchServicesStore: { status: 'unavailable' },
    registrations: [{
      path: '/Applications/Microsoft Edge.app',
      bundleIdentifier: 'com.microsoft.edgemac',
      version: '150.0.4078.83',
      build: '4078.83',
      domain: { status: 'available', value: 'system-applications' },
      source: { status: 'available', value: 'pre-existing-baseline-target' },
      target: 'existent',
      bundleIdentity: { device: 1, inode: 2 },
      parentIdentity: { device: 1, inode: 3 },
      infoPlist: { bytes: 512, sha256: digest },
      signature: {
        status: 'valid',
        teamIdentifier: 'UBF8T346G9',
        identifier: 'com.microsoft.edgemac',
      },
    }],
    ...overrides,
  })}\n`
}

function lifecycleInvalidatedDiagnostic(boundary = 'child') {
  const parser = createOpenSshControlMilestoneParser()
  parser.observe('actual-ssh-child-observed')
  if (boundary === 'tcp' || boundary === 'authenticated') {
    parser.write('debug1: Connection established.\r\n')
  }
  if (boundary === 'authenticated') {
    parser.write([
      "debug1: Host '192.0.2.10' is known and matches the ED25519 host key.\r\n",
      'Authenticated to 192.0.2.10 ([192.0.2.10]:22) using "password".\r\n',
    ].join(''))
  }
  return parser.failClosed()
}

test('validates one closed diagnostic identity outside repository state', () => {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan())
  assert.equal(validated.repositoryRoot, repositoryRoot)
  assert.equal(validated.hostWorkingRoot, '/private/tmp/icon-edge-ls-diagnostic-issue52-test')
  assert.equal(validateEdgeLaunchServicesDiagnosticPlan(validated), validated)

  for (const invalid of [
    { ...validated },
    { ...plan(), runId: '../candidate' },
    { ...plan(), vmName: 'terminal vm' },
    { ...plan(), hostWorkingRoot: `${repositoryRoot}/evidence` },
    { ...plan(), extra: true },
  ]) {
    assert.throws(() => validateEdgeLaunchServicesDiagnosticPlan(invalid))
  }
})

test('builds one fixed read-only bounded guest transaction', () => {
  const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
  assert.equal((command.match(/lsregister" -dump/g) ?? []).length, 1)
  assert.match(command, /raw_query_sha256/)
  assert.match(command, /raw_query_bytes/)
  assert.match(command, /UBF8T346G9/)
  assert.match(command, /process_boundary/)
  assert.doesNotMatch(command, /lsregister[^\n]*(?: -f| -u| -kill| -seed| -lint| -lazy| -r| -R| -apps| -libs| -all| -gc| -delete)/)
  assert.doesNotMatch(command, /\b(?:open|ditto|cp|mv|rm|mkdir|touch|install|xattr|spctl)\b/)
  assert.doesNotMatch(command, /Microsoft Edge[^\n]*--version/)
  assert.doesNotMatch(command, />\s*\/?(?:Users|Applications|private|tmp)/)
})

test('executes the generated zsh transaction against one fixed read-only query fixture', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'icon-ls52-'))
  try {
    const fakeLsregister = path.join(root, 'lsregister')
    const fakePs = path.join(root, 'ps')
    writeFileSync(fakeLsregister, `#!/bin/zsh
/usr/bin/printf '%s' 'bundle id: 0x1
bundle path: /Applications/Microsoft Edge Diagnostic Missing.app
identifier: com.microsoft.edgemac
version: 150.0.4078.83
build: 4078.83
'
`, 'utf8')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    chmodSync(fakeLsregister, 0o700)
    chmodSync(fakePs, 0o700)
    const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
      .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', fakeLsregister)
      .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
    const child = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    assert.equal(child.stderr, '')
    const parsed = classifyEdgeLaunchServicesDiagnosticResult({
      status: 'passed', exitCode: 0, signal: null, stdout: child.stdout, stderr: '',
    })
    assert.equal(parsed.observation, 'stale')
    assert.equal(parsed.conclusion, 'stale-nonexistent')
    assert.equal(parsed.legacyMatchCount, 1)
    assert.equal(parsed.registrationCount, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('generated transaction rejects every query stderr byte and duplicate record field', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'icon-ls52-stream-'))
  try {
    const fakePs = path.join(root, 'ps')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    chmodSync(fakePs, 0o700)
    const runFixture = (name, body) => {
      const executable = path.join(root, name)
      writeFileSync(executable, `#!/bin/zsh\n${body}\n`, 'utf8')
      chmodSync(executable, 0o700)
      const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
        .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', executable)
        .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
      return spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    }
    const stderr = runFixture('stderr-query', `/usr/bin/printf 'bundle id: 1\\nbundle path: /Applications/Missing.app\\nidentifier: com.microsoft.edgemac\\nversion: 1\\nbuild: 1\\n'; /usr/bin/printf 'unprefixed diagnostic' >&2`)
    assert.equal(stderr.status, 82)
    assert.equal(stderr.stdout, '')

    const duplicate = runFixture('duplicate-query', `/usr/bin/printf 'bundle id: 1\\nbundle path: /Applications/Missing.app\\nbundle path: /Applications/Other.app\\nidentifier: com.microsoft.edgemac\\nversion: 1\\nbuild: 1\\n'`)
    assert.equal(duplicate.status, 0, duplicate.stderr)
    const parsed = classifyEdgeLaunchServicesDiagnosticResult({ status: 'passed', exitCode: 0, signal: null, stdout: duplicate.stdout, stderr: '' })
    assert.equal(parsed.observation, 'unsupported')
    assert.equal(parsed.registrations.length, 0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generated transaction makes a stale target under a symlinked ancestor ambiguous', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'icon-ls52-path-'))
  try {
    const realApplications = path.join(root, 'RealApplications')
    const linkedApplications = path.join(root, 'Applications')
    mkdirSync(realApplications)
    symlinkSync(realApplications, linkedApplications)
    const fakeLsregister = path.join(root, 'lsregister')
    const fakePs = path.join(root, 'ps')
    writeFileSync(fakeLsregister, `#!/bin/zsh
/usr/bin/printf 'bundle id: 1\\nbundle path: ${linkedApplications}/Missing.app\\nidentifier: com.microsoft.edgemac\\nversion: 1\\nbuild: 1\\n'
`, 'utf8')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    chmodSync(fakeLsregister, 0o700); chmodSync(fakePs, 0o700)
    const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
      .replaceAll('/Applications', linkedApplications)
      .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', fakeLsregister)
      .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
    const child = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    assert.equal(child.status, 0, child.stderr)
    const parsed = classifyEdgeLaunchServicesDiagnosticResult({ status: 'passed', exitCode: 0, signal: null, stdout: child.stdout, stderr: '' })
    assert.equal(parsed.observation, 'unsupported')
    assert.equal(parsed.conclusion, 'ambiguous-unknown')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generated transaction emits one closed empty envelope for mixed existent and stale rows', () => {
  const root = mkdtempSync('/private/tmp/icon-ls52-mixed-')
  try {
    const applications = path.join(root, 'Applications')
    const contents = path.join(applications, 'Existing.app', 'Contents')
    mkdirSync(contents, { recursive: true })
    writeFileSync(path.join(contents, 'Info.plist'), 'fixture-plist', 'utf8')
    const fakeLsregister = path.join(root, 'lsregister')
    const fakePs = path.join(root, 'ps')
    const fakePlistBuddy = path.join(root, 'PlistBuddy')
    const fakeCodesign = path.join(root, 'codesign')
    writeFileSync(fakeLsregister, `#!/bin/zsh
/usr/bin/printf 'bundle id: 1\\nbundle path: ${applications}/Existing.app\\nidentifier: com.microsoft.edgemac\\nversion: 150.0.4078.83\\nbuild: 4078.83\\nbundle id: 2\\nbundle path: ${applications}/Missing.app\\nidentifier: com.microsoft.edgemac.helper\\nversion: unavailable\\nbuild: unavailable\\n'
`, 'utf8')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    writeFileSync(fakePlistBuddy, `#!/bin/zsh
case "$2" in
  *CFBundleIdentifier) /usr/bin/printf 'com.microsoft.edgemac\\n' ;;
  *CFBundleShortVersionString) /usr/bin/printf '150.0.4078.83\\n' ;;
  *CFBundleVersion) /usr/bin/printf '4078.83\\n' ;;
  *) exit 1 ;;
esac
`, 'utf8')
    writeFileSync(fakeCodesign, `#!/bin/zsh
if [[ "$1" = --verify ]]; then exit 0; fi
/usr/bin/printf 'Identifier=com.microsoft.edgemac\\nTeamIdentifier=UBF8T346G9\\n' >&2
`, 'utf8')
    for (const executable of [fakeLsregister, fakePs, fakePlistBuddy, fakeCodesign]) chmodSync(executable, 0o700)
    const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
      .replaceAll('/Applications', applications)
      .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', fakeLsregister)
      .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
      .replaceAll('/usr/libexec/PlistBuddy', fakePlistBuddy)
      .replaceAll('/usr/bin/codesign', fakeCodesign)
    const child = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    const parsed = classifyEdgeLaunchServicesDiagnosticResult({ status: 'passed', exitCode: 0, signal: null, stdout: child.stdout, stderr: '' })
    assert.equal(parsed.observation, 'unsupported')
    assert.equal(parsed.registrationCount, 2)
    assert.deepEqual(parsed.registrations, [])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generated transaction bounds and validates Info.plist values before JSON serialization', () => {
  const root = mkdtempSync('/private/tmp/icon-ls52-plist-')
  try {
    const applications = path.join(root, 'Applications')
    const contents = path.join(applications, 'Existing.app', 'Contents')
    mkdirSync(contents, { recursive: true })
    writeFileSync(path.join(contents, 'Info.plist'), 'fixture-plist', 'utf8')
    const fakeLsregister = path.join(root, 'lsregister')
    const fakePs = path.join(root, 'ps')
    const fakePlistBuddy = path.join(root, 'PlistBuddy')
    writeFileSync(fakeLsregister, `#!/bin/zsh
/usr/bin/printf 'bundle id: 1\\nbundle path: ${applications}/Existing.app\\nidentifier: com.microsoft.edgemac\\nversion: unavailable\\nbuild: unavailable\\n'
`, 'utf8')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    writeFileSync(fakePlistBuddy, `#!/bin/zsh
case "$2" in
  *CFBundleIdentifier) /usr/bin/printf 'com.microsoft.edgemac\\n' ;;
  *CFBundleShortVersionString) /usr/bin/printf '${'x'.repeat(161)}\\n' ;;
  *CFBundleVersion) /usr/bin/printf 'bad"json\\n' ;;
esac
`, 'utf8')
    for (const executable of [fakeLsregister, fakePs, fakePlistBuddy]) chmodSync(executable, 0o700)
    const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
      .replaceAll('/Applications', applications)
      .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', fakeLsregister)
      .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
      .replaceAll('/usr/libexec/PlistBuddy', fakePlistBuddy)
    const child = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    assert.equal(child.status, 0, child.stderr)
    const parsed = classifyEdgeLaunchServicesDiagnosticResult({ status: 'passed', exitCode: 0, signal: null, stdout: child.stdout, stderr: '' })
    assert.equal(parsed.observation, 'unsupported')
    assert.deepEqual(parsed.registrations, [])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generated transaction proves one existent signed base registration and rejects oversized signature output', () => {
  const execute = (signatureLines) => {
    const root = mkdtempSync('/private/tmp/icon-ls52-existing-')
    const applications = path.join(root, 'Applications')
    const contents = path.join(applications, 'Existing.app', 'Contents')
    mkdirSync(contents, { recursive: true })
    writeFileSync(path.join(contents, 'Info.plist'), 'fixture-plist', 'utf8')
    const fakeLsregister = path.join(root, 'lsregister')
    const fakePs = path.join(root, 'ps')
    const fakePlistBuddy = path.join(root, 'PlistBuddy')
    const fakeCodesign = path.join(root, 'codesign')
    writeFileSync(fakeLsregister, `#!/bin/zsh
/usr/bin/printf 'bundle id: 1\\nbundle path: ${applications}/Existing.app\\nidentifier: com.microsoft.edgemac\\nversion: 150.0.4078.83\\nbuild: 4078.83\\n'
`, 'utf8')
    writeFileSync(fakePs, '#!/bin/zsh\nexit 0\n', 'utf8')
    writeFileSync(fakePlistBuddy, `#!/bin/zsh
case "$2" in
  *CFBundleIdentifier) /usr/bin/printf 'com.microsoft.edgemac\\n' ;;
  *CFBundleShortVersionString) /usr/bin/printf '150.0.4078.83\\n' ;;
  *CFBundleVersion) /usr/bin/printf '4078.83\\n' ;;
esac
`, 'utf8')
    writeFileSync(fakeCodesign, `#!/bin/zsh
if [[ "$1" = --verify ]]; then exit 0; fi
/usr/bin/printf '${signatureLines}' >&2
`, 'utf8')
    for (const executable of [fakeLsregister, fakePs, fakePlistBuddy, fakeCodesign]) chmodSync(executable, 0o700)
    const command = buildGuestEdgeLaunchServicesDiagnosticCommand(plan())
      .replaceAll('/Applications', applications)
      .replace('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', fakeLsregister)
      .replace('/bin/ps -Ac -o comm=', `${fakePs} -Ac -o comm=`)
      .replaceAll('/usr/libexec/PlistBuddy', fakePlistBuddy)
      .replaceAll('/usr/bin/codesign', fakeCodesign)
    const child = spawnSync('/bin/zsh', ['-c', command], { encoding: 'utf8', timeout: 10_000 })
    rmSync(root, { recursive: true, force: true })
    return child
  }
  const passed = execute('Identifier=com.microsoft.edgemac\\nTeamIdentifier=UBF8T346G9\\n')
  assert.equal(passed.status, 0, passed.stderr)
  const generated = JSON.parse(passed.stdout)
  assert.equal(generated.conclusion, 'base-attributable')
  assert.match(generated.registrations[0].path, /^\/private\/tmp\/icon-ls52-existing-[^/]+\/Applications\/Existing\.app$/)
  generated.registrations[0].path = '/Applications/Existing.app'
  const evidence = classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed',
    exitCode: 0,
    signal: null,
    stdout: `${JSON.stringify(generated)}\n`,
    stderr: '',
  })
  assert.equal(evidence.conclusion, 'base-attributable', JSON.stringify(evidence))
  assert.equal(evidence.registrations[0].source.value, 'pre-existing-baseline-target')

  const signaturePrefix = 'Identifier=com.microsoft.edgemac\\nTeamIdentifier=UBF8T346G9\\n'
  const exactSignature = `${signaturePrefix}${'x'.repeat(8_192 - Buffer.byteLength(signaturePrefix.replaceAll('\\n', '\n')))}`
  const exact = execute(exactSignature)
  assert.equal(exact.status, 0, exact.stderr)
  assert.equal(JSON.parse(exact.stdout).conclusion, 'base-attributable')

  const oversized = execute('x'.repeat(8_193))
  assert.equal(oversized.status, 0, oversized.stderr)
  const unknown = classifyEdgeLaunchServicesDiagnosticResult({ status: 'passed', exitCode: 0, signal: null, stdout: oversized.stdout, stderr: '' })
  assert.equal(unknown.observation, 'unsupported')
  assert.deepEqual(unknown.registrations, [])
})

test('accepts only the exact bounded schema-v1 success envelope', () => {
  const parsed = classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed',
    exitCode: 0,
    signal: null,
    stdout: resultLine(),
    stderr: '',
  })
  assert.equal(parsed.conclusion, 'base-attributable')
  assert.equal(parsed.registrations.length, 1)

  const invalidLines = [
    '',
    `${resultLine()}${resultLine()}`,
    resultLine({ schemaVersion: 2 }),
    resultLine({ secret: 'credential' }),
    resultLine({ conclusion: 'public-mvp-approved' }),
    resultLine({ rawQuery: { bytes: 4_194_305, sha256: digest } }),
    resultLine({ registrations: Array.from({ length: 33 }, () => JSON.parse(resultLine()).registrations[0]) }),
    resultLine({ processBoundary: { before: { edge: 1, lsregister: 0 }, after: { edge: 0, lsregister: 0 } } }),
    resultLine({ legacyMatchCount: 0 }),
    resultLine({ registrations: [{
      ...JSON.parse(resultLine()).registrations[0],
      signature: { status: 'valid', teamIdentifier: 'WRONGTEAM', identifier: 'com.microsoft.edgemac' },
    }] }),
    resultLine({ registrations: [{
      ...JSON.parse(resultLine()).registrations[0], path: '/private/unrelated/Microsoft Edge.app',
    }] }),
    resultLine({ registrations: [
      JSON.parse(resultLine()).registrations[0], JSON.parse(resultLine()).registrations[0],
    ], registrationCount: 2 }),
  ]
  for (const stdout of invalidLines) {
    assert.throws(() => classifyEdgeLaunchServicesDiagnosticResult({
      status: 'passed', exitCode: 0, signal: null, stdout, stderr: '',
    }))
  }
  assert.throws(() => classifyEdgeLaunchServicesDiagnosticResult({
    status: 'failed', exitCode: 86, signal: null, stdout: resultLine(), stderr: '',
  }))
  assert.throws(() => classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: 'warning',
  }))
})

test('rolls back only its exclusive host root when marker publication fails', () => {
  const ownershipPlan = plan({ runId: `issue52-own-${process.pid}`, vmName: 'icon-issue52-own' })
  assert.equal(existsSync(ownershipPlan.hostWorkingRoot), false)
  assert.throws(() => establishEdgeLaunchServicesDiagnosticHostOwnership(ownershipPlan, {
    writeMarker() { throw new Error('injected marker write failure') },
  }), /injected marker write failure/)
  assert.equal(existsSync(ownershipPlan.hostWorkingRoot), false)
})

test('retains partial known_hosts ownership through write and post-write rollback', async () => {
  const fakeHost = async (command) => command.endsWith('/tart')
    ? { status: 0, signal: null, stdout: '192.0.2.52\n', stderr: '' }
    : { status: 0, signal: null, stdout: '192.0.2.52 ssh-ed25519 AAAATEST\n', stderr: '# 192.0.2.52:22 SSH-2.0-test\n' }
  for (const [suffix, failure] of [
    ['write', { writeKnownHosts() { throw new Error('known_hosts write failed') } }],
    ['post', { afterKnownHostsWrite() { throw new Error('post-write failed') } }],
  ]) {
    const rollbackPlan = plan({ runId: `issue52-kh-${suffix}-${process.pid}`, vmName: `icon-issue52-kh-${suffix}` })
    await assert.rejects(() => prepareEdgeLaunchServicesDiagnosticHost(rollbackPlan, {
      runHostCommand: fakeHost,
      ...failure,
    }))
    assert.equal(existsSync(rollbackPlan.hostWorkingRoot), false)
  }
})

test('refuses a replaced frozen known_hosts before opening SSH', async () => {
  const replacementPlan = plan({ runId: `issue52-khr-${process.pid}`, vmName: 'icon-issue52-khr' })
  const fakeHost = async (command) => command.endsWith('/tart')
    ? { status: 0, signal: null, stdout: '192.0.2.53\n', stderr: '' }
    : { status: 0, signal: null, stdout: '192.0.2.53 ssh-ed25519 AAAATEST\n', stderr: '# 192.0.2.53:22 SSH-2.0-test\n' }
  const prepared = await prepareEdgeLaunchServicesDiagnosticHost(replacementPlan, { runHostCommand: fakeHost })
  const original = `${prepared.knownHosts}.original`
  try {
    renameSync(prepared.knownHosts, original)
    writeFileSync(prepared.knownHosts, 'replacement\n', 'utf8')
    await assert.rejects(() => openEdgeLaunchServicesDiagnosticChannel(replacementPlan, prepared, {
      createControlChannel() { throw new Error('must not create channel') },
    }), /known_hosts identity changed/)
  } finally {
    rmSync(replacementPlan.hostWorkingRoot, { recursive: true, force: true })
  }
})

test('enables bounded milestone diagnostics on the existing single production control-master only', async () => {
  const diagnosticPlan = plan({ runId: `issue53-config-${process.pid}`, vmName: 'icon-issue53-config' })
  const fakeHost = async (command) => command.endsWith('/tart')
    ? { status: 0, signal: null, stdout: '192.0.2.53\n', stderr: '' }
    : { status: 0, signal: null, stdout: '192.0.2.53 ssh-ed25519 AAAATEST\n', stderr: '# 192.0.2.53:22 SSH-2.0-test\n' }
  const prepared = await prepareEdgeLaunchServicesDiagnosticHost(diagnosticPlan, { runHostCommand: fakeHost })
  let captured
  try {
    await openEdgeLaunchServicesDiagnosticChannel(diagnosticPlan, prepared, {
      createControlChannel(config) {
        captured = config
        return { readiness: null, run() {}, close() {} }
      },
    })
    assert.deepEqual(captured.masterDiagnostics, {
      format: 'openssh-control-milestones-v1',
      maxBytes: 32_768,
    })
    assert.equal(captured.masterChildExecutable, '/usr/bin/ssh')
    assert.equal(captured.master.executable, '/opt/homebrew/bin/sshpass')
    assert.equal(captured.master.args.filter((argument) => argument === '/usr/bin/ssh').length, 1)
    assert.equal(captured.master.args.filter((argument) => argument === '-v').length, 1)
    assert.equal(captured.master.args.includes('LogLevel=ERROR'), false)
    assert.equal(captured.master.args.includes('IdentityAgent=none'), true)
    assert.equal(captured.master.args.includes('IdentityFile=none'), true)
    assert.equal(captured.session.args.includes('LogLevel=ERROR'), true)
    assert.equal(captured.control.args.includes('LogLevel=ERROR'), true)
  } finally {
    await cleanupEdgeLaunchServicesDiagnosticHost(diagnosticPlan, prepared)
  }
})

test('binds the opened known_hosts descriptor and keeps the marker on unexpected-child cleanup refusal', async () => {
  const boundaryPlan = plan({ runId: `issue52-khb-${process.pid}`, vmName: 'icon-issue52-khb' })
  const fakeHost = async (command) => command.endsWith('/tart')
    ? { status: 0, signal: null, stdout: '192.0.2.54\n', stderr: '' }
    : { status: 0, signal: null, stdout: '192.0.2.54 ssh-ed25519 AAAATEST\n', stderr: '# 192.0.2.54:22 SSH-2.0-test\n' }
  const prepared = await prepareEdgeLaunchServicesDiagnosticHost(boundaryPlan, { runHostCommand: fakeHost })
  const original = `${prepared.knownHosts}.original`
  try {
    await assert.rejects(() => openEdgeLaunchServicesDiagnosticChannel(boundaryPlan, prepared, {
      openKnownHosts(pathname, flags) {
        renameSync(pathname, original)
        writeFileSync(pathname, 'replacement\n', 'utf8')
        return openSync(pathname, flags)
      },
      createControlChannel() { throw new Error('must not create channel') },
    }), /opened inode changed/)
  } finally {
    rmSync(boundaryPlan.hostWorkingRoot, { recursive: true, force: true })
  }

  const childPlan = plan({ runId: `issue52-khc-${process.pid}`, vmName: 'icon-issue52-khc' })
  const childPrepared = await prepareEdgeLaunchServicesDiagnosticHost(childPlan, { runHostCommand: fakeHost })
  writeFileSync(path.join(childPlan.hostWorkingRoot, 'unexpected'), 'owned test fixture', 'utf8')
  await assert.rejects(() => cleanupEdgeLaunchServicesDiagnosticHost(childPlan, childPrepared), /unexpected child/)
  assert.equal(existsSync(childPrepared.ownership.markerPath), true)
  rmSync(childPlan.hostWorkingRoot, { recursive: true, force: true })

  const cleanupPlan = plan({ runId: `issue52-khq-${process.pid}`, vmName: 'icon-issue52-khq' })
  const cleanupPrepared = await prepareEdgeLaunchServicesDiagnosticHost(cleanupPlan, { runHostCommand: fakeHost })
  const originalKnownHosts = `${cleanupPrepared.knownHosts}.original`
  try {
    await assert.rejects(() => cleanupEdgeLaunchServicesDiagnosticHost(cleanupPlan, cleanupPrepared, {
      renameKnownHosts(source, quarantine) {
        renameSync(source, originalKnownHosts)
        writeFileSync(source, 'replacement\n', 'utf8')
        renameSync(source, quarantine)
      },
    }), /quarantine identity changed/)
    assert.equal(existsSync(cleanupPrepared.ownership.markerPath), true)
  } finally {
    rmSync(cleanupPlan.hostWorkingRoot, { recursive: true, force: true })
  }
})

test('distinguishes zero, stale, base-attributable, and ambiguous observations', () => {
  const zero = classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed', exitCode: 0, signal: null,
    stdout: resultLine({
      observation: 'zero', conclusion: 'ambiguous-unknown',
      legacyMatchCount: 0, registrationCount: 0, registrations: [],
    }),
    stderr: '',
  })
  assert.equal(zero.observation, 'zero')

  const staleRow = {
    path: '/Applications/Microsoft Edge.app',
    bundleIdentifier: 'com.microsoft.edgemac',
    version: '150.0.4078.83',
    build: '4078.83',
    domain: { status: 'available', value: 'system-applications' },
    source: { status: 'unavailable' },
    target: 'stale-nonexistent',
  }
  const stale = classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed', exitCode: 0, signal: null,
    stdout: resultLine({ observation: 'stale', conclusion: 'stale-nonexistent', registrations: [staleRow] }),
    stderr: '',
  })
  assert.equal(stale.conclusion, 'stale-nonexistent')

  const ambiguous = classifyEdgeLaunchServicesDiagnosticResult({
    status: 'passed', exitCode: 0, signal: null,
    stdout: resultLine({ observation: 'unsupported', conclusion: 'ambiguous-unknown', registrations: [] }),
    stderr: '',
  })
  assert.equal(ambiguous.conclusion, 'ambiguous-unknown')
})

test('runs exactly one guest transaction and closes the owned channel on every outcome', async () => {
  const events = []
  const channel = {
    binding: 'issue52-binding',
    async run(command) {
      events.push(['run', command])
      return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
    },
    async close() {
      events.push(['close'])
      return { status: 'passed' }
    },
  }
  const operations = createEdgeLaunchServicesDiagnosticOperations(plan(), {
    prepareHost: async () => { events.push(['prepare']); return { binding: 'issue52-binding' } },
    openChannel: async () => channel,
    cleanupHost: async () => { events.push(['cleanup-host']) },
  })
  const outcome = await runEdgeLaunchServicesDiagnostic(plan(), operations)
  assert.equal(outcome.status, 'passed')
  assert.deepEqual(events.map(([event]) => event), ['prepare', 'run', 'close', 'cleanup-host'])
  assert.equal(events.filter(([event]) => event === 'run').length, 1)

  const failureEvents = []
  const failed = await runEdgeLaunchServicesDiagnostic(plan(), {
    async prepareHost() { failureEvents.push('prepare') },
    async openChannel() {
      return {
        async run() { failureEvents.push('run'); throw Object.assign(new Error('remote failed'), { code: 'REMOTE_FAILED' }) },
        async close() { failureEvents.push('close'); return { status: 'passed' } },
      }
    },
    async execute() { throw new Error('execute seam must not be called') },
    async cleanupHost() { failureEvents.push('cleanup-host') },
  })
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failureEvents, ['prepare', 'run', 'close', 'cleanup-host'])
})

test('default production assembly reaches exactly one fixed guest transaction through closed effects', async () => {
  const events = []
  const operations = createDefaultEdgeLaunchServicesDiagnosticOperations(plan(), {
    async prepareHost() { events.push('prepare'); return { binding: 'prepared' } },
    async openChannel() {
      events.push('open')
      return {
        async run(command) {
          events.push(['run', command])
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() { events.push('close'); return { status: 'passed' } },
      }
    },
    async cleanupHost() { events.push('cleanup') },
  })
  const outcome = await runEdgeLaunchServicesDiagnostic(plan(), operations)
  assert.equal(outcome.status, 'passed')
  assert.deepEqual(events.map((event) => Array.isArray(event) ? event[0] : event), [
    'prepare', 'open', 'run', 'close', 'cleanup',
  ])
  assert.equal(events.filter((event) => Array.isArray(event) && event[0] === 'run').length, 1)
  assert.throws(() => createDefaultEdgeLaunchServicesDiagnosticOperations(plan(), { arbitrary: () => {} }))
})

test('CLI emits only the allowlisted planning result', async () => {
  let stdout = ''
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() {
      return {
        async run() {
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() { return { status: 'passed' } },
      }
    },
    async cleanupHost() {},
  }, {
    stdout: { write(value) { stdout += value } },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 0)
  assert.equal(stderr, '')
  assert.deepEqual(Object.keys(JSON.parse(stdout)), [
    'schemaVersion', 'status', 'observation', 'conclusion', 'rawQuery',
    'legacyMatchCount', 'registrationCount', 'processBoundary',
    'launchServicesStore', 'registrations',
  ])
  assert.doesNotMatch(stdout, /command|argv|environment|credential|password|rawResponse/)
})

test('production CLI preserves bounded branded close diagnostics without raw bytes', async () => {
  const secret = 'Warning: /Users/admin/.ssh/private\n'
  const diagnostic = lifecycleInvalidatedDiagnostic('authenticated')
  const closeFailure = createSshPhaseError('control-master-close', {
    status: 'failed',
    exitCode: null,
    signal: 'SIGTERM',
    stdout: '',
    stderr: '',
    diagnostic,
    termination: {
      status: 'passed',
      termSent: true,
      killSent: false,
      graceMs: 5,
      reapMs: 5,
      failures: [],
    },
    error: {
      code: 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
      message: 'SSH control master emitted post-readiness diagnostic bytes.',
    },
  }, 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID', 'SSH control master emitted post-readiness diagnostic bytes.')
  closeFailure.name = 'MUTATED /Users/admin/.ssh/private'
  closeFailure.message = 'credential=mutated-secret'
  closeFailure.stack = 'Warning: mutated caller stack'
  let stdout = ''
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() {
      return {
        async run() {
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() { return { status: 'failed', failures: [closeFailure] } },
      }
    },
    async cleanupHost() {},
  }, {
    stdout: { write(value) { stdout += value } },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 1)
  assert.equal(stdout, '')
  const envelope = JSON.parse(stderr)
  const serialized = JSON.stringify(envelope)
  assert.equal(serialized.includes('control-master-close'), true)
  assert.equal(serialized.includes('SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID'), true)
  assert.equal(serialized.includes(String(diagnostic.byteCount)), true)
  assert.equal(serialized.includes(diagnostic.sha256), true)
  assert.equal(serialized.includes('lifecycle-invalidated'), true)
  assert.equal(serialized.includes('authenticated'), true)
  assert.equal(serialized.includes('termSent'), true)
  assert.equal(serialized.includes('/Users/admin'), false)
  assert.equal(serialized.includes('Warning:'), false)
  assert.equal(serialized.includes('mutated-secret'), false)
})

test('production CLI preserves only the bounded post-host-key method-attempt boundary', async () => {
  const raw = [
    'debug1: Connection established.\r\n',
    "debug1: Host '192.0.2.10' is known and matches the ED25519 host key.\r\n",
    'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
    'debug1: Next authentication method: password\r\n',
  ].join('')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe('actual-ssh-child-observed')
  parser.write(raw)
  const failure = createSshPhaseError('control-master', {
    status: 'failed',
    exitCode: 255,
    signal: null,
    stdout: '',
    stderr: '',
    diagnostic: parser.finish(),
    error: {
      code: 'SSH_CHANNEL_LOST',
      message: 'SSH control channel was lost.',
    },
  }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
  let stdout = ''
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() { throw failure },
    async cleanupHost() {},
  }, {
    stdout: { write(value) { stdout += value } },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 1)
  assert.equal(stdout, '')
  const envelope = JSON.parse(stderr)
  const serialized = JSON.stringify(envelope)
  assert.equal(serialized.includes('method-attempted'), true)
  assert.equal(serialized.includes('SSH_CHANNEL_LOST'), true)
  for (const forbidden of ['password', 'debug1', 'keyboard-interactive']) {
    assert.equal(serialized.includes(forbidden), false, forbidden)
  }
})

test('production CLI preserves only the exact bounded first unsupported-line fingerprint', async () => {
  const prefix = [
    'debug1: Connection established.\r\n',
    "debug1: Host '192.0.2.10' is known and matches the ED25519 host key.\r\n",
  ].join('')
  const unsupportedLine = Buffer.from('debug2: private-live-diagnostic-token\r\n', 'ascii')
  const parser = createOpenSshControlMilestoneParser()
  parser.observe('actual-ssh-child-observed')
  parser.write(prefix)
  parser.write(unsupportedLine.subarray(0, 13))
  parser.write(unsupportedLine.subarray(13))
  const failure = createSshPhaseError('control-master', {
    status: 'failed',
    exitCode: 255,
    signal: null,
    stdout: '',
    stderr: '',
    diagnostic: parser.finish(),
    error: {
      code: 'SSH_CHANNEL_LOST',
      message: 'SSH control channel was lost.',
    },
  }, 'SSH_CHANNEL_LOST', 'SSH control channel was lost.')
  let stdout = ''
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() { throw failure },
    async cleanupHost() {},
  }, {
    stdout: { write(value) { stdout += value } },
    stderr: { write(value) { stderr += value } },
  })

  assert.equal(exit, 1)
  assert.equal(stdout, '')
  const diagnostic = JSON.parse(stderr).error.errors[0].cause.sshPhase.result.diagnostic
  assert.equal(diagnostic.invalidationReason, 'unsupported-diagnostic')
  assert.deepEqual(diagnostic.unsupportedDiagnosticFingerprint, {
    schemaVersion: 1,
    parserStage: 'post-host-key',
    lineClass: 'debug2',
    byteCount: unsupportedLine.length,
    sha256: `sha256-${createHash('sha256').update(unsupportedLine).digest('hex')}`,
  })
  assert.doesNotMatch(stderr, /private-live-diagnostic-token|debug2:|192\.0\.2\.10/)
})

test('production CLI redacts diagnostic control-exit output into one bounded opaque summary', async () => {
  const stdoutSecret = 'credential=exit-secret\n'
  const stderrSecret = 'Warning: /Users/admin/.ssh/private-control\n'
  const diagnosticBytes = Buffer.from('reviewed diagnostic bytes')
  const closeFailure = createSshPhaseError('control-exit', {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout: stdoutSecret,
    stderr: stderrSecret,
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
      byteCount: diagnosticBytes.length,
      sha256: `sha256-${createHash('sha256').update(diagnosticBytes).digest('hex')}`,
    },
    error: {
      code: 'SSH_CONTROL_EXIT_ACK_INVALID',
      message: 'SSH control exit acknowledgement is not canonical.',
    },
  }, 'SSH_CONTROL_EXIT_ACK_INVALID', 'SSH control exit acknowledgement is not canonical.')
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() {
      return {
        async run() {
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() { return { status: 'failed', failures: [closeFailure] } },
      }
    },
    async cleanupHost() {},
  }, {
    stdout: { write() {} },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 1)
  const envelope = JSON.parse(stderr)
  const serialized = JSON.stringify(envelope)
  assert.equal(serialized.includes('control-exit'), true)
  assert.equal(serialized.includes('SSH_CONTROL_EXIT_ACK_INVALID'), true)
  assert.equal(serialized.includes(stdoutSecret.trim()), false)
  assert.equal(serialized.includes('/Users/admin'), false)
  const result = envelope.error.errors[0].cause.sshPhase.result
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
  const opaqueBytes = Buffer.from(`${stdoutSecret}${stderrSecret}`)
  assert.deepEqual(result.outputDiagnostic, {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount: opaqueBytes.length,
    sha256: `sha256-${createHash('sha256').update(opaqueBytes).digest('hex')}`,
  })
})

test('production CLI preserves ordered mixed close failures without borrowed or mutable surfaces', async () => {
  const diagnostic = lifecycleInvalidatedDiagnostic('tcp')
  const branded = createSshPhaseError('control-master-close', {
    status: 'failed', exitCode: null, signal: 'SIGTERM', stdout: '', stderr: '',
    diagnostic,
    termination: {
      status: 'passed', termSent: true, killSent: false,
      graceMs: 5, reapMs: 5, failures: [],
    },
    error: {
      code: 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
      message: 'SSH control master emitted post-readiness diagnostic bytes.',
    },
  }, 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID', 'SSH control master emitted post-readiness diagnostic bytes.')
  branded.name = 'MUTATED_BRANDED_SECRET'
  branded.message = 'credential=mutated-branded'
  const unbranded = Object.assign(new Error('cleanup leaked /Users/admin/private'), {
    code: 'UNTRUSTED_CLEANUP',
  })
  const borrowed = new Error('borrowed credential=secret', { cause: branded.cause })
  borrowed.name = 'BORROWED_PHASE_SECRET'
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() {
      return {
        async run() {
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() {
          return { status: 'failed', failures: [unbranded, branded, borrowed] }
        },
      }
    },
    async cleanupHost() {},
  }, {
    stdout: { write() {} },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 1)
  const closeGraph = JSON.parse(stderr).error.errors[0]
  assert.deepEqual(closeGraph.errors.map(({ name }) => name), [
    'SSH_CONTROL_CLOSE_CLEANUP_FAILED',
    'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
    'SSH_CONTROL_CLOSE_CLEANUP_FAILED',
  ])
  assert.equal(closeGraph.errors[1].cause.sshPhase.result.diagnostic.byteCount, diagnostic.byteCount)
  assert.equal(
    closeGraph.errors[1].cause.sshPhase.result.diagnostic.invalidationReason,
    'lifecycle-invalidated',
  )
  const serialized = JSON.stringify(closeGraph)
  for (const forbidden of [
    '/Users/admin', 'UNTRUSTED_CLEANUP', 'MUTATED_BRANDED_SECRET',
    'mutated-branded', 'BORROWED_PHASE_SECRET', 'borrowed credential',
  ]) assert.equal(serialized.includes(forbidden), false, forbidden)
})

test('production CLI preserves the ordered sixteen-failure close boundary', async () => {
  const branded = createSshPhaseError('control-master-close', {
    status: 'failed', exitCode: null, signal: null, stdout: '', stderr: '',
    diagnostic: lifecycleInvalidatedDiagnostic(),
    error: {
      code: 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID',
      message: 'SSH control master emitted post-readiness diagnostic bytes.',
    },
  }, 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID', 'SSH control master emitted post-readiness diagnostic bytes.')
  const failures = Array.from({ length: 16 }, (_, index) => index % 2 === 0
    ? new Error(`untrusted-${index} /Users/admin/private`)
    : branded)
  let stderr = ''
  const exit = await executeEdgeLaunchServicesDiagnosticCli(plan(), {
    async prepareHost() {},
    async openChannel() {
      return {
        async run() {
          return { status: 'passed', exitCode: 0, signal: null, stdout: resultLine(), stderr: '' }
        },
        async close() { return { status: 'failed', failures } },
      }
    },
    async cleanupHost() {},
  }, {
    stdout: { write() {} },
    stderr: { write(value) { stderr += value } },
  })
  assert.equal(exit, 1)
  const closeGraph = JSON.parse(stderr).error.errors[0]
  assert.equal(closeGraph.errors.length, 16)
  assert.deepEqual(closeGraph.errors.map(({ name }) => name),
    Array.from({ length: 16 }, (_, index) => index % 2 === 0
      ? 'SSH_CONTROL_CLOSE_CLEANUP_FAILED'
      : 'SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID'))
  assert.equal(JSON.stringify(closeGraph).includes('/Users/admin'), false)
})
