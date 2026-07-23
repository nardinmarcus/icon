import process from 'node:process'
import {
  CLI_ERROR_LIMITS,
  createSshPhaseError,
  formatCliErrorEnvelope,
} from '../../../scripts/cli-error.mjs'

function defineFixedStack(error, stack) {
  Object.defineProperty(error, 'stack', {
    configurable: true,
    enumerable: false,
    value: stack,
    writable: true,
  })
  return error
}

function fixedError(name, message, options = {}) {
  const error = new Error(message, options)
  error.name = name
  defineFixedStack(error, `${name}: ${message}\n    at checked-in-cli-error-harness`)
  return error
}

function orderedFailure() {
  const primary = fixedError('TransportError', 'primary transport failed', {
    cause: fixedError('SocketError', 'socket closed'),
  })
  const guest = new AggregateError([
    fixedError('GuestUnmountError', 'guest unmount failed'),
    fixedError('GuestRemovalError', 'guest removal failed'),
  ], 'guest cleanup failed')
  defineFixedStack(guest, 'AggregateError: guest cleanup failed\n    at checked-in-cli-error-harness')
  const host = fixedError('HostCleanupError', 'host cleanup failed')
  const outer = new AggregateError(
    [primary, guest, host],
    'Edge transport and cleanup failed',
    { cause: fixedError('TransactionError', 'transaction failed closed') },
  )
  defineFixedStack(outer, 'AggregateError: Edge transport and cleanup failed\n    at checked-in-cli-error-harness')
  return outer
}

function cycleFailure() {
  const error = fixedError('CycleError', 'cycle failed')
  error.cause = error
  return error
}

function depthFailure() {
  let error = fixedError('DepthError', `depth-${CLI_ERROR_LIMITS.maxDepth + 4}`)
  for (let depth = CLI_ERROR_LIMITS.maxDepth + 3; depth >= 0; depth -= 1) {
    error = fixedError('DepthError', `depth-${depth}`, { cause: error })
  }
  return error
}

function childCountFailure() {
  return new AggregateError(
    Array.from(
      { length: CLI_ERROR_LIMITS.maxAggregateErrors + 3 },
      (_, index) => fixedError('ChildError', `child-${index}`),
    ),
    'too many cleanup failures',
  )
}

function nodeCountFailure() {
  return new AggregateError(
    Array.from({ length: 8 }, (_, group) => new AggregateError(
      Array.from({ length: 12 }, (_, child) => fixedError('NodeError', `node-${group}-${child}`)),
      `group-${group}`,
    )),
    'too many graph nodes',
  )
}

function nonErrorAndSecretFailure() {
  const secretObject = {
    credential: 'credential-must-not-appear',
    environment: 'environment-must-not-appear',
    archiveBytes: 'archive-bytes-must-not-appear',
    browserPayload: 'browser-payload-must-not-appear',
    candidateEvidence: 'candidate-evidence-must-not-appear',
  }
  Object.defineProperty(secretObject, 'throwingSecretGetter', {
    enumerable: true,
    get() {
      throw new Error('arbitrary enumerable getters must not run')
    },
  })
  const outer = new AggregateError(
    ['plain failure', 42, true, null, undefined, 7n, secretObject],
    'safe outer message',
  )
  outer.credential = 'credential-must-not-appear'
  outer.environment = 'environment-must-not-appear'
  outer.archiveBytes = 'archive-bytes-must-not-appear'
  outer.browserPayload = 'browser-payload-must-not-appear'
  outer.candidateEvidence = 'candidate-evidence-must-not-appear'
  Object.defineProperty(outer, 'throwingSecretGetter', {
    enumerable: true,
    get() {
      throw new Error('arbitrary enumerable getters must not run')
    },
  })
  const hostileStack = fixedError('HostileStackError', 'safe message')
  Object.defineProperty(hostileStack, 'stack', {
    configurable: true,
    enumerable: false,
    get() {
      return 'stack-getter-secret-must-not-appear'
    },
  })
  outer.errors.push(hostileStack)
  return outer
}

