/*
 * Issue #126 cross-capability acceptance journey driver.
 *
 * Drives the production build (vite preview, private port) through:
 *   Journey A — one real-build Source → Delivery Manifest → Download Review →
 *               Artifact Gallery → Icon Doctor → atomic ZIP journey, proving the
 *               reviewed paths/byteLengths/sha256s equal the delivered files.
 *   Journey B — per capability (Pasted SVG, Unicode Text CJK/kana/Hangul with
 *               Package A fonts, Recipe Preset, macOS opt-in, Windows Win32
 *               opt-in): apply → recovery snapshot → Save → fresh-context Open
 *               → recompile → byte-identical ZIP and Doctor envelope, with
 *               cross-feature drift assertions (enabled targets, preset
 *               provenance, text intent).
 *
 * Machine-readable result: journey-results.json next to this file.
 * Fail-closed: any assertion failure aborts with exit 1 and records the error.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { chromium, expect } from '@playwright/test'
import { unzipSync } from 'fflate'

const root = process.cwd()
const recordsDir = path.dirname(new URL(import.meta.url).pathname)
const PORT = 4189
const BASE = `http://127.0.0.1:${PORT}`
const SOURCE_SVG = readFileSync(path.join(root, 'tests/e2e/fixtures/path-only.svg'))

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function downloadBytes(download) {
  return new Promise(async (resolve, reject) => {
    try {
      const stream = await download.createReadStream()
      const chunks = []
      for await (const chunk of stream) chunks.push(Buffer.from(chunk))
      resolve(Buffer.concat(chunks))
    } catch (error) {
      reject(error)
    }
  })
}

async function waitForServer(url, deadlineMs = 30_000) {
  const start = Date.now()
  while (Date.now() - start < deadlineMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch { /* retry */ }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Preview server did not become ready at ${url}`)
}

async function startPreview() {
  const child = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stderr.on('data', (data) => process.stderr.write(`[preview] ${data}`))
  await waitForServer(BASE)
  return child
}

const results = {
  schemaVersion: 1,
  issue: 126,
  generatedAt: new Date().toISOString(),
  buildOrigin: BASE,
  journeyA: null,
  journeyB: {},
  errors: [],
}

async function newPage(browser) {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  // The canonical Doctor envelope records its real-time export timestamp.
  // Freeze the page clock (same methodology as the delivery.spec Save/Open
  // byte-equality journeys) so round-trip ZIP equality is byte-exact.
  await page.clock.setFixedTime(new Date('2026-08-10T00:00:00.000Z'))
  await page.goto(BASE)
  return { context, page }
}

async function recoverySaved(page) {
  await expect(page.getByRole('status')).toContainText('Recovery snapshot saved', { timeout: 20_000 })
}

async function reviewedEntries(page) {
  return page.locator('[data-download-entry]').evaluateAll((rows) => rows.map((row) => ({
    archivePath: row.getAttribute('data-archive-path'),
    mediaType: row.getAttribute('data-media-type'),
    byteLength: Number(row.getAttribute('data-byte-length')),
    sha256: row.getAttribute('data-sha256'),
    artifactIdentity: row.getAttribute('data-artifact-identity'),
  })))
}

async function openReview(page) {
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const scope = page.getByRole('dialog', { name: 'Download targets' })
  await scope.getByRole('button', { name: /^Compile/ }).click()
  const review = page.getByRole('dialog', { name: 'Download Review' })
  await review.waitFor()
  const phaseMark = review.locator('[data-review-phase]')
  let phase = await phaseMark.getAttribute('data-review-phase')
  const deadline = Date.now() + 60_000
  while (phase !== 'reviewing' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    phase = await phaseMark.getAttribute('data-review-phase')
  }
  if (phase !== 'reviewing') throw new Error(`Review never reached reviewing phase (last: ${phase})`)
  // The manifest publishes revisions progressively; wait until every target
  // group is ready (or the manifest envelope group) and the entry set is
  // stable across two consecutive polls, so this reads the FINAL revision.
  let stable = -1
  const finalDeadline = Date.now() + 90_000
  while (Date.now() < finalDeadline) {
    const statuses = await review.locator('[data-target-status]').evaluateAll((nodes) => (
      nodes.map((node) => node.getAttribute('data-target-status'))
    ))
    const entries = (await reviewedEntries(page)).length
    const settled = statuses.length > 0 && statuses.every((status) => status === 'ready' || status === 'manifest')
    if (settled && entries > 0 && entries === stable) break
    stable = settled ? entries : -1
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return review
}

async function confirmDownload(page) {
  const downloadPromise = page.waitForEvent('download', { timeout: 90_000 })
  downloadPromise.catch(() => {}) // avoid unhandled rejection while polling
  const review = page.getByRole('dialog', { name: 'Download Review' })
  await review.getByRole('button', { name: 'Confirm & Download' }).click()
  // Handle optional warning acknowledgement (the review intentionally unmounts
  // while a warning review is active; 'Continue & Download' releases the archive).
  for (let guard = 0; guard < 48; guard += 1) {
    const warning = page.getByRole('button', { name: /^Review warning:/ })
    if (await warning.count()) {
      await warning.first().click()
      await page.getByRole('button', { name: 'Continue & Download' }).click()
      break
    }
    const phase = await page.locator('[data-review-phase]').getAttribute('data-review-phase').catch(() => null)
    if (phase === 'complete') break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  const bytes = await downloadBytes(await downloadPromise)
  const deadline = Date.now() + 30_000
  let phase = null
  while (Date.now() < deadline) {
    phase = await page.locator('[data-review-phase]').getAttribute('data-review-phase').catch(() => null)
    if (phase === 'complete') break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  if (phase !== 'complete') throw new Error(`Download review never completed (last: ${phase})`)
  return bytes
}

async function saveProject(page) {
  const fileMenu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await fileMenu.evaluate((element) => element.open))) await fileMenu.locator('summary').click()
  const savePromise = page.waitForEvent('download')
  await fileMenu.getByRole('button', { name: 'Save Project' }).click()
  const bytes = await downloadBytes(await savePromise)
  await fileMenu.locator('summary').click()
  return bytes
}

async function openProject(page, bytes, name) {
  await page.getByLabel('Open Project').setInputFiles({
    name,
    mimeType: 'application/vnd.icon-project+zip',
    buffer: bytes,
  })
  await expect(page.getByRole('status')).toContainText('ready to export', { timeout: 30_000 })
}

async function galleryPhase(page) {
  const gallery = page.getByRole('region', { name: 'Artifact Gallery' })
  await gallery.waitFor()
  for (let guard = 0; guard < 120; guard += 1) {
    const phase = await gallery.getAttribute('data-gallery-phase')
    if (phase === 'prepared') return phase
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Artifact Gallery never reached prepared phase.')
}

async function doctorSummary(page) {
  const region = page.getByRole('region', { name: 'Icon Doctor' })
  await region.waitFor()
  return region.innerText()
}

async function compileFor(page) {
  await galleryPhase(page)
  await openReview(page)
  return confirmDownload(page)
}

/* ---------------- Journey A ---------------- */

async function journeyA(browser) {
  console.error('[journey] journeyA start')
  const { context, page } = await newPage(browser)
  const steps = {}
  try {
    await page.getByLabel('Choose source image').setInputFiles({
      name: 'path-only.svg', mimeType: 'image/svg+xml', buffer: SOURCE_SVG,
    })
    await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
    steps.sourceImported = true

    const gallery = await galleryPhase(page)
    steps.artifactGalleryPhase = gallery
    const galleryText = await page.getByRole('region', { name: 'Artifact Gallery' }).innerText()
    steps.galleryListsArtifacts = /android|iOS|Web/i.test(galleryText)

    steps.iconDoctor = (await doctorSummary(page)).length > 0

    await openReview(page)
    const review = page.getByRole('dialog', { name: 'Download Review' })
    const attemptId = await review.getAttribute('data-attempt-id')
    const manifestIdentity = await review.getAttribute('data-manifest-identity')
    const manifestRevision = Number(await review.getAttribute('data-manifest-revision'))
    const reviewed = await reviewedEntries(page)
    steps.deliveryManifest = { attemptId, manifestIdentity, manifestRevision, entryCount: reviewed.length }
    if (!attemptId?.startsWith('delivery-attempt-')) throw new Error('Missing delivery attempt id')
    if (!/^sha256-[a-f0-9]{64}$/.test(manifestIdentity ?? '')) throw new Error('Missing manifest identity')
    // The default 3-target (Android, iOS, Web) path-only upload delivers 28
    // delivery entries plus the icon-doctor.json envelope (observed on this
    // build); the equality assertions below are the real contract.
    if (reviewed.length < 25) throw new Error(`Unexpectedly few reviewed entries: ${reviewed.length}`)
    if (new Set(reviewed.map((entry) => entry.archivePath)).size !== reviewed.length) {
      throw new Error('Duplicate reviewed archive paths')
    }

    const bytes = await confirmDownload(page)
    const archive = unzipSync(bytes)
    const archivePaths = Object.keys(archive).sort()
    const expectedPaths = reviewed.map((entry) => entry.archivePath).concat('icon-doctor.json').sort()
    const pathsEqual = JSON.stringify(archivePaths) === JSON.stringify(expectedPaths)
    steps.reviewedPathsEqualDelivered = pathsEqual
    if (!pathsEqual) {
      throw new Error(`Reviewed paths != delivered paths: ${archivePaths.length} vs ${expectedPaths.length}`)
    }

    const byteChecks = reviewed.map((entry) => {
      const delivered = archive[entry.archivePath]
      const deliveredSha = delivered ? sha256(delivered) : null
      return {
        path: entry.archivePath,
        byteLengthMatch: Boolean(delivered) && delivered.byteLength === entry.byteLength,
        sha256Match: deliveredSha === entry.sha256,
      }
    })
    steps.reviewedHashesEqualDelivered = byteChecks.every((check) => check.sha256Match && check.byteLengthMatch)
    if (!steps.reviewedHashesEqualDelivered) {
      throw new Error(`Hash mismatches: ${JSON.stringify(byteChecks.filter((c) => !c.sha256Match || !c.byteLengthMatch))}`)
    }

    const doctor = JSON.parse(new TextDecoder().decode(archive['icon-doctor.json']))
    steps.doctorManifestMatches = {
      attemptId: doctor.deliveryManifest.attemptId === attemptId,
      identity: doctor.deliveryManifest.identity === manifestIdentity,
      revision: doctor.deliveryManifest.revision === manifestRevision,
      isFinal: doctor.deliveryManifest.isFinal === true,
      targets: doctor.deliveryManifest.targets.map((entry) => entry.target),
    }
    if (!steps.doctorManifestMatches.attemptId || !steps.doctorManifestMatches.identity
      || !steps.doctorManifestMatches.revision || !steps.doctorManifestMatches.isFinal) {
      throw new Error(`Doctor manifest mismatch: ${JSON.stringify(steps.doctorManifestMatches)}`)
    }
    steps.deliveredZipSha256 = sha256(bytes)
    steps.result = 'PASS'
  } finally {
    await context.close()
  }
  return steps
}

/* ---------------- Journey B ---------------- */

const capabilities = {
  'pasted-svg': {
    async apply(page) {
      await page.getByRole('tab', { name: 'Image', exact: true }).click()
      const intake = page.getByRole('group', { name: 'Image source intake' })
      await intake.focus()
      await intake.evaluate((element, payload) => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([Uint8Array.from(payload.bytes)], payload.name, { type: payload.mimeType }))
        const event = new Event('paste', { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'clipboardData', { value: transfer })
        element.dispatchEvent(event)
      }, { bytes: [...SOURCE_SVG], name: 'pasted.svg', mimeType: 'image/svg+xml' })
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('pasted')
    },
    driftAssertions: async (page) => {
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('pasted')
    },
  },
  'text-cjk': {
    async apply(page) {
      await page.getByRole('tab', { name: 'Text', exact: true }).click()
      await page.getByRole('combobox', { name: 'Font' }).selectOption('noto-sans-sc-regular')
      await page.getByRole('textbox', { name: 'Text' }).fill('中文字ABC')
      await page.getByText('Coverage complete · 6 grapheme clusters').waitFor({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Use Text' }).click()
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('中文字ABC')
    },
    driftAssertions: async (page) => {
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('中文字ABC')
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Noto Sans SC')
    },
  },
  'text-kana': {
    async apply(page) {
      await page.getByRole('tab', { name: 'Text', exact: true }).click()
      await page.getByRole('combobox', { name: 'Font' }).selectOption('dotgothic16-regular')
      await page.getByRole('textbox', { name: 'Text' }).fill('ひらがなカタカナ')
      await page.getByText('Coverage complete · 8 grapheme clusters').waitFor({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Use Text' }).click()
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('ひらがなカタカナ')
    },
    driftAssertions: async (page) => {
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('ひらがなカタカナ')
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('DotGothic16')
    },
  },
  'text-hangul': {
    async apply(page) {
      await page.getByRole('tab', { name: 'Text', exact: true }).click()
      await page.getByRole('combobox', { name: 'Font' }).selectOption('noto-sans-kr-regular')
      await page.getByRole('textbox', { name: 'Text' }).fill('한국어')
      await page.getByText('Coverage complete · 3 grapheme clusters').waitFor({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Use Text' }).click()
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('한국어')
    },
    driftAssertions: async (page) => {
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('한국어')
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Noto Sans KR')
    },
  },
  'recipe-preset': {
    async apply(page) {
      await page.getByLabel('Choose source image').setInputFiles({
        name: 'path-only.svg', mimeType: 'image/svg+xml', buffer: SOURCE_SVG,
      })
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
      const selector = page.getByRole('combobox', { name: 'Recipe Preset' })
      await selector.selectOption('calm-blue')
      const recipeReview = page.getByRole('region', { name: 'Review Recipe changes' })
      await recipeReview.getByRole('button', { name: 'Apply Recipe' }).click()
      await page.getByRole('button', { name: 'Undo' }).waitFor({ timeout: 20_000 })
    },
    driftAssertions: async (page) => {
      await page.getByRole('combobox', { name: 'Recipe Preset' }).selectOption('calm-blue')
      const apply = page.getByRole('region', { name: 'Review Recipe changes' })
        .getByRole('button', { name: 'Apply Recipe' })
      await apply.waitFor({ timeout: 20_000 })
      if (await apply.isEnabled()) throw new Error('Preset drifted: Apply enabled after Open (live catalog link?)')
    },
  },
  'macos-opt-in': {
    async apply(page) {
      await page.getByLabel('Choose source image').setInputFiles({
        name: 'path-only.svg', mimeType: 'image/svg+xml', buffer: SOURCE_SVG,
      })
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
      const rail = page.getByRole('checkbox', { name: 'Include macOS in Preview and Download' })
      await rail.check()
      await expect(page.getByRole('status')).toContainText('macOS · Included', { timeout: 30_000 })
      await expect(page.getByRole('status')).toContainText('Recovery snapshot saved', { timeout: 30_000 })
      await galleryPhase(page)
    },
    driftAssertions: async (page, doctor) => {
      if (!doctor) return // pre-compile call inspects UI only
      const targets = doctor.deliveryManifest.targets.map((entry) => entry.target)
      if (!targets.includes('macos')) throw new Error(`macos missing from manifest targets: ${targets}`)
    },
  },
  'windows-opt-in': {
    async apply(page) {
      await page.getByLabel('Choose source image').setInputFiles({
        name: 'path-only.svg', mimeType: 'image/svg+xml', buffer: SOURCE_SVG,
      })
      await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
      const rail = page.getByRole('checkbox', { name: 'Include Windows Win32 in Preview and Download' })
      await rail.check()
      await expect(page.getByRole('status')).toContainText('Windows Win32 · Included', { timeout: 30_000 })
      await expect(page.getByRole('status')).toContainText('Recovery snapshot saved', { timeout: 30_000 })
      await galleryPhase(page)
    },
    driftAssertions: async (page, doctor) => {
      if (!doctor) return // pre-compile call inspects UI only
      const targets = doctor.deliveryManifest.targets.map((entry) => entry.target)
      if (!targets.includes('windows-win32')) throw new Error(`windows-win32 missing from manifest targets: ${targets}`)
    },
  },
}

async function journeyB(browser) {
  const browser_ = browser
  for (const [name, capability] of Object.entries(capabilities)) {
    const outcome = { result: 'FAIL', error: null }
    let context
    try {
      const first = await newPage(browser_)
      context = first.context
      const page = first.page
      await capability.apply(page)
      await recoverySaved(page)

      const zipA = await compileFor(page)
      const entriesA = unzipSync(zipA)
      const doctorABytes = entriesA['icon-doctor.json']
      if (!doctorABytes) throw new Error(`zipA missing doctor envelope; entries=${Object.keys(entriesA).join(',')} bytes=${zipA.length}`)
      const doctorA = JSON.parse(new TextDecoder().decode(doctorABytes))
      outcome.zipASha256 = sha256(zipA)
      outcome.doctorASha256 = sha256(doctorABytes)
      outcome.attemptA = doctorA.deliveryManifest.attemptId
      outcome.targetsA = doctorA.deliveryManifest.targets.map((entry) => entry.target)
      outcome.enabledTargetsA = doctorA.project.enabledTargets
      outcome.entryCount = Object.keys(entriesA).length

      const projectBytes = await saveProject(page)
      outcome.projectSha256 = sha256(projectBytes)
      const projectEntries = unzipSync(projectBytes)
      outcome.projectSchemaVersion = JSON.parse(new TextDecoder().decode(projectEntries['project.json'])).schemaVersion
      await context.close()

      const second = await newPage(browser_)
      context = second.context
      const reopen = second.page
      await openProject(reopen, projectBytes, `${name}.icon-project`)
      await capability.driftAssertions?.(reopen)
      const zipB = await compileFor(reopen)
      const entriesB = unzipSync(zipB)
      const doctorBBytes = entriesB['icon-doctor.json']
      outcome.zipBSha256 = sha256(zipB)
      outcome.doctorBSha256 = sha256(doctorBBytes)
      outcome.attemptB = JSON.parse(new TextDecoder().decode(doctorBBytes)).deliveryManifest.attemptId
      outcome.enabledTargetsB = JSON.parse(new TextDecoder().decode(doctorBBytes)).project.enabledTargets

      outcome.zipRoundTripByteIdentical = outcome.zipASha256 === outcome.zipBSha256
      outcome.doctorRoundTripByteIdentical = outcome.doctorASha256 === outcome.doctorBSha256
      outcome.enabledTargetsPreserved = JSON.stringify(outcome.enabledTargetsA) === JSON.stringify(outcome.enabledTargetsB)
      await capability.driftAssertions?.(reopen, JSON.parse(new TextDecoder().decode(doctorBBytes)))
      if (!outcome.zipRoundTripByteIdentical || !outcome.doctorRoundTripByteIdentical) {
        throw new Error(`Round-trip drift: zip ${outcome.zipASha256} -> ${outcome.zipBSha256}`)
      }
      outcome.result = 'PASS'
    } catch (error) {
      outcome.error = String(error?.stack ?? error)
    } finally {
      await context?.close()
    }
    results.journeyB[name] = outcome
    console.error(`[journey] ${name}: ${outcome.result}${outcome.error ? ` — ${outcome.error.split('\n')[0]}` : ''}`)
    if (outcome.result !== 'PASS') throw new Error(`Journey B capability ${name} failed: ${outcome.error}`)
  }
  return results.journeyB
}

/* ---------------- main ---------------- */

const preview = await startPreview()
let exitCode = 0
try {
  const browser = await chromium.launch()
try {
  results.journeyA = await journeyA(browser)
} catch (error) {
  results.errors.push(`journeyA: ${String(error?.stack ?? error)}`)
}
  try {
    await journeyB(browser)
  } catch (error) {
    results.errors.push(String(error?.stack ?? error))
  }
  await browser.close()
} catch (error) {
  results.errors.push(String(error?.stack ?? error))
} finally {
  preview.kill('SIGTERM')
}

writeFileSync(path.join(recordsDir, 'journey-results.json'), `${JSON.stringify(results, null, 2)}\n`)
const allB = Object.values(results.journeyB)
const pass = results.journeyA?.result === 'PASS' && !results.errors.length && allB.length === 7
  && allB.every((outcome) => outcome.result === 'PASS')
console.log(JSON.stringify({ pass, journeyA: results.journeyA?.result, journeyB: results.journeyB, errors: results.errors }, null, 2))
process.exit(pass ? 0 : 1)
