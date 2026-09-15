/**
 * Localhost HTTP contract for the Icon headless compile API (issue #275).
 *
 * The server owns routing, request validation, and job lifecycle only. Every
 * compilation is delegated to the injected engine, which must drive the same
 * Delivery Compilation Attempt authority as the Workbench
 * (`createExportService().exportProject()`); this module adds no second
 * compiler, manifest, or export path.
 *
 * Engine contract (injected, see tools/icon-api/compile-engine.mjs):
 *   compile({ projectBytes: Uint8Array, acknowledgedWarnings: WarningIdentity[] })
 *     -> { kind: 'passed' | 'passed-with-warnings', filename, zipBytes, manifest, doctorReport }
 *      | { kind: 'warning-review-required', warnings, doctorReport }
 *      | { kind: 'rejected', code, message, details? }
 *      | { kind: 'failed', code, message, details? }
 *
 * Routes (all JSON unless noted):
 *   GET  /healthz
 *   POST /v1/compilations                     {projectBase64, acknowledgedWarnings?} -> 202
 *   GET  /v1/compilations/:id                 job status (+warnings / error)
 *   GET  /v1/compilations/:id/manifest        final Delivery Manifest v1
 *   GET  /v1/compilations/:id/doctor          Icon Doctor report v7
 *   GET  /v1/compilations/:id/artifacts.zip   atomic ZIP bytes (409 until passed)
 */

import { createServer as createHttpServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { parseAcknowledgedWarnings } from './warning-contract.mjs'

const MAX_BODY_BYTES = 48 * 1024 * 1024
const MAX_PROJECT_BYTES = 24 * 1024 * 1024
const MAX_RETAINED_JOBS = 16
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost'])
const ACTIVE_STATUSES = new Set(['queued', 'running'])
const ERROR_OUTCOMES = new Set(['rejected', 'failed'])

/**
 * @param {import('node:http').IncomingMessage} request
 * @returns {Promise<Uint8Array>}
 */
function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    request.on('data', (chunk) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(requestError(413, 'request.too-large', 'Request body exceeds the 48 MiB boundary.'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))))
    request.on('error', reject)
  })
}

function requestError(statusCode, code, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  return error
}

function decodeBase64Asset(field, payload) {
  const value = payload[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw requestError(400, 'request.invalid', `${field} is required.`)
  }
  const buffer = Buffer.from(value, 'base64')
  if (buffer.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw requestError(400, 'request.invalid', `${field} is not valid base64.`)
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PROJECT_BYTES) {
    throw requestError(400, 'request.invalid', `${field} must decode to 1..${MAX_PROJECT_BYTES} bytes.`)
  }
  return new Uint8Array(buffer)
}

/**
 * @param {{
 *   engine: { compile(request: {projectBytes: Uint8Array, acknowledgedWarnings: readonly {target: string, ruleId: string}[]}): Promise<object> },
 *   host?: string,
 *   port?: number,
 * }} options
 */
