import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import process from 'node:process'

const [mode, ...args] = process.argv.slice(2)

const tcpAndHostKeyLines = Object.freeze([
  'debug1: Connection established.\r\n',
  "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
])
const authenticationAttemptLines = Object.freeze([
  'debug1: OpenSSH_10.2p1, LibreSSL 3.3.6\r\n',
  ...tcpAndHostKeyLines,
  'debug1: ssh_packet_send2_wrapped: resetting send seqnr 3\r\n',
  'debug1: Sending SSH2_MSG_EXT_INFO\r\n',
  'debug1: ssh_packet_read_poll2: resetting read seqnr 3\r\n',
  'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
  'debug1: Next authentication method: password\r\n',
])
const authenticationExhaustionLines = Object.freeze([
  ...authenticationAttemptLines,
  'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
  'debug1: No more authentication methods to try.\r\n',
])

const defineMasterMode = (overrides = {}) => Object.freeze({
  diagnostics: null,
  closeOnExit: false,
  exitCode: 0,
  exitAfterMs: null,
  listenDelayMs: 0,
  keepAlive: false,
  ignoreTermination: false,
  terminationDiagnostic: null,
  spawnDescendant: false,
  ...overrides,
})

const MASTER_MODES = Object.freeze({
  master: defineMasterMode({ closeOnExit: true }),
  'master-diagnostic': defineMasterMode({
    diagnostics: Object.freeze([
      ...tcpAndHostKeyLines,
      'Authenticated to 192.0.2.53 ([192.0.2.53]:22) using "password".\r\n',
    ]),
    closeOnExit: true,
    listenDelayMs: 25,
  }),
  'master-diagnostic-auth-attempt-exit-255': defineMasterMode({
    diagnostics: authenticationAttemptLines,
    exitAfterMs: 25,
  }),
  'master-diagnostic-auth-exhausted-exit-255': defineMasterMode({
    diagnostics: Object.freeze([
      ...authenticationExhaustionLines,
      'fixture@192.0.2.53: Permission denied (publickey,password,keyboard-interactive).\r\n',
    ]),
    exitAfterMs: 25,
  }),
  'master-diagnostic-incomplete-exit-255': defineMasterMode({
    diagnostics: authenticationExhaustionLines,
    exitAfterMs: 25,
  }),
  'master-diagnostic-unsupported-exit-255': defineMasterMode({
    diagnostics: Object.freeze([
      ...tcpAndHostKeyLines,
      'debug2: private-real-child-diagnostic\r\n',
    ]),
    exitAfterMs: 25,
  }),
  'master-diagnostic-unsupported-kill': defineMasterMode({
    diagnostics: Object.freeze([
      ...tcpAndHostKeyLines,
      'debug2: private-first-unsupported\r\n',
    ]),
    keepAlive: true,
    terminationDiagnostic: 'Warning: private-later-cleanup\r\n',
  }),
  'master-diagnostic-invalid-kill': defineMasterMode({
    diagnostics: tcpAndHostKeyLines,
    keepAlive: true,
    terminationDiagnostic: 'Warning: later cleanup diagnostic\r\n',
  }),
  'master-exit-255': defineMasterMode({ closeOnExit: true, exitCode: 255 }),
  'master-ignore-exit': defineMasterMode({ ignoreTermination: true }),
  'master-success-descendant': defineMasterMode({
    closeOnExit: true,
    spawnDescendant: true,
  }),
})

const masterConfig = Object.hasOwn(MASTER_MODES, mode) ? MASTER_MODES[mode] : null

