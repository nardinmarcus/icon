import { mkdirSync } from 'node:fs'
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

try {
  const masterMode = scenario === 'ready-timeout'
    ? 'master-no-socket-late-term'
    : (scenario === 'close-timeout'
        ? 'master-ignore-exit'
        : (scenario === 'master-success-descendant' ? 'master-success-descendant' : 'master'))
  const masterArgs = masterMode !== 'master-no-socket-late-term'
    ? [childScript, masterMode, socketPath, pidFile]
    : [childScript, masterMode, pidFile]
  const channel = await createTartSshControlChannel({
    controlRoot,
    controlPath: socketPath,
    master: { executable: process.execPath, args: masterArgs, env: {} },
    session: {
      executable: process.execPath,
      args: [
        childScript,
        scenario === 'close-timeout'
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
    closeTimeoutMs: scenario === 'close-timeout' ? 100 : 1_000,
    pollIntervalMs: 5,
  })
  if (scenario === 'ready-success') {
    const readiness = channel.readiness
    const close = await channel.close()
    if (close.status !== 'passed') {
      throw close.failures[0] ?? fixedError('HarnessError', 'The real control master did not close cleanly.')
    }
    process.stdout.write(`${JSON.stringify(readiness)}\n`)
    process.exitCode = 0
  } else {
  const result = await channel.run('ignored-command')
  const close = await channel.close()
  const expectedCommandCode = scenario === 'success-descendant'
    ? 'SSH_PROCESS_GROUP_SURVIVED'
    : 'SSH_COMMAND_TIMEOUT'
  const lifecycleScenario = scenario === 'master-success-descendant'
    || scenario === 'control-success-descendant'
  if (scenario !== 'close-timeout' && !lifecycleScenario && result.error?.code !== expectedCommandCode) {
    throw fixedError('HarnessError', 'The real remote child did not time out.')
  }
  if (scenario === 'close-timeout') {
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
    : (scenario === 'close-timeout'
        ? 'SSH_CONTROL_CLOSE_TIMEOUT'
        : (scenario === 'success-descendant'
            || scenario === 'master-success-descendant'
            || scenario === 'control-success-descendant'
            ? 'SSH_PROCESS_GROUP_SURVIVED'
            : 'SSH_COMMAND_TIMEOUT'))
  const recognized = scenario !== 'ready-success' && (error?.code === expected || error?.name === expected)
  const preserveSshPhase = recognized
    && ['ready-timeout', 'close-timeout'].includes(scenario)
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
