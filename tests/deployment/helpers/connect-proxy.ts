import { createServer } from 'node:http'
import { connect as connectTcp, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'

export type WebKitConnectProxySnapshot = Readonly<{
  state: 'online' | 'cutoff' | 'closed'
  acceptedConnects: number
  rejectedAttempts: number
  rejectedConnects: number
  rejectedHttpRequests: number
  activeTunnels: number
  tunnelsClosedAtCutoff: number
  postCutoff: Readonly<{
    attempts: number
    successfulUpstreamConnections: number
    forwardedOriginBytes: number
  }>
}>

export type WebKitConnectProxy = Readonly<{
  host: '127.0.0.1'
  port: number
  url: string
  cutoff: () => WebKitConnectProxySnapshot
  snapshot: () => WebKitConnectProxySnapshot
  close: () => Promise<void>
}>

type ConnectUpstream = (target: Readonly<{ host: string; port: 443 }>) => Socket

type ConnectProxyOptions = Readonly<{
  connectUpstream?: ConnectUpstream
}>

type Tunnel = {
  client: Duplex
  upstream: Socket
}

function validateFrozenOrigin(origin: URL): string {
  if (
    origin.protocol !== 'https:'
    || origin.username
    || origin.password
    || origin.port
    || origin.pathname !== '/'
    || origin.search
    || origin.hash
  ) {
    throw new Error('WebKit CONNECT proxy requires one exact HTTPS origin.')
  }
  return origin.hostname.toLowerCase()
}

export async function startWebKitConnectProxy(
  frozenOrigin: URL,
  options: ConnectProxyOptions = {},
): Promise<WebKitConnectProxy> {
  const allowedHost = validateFrozenOrigin(frozenOrigin)
  const allowedAuthority = `${allowedHost}:443`
  const connectUpstream: ConnectUpstream = options.connectUpstream
    ?? (({ host, port }) => connectTcp({ host, port }))
  let state: WebKitConnectProxySnapshot['state'] = 'online'
  let acceptedConnects = 0
  let rejectedAttempts = 0
  let rejectedConnects = 0
  let rejectedHttpRequests = 0
  let tunnelsClosedAtCutoff = 0
  let postCutoffAttempts = 0
  let postCutoffSuccessfulUpstreamConnections = 0
  let postCutoffForwardedOriginBytes = 0
  const sockets = new Set<Socket>()
  const tunnels = new Set<Tunnel>()

  const snapshot = (): WebKitConnectProxySnapshot => ({
    state,
    acceptedConnects,
    rejectedAttempts,
    rejectedConnects,
    rejectedHttpRequests,
    activeTunnels: tunnels.size,
    tunnelsClosedAtCutoff,
    postCutoff: {
      attempts: postCutoffAttempts,
      successfulUpstreamConnections: postCutoffSuccessfulUpstreamConnections,
      forwardedOriginBytes: postCutoffForwardedOriginBytes,
    },
  })

  const destroyTunnel = (tunnel: Tunnel) => {
    if (!tunnels.delete(tunnel)) return
    tunnel.client.destroy()
    tunnel.upstream.destroy()
  }

  const server = createServer((_request, response) => {
    rejectedAttempts += 1
    rejectedHttpRequests += 1
    if (state !== 'online') postCutoffAttempts += 1
    response.writeHead(state === 'online' ? 403 : 503, {
      Connection: 'close',
      'Content-Length': '0',
    })
    response.end()
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  server.on('clientError', (_error, socket) => socket.destroy())
  server.on('connect', (request, client, head) => {
    client.on('error', () => {})
    const status = state === 'online' ? 403 : 503
    if (state !== 'online' || request.url?.toLowerCase() !== allowedAuthority) {
      rejectedAttempts += 1
      rejectedConnects += 1
      if (state !== 'online') postCutoffAttempts += 1
      client.end(
        `HTTP/1.1 ${status} ${status === 403 ? 'Forbidden' : 'Service Unavailable'}\r\n`
        + 'Connection: close\r\nContent-Length: 0\r\n\r\n',
      )
      return
    }

    acceptedConnects += 1
    let upstream: Socket
    try {
      upstream = connectUpstream({ host: allowedHost, port: 443 })
    } catch {
      client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return
    }
    upstream.on('error', () => {})
    const tunnel = { client, upstream }
    tunnels.add(tunnel)
    client.once('close', () => destroyTunnel(tunnel))
    upstream.once('close', () => destroyTunnel(tunnel))
    upstream.once('connect', () => {
      if (state !== 'online') postCutoffSuccessfulUpstreamConnections += 1
      if (state !== 'online' || !tunnels.has(tunnel)) {
        destroyTunnel(tunnel)
        return
      }
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length > 0) upstream.write(head)
      client.pipe(upstream)
      upstream.pipe(client)
    })
    client.on('data', (bytes: Buffer) => {
      if (state !== 'online' && !upstream.destroyed) {
        postCutoffForwardedOriginBytes += bytes.byteLength
      }
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('WebKit CONNECT proxy did not bind a loopback TCP port.')
  }

  const cutoff = () => {
    if (state !== 'online') return snapshot()
    state = 'cutoff'
    const openTunnels = [...tunnels]
    tunnelsClosedAtCutoff += openTunnels.length
    for (const tunnel of openTunnels) destroyTunnel(tunnel)
    for (const socket of sockets) socket.destroy()
    return snapshot()
  }

  let closePromise: Promise<void> | undefined
  const close = () => {
    if (closePromise) return closePromise
    state = 'closed'
    for (const tunnel of [...tunnels]) destroyTunnel(tunnel)
    for (const socket of sockets) socket.destroy()
    closePromise = new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
    return closePromise
  }

  return {
    host: '127.0.0.1',
    port: address.port,
    url: `http://127.0.0.1:${address.port}`,
    cutoff,
    snapshot,
    close,
  }
}
