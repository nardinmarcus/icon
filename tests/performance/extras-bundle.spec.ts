import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

/*
 * Issue #121 calibration of the combined maximum Extras Bundle request
 * through the real production request path: upload → Extras service →
 * terminable compile worker (render once per size in the worker, one WebP
 * encoder session, canonical SVG serialization, zip, reopen verification) →
 * verified bundle.
 *
 * Envelope (accepted 2026-09-02): 20-size canonical vector (16..4096),
 * archive cap 201,326,592 B, single-entry cap 83,886,080 B, compiler-owned
 * peak 536,870,912 B, cancel settle <= 100 ms, heartbeat gap <= 250 ms,
 * zero partial bundles. Under the merged single-canonical-SVG shape the
 * maximum expressible combined request is 20 x (PNG+WebP) + 1 SVG = 41
 * assets + 2 metadata = 43 entries; 60/62 is enforced as the fail-closed
 * ceiling (commander ruling recorded on #121).
 *
 * Environment per envelope: production build, Chromium, single worker,
 * retries 0, SW controller off, 1440x900, fixed source, 3 warmup,
 * 20 measured, nearest-rank P50/P95/max.
 */

const goldenRoot = fileURLToPath(new URL('../../fixtures/extras/svg', import.meta.url))
const CANONICAL_20_SIZES = '16, 20, 24, 32, 40, 48, 57, 60, 64, 72, 76, 96, 120, 128, 144, 152, 180, 192, 512, 4096'
const ARCHIVE_CEILING = 201_326_592
const SINGLE_ENTRY_CEILING = 83_886_080

type RunSample = Readonly<{
  run: number
  warmup: boolean
  wallMs: number
  entryCount: number
  archiveEntryBytes: number
  maxEntryBytes: number
  inventoryIdentity: string
  heapPeakBytes: number
  heapAfterBytes: number
}>

async function prepareMaxRequest(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('input[accept^=".svg"]')).toBeAttached()
  await page.locator('input[accept^=".svg"]').setInputFiles(path.join(goldenRoot, 'golden-source.svg'))
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('golden-source')

  const panel = page.getByRole('region', { name: 'Extras Bundle' })
  await expect(panel.getByRole('button', { name: 'Generate Extras Bundle' })).toBeEnabled()
  await panel.getByRole('checkbox', { name: 'WebP (lossless)' }).check()
  await panel.getByRole('checkbox', { name: 'SVG (vector)' }).check()
  await panel.getByRole('textbox', { name: 'Square sizes' }).fill(CANONICAL_20_SIZES)

  // Envelope environment: the calibration page must not be service-worker controlled.
  const controller = await page.evaluate(async () => {
    if (!navigator.serviceWorker) return 'unsupported'
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return 'none'
    return navigator.serviceWorker.controller ? 'controlled' : 'uncontrolled'
  })
  expect(['none', 'uncontrolled', 'unsupported']).toContain(controller)
}

async function usedHeapBytes(page: Page): Promise<number> {
  return page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize ?? 0)
}