export async function createHeadlessApiServer(options) {
  const engine = options?.engine
  if (!engine || typeof engine.compile !== 'function') {
    throw new Error('createHeadlessApiServer requires an engine with a compile() method.')
  }
  const host = options.host ?? '127.0.0.1'
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(`Refusing to bind host '${host}': the headless API is loopback-only by contract.`)
  }

  /** @type {Map<string, object>} */
  const jobs = new Map()
  /** @type {string[]} */
  const jobOrder = []

  function retainJob(job) {
    jobs.set(job.id, job)
    jobOrder.push(job.id)
    while (jobOrder.length > MAX_RETAINED_JOBS) {
      const evicted = jobOrder.shift()
      const candidate = jobs.get(evicted)
      if (candidate && ACTIVE_STATUSES.has(candidate.status)) {
        jobOrder.push(evicted)
        break
      }
      jobs.delete(evicted)
    }
  }

  async function runJob(job) {
    job.status = 'running'
    job.startedAt = new Date().toISOString()
    let outcome
    const engineRequest = job.projectBytes !== undefined
      ? { projectBytes: job.projectBytes, acknowledgedWarnings: job.acknowledgedWarnings }
      : { sourceBytes: job.sourceBytes, filename: job.filename, acknowledgedWarnings: job.acknowledgedWarnings }
    try {
      outcome = await engine.compile(engineRequest)
    } catch (error) {
      job.status = 'failed'
      job.error = { code: error?.code ?? 'engine.crashed', message: error?.message ?? 'Engine crashed.' }
      job.finishedAt = new Date().toISOString()
      return
    }
    job.finishedAt = new Date().toISOString()
    if (outcome.kind === 'passed' || outcome.kind === 'passed-with-warnings') {
      job.status = outcome.kind
      job.filename = outcome.filename ?? 'icons.zip'
      job.zipBytes = outcome.zipBytes
      job.manifest = outcome.manifest
      job.doctorReport = outcome.doctorReport
      if (outcome.projectBytes) {
        job.authoredProjectBytes = outcome.projectBytes
        job.authoredProjectFilename = outcome.projectFilename ?? 'project.icon-project'
      }
      return
    }
    if (outcome.kind === 'warning-review-required') {
      job.status = outcome.kind
      job.warnings = outcome.warnings
      job.issues = outcome.issues
      return
    }
    if (ERROR_OUTCOMES.has(outcome.kind)) {
      job.status = outcome.kind
      job.error = { code: outcome.code ?? `compile.${outcome.kind}`, message: outcome.message ?? 'Compilation did not complete.', ...(outcome.details ? { details: outcome.details } : {}) }
      return
    }
    job.status = 'failed'
    job.error = { code: 'engine.invalid-outcome', message: `Engine returned unknown outcome kind '${String(outcome?.kind)}'.` }
  }

  const httpServer = createHttpServer((request, response) => {
    handle(request, response).catch((error) => {
      const statusCode = error?.statusCode ?? 500
      if (!response.headersSent) {
        response.writeHead(statusCode, { 'content-type': 'application/json' })
      }
      response.end(JSON.stringify({ error: { code: error?.code ?? 'server.error', message: error?.message ?? 'Internal error.' } }))
    })
  })

  async function handle(request, response) {
    const url = new URL(request.url ?? '/', `http://127.0.0.1`)
    const method = request.method ?? 'GET'
    response.setHeader('content-type', 'application/json')

    if (method === 'GET' && url.pathname === '/healthz') {
      response.end(JSON.stringify({ ok: true }))
      return
    }

    const compilationMatch = url.pathname.match(/^\/v1\/compilations\/([^/]+)(\/(manifest|doctor|artifacts\.zip|project))?$/)
    if (method === 'POST' && url.pathname === '/v1/compilations') {
      const contentType = String(request.headers['content-type'] ?? '')
      if (!contentType.split(';').some((part) => part.trim() === 'application/json')) {
        throw requestError(400, 'request.invalid', 'Content-Type must be application/json.')
      }
      const raw = await readBody(request)
      let payload
      try {
        payload = JSON.parse(new TextDecoder().decode(raw))
      } catch {
        throw requestError(400, 'request.invalid', 'Request body is not valid JSON.')
      }
      if (typeof payload !== 'object' || payload === null) {
        throw requestError(400, 'request.invalid', 'Request body must be a JSON object.')
      }
      const acknowledgedWarnings = payload.acknowledgedWarnings === undefined
        ? []
        : parseAcknowledgedWarnings(payload.acknowledgedWarnings)
      const projectBytesGiven = payload.projectBase64 !== undefined
      const sourceGiven = payload.sourceBase64 !== undefined || payload.filename !== undefined
      if (projectBytesGiven && sourceGiven) {
        throw requestError(400, 'request.invalid', 'Provide exactly one of projectBase64 or {sourceBase64, filename}.')
      }
      let job
      if (sourceGiven) {
        const sourceBytes = decodeBase64Asset('sourceBase64', payload)
        if (typeof payload.filename !== 'string' || payload.filename.length === 0) {
          throw requestError(400, 'request.invalid', 'filename is required with sourceBase64.')
        }
        job = {
          id: `c-${randomUUID()}`,
          status: 'queued',
          createdAt: new Date().toISOString(),
          sourceBytes,
          filename: payload.filename,
          acknowledgedWarnings,
        }
      } else {
        job = {
          id: `c-${randomUUID()}`,
          status: 'queued',
          createdAt: new Date().toISOString(),
          projectBytes: decodeBase64Asset('projectBase64', payload),
          acknowledgedWarnings,
        }
      }
      retainJob(job)
      const queuedView = { id: job.id, status: job.status }
      void runJob(job).catch(() => {})
      response.writeHead(202, { location: `/v1/compilations/${job.id}` })
      response.end(JSON.stringify(queuedView))
      return
    }

    if (compilationMatch) {
      const job = jobs.get(compilationMatch[1])
      if (!job || request.method !== 'GET') {
        throw requestError(404, 'job.not-found', `No compilation '${compilationMatch[1]}'`)
      }
      const subaction = compilationMatch[3]
      if (!subaction) {
        response.end(JSON.stringify(publicJobView(job)))
        return
      }
      if (subaction === 'manifest' || subaction === 'doctor') {
        const payload = subaction === 'manifest' ? job.manifest : job.doctorReport
        if (!payload) throw requestError(409, 'job.not-ready', `Compilation '${job.id}' has no ${subaction} payload in status '${job.status}'.`)
        response.end(JSON.stringify(payload))
        return
      }
      if (subaction === 'project') {
        if (!job.authoredProjectBytes) throw requestError(409, 'job.not-ready', `Compilation '${job.id}' has no authored project document in status '${job.status}'.`)
        response.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${sanitizeFilename(job.authoredProjectFilename)}"`,
        })
        response.end(Buffer.from(job.authoredProjectBytes))
        return
      }
      if (!job.zipBytes) throw requestError(409, 'job.not-ready', `Compilation '${job.id}' has no artifact archive in status '${job.status}'.`)
      response.writeHead(200, {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${sanitizeFilename(job.filename)}"`,
      })
      response.end(Buffer.from(job.zipBytes))
      return
    }

    throw requestError(404, 'route.not-found', `No route for ${method} ${url.pathname}`)
  }

  function publicJobView(job) {
    const view = { id: job.id, status: job.status, createdAt: job.createdAt }
    if (job.startedAt) view.startedAt = job.startedAt
    if (job.finishedAt) view.finishedAt = job.finishedAt
    if (job.warnings) view.warnings = job.warnings
    if (job.issues) view.issues = job.issues
    if (job.authoredProjectBytes) view.projectAvailable = true
    if (job.error) view.error = job.error
    return view
  }

  function sanitizeFilename(filename) {
    return typeof filename === 'string' && /^[A-Za-z0-9._-]+$/.test(filename) ? filename : 'icons.zip'
  }

  const port = options.port ?? 0
  await new Promise((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(port, host === 'localhost' ? '127.0.0.1' : host, resolve)
  })
  const address = httpServer.address()
  const boundPort = typeof address === 'object' && address !== null ? address.port : port

  return {
    server: httpServer,
    port: boundPort,
    close: () => new Promise((resolve, reject) => httpServer.close((error) => (error ? reject(error) : resolve()))),
  }
}