function proxyErrorsFailure() {
  const error = new AggregateError([], 'proxy errors must fail closed')
  defineFixedStack(error, 'AggregateError: proxy errors must fail closed')
  Object.defineProperty(error, 'errors', {
    configurable: true,
    enumerable: false,
    value: new Proxy([], {
      get(target, key, receiver) {
        if (key === 'length') {
          throw new Error('proxy-length-secret-must-not-appear')
        }
        return Reflect.get(target, key, receiver)
      },
      getOwnPropertyDescriptor(target, key) {
        if (key === 'length') {
          throw new Error('proxy-length-secret-must-not-appear')
        }
        return Reflect.getOwnPropertyDescriptor(target, key)
      },
    }),
    writable: true,
  })
  return error
}

function transparentProxyErrorsFailure() {
  const error = defineFixedStack(
    new AggregateError([], 'transparent proxy errors must fail closed'),
    'AggregateError: transparent proxy errors must fail closed',
  )
  error.errors = new Proxy([fixedError('InjectedError', 'must not be traversed')], {})
  return error
}

function revokedProxyErrorsFailure() {
  const error = defineFixedStack(
    new AggregateError([], 'revoked proxy errors must fail closed'),
    'AggregateError: revoked proxy errors must fail closed',
  )
  const revocable = Proxy.revocable([], {})
  error.errors = revocable.proxy
  revocable.revoke()
  return error
}

function sshPhaseSecurityFailure() {
  const lifecycleCleanup = {
    status: 'failed',
    error: { code: 'SSH_PROCESS_GROUP_SURVIVED', message: 'descendant survived' },
    failures: [{ code: 'SSH_PIPE_ABORT_REAP_TIMEOUT', message: 'pipe survived' }],
    command: 'lifecycle-command-must-not-appear',
    credential: 'lifecycle-credential-must-not-appear',
    termination: {
      status: 'failed',
      failures: new Proxy([{ code: 'PROXY_FAILURE', message: 'proxy-failure-must-not-appear' }], {
        getOwnPropertyDescriptor() { throw new Error('phase-proxy-trap-must-not-run') },
      }),
    },
  }
  Object.defineProperty(lifecycleCleanup, 'hostPath', {
    enumerable: true,
    get() { throw new Error('lifecycle-getter-must-not-run') },
  })
  const result = {
    status: 'failed',
    exitCode: 1,
    signal: null,
    stdout: '',
    stderr: `exact remote stderr\n${'x'.repeat(CLI_ERROR_LIMITS.maxStringLength)}`,
    error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
    lifecycleCleanup,
    command: 'raw-command-must-not-appear',
    args: ['raw-args-must-not-appear'],
    credential: 'raw-credential-must-not-appear',
    hostPath: '/private/tmp/raw-host-path-must-not-appear',
  }
  Object.defineProperty(result, 'config', {
    enumerable: true,
    get() { throw new Error('result-getter-must-not-run') },
  })
  return createSshPhaseError(
    'guest-baseline',
    result,
    'GUEST_BASELINE_FAILED',
    'Clean guest baseline failed.',
  )
}

const scenarios = {
  ordered: orderedFailure,
  cycle: cycleFailure,
  depth: depthFailure,
  'child-count': childCountFailure,
  'node-count': nodeCountFailure,
  secrets: nonErrorAndSecretFailure,
  'proxy-errors': proxyErrorsFailure,
  'transparent-proxy-errors': transparentProxyErrorsFailure,
  'revoked-proxy-errors': revokedProxyErrorsFailure,
  'ssh-phase-security': sshPhaseSecurityFailure,
}

try {
  const createFailure = scenarios[process.argv[2]]
  if (!createFailure) throw new Error('Unknown CLI error harness scenario.')
  throw createFailure()
} catch (error) {
  process.stderr.write(formatCliErrorEnvelope(error))
  process.exitCode = 1
}
