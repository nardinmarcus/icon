import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { connect as connectTcp, createServer as createTcpServer } from 'node:net'
import test from 'node:test'
import { startWebKitConnectProxy } from './helpers/connect-proxy.ts'

const frozenOrigin = new URL('https://frozen-deployment.example')

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  return address.port
}

async function closeServer(server) {
  if (!server.listening) return
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
}

async function openSocket(port) {
  const socket = connectTcp({ host: '127.0.0.1', port })
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })
  return socket
}

function readUntil(socket, marker) {
  return new Promise((resolve, reject) => {
    let bytes = Buffer.alloc(0)
    const onData = (chunk) => {
      bytes = Buffer.concat([bytes, chunk])
      if (!bytes.includes(marker)) return
      cleanup()
      resolve(bytes)
    }
    const onError = (error) => {
      cleanup()
      reject(error)
    }
    const onClose = () => {
      cleanup()
      reject(new Error(`Socket closed before ${JSON.stringify(marker)}.`))
    }
    const cleanup = () => {
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('close', onClose)
    }
    socket.on('data', onData)
    socket.once('error', onError)
    socket.once('close', onClose)
  })
}

async function requestProxy(port, request, marker = '\r\n\r\n') {
  const socket = await openSocket(port)
  const response = readUntil(socket, marker)
  socket.write(request)
  return { socket, response: await response }
}

async function waitForClose(socket) {
  if (socket.destroyed) return
  await new Promise((resolve) => socket.once('close', resolve))
}

test('allows only the frozen deployment CONNECT authority and forwards the online tunnel opaquely', async (context) => {
  const upstream = createTcpServer((socket) => socket.on('data', (bytes) => socket.write(bytes)))
  const upstreamPort = await listen(upstream)
  context.after(() => closeServer(upstream))
  const dialed = []
  const proxy = await startWebKitConnectProxy(frozenOrigin, {
    connectUpstream({ host, port }) {
      dialed.push({ host, port })
      return connectTcp({ host: '127.0.0.1', port: upstreamPort })
    },
  })
  context.after(() => proxy.close())

  const denied = await requestProxy(
    proxy.port,
    'CONNECT other.example:443 HTTP/1.1\r\nHost: other.example:443\r\n\r\n',
  )
  assert.match(denied.response.toString('latin1'), /^HTTP\/1\.1 403 Forbidden/)
  denied.socket.destroy()
  const directHttp = await requestProxy(
    proxy.port,
    'GET http://frozen-deployment.example/ HTTP/1.1\r\nHost: frozen-deployment.example\r\nConnection: close\r\n\r\n',
  )
  assert.match(directHttp.response.toString('latin1'), /^HTTP\/1\.1 403 Forbidden/)
  directHttp.socket.destroy()

  const allowed = await requestProxy(
    proxy.port,
    'CONNECT frozen-deployment.example:443 HTTP/1.1\r\nHost: frozen-deployment.example:443\r\n\r\n',
  )
  assert.match(allowed.response.toString('latin1'), /^HTTP\/1\.1 200 Connection Established/)
  const echoed = readUntil(allowed.socket, 'opaque-payload')
  allowed.socket.write('opaque-payload')
  assert.equal((await echoed).toString(), 'opaque-payload')

  assert.deepEqual(dialed, [{ host: 'frozen-deployment.example', port: 443 }])
  assert.deepEqual(proxy.snapshot(), {
    state: 'online',
    acceptedConnects: 1,
    rejectedAttempts: 2,
    rejectedConnects: 1,
    rejectedHttpRequests: 1,
    activeTunnels: 1,
    tunnelsClosedAtCutoff: 0,
    postCutoff: {
      attempts: 0,
      successfulUpstreamConnections: 0,
      forwardedOriginBytes: 0,
    },
  })
  allowed.socket.destroy()
})

