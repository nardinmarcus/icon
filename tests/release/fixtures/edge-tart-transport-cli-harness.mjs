import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSshPhaseError } from '../../../scripts/cli-error.mjs'
import {
  createDefaultEdgeTartTransportOperations,
  createEdgeTartAuthorityChannel,
  createEdgeTartAuthorityPlan,
  executeEdgeTartTransportCli,
  runOwnedHostCommand,
  validateEdgeTartTransportPlan,
} from '../../../scripts/edge-tart-transport.mjs'
import { resolveTartGuest } from '../../../scripts/edge-tart-upload.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const controlChild = path.join(repositoryRoot, 'tests/release/fixtures/tart-ssh-child.mjs')

function killRecordedChildren(root) {
  let pids = []
  try {
    pids = readFileSync(path.join(root, 'pids'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number)
  } catch {}
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  if (pids.length > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
}
const plan = {
  repositoryRoot,
  runId: 'issue42-cli-harness',
  vmName: 'icon-issue42-cli-harness',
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
}

const mode = process.argv[2]
const authorityRows = validateEdgeTartTransportPlan(plan).rows
const finalEvidence = {
  preFinalLaunchServices: 0,
  rows: authorityRows.map((row, index) => ({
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
const hostPostflight = authorityRows.map((row) => ({
  version: row.version,
  entryCount: 1169,
  relativeSymlinkCount: 9,
  signedUnitCount: 10,
  writableCount: 0,
  provenanceCount: 1169,
  transportManifestSha256: row.transportManifestSha256,
  vendorManifestSha256: row.vendorManifestSha256,
  executableSha256: row.executableSha256,
  frameworkSha256: row.frameworkSha256,
  architectures: ['arm64', 'x86_64'],
  allSliceSignatures: true,
  teamIdentifier: 'UBF8T346G9',
}))
if (mode === 'default-production-readiness') {
  const runId = `issue48-edge-${process.pid}`
  const vmName = `icon-issue48-edge-${process.pid}`
  const productionPlan = createEdgeTartAuthorityPlan(runId, vmName)
  const hostWorkingRoot = `/private/tmp/icon-edge-upload-${runId}`
  const archivePath = path.join(hostWorkingRoot, 'edge-150.0.4078.83.tar.gz')
  const pidFile = path.join(hostWorkingRoot, 'pids')
  const controlRequest = {
    repositoryRoot,
    runId,
    vmName,
    version: '150.0.4078.83',
    hostWorkingRoot,
    archivePath,
    archiveBytes: 1,
    archiveSha256: '0'.repeat(64),
    archiveMembers: 1169,
  }
  let channel
  mkdirSync(hostWorkingRoot, { mode: 0o700 })
  try {
    writeFileSync(archivePath, Buffer.from([0]), { flag: 'wx', mode: 0o600 })
    writeFileSync(path.join(hostWorkingRoot, 'known_hosts'), 'fixture-host-key\n', { flag: 'wx', mode: 0o600 })
    const guest = resolveTartGuest(controlRequest, {
      runCommand: () => ({ error: null, status: 0, signal: null, stdout: '127.0.0.1\n', stderr: '' }),
    })
    let fixtureLauncherPid
    const spawnProcess = (executable, args, options) => {
      const socketIndex = args.indexOf('-S')
      const socketPath = socketIndex >= 0 ? args[socketIndex + 1] : null
      if (executable === '/opt/homebrew/bin/sshpass') {
        const launcher = spawn(executable, [
          '-e',
          process.execPath,
          controlChild,
          'master',
          socketPath,
          pidFile,
        ], options)
        fixtureLauncherPid = launcher.pid
        return launcher
      }
      const operationIndex = args.indexOf('-O')
      if (executable === '/usr/bin/ssh' && operationIndex >= 0) {
        return spawn(process.execPath, [
          controlChild,
          'control',
          socketPath,
          'ready-success',
          pidFile,
          '-O',
          args[operationIndex + 1],
        ], options)
      }
      return spawn(process.execPath, [controlChild, 'session-success', pidFile], options)
    }
    const probeControlProcessIdentity = (pid) => {
      const probe = spawnSync('/bin/ps', [
        '-p', String(pid),
        '-o', 'pid=',
        '-o', 'ppid=',
        '-o', 'pgid=',
        '-o', 'lstart=',
        '-o', 'comm=',
      ], {
        encoding: 'utf8',
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', LANG: 'C' },
        timeout: 1_000,
        maxBuffer: 4_096,
      })
      const match = /^\s*([1-9][0-9]*)\s+([0-9]+)\s+([1-9][0-9]*)\s+([A-Z][a-z]{2} [A-Z][a-z]{2} [ 0-9][0-9] [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4})\s+(\S+)\n$/.exec(probe.stdout ?? '')
      if (probe.error || probe.status !== 0 || probe.signal !== null || probe.stderr !== '' || !match) {
        throw Object.assign(new Error('Fixture process identity probe failed.'), {
          code: 'FIXTURE_PROCESS_IDENTITY_PROBE_FAILED',
        })
      }
      const fixturePids = readFileSync(pidFile, 'utf8').trim().split('\n').map(Number)
      const actualMasterPid = fixturePids.at(-1)
      return {
        pid: Number(match[1]),
        parentPid: Number(match[2]),
        processGroupId: Number(match[3]),
        startedAt: match[4],
        executable: pid === fixtureLauncherPid
          ? '/opt/homebrew/bin/sshpass'
          : (pid === actualMasterPid ? '/usr/bin/ssh' : match[5]),
      }
    }
    channel = await createEdgeTartAuthorityChannel(
      productionPlan,
      { controlRequest, guest },
      { spawnProcess, probeControlProcessIdentity },
    )
    const readiness = channel.readiness
    if (
      readiness?.status !== 'passed'
      || readiness.classification !== 'control-master-ready'
      || readiness.result?.classification !== 'control-check-readiness'
      || readiness.masterPid === readiness.launcherPid
      || readiness.masterProcessGroupId !== readiness.masterPid
      || readiness.result.stderr !== `Master running (pid=${readiness.masterPid})\r\n`
    ) {
      throw Object.assign(new Error('Actual default Edge control readiness evidence was incomplete.'), {
        code: 'DEFAULT_CONTROL_READINESS_FAILED',
      })
    }
    const close = await channel.close()
    channel = null
    if (close.status !== 'passed') {
      throw close.failures[0] ?? Object.assign(new Error('Default Edge control close failed.'), {
        code: 'DEFAULT_CONTROL_CLOSE_FAILED',
      })
    }
    process.stdout.write(`${JSON.stringify(readiness)}\n`)
    process.exitCode = 0
  } finally {
    if (channel) await channel.close()
    killRecordedChildren(hostWorkingRoot)
    rmSync(hostWorkingRoot, { recursive: true, force: true })
  }
} else if (mode === 'default-production-baseline-checkpoint') {
  const productionPlan = createEdgeTartAuthorityPlan('issue50-cli-harness', 'icon-issue50-cli-harness')
  let baselineRuns = 0
  let cleanupRuns = 0
  const channel = {
    async run(command) {
      if (command.includes('icon-edge-baseline')) {
        baselineRuns += 1
        if (baselineRuns !== 1) throw new Error('Default production baseline ran more than once.')
        return {
          status: 'failed',
          exitCode: 86,
          signal: null,
          stdout: '{"schemaVersion":1,"checkpoint":"macos-build"}\n',
          stderr: '',
          error: { code: 'REMOTE_EXIT', message: 'Remote command exited with 86.' },
        }
      }
      if (command.includes('icon-edge-cleanup')) {
        cleanupRuns += 1
        return { status: 'passed', exitCode: 0, signal: null, stdout: '', stderr: '' }
      }
      throw Object.assign(new Error('Default production baseline reached a forbidden external command.'), {
        code: 'DEFAULT_BASELINE_EXTERNAL_EFFECT_REACHED',
      })
    },
    async close() { return { status: 'passed', failures: [] } },
  }
  const operations = createDefaultEdgeTartTransportOperations(productionPlan, {
    establishHostOwnership() {
      throw Object.assign(new Error('Default production baseline reached host preparation.'), {
        code: 'DEFAULT_BASELINE_HOST_EFFECT_REACHED',
      })
    },
  })
  operations.prepareHost = async () => {}
  operations.openChannel = async () => channel
  operations.cleanupHost = async () => []
  process.exitCode = await executeEdgeTartTransportCli(
    productionPlan,
    operations,
  )
  if (baselineRuns !== 1 || cleanupRuns !== 1) process.exitCode = 2
} else if (mode === 'default-production-observability') {
  const productionPlan = createEdgeTartAuthorityPlan('issue47-cli-harness', 'icon-issue47-cli-harness')
  const externalEffects = {
    establishHostOwnership() {
      throw createSshPhaseError(
        'guest-baseline',
        {
          status: 'failed',
          exitCode: 1,
          signal: null,
          stdout: '',
          stderr: 'remote verifier rejected archive\n',
          error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
          command: 'raw-command-must-not-appear',
          credential: 'raw-credential-must-not-appear',
        },
        'GUEST_BASELINE_FAILED',
        'Clean guest baseline failed.',
      )
    },
  }
  process.exitCode = await executeEdgeTartTransportCli(
    productionPlan,
    createDefaultEdgeTartTransportOperations(productionPlan, externalEffects),
  )
} else if (mode === 'default-production-assembly') {
  if (createDefaultEdgeTartTransportOperations.length !== 2) {
    process.stderr.write('{"schemaVersion":1,"status":"failed","error":{"name":"EXTERNAL_EFFECTS_SEAM_MISSING","message":"Default production operations do not expose the defined external-effects seam."}}\n')
    process.exitCode = 1
  } else {
    const productionPlan = createEdgeTartAuthorityPlan('issue46-cli-harness', 'icon-issue46-cli-harness')
    const externalEffects = {
      establishHostOwnership(authorityPlan) {
        if (
          authorityPlan.hostWorkingRoot !== '/private/tmp/icon-edge-upload-issue46-cli-harness'
          || !Object.isFrozen(authorityPlan)
          || !Object.isFrozen(authorityPlan.rows)
          || validateEdgeTartTransportPlan(authorityPlan) !== authorityPlan
        ) {
          throw Object.assign(new Error('Default prepareHost received an invalid internal authority plan.'), {
            code: 'INTERNAL_AUTHORITY_PLAN_INVALID',
          })
        }
        throw Object.assign(new Error('Default prepareHost reached the first external effect.'), {
          code: 'DEFAULT_PREPARE_HOST_ENTERED',
        })
      },
    }
    process.exitCode = await executeEdgeTartTransportCli(
      productionPlan,
      createDefaultEdgeTartTransportOperations(productionPlan, externalEffects),
    )
  }
} else if (mode === 'missing-host-command') {
  try {
    await runOwnedHostCommand('/private/tmp/icon-definitely-missing-host-command', [])
    process.stdout.write('{"status":"unexpected-pass"}\n')
    process.exitCode = 2
  } catch (error) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    process.stdout.write(`${JSON.stringify({ status: 'failed', code: error.code, message: error.message })}\n`)
    process.exitCode = 0
  }
} else {
const channel = {
  async close() { return { status: 'passed', failures: [] } },
}
const operations = ['passed', 'lossy-success', 'missing-host-postflight'].includes(mode)
  ? {
      prepareHost: async () => {},
      openChannel: async () => channel,
      assertInitialGuest: async () => {},
      transportRow: async (row) => (mode !== 'lossy-success' && row.version === '149.0.4022.98'
        ? { version: row.version, ...finalEvidence }
        : { version: row.version }),
      cleanupGuest: async () => {},
      cleanupHost: async () => (mode === 'missing-host-postflight' ? [] : hostPostflight),
    }
  : {
      prepareHost: async () => {
        throw Object.assign(new Error('authority failed'), { code: 'AUTHORITY_FAILED' })
      },
      openChannel: async () => channel,
      assertInitialGuest: async () => {},
      transportRow: async () => {},
      cleanupGuest: async () => {},
      cleanupHost: async () => {},
    }

process.exitCode = await executeEdgeTartTransportCli(plan, operations)
}
