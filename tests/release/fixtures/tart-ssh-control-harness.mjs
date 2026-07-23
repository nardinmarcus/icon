import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { formatCliErrorEnvelope } from '../../../scripts/cli-error.mjs'
import { createTartSshControlChannel } from '../../../scripts/tart-ssh-control.mjs'

const scenario = process.argv[2]
const root = process.argv[3]
const childScript = new URL('./tart-ssh-child.mjs', import.meta.url).pathname
const controlRoot = path.join(root, 'control')
const socketPath = path.join(controlRoot, 'control.sock')
const pidFile = path.join(root, 'pids')

function fixedError(name, message) {
  const error = new Error(message)
  error.name = name
  Object.defineProperty(error, 'stack', {
    configurable: true,
    enumerable: false,
    value: `${name}: ${message}\n    at tart-ssh-control-harness`,
    writable: true,
  })
  return error
}

mkdirSync(root, { recursive: false, mode: 0o700 })

let interrupted = null
let interruptExitCode = null
let activeChannel = null
const interruptHandlers = new Map([
  ['SIGINT', () => {
    interruptExitCode ??= 130
    interrupted ??= activeChannel.close()
    interrupted.then(() => process.exit(interruptExitCode), () => process.exit(interruptExitCode))
  }],
  ['SIGTERM', () => {
    interruptExitCode ??= 143
    interrupted ??= activeChannel.close()
    interrupted.then(() => process.exit(interruptExitCode), () => process.exit(interruptExitCode))
  }],
])