test('cutoff destroys tunnels and rejects local retries without allowing upstream fallback bytes', async (context) => {
  const upstreamSocket = Promise.withResolvers()
  let upstreamConnections = 0
  let upstreamBytes = 0
  const upstream = createTcpServer((socket) => {
    upstreamConnections += 1
    upstreamSocket.resolve(socket)
    socket.on('data', (bytes) => { upstreamBytes += bytes.byteLength })
  })
  const upstreamPort = await listen(upstream)
  context.after(() => closeServer(upstream))
  let dialAttempts = 0
  const proxy = await startWebKitConnectProxy(frozenOrigin, {
    connectUpstream: () => {
      dialAttempts += 1
      return connectTcp({ host: '127.0.0.1', port: upstreamPort })
    },
  })
  context.after(() => proxy.close())
  const tunnel = await requestProxy(
    proxy.port,
    'CONNECT frozen-deployment.example:443 HTTP/1.1\r\nHost: frozen-deployment.example:443\r\n\r\n',
  )
  assert.match(tunnel.response.toString('latin1'), /^HTTP\/1\.1 200 Connection Established/)
  const remote = await upstreamSocket.promise
  const clientClosed = waitForClose(tunnel.socket)
  const remoteClosed = waitForClose(remote)

  proxy.cutoff()
  await Promise.all([clientClosed, remoteClosed])
  const upstreamBytesAtCutoff = upstreamBytes
  assert.equal(upstreamConnections, 1)
  assert.equal(dialAttempts, 1)

  const deniedConnect = await requestProxy(
    proxy.port,
    'CONNECT frozen-deployment.example:443 HTTP/1.1\r\nHost: frozen-deployment.example:443\r\n\r\n',
  )
  assert.match(deniedConnect.response.toString('latin1'), /^HTTP\/1\.1 503 Service Unavailable/)
  deniedConnect.socket.destroy()
  const deniedHttp = await requestProxy(
    proxy.port,
    'GET http://frozen-deployment.example/ HTTP/1.1\r\nHost: frozen-deployment.example\r\nConnection: close\r\n\r\n',
  )
  assert.match(deniedHttp.response.toString('latin1'), /^HTTP\/1\.1 503 Service Unavailable/)
  deniedHttp.socket.destroy()

  assert.equal(upstreamConnections, 1)
  assert.equal(dialAttempts, 1)
  assert.equal(upstreamBytes, upstreamBytesAtCutoff)
  assert.deepEqual(proxy.snapshot(), {
    state: 'cutoff',
    acceptedConnects: 1,
    rejectedAttempts: 2,
    rejectedConnects: 1,
    rejectedHttpRequests: 1,
    activeTunnels: 0,
    tunnelsClosedAtCutoff: 1,
    postCutoff: {
      attempts: 2,
      successfulUpstreamConnections: 0,
      forwardedOriginBytes: 0,
    },
  })
})

test('cleanup is idempotent, closes active sockets, and releases the random loopback port', async (context) => {
  const upstream = createTcpServer()
  const upstreamPort = await listen(upstream)
  context.after(() => closeServer(upstream))
  const proxy = await startWebKitConnectProxy(frozenOrigin, {
    connectUpstream: () => connectTcp({ host: '127.0.0.1', port: upstreamPort }),
  })
  const tunnel = await requestProxy(
    proxy.port,
    'CONNECT frozen-deployment.example:443 HTTP/1.1\r\nHost: frozen-deployment.example:443\r\n\r\n',
  )
  assert.match(tunnel.response.toString('latin1'), /^HTTP\/1\.1 200 Connection Established/)
  const tunnelClosed = waitForClose(tunnel.socket)

  await proxy.close()
  await tunnelClosed
  await proxy.close()
  assert.equal(proxy.snapshot().state, 'closed')
  assert.equal(proxy.snapshot().activeTunnels, 0)
  await assert.rejects(openSocket(proxy.port))
})

test('production WebKit asserts zero upstream fallback while preserving rejected retries as diagnostics', () => {
  const verifier = readFileSync('tests/deployment/deployed-browser.spec.ts', 'utf8')
  const reloadStart = verifier.indexOf("recordPhase('offline-reload-started')")
  const reloadEnd = verifier.indexOf("recordPhase('offline-reload-completed')")
  const offlineReload = verifier.slice(reloadStart, reloadEnd)

  assert.notEqual(reloadStart, -1)
  assert.notEqual(reloadEnd, -1)
  assert.match(verifier, /startWebKitConnectProxy\(origin\)/)
  assert.match(verifier, /browser\.newContext\([\s\S]*proxy: \{ server: webkitProxy\.url \}/)
  assert.match(
    offlineReload,
    /browserName === 'firefox'[\s\S]*reloadDeployedFirefoxOffline[\s\S]*browserName === 'webkit'[\s\S]*webkitProxy\.cutoff\(\)[\s\S]*page\.reload\(\{ waitUntil: 'domcontentloaded' \}\)[\s\S]*context\.setOffline\(true\)/,
  )
  assert.doesNotMatch(
    offlineReload.slice(offlineReload.indexOf("browserName === 'webkit'"), offlineReload.lastIndexOf('else')),
    /setOffline|\.route\(/,
  )
  assert.match(verifier, /postCutoff\.successfulUpstreamConnections\)\.toBe\(0\)/)
  assert.match(verifier, /postCutoff\.forwardedOriginBytes\)\.toBe\(0\)/)
  assert.doesNotMatch(verifier, /postCutoff\.attempts\)\.toBe\(0\)/)
  assert.match(verifier, /await webkitContext\?\.close\(\)[\s\S]*await webkitProxy\?\.close\(\)/)
  assert.match(verifier, /if \(primaryFailed\) throw primaryFailure\s+if \(cleanupFailed\) throw cleanupFailure/)
})
