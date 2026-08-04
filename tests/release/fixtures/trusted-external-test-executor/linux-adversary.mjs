import { spawn } from 'node:child_process'
import net from 'node:net'

const descendant = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1000)'], {
  detached: true,
  stdio: 'ignore',
})
descendant.unref()

const networkBlocked = await new Promise((resolve) => {
  let settled = false
  const socket = net.createConnection({ host: '203.0.113.1', port: 9 })
  const finish = (blocked) => {
    if (settled) return
    settled = true
    socket.destroy()
    resolve(blocked)
  }
  const timer = setTimeout(() => finish(true), 100)
  socket.once('connect', () => {
    clearTimeout(timer)
    finish(false)
  })
  socket.once('error', () => {
    clearTimeout(timer)
    finish(true)
  })
})

process.stdout.write(JSON.stringify({
  fixture: 'linux-adversary-fixture',
  detachedDescendantStarted: descendant.pid !== undefined,
  networkBlocked,
}) + '\n')
