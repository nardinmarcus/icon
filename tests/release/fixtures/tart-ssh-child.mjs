import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import process from 'node:process'

const [mode, ...args] = process.argv.slice(2)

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
} else if (
  mode === 'master'
  || mode === 'master-diagnostic'
  || mode === 'master-diagnostic-auth-attempt-exit-255'
  || mode === 'master-diagnostic-auth-exhausted-exit-255'
  || mode === 'master-exit-255'
  || mode === 'master-ignore-exit'
  || mode === 'master-success-descendant'
) {
  const [socketPath, pidFile] = args
  appendFileSync(pidFile, `${process.pid}\n`)
  const diagnosticMaster = mode === 'master-diagnostic'
  const terminalDiagnostic = mode === 'master-diagnostic-auth-attempt-exit-255'
    || mode === 'master-diagnostic-auth-exhausted-exit-255'
  if (diagnosticMaster) {
    process.stderr.write([
      'debug1: Connection established.\r\n',
      "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
      'Authenticated to 192.0.2.53 ([192.0.2.53]:22) using "password".\r\n',
    ].join(''))
  }
  if (terminalDiagnostic) {
    const lines = [
      'debug1: Connection established.\r\n',
      "debug1: Host '192.0.2.53' is known and matches the ED25519 host key.\r\n",
      'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
      'debug1: Next authentication method: password\r\n',
    ]
    if (mode === 'master-diagnostic-auth-exhausted-exit-255') {
      lines.push(
        'debug1: Authentications that can continue: publickey,password,keyboard-interactive\r\n',
        'debug1: No more authentication methods to try.\r\n',
        'fixture@192.0.2.53: Permission denied (publickey,password,keyboard-interactive).\r\n',
      )
    }
    process.stderr.write(lines.join(''))
  }
  const server = net.createServer((connection) => {
    connection.setEncoding('utf8')
    connection.once('data', (operation) => {
      connection.end('ok')
      if (
        operation === 'exit'
        && (
          mode === 'master'
          || mode === 'master-diagnostic'
          || mode === 'master-exit-255'
          || mode === 'master-success-descendant'
        )
      ) {
        if (mode === 'master-success-descendant') {
          spawn(process.execPath, [new URL(import.meta.url).pathname, 'descendant', pidFile], {
            stdio: 'ignore',
          })
        }
        server.close(() => process.exit(mode === 'master-exit-255' ? 255 : 0))
      }
    })
  })
  if (mode === 'master-ignore-exit') process.on('SIGTERM', () => {})
  if (terminalDiagnostic) setTimeout(() => process.exit(255), 25)
  else if (diagnosticMaster) setTimeout(() => server.listen(socketPath), 25)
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
