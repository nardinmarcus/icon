import { strict as assert } from 'node:assert'
import { after, before, describe, it } from 'node:test'
import { createHeadlessApiServer } from '../../tools/icon-api/server.mjs'
import {
  decideWarningReview,
  parseAcknowledgedWarnings,
  warningIdentity,
} from '../../tools/icon-api/warning-contract.mjs'

function doctorIssue(target, ruleId, confirmationKey) {
  return Object.freeze({
    severity: 'warning',
    target,
    ruleId,
    confirmation: Object.freeze({
      key: confirmationKey,
      recipeHash: `recipe-${confirmationKey}`,
      target,
      fixtureHash: `fixture-${confirmationKey}`,
      ruleId,
      acknowledged: false,
    }),
  })
}

function fakeEngine(outcome) {
  const calls = []
  return {
    calls,
    async compile(request) {
      calls.push(request)
      if (typeof outcome === 'function') return outcome(request)
      return outcome
    },
  }
}

function passedOutcome() {
  return {
    kind: 'passed',
    filename: 'icons.zip',
    zipBytes: new TextEncoder().encode('PK-fake-zip-bytes'),
    manifest: { schemaVersion: 1, isFinal: true, entries: [], targets: [] },
    doctorReport: { schemaVersion: 7, status: 'passed', issues: [] },
  }
}

async function listen(serverPromise) {
  return serverPromise
}

describe('warning contract', () => {
  it('confirms when the acknowledged set matches the pending set exactly', () => {
    const pending = [doctorIssue('web', 'web.maskable.transparency', 'ck-1'), doctorIssue('android', 'android.play.icon.no-pre-mask', 'ck-2')]
    const decision = decideWarningReview(pending, parseAcknowledgedWarnings([
      { target: 'android', ruleId: 'android.play.icon.no-pre-mask' },
      { target: 'web', ruleId: 'web.maskable.transparency' },
    ]))
    assert.equal(decision.kind, 'confirm')
    assert.deepEqual([...decision.confirmationKeys].sort(), ['ck-1', 'ck-2'])
  })

  it('cancels and reports identities when the sets differ', () => {
    const pending = [doctorIssue('web', 'web.maskable.transparency', 'ck-1')]
    const decision = decideWarningReview(pending, parseAcknowledgedWarnings([
      { target: 'android', ruleId: 'android.play.icon.no-pre-mask' },
    ]))
    assert.equal(decision.kind, 'cancel')
    assert.deepEqual(decision.missing, [{ target: 'web', ruleId: 'web.maskable.transparency' }])
    assert.deepEqual(decision.unmatched, [{ target: 'android', ruleId: 'android.play.icon.no-pre-mask' }])
  })

  it('rejects malformed acknowledgment entries', () => {
    assert.throws(() => parseAcknowledgedWarnings([{ target: 'web' }]))
    assert.throws(() => parseAcknowledgedWarnings('nope'))
    assert.throws(() => parseAcknowledgedWarnings([{ target: 'web', ruleId: 7 }]))
  })

  it('builds a stable identity string', () => {
    assert.equal(warningIdentity({ target: 'ios', ruleId: 'x.y' }), 'ios:x.y')
  })
})