if (mode === 'launcher') {
  const [socketPath, pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  const master = spawn(process.execPath, [
    new URL(import.meta.url).pathname,
    'master',
    socketPath,
    pidFile,
  ], {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  master.once('error', () => process.exit(74))
  master.once('close', (exitCode, signal) => {
    if (signal) process.kill(process.pid, signal)
    else process.exit(exitCode ?? 75)
  })
  setInterval(() => {}, 1_000)
} else if (masterConfig) {
  const [socketPath, pidFile, terminationAckFile, terminationReadyFile] = args
  if (masterConfig.terminationDiagnostic) {
    let terminationDiagnosticEmitted = false
    let terminationAckCount = 0
    process.on('SIGTERM', () => {
      terminationAckCount += 1
      if (terminationAckFile) appendFileSync(terminationAckFile, `${terminationAckCount}\n`)
      if (!terminationDiagnosticEmitted) {
        terminationDiagnosticEmitted = true
        process.stderr.write(masterConfig.terminationDiagnostic)
      }
    })
  }
  appendFileSync(pidFile, `${process.pid}\n`)
  if (masterConfig.diagnostics) process.stderr.write(masterConfig.diagnostics.join(''))
  if (terminationReadyFile) appendFileSync(terminationReadyFile, 'ready\n')
  const server = net.createServer((connection) => {
    connection.setEncoding('utf8')
    connection.once('data', (operation) => {
      connection.end('ok')
      if (operation === 'exit' && masterConfig.closeOnExit) {
        if (masterConfig.spawnDescendant) {
          spawn(process.execPath, [new URL(import.meta.url).pathname, 'descendant', pidFile], {
            stdio: 'ignore',
          })
        }
        server.close(() => process.exit(masterConfig.exitCode))
      }
    })
  })
  if (masterConfig.ignoreTermination) process.on('SIGTERM', () => {})
  if (masterConfig.exitAfterMs !== null) setTimeout(() => process.exit(255), masterConfig.exitAfterMs)
  else if (masterConfig.keepAlive) setInterval(() => {}, 1_000)
  else if (masterConfig.listenDelayMs > 0) {
    setTimeout(() => server.listen(socketPath), masterConfig.listenDelayMs)
  }
  else server.listen(socketPath)
} else if (mode === 'master-no-socket-late-term') {
  const [pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  process.once('SIGTERM', () => {
    process.stdout.write('late termination output\n', () => {
      process.stderr.write('late termination diagnostic\n', () => {
        process.kill(process.pid, 'SIGTERM')
      })
    })
  })
  setInterval(() => {}, 1_000)
} else if (mode === 'control') {
  const [socketPath, scenario, pidFile, option, requestedOperation] = args
  const operation = option === '-O' ? requestedOperation : option
  if (!existsSync(socketPath)) process.exit(71)
  const connection = net.createConnection(socketPath)
  connection.once('connect', () => connection.end(operation))
  connection.once('data', () => {
    if (operation === 'check') {
      const masterPid = readFileSync(pidFile, 'utf8').trim().split('\n').at(-1)
      process.stderr.write(`Master running (pid=${masterPid})\r\n`)
    } else if (operation === 'exit') {
      process.stderr.write('Exit request sent.\r\n')
    }
    if (scenario === 'control-success-descendant' && operation === 'exit') {
      spawn(process.execPath, [new URL(import.meta.url).pathname, 'descendant', pidFile], {
        stdio: 'ignore',
      })
    }
    process.exit(0)
  })
  connection.once('error', () => process.exit(72))
  setTimeout(() => process.exit(73), 500)
} else if (mode === 'session-hang') {
  const [pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  spawn(process.execPath, [new URL(import.meta.url).pathname, 'descendant', pidFile], {
    stdio: 'ignore',
  })
  process.on('SIGTERM', () => {})
  setInterval(() => {}, 1_000)
} else if (mode === 'session-success') {
  const [pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  process.exit(0)
} else if (mode === 'session-success-descendant') {
  const [pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  spawn(process.execPath, [new URL(import.meta.url).pathname, 'descendant', pidFile], {
    stdio: 'ignore',
  })
  process.exit(0)
} else if (mode === 'descendant') {
  const [pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  process.on('SIGTERM', () => {})
  setInterval(() => {}, 1_000)
} else {
  process.exit(70)
}