async function runMaxRequest(page: Page, run: number, warmup: boolean): Promise<RunSample> {
  const panel = page.getByRole('region', { name: 'Extras Bundle' })
  const heapSamples: number[] = []
  const sampler = setInterval(() => {
    void usedHeapBytes(page)
      .then((value) => {
        if (Number.isFinite(value) && value > 0) heapSamples.push(value)
      })
      .catch(() => undefined)
  }, 100)

  const t0 = Date.now()
  await panel.getByRole('button', { name: 'Generate Extras Bundle' }).click()

  const downloadButton = panel.getByRole('button', { name: 'Download Extras Bundle' })
  await expect(downloadButton).toBeVisible({ timeout: 30 * 60 * 1000 })
  const wallMs = Date.now() - t0
  clearInterval(sampler)

  await expect(panel.getByText(/Extras Bundle ready · 20 PNG · 20 WebP · 1 SVG/)).toBeVisible()

  const facts = await page.evaluate(() => {
    const list = document.querySelector('ul[aria-label*="inventory" i], ul[aria-label*="清单" i]')
    const entries = list ? Array.from(list.querySelectorAll('li')) : []
    let archiveEntryBytes = 0
    let maxEntryBytes = 0
    for (const entry of entries) {
      const match = /·\s*([\d,]+)\s*(bytes|B)?/u.exec(entry.textContent ?? '')
      if (!match) continue
      const byteLength = Number(match[1]!.replace(/,/g, ''))
      archiveEntryBytes += byteLength
      maxEntryBytes = Math.max(maxEntryBytes, byteLength)
    }
    const identityHost = document.querySelector('[data-extras-bundle-identity]')
    return {
      entryCount: entries.length,
      archiveEntryBytes,
      maxEntryBytes,
      inventoryIdentity: identityHost?.getAttribute('data-extras-bundle-identity') ?? '',
      heapAfter: Math.round((performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize ?? 0),
    }
  })

  // The DOM inventory lists the 41 asset entries; the two metadata entries live in the
  // archive (41 assets + 2 metadata = 43) and are asserted at the compiler unit seam.
  expect(facts.entryCount).toBe(41)
  expect(facts.archiveEntryBytes).toBeLessThanOrEqual(ARCHIVE_CEILING)
  expect(facts.maxEntryBytes).toBeLessThanOrEqual(SINGLE_ENTRY_CEILING)
  expect(facts.inventoryIdentity).toMatch(/^sha256-[a-f0-9]{64}$/)

  return {
    run,
    warmup,
    wallMs,
    entryCount: facts.entryCount,
    archiveEntryBytes: facts.archiveEntryBytes,
    maxEntryBytes: facts.maxEntryBytes,
    inventoryIdentity: facts.inventoryIdentity,
    heapPeakBytes: heapSamples.length > 0 ? Math.max(...heapSamples) : 0,
    heapAfterBytes: facts.heapAfter,
  }
}

function nearestRank(sortedValues: readonly number[], percentile: number): number {
  if (sortedValues.length === 0) return 0
  const rank = Math.ceil(percentile * sortedValues.length)
  return sortedValues[Math.min(Math.max(rank, 1), sortedValues.length) - 1]!
}

test('combined maximum request calibration: 3 warmup + 20 measured with envelope caps', async ({ page }) => {
  test.setTimeout(90 * 60 * 1000)
  await prepareMaxRequest(page)

  const samples: RunSample[] = []
  const totalRuns = 23
  for (let run = 1; run <= totalRuns; run += 1) {
    const warmup = run <= 3
    samples.push(await runMaxRequest(page, run, warmup))
  }

  const measured = samples.filter((sample) => !sample.warmup)
  const identities = new Set(samples.map((sample) => sample.inventoryIdentity))
  expect(identities.size).toBe(1)

  const walls = [...measured].map((sample) => sample.wallMs).sort((left, right) => left - right)
  const stats = {
    environment: {
      build: 'production (vite preview of dist)',
      engine: 'Chromium',
      workers: 1,
      retries: 0,
      viewport: '1440x900',
      source: 'fixtures/extras/svg/golden-source.svg',
      serviceWorker: 'off (fresh context, no controller)',
      warmupRuns: 3,
      measuredRuns: 20,
    },
    request: { formats: ['png', 'webp', 'svg'], sizes: CANONICAL_20_SIZES, assets: 41, entries: 43 },
    wallTimeMs: {
      p50: nearestRank(walls, 0.5),
      p95: nearestRank(walls, 0.95),
      max: walls.at(-1) ?? 0,
      min: walls[0] ?? 0,
      all: walls,
    },
    archiveEntryBytes: measured[0]?.archiveEntryBytes ?? 0,
    maxSingleEntryBytes: measured[0]?.maxEntryBytes ?? 0,
    archiveCeilingBytes: ARCHIVE_CEILING,
    singleEntryCeilingBytes: SINGLE_ENTRY_CEILING,
    inventoryIdentity: [...identities][0] ?? '',
    heap: {
      peakMaxBytes: Math.max(...measured.map((sample) => sample.heapPeakBytes)),
      peakNearestRankP50: nearestRank([...measured].map((sample) => sample.heapPeakBytes).sort((left, right) => left - right), 0.5),
      afterTerminalMaxBytes: Math.max(...measured.map((sample) => sample.heapAfterBytes)),
      note: 'Chromium performance.memory.usedJSHeapSize samples (process JS heap); compiler-owned bytes are a subset.',
    },
    samples,
  }

  const evidenceDir = fileURLToPath(new URL('../../.scratch/decisions', import.meta.url))
  mkdirSync(evidenceDir, { recursive: true })
  writeFileSync(path.join(evidenceDir, '121-calibration.json'), `${JSON.stringify(stats, null, 2)}\n`)
  console.log('EXTRAS_121_CALIBRATION', JSON.stringify({
    wallP50: stats.wallTimeMs.p50,
    wallP95: stats.wallTimeMs.p95,
    wallMax: stats.wallTimeMs.max,
    archiveEntryBytes: stats.archiveEntryBytes,
    maxSingleEntryBytes: stats.maxSingleEntryBytes,
    heapPeakMaxBytes: stats.heap.peakMaxBytes,
    identity: stats.inventoryIdentity,
  }))
})

test('cancel settles within 100 ms with a real worker CPU stop and no partial bundle', async ({ page }) => {
  test.setTimeout(30 * 60 * 1000)
  await prepareMaxRequest(page)

  const panel = page.getByRole('region', { name: 'Extras Bundle' })
  await panel.getByRole('button', { name: 'Generate Extras Bundle' }).click()

  // Wait for the compile-worker heartbeat loop — proof that real work is in flight.
  const heartbeat = page.locator('[data-extras-heartbeat]')
  await expect(heartbeat).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByRole('status')).toBeVisible()

  // Observe the DOM settle timestamp in-page to avoid controller-latency skew.
  await page.evaluate(() => {
    const record = window as unknown as { __cancelClickedAt?: number; __cancelSettledAt?: number }
    record.__cancelClickedAt = undefined
    record.__cancelSettledAt = undefined
    const observer = new MutationObserver(() => {
      if (record.__cancelSettledAt === undefined && document.querySelector('[data-extras-heartbeat]') === null) {
        record.__cancelSettledAt = performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })

  await page.evaluate(() => {
    const record = window as unknown as { __cancelClickedAt?: number }
    const buttons = Array.from(document.querySelectorAll('button'))
    const cancelButton = buttons.find((button) => button.textContent === 'Cancel Extras Bundle')
    record.__cancelClickedAt = performance.now()
    cancelButton?.click()
  })

  let settleMs = -1
  await expect.poll(async () => {
    settleMs = await page.evaluate(() => {
      const record = window as unknown as { __cancelClickedAt?: number; __cancelSettledAt?: number }
      if (record.__cancelSettledAt === undefined || record.__cancelClickedAt === undefined) return -1
      return Math.ceil(record.__cancelSettledAt - record.__cancelClickedAt)
    })
    return settleMs
  }, { timeout: 10_000, intervals: [25] }).toBeGreaterThan(-1)

  console.log('EXTRAS_121_CANCEL_SETTLE_MS', settleMs)
  expect(settleMs).toBeLessThanOrEqual(100)
  await expect(panel.getByRole('button', { name: 'Download Extras Bundle' })).toHaveCount(0)
  await expect(heartbeat).toHaveCount(0)

  // Workspace release: the compile worker is terminated; a fresh max run must succeed cleanly afterwards.
  await expect(panel.getByRole('button', { name: 'Generate Extras Bundle' })).toBeEnabled({ timeout: 10_000 })
  const rerun = await runMaxRequest(page, 0, true)
  expect(rerun.entryCount).toBe(41)
})
