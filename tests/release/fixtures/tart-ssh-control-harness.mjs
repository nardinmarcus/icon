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

const defineScenario = (overrides = {}) => Object.freeze({
  sshpassTopology: false,
  masterMode: 'master',
  diagnostics: false,
  readinessSuccess: false,
  sessionMode: 'session-hang',
  connectReadyTimeoutMs: 1_000,
  closeTimeoutMs: 1_000,
  expectedCommandCode: 'SSH_COMMAND_TIMEOUT',
  expectedErrorCode: 'SSH_COMMAND_TIMEOUT',
  expectedMessage: 'Remote command exceeded its post-connect deadline.',
  closeTimeoutScenario: false,
  lifecycleScenario: false,
  preservePhase: false,
  ...overrides,
})

const SCENARIOS = Object.freeze({
  timeout: defineScenario(),
  'ready-success': defineScenario({ masterMode: 'launcher', readinessSuccess: true }),
  'sshpass-ready-success': defineScenario({ sshpassTopology: true, readinessSuccess: true }),
  'sshpass-diagnostic-ready-success': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic',
    diagnostics: true,
    readinessSuccess: true,
  }),
  'sshpass-diagnostic-auth-attempt-exit-255': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-auth-attempt-exit-255',
    diagnostics: true,
    expectedErrorCode: 'SSH_CHANNEL_LOST',
    preservePhase: 'direct',
  }),
  'sshpass-diagnostic-auth-exhausted-exit-255': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-auth-exhausted-exit-255',
    diagnostics: true,
    expectedErrorCode: 'SSH_CHANNEL_LOST',
    preservePhase: 'direct',
  }),
  'sshpass-diagnostic-incomplete-exit-255': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-incomplete-exit-255',
    diagnostics: true,
    expectedErrorCode: 'SSH_CHANNEL_LOST',
    preservePhase: 'direct',
  }),
  'sshpass-diagnostic-unsupported-exit-255': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-unsupported-exit-255',
    diagnostics: true,
    expectedErrorCode: 'SSH_CHANNEL_LOST',
    preservePhase: 'direct',
  }),
  'sshpass-diagnostic-unsupported-kill': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-unsupported-kill',
    diagnostics: true,
    connectReadyTimeoutMs: 80,
    expectedErrorCode: 'SSH_CONTROL_READY_TIMEOUT',
    expectedMessage: 'SSH control master did not become ready.',
    preservePhase: 'graph',
  }),
  'sshpass-diagnostic-invalid-kill': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-diagnostic-invalid-kill',
    diagnostics: true,
    connectReadyTimeoutMs: 80,
    expectedErrorCode: 'SSH_CONTROL_READY_TIMEOUT',
    expectedMessage: 'SSH control master did not become ready.',
    preservePhase: 'graph',
  }),
  'close-success-255': defineScenario({ masterMode: 'master-exit-255', readinessSuccess: true }),
  'sshpass-close-success-255': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-exit-255',
    readinessSuccess: true,
  }),
  'ready-timeout': defineScenario({
    masterMode: 'master-no-socket-late-term',
    connectReadyTimeoutMs: 80,
    expectedErrorCode: 'SSH_CONTROL_READY_TIMEOUT',
    expectedMessage: 'SSH control master did not become ready.',
    preservePhase: 'direct',
  }),
  'close-timeout': defineScenario({
    masterMode: 'master-ignore-exit',
    sessionMode: 'session-success',
    closeTimeoutMs: 100,
    expectedErrorCode: 'SSH_CONTROL_CLOSE_TIMEOUT',
    expectedMessage: 'SSH control master did not close within its graceful deadline.',
    closeTimeoutScenario: true,
    preservePhase: 'direct',
  }),
  'sshpass-close-timeout': defineScenario({
    sshpassTopology: true,
    masterMode: 'master-ignore-exit',
    sessionMode: 'session-success',
    closeTimeoutMs: 100,
    expectedErrorCode: 'SSH_CONTROL_CLOSE_TIMEOUT',
    expectedMessage: 'SSH control master did not close within its graceful deadline.',
    closeTimeoutScenario: true,
  }),
  'success-descendant': defineScenario({
    sessionMode: 'session-success-descendant',
    expectedCommandCode: 'SSH_PROCESS_GROUP_SURVIVED',
    expectedErrorCode: 'SSH_PROCESS_GROUP_SURVIVED',
    expectedMessage: 'Owned wrapper exited while a descendant survived.',
  }),
  'master-success-descendant': defineScenario({
    masterMode: 'master-success-descendant',
    sessionMode: 'session-success',
    expectedErrorCode: 'SSH_PROCESS_GROUP_SURVIVED',
    expectedMessage: 'Owned wrapper exited while a descendant survived.',
    lifecycleScenario: true,
  }),
  'control-success-descendant': defineScenario({
    sessionMode: 'session-success',
    expectedErrorCode: 'SSH_PROCESS_GROUP_SURVIVED',
    expectedMessage: 'Owned wrapper exited while a descendant survived.',
    lifecycleScenario: true,
  }),
})