describe('headless API server contract', () => {
  let server
  let base

  before(async () => {
    server = await listen(createHeadlessApiServer({ engine: fakeEngine(passedOutcome()) }))
    base = `http://127.0.0.1:${server.port}`
  })

  after(() => server.close())

  it('exposes health on localhost only', async () => {
    const response = await fetch(`${base}/healthz`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
  })

  it('queues a compilation from a base64 project document', async () => {
    const projectBase64 = Buffer.from('fake-icon-project-zip').toString('base64')
    const response = await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectBase64 }),
    })
    assert.equal(response.status, 202)
    const body = await response.json()
    assert.match(body.id, /^c-[0-9a-f-]+$/)
    assert.equal(body.status, 'queued')
    assert.match(response.headers.get('location'), /\/v1\/compilations\//)
  })

  it('rejects malformed requests with 400 and no job creation', async () => {
    const cases = [
      ['not-json', 'application/json'],
      [JSON.stringify({}), 'application/json'],
      [JSON.stringify({ projectBase64: '!!!not-base64!!!' }), 'application/json'],
      [JSON.stringify({ projectBase64: Buffer.from('x').toString('base64'), acknowledgedWarnings: [{ target: 'web' }] }), 'application/json'],
      [JSON.stringify({ projectBase64: Buffer.from('x').toString('base64') }), 'text/plain'],
    ]
    for (const [body, contentType] of cases) {
      const response = await fetch(`${base}/v1/compilations`, { method: 'POST', headers: { 'content-type': contentType }, body })
      assert.equal(response.status, 400, `expected 400 for body ${body.slice(0, 40)}`)
    }
  })

  it('runs a job to passed and serves manifest, doctor, and zip', async () => {
    const projectBase64 = Buffer.from('fake-icon-project-zip').toString('base64')
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectBase64 }),
    })).json()

    let status = 'queued'
    for (let i = 0; i < 50 && status !== 'passed'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      status = (await (await fetch(`${base}/v1/compilations/${created.id}`)).json()).status
    }
    assert.equal(status, 'passed')

    const manifest = await (await fetch(`${base}/v1/compilations/${created.id}/manifest`)).json()
    assert.equal(manifest.isFinal, true)
    const doctor = await (await fetch(`${base}/v1/compilations/${created.id}/doctor`)).json()
    assert.equal(doctor.schemaVersion, 7)
    const zip = await fetch(`${base}/v1/compilations/${created.id}/artifacts.zip`)
    assert.equal(zip.status, 200)
    assert.equal(zip.headers.get('content-type'), 'application/zip')
    assert.equal(zip.headers.get('content-disposition'), 'attachment; filename="icons.zip"')
    assert.equal(Buffer.from(await zip.arrayBuffer()).toString(), 'PK-fake-zip-bytes')
  })

  it('maps a warning-review-required outcome and keeps the doctor report reachable', async () => {
    const pending = [doctorIssue('web', 'web.maskable.transparency', 'ck-1')]
    const reviewingServer = await listen(createHeadlessApiServer({
      engine: fakeEngine({
        kind: 'warning-review-required',
        warnings: pending.map((issue) => ({ target: issue.target, ruleId: issue.ruleId })),
        issues: pending,
      }),
    }))
    try {
      const reviewBase = `http://127.0.0.1:${reviewingServer.port}`
      const created = await (await fetch(`${reviewBase}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectBase64: Buffer.from('p').toString('base64') }),
      })).json()
      let body
      for (let i = 0; i < 50; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
        body = await (await fetch(`${reviewBase}/v1/compilations/${created.id}`)).json()
        if (body.status !== 'queued' && body.status !== 'running') break
      }
      assert.equal(body.status, 'warning-review-required')
      assert.deepEqual(body.warnings, [{ target: 'web', ruleId: 'web.maskable.transparency' }])
      assert.deepEqual(body.issues, pending)
      assert.equal((await fetch(`${reviewBase}/v1/compilations/${created.id}/doctor`)).status, 409)
      assert.equal((await fetch(`${reviewBase}/v1/compilations/${created.id}/artifacts.zip`)).status, 409)
    } finally {
      await reviewingServer.close()
    }
  })

  it('maps rejected and failed outcomes with their error codes', async () => {
    for (const outcome of [
      { kind: 'rejected', code: 'project.open.failed', message: 'schema mismatch' },
      { kind: 'failed', code: 'compile.render.failed', message: 'render exploded' },
    ]) {
      const failingServer = await listen(createHeadlessApiServer({ engine: fakeEngine(outcome) }))
      try {
        const failingBase = `http://127.0.0.1:${failingServer.port}`
        const created = await (await fetch(`${failingBase}/v1/compilations`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ projectBase64: Buffer.from('p').toString('base64') }),
        })).json()
        let body
        for (let i = 0; i < 50; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          body = await (await fetch(`${failingBase}/v1/compilations/${created.id}`)).json()
          if (body.status !== 'queued' && body.status !== 'running') break
        }
        assert.equal(body.status, outcome.kind)
        assert.equal(body.error.code, outcome.code)
        assert.equal((await fetch(`${failingBase}/v1/compilations/${created.id}/manifest`)).status, 409)
      } finally {
        await failingServer.close()
      }
    }
  })

  it('returns 404 for unknown jobs and unknown routes', async () => {
    assert.equal((await fetch(`${base}/v1/compilations/c-does-not-exist`)).status, 404)
    assert.equal((await fetch(`${base}/v2/compilations`)).status, 404)
  })

  it('passes project bytes and acknowledgments to the engine verbatim', async () => {
    const engine = fakeEngine(passedOutcome())
    const engineServer = await listen(createHeadlessApiServer({ engine }))
    try {
      const engineBase = `http://127.0.0.1:${engineServer.port}`
      const projectBytes = new TextEncoder().encode('verbatim-project-bytes')
      await fetch(`${engineBase}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectBase64: Buffer.from(projectBytes).toString('base64'),
          acknowledgedWarnings: [{ target: 'web', ruleId: 'web.maskable.transparency' }],
        }),
      })
      for (let i = 0; i < 50 && engine.calls.length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      assert.equal(engine.calls.length, 1)
      assert.deepEqual([...engine.calls[0].projectBytes], [...projectBytes])
      assert.deepEqual(engine.calls[0].acknowledgedWarnings, [{ target: 'web', ruleId: 'web.maskable.transparency' }])
    } finally {
      await engineServer.close()
    }
  })

  it('refuses to bind outside the loopback interface', async () => {
    await assert.rejects(() => createHeadlessApiServer({ engine: fakeEngine(passedOutcome()), host: '0.0.0.0' }))
  })
})

describe('source-shaped compilation contract', () => {
  function authoredOutcome() {
    return {
      kind: 'passed',
      filename: 'icons.zip',
      zipBytes: new TextEncoder().encode('PK-fake-zip-bytes'),
      manifest: { schemaVersion: 1, isFinal: true, entries: [], targets: [] },
      doctorReport: { schemaVersion: 7, status: 'passed', issues: [] },
      projectBytes: new TextEncoder().encode('PK-authored-project-zip'),
      projectFilename: 'logo.icon-project',
    }
  }

  let server
  let base
  let engine

  before(async () => {
    engine = fakeEngine(authoredOutcome())
    server = await listen(createHeadlessApiServer({ engine }))
    base = `http://127.0.0.1:${server.port}`
  })

  after(() => server.close())

  it('passes sourceBytes, filename, and acknowledgments to the engine verbatim', async () => {
    const sourceBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceBase64: Buffer.from(sourceBytes).toString('base64'),
        filename: 'logo.svg',
        acknowledgedWarnings: [{ target: 'web', ruleId: 'web.maskable.transparency' }],
      }),
    })).json()
    for (let i = 0; i < 50 && engine.calls.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(engine.calls.length, 1)
    assert.deepEqual([...engine.calls[0].sourceBytes], [...sourceBytes])
    assert.equal(engine.calls[0].filename, 'logo.svg')
    assert.deepEqual(engine.calls[0].acknowledgedWarnings, [{ target: 'web', ruleId: 'web.maskable.transparency' }])

    let status = 'queued'
    for (let i = 0; i < 50 && status !== 'passed'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      status = (await (await fetch(`${base}/v1/compilations/${created.id}`)).json()).status
    }
    assert.equal(status, 'passed')
    const view = await (await fetch(`${base}/v1/compilations/${created.id}`)).json()
    assert.equal(view.projectAvailable, true)
  })

  it('serves the authored project document with its own filename', async () => {
    const created = await (await fetch(`${base}/v1/compilations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceBase64: Buffer.from('<svg/>').toString('base64'), filename: 'logo.svg' }),
    })).json()
    for (let i = 0; i < 50; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      const body = await (await fetch(`${base}/v1/compilations/${created.id}`)).json()
      if (body.status !== 'queued' && body.status !== 'running') break
    }
    const project = await fetch(`${base}/v1/compilations/${created.id}/project`)
    assert.equal(project.status, 200)
    assert.equal(project.headers.get('content-type'), 'application/zip')
    assert.equal(project.headers.get('content-disposition'), 'attachment; filename="logo.icon-project"')
    assert.equal(Buffer.from(await project.arrayBuffer()).toString(), 'PK-authored-project-zip')
  })

  it('returns 409 for the project route on jobs without an authored project', async () => {
    const plainServer = await listen(createHeadlessApiServer({ engine: fakeEngine(passedOutcome()) }))
    try {
      const plainBase = `http://127.0.0.1:${plainServer.port}`
      const created = await (await fetch(`${plainBase}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectBase64: Buffer.from('p').toString('base64') }),
      })).json()
      for (let i = 0; i < 50; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
        const body = await (await fetch(`${plainBase}/v1/compilations/${created.id}`)).json()
        if (body.status !== 'queued' && body.status !== 'running') break
      }
      assert.equal((await fetch(`${plainBase}/v1/compilations/${created.id}/project`)).status, 409)
    } finally {
      await plainServer.close()
    }
  })

  it('rejects malformed source requests with 400', async () => {
    const validSource = Buffer.from('<svg/>').toString('base64')
    const validProject = Buffer.from('p').toString('base64')
    const cases = [
      { sourceBase64: validSource },
      { sourceBase64: validSource, filename: '' },
      { sourceBase64: validSource, filename: 7 },
      { sourceBase64: '!!!', filename: 'logo.svg' },
      { sourceBase64: validSource, filename: 'logo.svg', projectBase64: validProject },
      { filename: 'logo.svg' },
    ]
    for (const payload of cases) {
      const response = await fetch(`${base}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      assert.equal(response.status, 400, `expected 400 for ${JSON.stringify(payload).slice(0, 60)}`)
    }
  })

  it('maps an engine source rejection to a rejected job', async () => {
    const rejecting = await listen(createHeadlessApiServer({
      engine: fakeEngine({ kind: 'rejected', code: 'source.unsupported', message: 'Unsupported source extension.' }),
    }))
    try {
      const rejectingBase = `http://127.0.0.1:${rejecting.port}`
      const created = await (await fetch(`${rejectingBase}/v1/compilations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceBase64: Buffer.from('x').toString('base64'), filename: 'logo.tiff' }),
      })).json()
      let body
      for (let i = 0; i < 50; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
        body = await (await fetch(`${rejectingBase}/v1/compilations/${created.id}`)).json()
        if (body.status !== 'queued' && body.status !== 'running') break
      }
      assert.equal(body.status, 'rejected')
      assert.equal(body.error.code, 'source.unsupported')
    } finally {
      await rejecting.close()
    }
  })
})