try {
  const sshpassTopology = scenario === 'sshpass-ready-success'
    || scenario === 'sshpass-diagnostic-ready-success'
    || scenario === 'sshpass-diagnostic-auth-attempt-exit-255'
    || scenario === 'sshpass-diagnostic-auth-exhausted-exit-255'
    || scenario === 'sshpass-close-success-255'
    || scenario === 'sshpass-close-timeout'
  const masterMode = ({
    'sshpass-diagnostic-ready-success': 'master-diagnostic',
    'sshpass-diagnostic-auth-attempt-exit-255': 'master-diagnostic-auth-attempt-exit-255',
    'sshpass-diagnostic-auth-exhausted-exit-255': 'master-diagnostic-auth-exhausted-exit-255',
    'ready-success': 'launcher',
    'ready-timeout': 'master-no-socket-late-term',
    'close-success-255': 'master-exit-255',
    'sshpass-close-success-255': 'master-exit-255',
    'close-timeout': 'master-ignore-exit',
    'sshpass-close-timeout': 'master-ignore-exit',
    'master-success-descendant': 'master-success-descendant',
  })[scenario] ?? 'master'
  const masterArgs = masterMode !== 'master-no-socket-late-term'
    ? [childScript, masterMode, socketPath, pidFile]
    : [childScript, masterMode, pidFile]
  const channel = await createTartSshControlChannel({
    controlRoot,
    controlPath: socketPath,
    master: sshpassTopology
      ? {
          executable: '/opt/homebrew/bin/sshpass',
          args: ['-e', process.execPath, ...masterArgs],
          env: { SSHPASS: 'fixture' },
        }
      : { executable: process.execPath, args: masterArgs, env: {} },
    ...([
      'sshpass-diagnostic-ready-success',
      'sshpass-diagnostic-auth-attempt-exit-255',
      'sshpass-diagnostic-auth-exhausted-exit-255',
    ].includes(scenario)
      ? {
          masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
          masterChildExecutable: process.execPath,
        }
      : {}),
    session: {
      executable: process.execPath,
      args: [
        childScript,
        scenario === 'close-timeout'
          || scenario === 'sshpass-close-timeout'
          || scenario === 'master-success-descendant'
          || scenario === 'control-success-descendant'
          ? 'session-success'
          : (scenario === 'success-descendant' ? 'session-success-descendant' : 'session-hang'),
        pidFile,
      ],
      env: {},
    },
    control: {
      executable: process.execPath,
      args: [childScript, 'control', socketPath, scenario, pidFile],
      env: {},
    },
    connectReadyTimeoutMs: scenario === 'ready-timeout' ? 80 : 1_000,
    commandTimeoutMs: 1_000,
    terminationGraceMs: 100,
    killReapTimeoutMs: 500,
    closeTimeoutMs: scenario === 'close-timeout' || scenario === 'sshpass-close-timeout'
      ? 100
      : 1_000,
    pollIntervalMs: 5,
  })
  activeChannel = channel
  for (const [signal, handler] of interruptHandlers) process.once(signal, handler)
  if (sshpassTopology) appendFileSync(pidFile, `${channel.readiness.launcherPid}\n`)
  if (
    scenario === 'ready-success'
    || scenario === 'sshpass-ready-success'
    || scenario === 'sshpass-diagnostic-ready-success'
    || scenario === 'close-success-255'
    || scenario === 'sshpass-close-success-255'
  ) {
    const readiness = channel.readiness
    const close = await channel.close()
    if (close.status !== 'passed') {
      throw close.failures[0] ?? fixedError('HarnessError', 'The real control master did not close cleanly.')
    }
    process.stdout.write(`${JSON.stringify(readiness)}\n`)
    process.exitCode = 0
  } else {
  const result = await channel.run('ignored-command')
  if (interrupted) {
    await interrupted
    process.exit(interruptExitCode)
  }
  const close = await channel.close()
  const expectedCommandCode = scenario === 'success-descendant'
    ? 'SSH_PROCESS_GROUP_SURVIVED'
    : 'SSH_COMMAND_TIMEOUT'
  const lifecycleScenario = scenario === 'master-success-descendant'
    || scenario === 'control-success-descendant'
  if (
    !['close-timeout', 'sshpass-close-timeout'].includes(scenario)
    && !lifecycleScenario
    && result.error?.code !== expectedCommandCode
  ) {
    throw fixedError('HarnessError', 'The real remote child did not time out.')
  }
  if (scenario === 'close-timeout' || scenario === 'sshpass-close-timeout') {
    throw close.failures[0] ?? fixedError('HarnessError', 'Missing close timeout failure.')
  }
  if (lifecycleScenario) {
    const lifecycleFailure = close.failures.find(({ code }) => code === 'SSH_PROCESS_GROUP_SURVIVED')
    throw lifecycleFailure ?? fixedError('HarnessError', 'Missing residual process-group failure.')
  }
  if (close.status !== 'passed') {
    throw fixedError('HarnessError', 'The real control master did not close cleanly.')
  }
  throw fixedError(
    expectedCommandCode,
    scenario === 'success-descendant'
      ? 'Remote wrapper exited while an owned descendant survived.'
      : 'Remote command exceeded its post-connect deadline.',
  )
  }
} catch (error) {
  const expected = scenario === 'ready-timeout'
    ? 'SSH_CONTROL_READY_TIMEOUT'
    : (scenario === 'sshpass-diagnostic-auth-attempt-exit-255'
      || scenario === 'sshpass-diagnostic-auth-exhausted-exit-255'
      ? 'SSH_CHANNEL_LOST'
    : (scenario === 'close-timeout' || scenario === 'sshpass-close-timeout'
        ? 'SSH_CONTROL_CLOSE_TIMEOUT'
        : (scenario === 'success-descendant'
            || scenario === 'master-success-descendant'
            || scenario === 'control-success-descendant'
            ? 'SSH_PROCESS_GROUP_SURVIVED'
            : 'SSH_COMMAND_TIMEOUT')))
  const recognized = scenario !== 'ready-success'
    && scenario !== 'sshpass-ready-success'
    && scenario !== 'sshpass-diagnostic-ready-success'
    && scenario !== 'close-success-255'
    && scenario !== 'sshpass-close-success-255'
    && (error?.code === expected || error?.name === expected)
  const preserveSshPhase = recognized
    && [
      'ready-timeout',
      'close-timeout',
      'sshpass-diagnostic-auth-attempt-exit-255',
      'sshpass-diagnostic-auth-exhausted-exit-255',
    ].includes(scenario)
    && error?.cause?.name === 'SSH_PHASE_RESULT'
  const normalized = recognized && !preserveSshPhase
    ? fixedError(expected, scenario === 'ready-timeout'
      ? 'SSH control master did not become ready.'
      : (scenario === 'close-timeout'
          ? 'SSH control master did not close within its graceful deadline.'
          : (scenario === 'success-descendant'
              || scenario === 'master-success-descendant'
              || scenario === 'control-success-descendant'
              ? 'Owned wrapper exited while a descendant survived.'
              : 'Remote command exceeded its post-connect deadline.')))
    : error
  process.stderr.write(formatCliErrorEnvelope(normalized))
  process.exitCode = 1
}