try {
  if (!Object.hasOwn(SCENARIOS, scenario)) {
    throw fixedError('HarnessError', 'Unknown real-child scenario.')
  }
  const scenarioConfig = SCENARIOS[scenario]
  mkdirSync(root, { recursive: false, mode: 0o700 })
  const masterArgs = scenarioConfig.masterMode !== 'master-no-socket-late-term'
    ? [childScript, scenarioConfig.masterMode, socketPath, pidFile]
    : [childScript, scenarioConfig.masterMode, pidFile]
  const channel = await createTartSshControlChannel({
    controlRoot,
    controlPath: socketPath,
    master: scenarioConfig.sshpassTopology
      ? {
          executable: '/opt/homebrew/bin/sshpass',
          args: ['-e', process.execPath, ...masterArgs],
          env: { SSHPASS: 'fixture' },
        }
      : { executable: process.execPath, args: masterArgs, env: {} },
    ...(scenarioConfig.diagnostics
      ? {
          masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
          masterChildExecutable: process.execPath,
        }
      : {}),
    session: {
      executable: process.execPath,
      args: [childScript, scenarioConfig.sessionMode, pidFile],
      env: {},
    },
    control: {
      executable: process.execPath,
      args: [childScript, 'control', socketPath, scenario, pidFile],
      env: {},
    },
    connectReadyTimeoutMs: scenarioConfig.connectReadyTimeoutMs,
    commandTimeoutMs: 1_000,
    terminationGraceMs: 100,
    killReapTimeoutMs: 500,
    closeTimeoutMs: scenarioConfig.closeTimeoutMs,
    pollIntervalMs: 5,
  })
  activeChannel = channel
  for (const [signal, handler] of interruptHandlers) process.once(signal, handler)
  if (scenarioConfig.sshpassTopology) appendFileSync(pidFile, `${channel.readiness.launcherPid}\n`)
  if (scenarioConfig.readinessSuccess) {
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
  if (
    !scenarioConfig.closeTimeoutScenario
    && !scenarioConfig.lifecycleScenario
    && result.error?.code !== scenarioConfig.expectedCommandCode
  ) {
    throw fixedError('HarnessError', 'The real remote child did not time out.')
  }
  if (scenarioConfig.closeTimeoutScenario) {
    throw close.failures[0] ?? fixedError('HarnessError', 'Missing close timeout failure.')
  }
  if (scenarioConfig.lifecycleScenario) {
    const lifecycleFailure = close.failures.find(({ code }) => code === 'SSH_PROCESS_GROUP_SURVIVED')
    throw lifecycleFailure ?? fixedError('HarnessError', 'Missing residual process-group failure.')
  }
  if (close.status !== 'passed') {
    throw fixedError('HarnessError', 'The real control master did not close cleanly.')
  }
  throw fixedError(
    scenarioConfig.expectedCommandCode,
    scenarioConfig.expectedCommandCode === 'SSH_PROCESS_GROUP_SURVIVED'
      ? 'Remote wrapper exited while an owned descendant survived.'
      : 'Remote command exceeded its post-connect deadline.',
  )
  }
} catch (error) {
  const scenarioConfig = Object.hasOwn(SCENARIOS, scenario) ? SCENARIOS[scenario] : null
  const expected = scenarioConfig?.expectedErrorCode
  const recognized = scenarioConfig
    && !scenarioConfig.readinessSuccess
    && (error?.code === expected || error?.name === expected)
  const preserveSshPhase = recognized
    && scenarioConfig.preservePhase
    && (
      error?.cause?.name === 'SSH_PHASE_RESULT'
      || scenarioConfig.preservePhase === 'graph'
    )
  const normalized = recognized && !preserveSshPhase
    ? fixedError(expected, scenarioConfig.expectedMessage)
    : error
  process.stderr.write(formatCliErrorEnvelope(normalized))
  process.exitCode = 1
}
