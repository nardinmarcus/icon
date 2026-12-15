import { createHash } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Download, type Page } from '@playwright/test'
import { openDownloadReview } from './helpers/download-flow'
import { openWorkbenchSheet } from './helpers/workbench-sheets'

test.use({ serviceWorkers: 'block' })

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const

type ArtifactUrlLog = Readonly<{
  created: readonly string[]
  revoked: readonly string[]
  events: readonly Readonly<{ kind: 'create' | 'revoke'; url: string }>[]
  live: readonly string[]
  maxLive: number
}>

type ArtifactGallerySnapshot = Readonly<{
  present: boolean
  attemptId: string | null
  manifestIdentity: string | null
  manifestRevision: string | null
  phase: string | null
}>

type ArtifactGalleryObservation = Readonly<{
  snapshots: readonly ArtifactGallerySnapshot[]
  checkpoint: () => number
  settle: () => Promise<void>
  disconnect: () => void
}>

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
  await page.addInitScript(() => {
    const created: string[] = []
    const revoked: string[] = []
    const events: Array<{ kind: 'create' | 'revoke'; url: string }> = []
    const live = new Set<string>()
    let maxLive = 0
    const createObjectURL = URL.createObjectURL.bind(URL)
    const revokeObjectURL = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (object) => {
      const url = createObjectURL(object)
      created.push(url)
      events.push({ kind: 'create', url })
      live.add(url)
      maxLive = Math.max(maxLive, live.size)
      return url
    }
    URL.revokeObjectURL = (url) => {
      revoked.push(url)
      events.push({ kind: 'revoke', url })
      live.delete(url)
      revokeObjectURL(url)
    }
    Object.defineProperty(window, '__artifactUrlLog', {
      configurable: false,
      value: {
        created,
        revoked,
        events,
        get live() { return [...live] },
        get maxLive() { return maxLive },
      },
    })
  })
})

async function selectOrbitSample(page: Page): Promise<void> {
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Image' }).click()
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('Orbit')
}

type DigestGateMode = 'hold' | 'reject'

async function installSourceExampleDigestGate(page: Page, mode: DigestGateMode): Promise<void> {
  await page.addInitScript(({ mode: gateMode }: { mode: DigestGateMode }) => {
    const nativeDigest = crypto.subtle.digest.bind(crypto.subtle)
    let matches = 0
    let released = gateMode !== 'hold'
    let releaseCalls = 0
    let releaseHold = () => {}
    const holdPromise = gateMode === 'hold'
      ? new Promise<void>((resolve) => {
        releaseHold = () => {
          released = true
          resolve()
        }
      })
      : Promise.resolve()
    Object.defineProperty(window, '__sourceExampleDigestGate', {
      configurable: false,
      value: {
        get matches() { return matches },
        get released() { return released },
        get releaseCalls() { return releaseCalls },
        release() {
          releaseCalls += 1
          releaseHold()
        },
      },
    })
    Object.defineProperty(crypto.subtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> => {
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        const algorithmName = typeof algorithm === 'string' ? algorithm : algorithm.name
        const text = new TextDecoder().decode(bytes)
        const isSourceExampleFixture = algorithmName.toUpperCase() === 'SHA-256'
          && text.startsWith('{"checkedAt":')
          && text.includes('"fixtureId":"source-examples"')
          && text.includes('"licenseNotice":')
          && text.includes('"samples":[')
        if (isSourceExampleFixture) {
          matches += 1
          if (gateMode === 'hold') await holdPromise
          if (gateMode === 'reject') throw new Error('Test source-examples fixture digest rejected.')
        }
        return nativeDigest(algorithm, data)
      },
    })
  }, { mode })
}

async function digestGateMatches(page: Page): Promise<number> {
  return page.evaluate(() => (
    (window as typeof window & {
      __sourceExampleDigestGate?: { matches: number }
    }).__sourceExampleDigestGate?.matches ?? 0
  ))
}

async function releaseSourceExampleDigestGate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const gate = (window as typeof window & {
      __sourceExampleDigestGate?: { release: () => void }
    }).__sourceExampleDigestGate
    if (!gate) throw new Error('Source-example digest gate is not installed.')
    gate.release()
  })
}

async function sourceExampleDigestGateState(page: Page): Promise<Readonly<{
  matches: number
  released: boolean
  releaseCalls: number
}>> {
  return page.evaluate(() => {
    const gate = (window as typeof window & {
      __sourceExampleDigestGate?: { matches: number; released: boolean; releaseCalls: number }
    }).__sourceExampleDigestGate
    if (!gate) throw new Error('Source-example digest gate is not installed.')
    return {
      matches: gate.matches,
      released: gate.released,
      releaseCalls: gate.releaseCalls,
    }
  })
}

async function artifactUrlLog(page: Page): Promise<ArtifactUrlLog> {
  return page.evaluate(() => {
    const log = (window as typeof window & {
      __artifactUrlLog?: ArtifactUrlLog
    }).__artifactUrlLog
    if (!log) throw new Error('Artifact URL log is not installed.')
    return {
      created: [...log.created],
      revoked: [...log.revoked],
      events: log.events.map((event) => ({ ...event })),
      live: [...log.live],
      maxLive: log.maxLive,
    }
  })
}

async function beginArtifactGalleryObservation(page: Page): Promise<void> {
  await page.evaluate(() => {
    const snapshots: ArtifactGallerySnapshot[] = []
    let previous = ''
    const record = () => {
      const gallery = document.querySelector<HTMLElement>(
        'section[role="region"][aria-labelledby="artifact-gallery-title"]',
      )
      const snapshot = {
        present: gallery !== null,
        attemptId: gallery?.getAttribute('data-attempt-id') ?? null,
        manifestIdentity: gallery?.getAttribute('data-manifest-identity') ?? null,
        manifestRevision: gallery?.getAttribute('data-manifest-revision') ?? null,
        phase: gallery?.getAttribute('data-gallery-phase') ?? null,
      }
      const encoded = JSON.stringify(snapshot)
      if (encoded !== previous) snapshots.push(snapshot)
      previous = encoded
    }
    record()
    const observer = new MutationObserver(record)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'data-attempt-id',
        'data-manifest-identity',
        'data-manifest-revision',
        'data-gallery-phase',
      ],
    })
    Object.defineProperty(window, '__artifactGalleryObservation', {
      configurable: false,
      value: {
        snapshots,
        checkpoint: () => snapshots.length,
        settle: () => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        }),
        disconnect: () => observer.disconnect(),
      },
    })
  })
}

async function artifactGallerySnapshots(page: Page): Promise<readonly ArtifactGallerySnapshot[]> {
  return page.evaluate(() => {
    const observation = (window as typeof window & {
      __artifactGalleryObservation?: ArtifactGalleryObservation
    }).__artifactGalleryObservation
    if (!observation) throw new Error('Artifact Gallery observation is not installed.')
    return observation.snapshots.map((snapshot) => ({ ...snapshot }))
  })
}

async function artifactGalleryObservationCheckpoint(page: Page): Promise<number> {
  return page.evaluate(() => {
    const observation = (window as typeof window & {
      __artifactGalleryObservation?: ArtifactGalleryObservation
    }).__artifactGalleryObservation
    if (!observation) throw new Error('Artifact Gallery observation is not installed.')
    return observation.checkpoint()
  })
}

async function settleArtifactGalleryObservation(page: Page): Promise<void> {
  await page.evaluate(() => {
    const observation = (window as typeof window & {
      __artifactGalleryObservation?: ArtifactGalleryObservation
    }).__artifactGalleryObservation
    if (!observation) throw new Error('Artifact Gallery observation is not installed.')
    return observation.settle()
  })
}

async function stopArtifactGalleryObservation(page: Page): Promise<void> {
  await page.evaluate(() => {
    const observation = (window as typeof window & {
      __artifactGalleryObservation?: ArtifactGalleryObservation
    }).__artifactGalleryObservation
    if (!observation) throw new Error('Artifact Gallery observation is not installed.')
    observation.disconnect()
  })
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Download stream is unavailable.')
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function openFileMenu(page: Page): Promise<void> {
  const fileMenu = page.locator('details').filter({ has: page.getByText('File', { exact: true }) })
  if (!(await fileMenu.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await fileMenu.locator('summary').click()
  }
}

async function saveProjectBytes(page: Page): Promise<Buffer> {
  await openFileMenu(page)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save Project' }).click()
  const bytes = await downloadBytes(await downloadPromise)
  await expect(page.getByRole('status')).toContainText('Saved')
  return bytes
}

async function establishOrbitRecovery(page: Page): Promise<void> {
  await page.goto('/')
  await selectOrbitSample(page)
  await openWorkbenchSheet(page, 'Icon Doctor')
  const gallery = page.getByRole('region', { name: 'Generated files' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')
}

async function expectReloadedAttemptPreparing(page: Page): Promise<ReturnType<Page['getByRole']>> {
  await openWorkbenchSheet(page, 'Icon Doctor')
  await expect(page.getByRole('region', { name: 'Generated files' })).toBeVisible()
  // State checks below keep working while other dock sheets take the shared slot.
  const gallery = page.getByRole('region', { name: 'Generated files', includeHidden: true })
  await expect(gallery).toHaveAttribute('data-attempt-id', /^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-manifest-revision', /^\d+$/)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
  await expect(gallery).toHaveAttribute('data-doctor-state', 'pending')
  return gallery
}

test('inspects actual active-target bytes from one eager attempt with accessible responsive lifecycle', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await selectOrbitSample(page)
  await openWorkbenchSheet(page, 'Icon Doctor')

  const gallery = page.getByRole('region', { name: 'Generated files' })
  // Phase checks while another dock sheet holds the shared slot.
  const galleryState = page.getByRole('region', { name: 'Generated files', includeHidden: true })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(gallery.locator('details')).not.toHaveAttribute('open', '')
  const options = gallery.locator('[role="option"]')
  await expect(options.first()).toBeHidden()
  const summary = gallery.locator('summary')
  const summaryTouchMetrics = await summary.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    touchAction: getComputedStyle(element).touchAction,
  }))
  expect(summaryTouchMetrics.height).toBeGreaterThanOrEqual(32)
  expect(summaryTouchMetrics.touchAction).toBe('manipulation')
  await summary.click()
  await expect(gallery.locator('details')).toHaveAttribute('open', '')
  await expect(options.first()).toBeVisible()
  const attemptId = await gallery.getAttribute('data-attempt-id')
  expect(attemptId).toMatch(/^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-doctor-state', 'prepared')
  await expect(gallery).toHaveAttribute('data-doctor-attempt-id', attemptId ?? '')
  expect(await options.count()).toBeGreaterThan(1)
  const touchMetrics = await options.evaluateAll((elements) => elements.map((element, index) => {
    const rect = element.getBoundingClientRect()
    const nextRect = elements[index + 1]?.getBoundingClientRect()
    return {
      height: rect.height,
      // Firefox keeps 1/64-px layout units; normalize to the design grid precision.
      gapAfter: nextRect ? Math.round((nextRect.top - rect.bottom) * 100) / 100 : undefined,
      touchAction: getComputedStyle(element).touchAction,
    }
  }))
  expect(touchMetrics.every(({ height }) => height >= 32)).toBe(true)
  expect(touchMetrics.slice(0, -1).every(({ gapAfter }) => (gapAfter ?? 0) >= 8)).toBe(true)
  expect(touchMetrics.every(({ touchAction }) => touchAction === 'manipulation')).toBe(true)

  const first = options.first()
  await expect(first).toHaveAttribute('aria-selected', 'true')
  const metadata = await first.evaluate((element) => {
    const item = element as HTMLElement
    return {
      identity: item.dataset.artifactIdentity ?? '',
      path: item.dataset.archivePath ?? '',
      mediaType: item.dataset.mediaType ?? '',
      byteLength: Number(item.dataset.byteLength),
      sha256: item.dataset.sha256 ?? '',
    }
  })
  expect(metadata.identity).not.toBe('')
  expect(metadata.path).not.toBe('')
  expect(metadata.mediaType.startsWith('image/')).toBe(true)
  expect(metadata.byteLength).toBeGreaterThan(0)
  expect(metadata.sha256).toMatch(/^[a-f0-9]{64}$/)

  const preview = gallery.getByRole('img', { name: new RegExp(metadata.path) })
  await expect(preview).toBeVisible()
  const previewUrl = await preview.getAttribute('src')
  expect(previewUrl).toMatch(/^blob:/)
  const previewBytes = await page.evaluate(async (url) => {
    if (!url) throw new Error('Artifact preview URL is missing.')
    return [...new Uint8Array(await (await fetch(url)).arrayBuffer())]
  }, previewUrl)
  expect(previewBytes).toHaveLength(metadata.byteLength)
  expect(createHash('sha256').update(Uint8Array.from(previewBytes)).digest('hex')).toBe(metadata.sha256)

  await first.focus()
  await page.keyboard.press('End')
  await expect(options.last()).toBeFocused()
  await expect(options.last()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => page.evaluate((url) => {
    const log = (window as typeof window & {
      __artifactUrlLog: { revoked: string[] }
    }).__artifactUrlLog
    return url ? log.revoked.includes(url) : false
  }, previewUrl)).toBe(true)
  await page.keyboard.press('Home')
  await expect(options.first()).toBeFocused()
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')

  const axe = await new AxeBuilder({ page })
    .include('[data-gallery-phase]')
    .withTags([...WCAG_TAGS])
    .analyze()
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([])

  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()
  await expect(galleryState).toHaveAttribute('data-gallery-phase', 'prepared')
  await openDownloadReview(page)
  const cancellationReview = page.getByRole('dialog', { name: 'Download Review' })
  await cancellationReview.getByRole('button', { name: 'Confirm & Download' }).click()
  await expect(page.getByRole('button', { name: /^Review warning:/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Cancel Export' }).click()
  await expect(galleryState).toHaveAttribute('data-gallery-phase', 'cancelled')
  await openWorkbenchSheet(page, 'Icon Doctor')
  const prepareAgain = gallery.getByRole('button', { name: 'Prepare again' })
  const prepareAgainTouchMetrics = await prepareAgain.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    touchAction: getComputedStyle(element).touchAction,
  }))
  expect(prepareAgainTouchMetrics.height).toBeGreaterThanOrEqual(32)
  expect(prepareAgainTouchMetrics.touchAction).toBe('manipulation')
  await prepareAgain.click()
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  const repreparedAttemptId = await gallery.getAttribute('data-attempt-id')
  expect(repreparedAttemptId).toMatch(/^delivery-attempt-/)
  expect(repreparedAttemptId).not.toBe(attemptId)

  await page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' }).click()
  await expect(page.getByRole('region', { name: '生成的文件' })).toBeVisible()
  await expect(page.getByText('选中文件只用于查看详情。')).toBeVisible()
  await expect(page.getByText('这里显示你正在预览的平台的文件。ZIP 会包含所有已启用的平台。', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '生成的文件' })).toContainText('正在预览的平台')
  expect(await page.getByRole('region', { name: '生成的文件' }).innerText()).not.toMatch(/\b(?:attempt|revision|pending|ready|failed)\b/i)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const mobileGallery = page.getByRole('region', { name: '生成的文件' })
  await expect(mobileGallery).toBeVisible()
  const observed = { bounds: null as Awaited<ReturnType<typeof mobileGallery.boundingBox>> }
  await expect.poll(async () => {
    observed.bounds = await mobileGallery.boundingBox()
    return observed.bounds !== null
  }).toBe(true)
  if (!observed.bounds) throw new Error('Visible mobile Gallery did not expose a bounding box.')
  expect(observed.bounds.x).toBeGreaterThanOrEqual(0)
  expect(observed.bounds.x + observed.bounds.width).toBeLessThanOrEqual(390)

  await openDownloadReview(page, 'zh-CN')
  const review = page.getByRole('dialog', { name: '下载复核' })
  await expect(review).toBeVisible()
  expect(await review.getAttribute('data-attempt-id')).toBe(repreparedAttemptId)
  await expect(review.getByRole('button', { name: '确认并下载' })).toBeVisible()
})

test('holds the real recovered Orbit prepare pending until the exact Chinese Doctor state is inspected', async ({ page }) => {
  test.setTimeout(120_000)
  await establishOrbitRecovery(page)
  await installSourceExampleDigestGate(page, 'hold')
  await page.reload()

  await expectReloadedAttemptPreparing(page)
  await expect.poll(() => digestGateMatches(page), { timeout: 30_000 }).toBeGreaterThan(0)
  await page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' }).click()
  const chineseGallery = page.getByRole('region', { name: '生成的文件' })
  await expect(chineseGallery).toHaveAttribute('data-gallery-phase', 'preparing')
  const details = chineseGallery.locator('details')
  await details.locator('summary').click()
  await expect(details).toHaveAttribute('open', '')
  await expect(chineseGallery.getByText('Icon 医生尚未就绪。', { exact: true })).toBeVisible()

  await releaseSourceExampleDigestGate(page)
  await expect(chineseGallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(chineseGallery).toHaveAttribute('data-doctor-state', 'prepared')
})

test('rejects the real recovered Orbit prepare through the source-examples digest and shows exact Chinese failure copy', async ({ page }) => {
  test.setTimeout(120_000)
  await establishOrbitRecovery(page)
  await installSourceExampleDigestGate(page, 'reject')
  await page.reload()

  await openWorkbenchSheet(page, 'Icon Doctor')
  const gallery = page.getByRole('region', { name: 'Generated files' })
  await expect(gallery).toBeVisible()
  await expect(gallery).toHaveAttribute('data-attempt-id', /^delivery-attempt-/)
  await expect(gallery).toHaveAttribute('data-manifest-revision', /^\d+$/)
  await expect.poll(() => digestGateMatches(page), { timeout: 30_000 }).toBeGreaterThan(0)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'failed')
  await expect(gallery).toHaveAttribute('data-doctor-state', 'failed')

  await page.getByRole('group', { name: 'Display Locale' }).getByRole('button', { name: '中文' }).click()
  const chineseGallery = page.getByRole('region', { name: '生成的文件' })
  await expect(chineseGallery.getByText('生成失败，无法下载。', { exact: true })).toBeVisible()
})

test('cancels obsolete Artifact Gallery work across rapid target switching, Open, and Clear without leaking object URLs', async ({ page }) => {
  // Same budget as the held/rejected digest-gate journeys above, which this
  // one extends. Delivery Compilation and Target previews raster on the main
  // thread; on Linux WebKit (software rendering) each raster is a 250-800 ms
  // task, so every actionability check waits out frames. The journey runs two
  // compilations plus three preview switches and took 25-35 s on CI WebKit,
  // straddling the default 30 s test timeout; no single wait was near its own
  // 15 s limit and every state assertion below is unchanged.
  test.setTimeout(120_000)
  await establishOrbitRecovery(page)
  await openWorkbenchSheet(page, 'Foreground')
  const effectGroup = page.getByRole('group', { name: 'Effect', includeHidden: true })
  const noEffect = effectGroup.getByRole('radio', { name: 'None', exact: true, includeHidden: true })
  const dropShadow = effectGroup.getByRole('radio', { name: 'Drop Shadow', exact: true, includeHidden: true })
  await expect(noEffect).toBeChecked()
  const projectBytes = await saveProjectBytes(page)
  await effectGroup.getByText('Drop Shadow', { exact: true }).click()
  await expect(dropShadow).toBeChecked()
  await expect(page.getByRole('status')).toContainText('Auto-saved in this browser')

  await installSourceExampleDigestGate(page, 'hold')
  await page.reload()

  const gallery = await expectReloadedAttemptPreparing(page)
  await expect.poll(() => digestGateMatches(page)).toBeGreaterThan(0)
  const obsoleteAttemptId = await gallery.getAttribute('data-attempt-id')
  const obsoleteManifestIdentity = await gallery.getAttribute('data-manifest-identity')
  const obsoleteManifestRevision = await gallery.getAttribute('data-manifest-revision')
  const obsoleteGateMatches = await digestGateMatches(page)
  if (!obsoleteAttemptId || !obsoleteManifestIdentity || !obsoleteManifestRevision) {
    throw new Error('Held Artifact Gallery content identity is missing.')
  }
  await expect(dropShadow).toBeChecked()

  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Preview Android' }).click()
  await expect(page.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
  await expect(gallery).toHaveAttribute('data-attempt-id', obsoleteAttemptId)
  await expect(gallery).toHaveAttribute('data-manifest-identity', obsoleteManifestIdentity)
  await expect(gallery).toHaveAttribute('data-manifest-revision', obsoleteManifestRevision)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
  await page.getByRole('button', { name: 'Preview Web' }).click()
  await expect(page.getByRole('button', { name: 'Preview Web' })).toHaveAttribute('aria-pressed', 'true')
  await expect(gallery).toHaveAttribute('data-attempt-id', obsoleteAttemptId)
  await expect(gallery).toHaveAttribute('data-manifest-identity', obsoleteManifestIdentity)
  await expect(gallery).toHaveAttribute('data-manifest-revision', obsoleteManifestRevision)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
  await page.getByRole('button', { name: 'Preview Android' }).click()
  await expect(page.getByRole('button', { name: 'Preview Android' })).toHaveAttribute('aria-pressed', 'true')
  await expect(gallery).toHaveAttribute('data-attempt-id', obsoleteAttemptId)
  await expect(gallery).toHaveAttribute('data-manifest-identity', obsoleteManifestIdentity)
  await expect(gallery).toHaveAttribute('data-manifest-revision', obsoleteManifestRevision)
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')

  await page.getByLabel('Open Project').setInputFiles({
    name: 'artifact-gallery-lifecycle.icon-project',
    mimeType: 'application/vnd.icon-project+zip',
    buffer: projectBytes,
  })
  await expect(noEffect).toBeChecked()
  await expect(page.getByRole('status')).toContainText('Opened artifact-gallery-lifecycle.icon-project')
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'preparing')
  await expect.poll(() => digestGateMatches(page)).toBeGreaterThan(obsoleteGateMatches)
  await expect.poll(() => gallery.getAttribute('data-attempt-id')).not.toBe(obsoleteAttemptId)
  await expect.poll(() => gallery.getAttribute('data-manifest-identity')).not.toBe(obsoleteManifestIdentity)
  const currentAttemptId = await gallery.getAttribute('data-attempt-id')
  if (!currentAttemptId) {
    throw new Error('Opened project did not publish its Delivery Compilation attempt identity.')
  }
  expect(await sourceExampleDigestGateState(page)).toMatchObject({
    released: false,
    releaseCalls: 0,
  })
  await beginArtifactGalleryObservation(page)
  const releaseCheckpoint = await artifactGalleryObservationCheckpoint(page)

  await releaseSourceExampleDigestGate(page)
  await expect.poll(() => sourceExampleDigestGateState(page)).toMatchObject({
    released: true,
    releaseCalls: 1,
  })
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'prepared')
  await expect(gallery).toHaveAttribute('data-attempt-id', currentAttemptId)
  await expect(gallery).not.toHaveAttribute('data-manifest-identity', obsoleteManifestIdentity)
  await settleArtifactGalleryObservation(page)
  const releaseSuffix = (await artifactGallerySnapshots(page)).slice(releaseCheckpoint)
  expect(releaseSuffix.filter((snapshot) => snapshot.present).map((snapshot) => snapshot.attemptId))
    .not.toContain(obsoleteAttemptId)
  expect(releaseSuffix.filter((snapshot) => snapshot.present).map((snapshot) => snapshot.manifestIdentity))
    .not.toContain(obsoleteManifestIdentity)
  const preview = gallery.locator('img[src^="blob:"]')
  await expect(preview).toHaveCount(1)
  const publishedUrl = await preview.getAttribute('src')
  if (!publishedUrl) throw new Error('Current Artifact Gallery preview URL is missing.')
  const publishedLog = await artifactUrlLog(page)
  expect(publishedLog.created).toEqual([publishedUrl])
  expect(publishedLog.live).toEqual([publishedUrl])
  expect(publishedLog.maxLive).toBeLessThanOrEqual(1)

  const clearCheckpoint = await artifactGalleryObservationCheckpoint(page)
  page.once('dialog', (dialog) => void dialog.accept())
  await openFileMenu(page)
  await page.getByRole('button', { name: 'Clear Project' }).click()
  await expect(page.getByRole('status')).toContainText('Project cleared')
  await expect(page.getByRole('region', { name: 'Generated files' })).toHaveCount(0)
  await expect.poll(async () => (await artifactUrlLog(page)).live).toEqual([])

  const clearedLog = await artifactUrlLog(page)
  expect(clearedLog.revoked).toContain(publishedUrl)
  expect(clearedLog.maxLive).toBeLessThanOrEqual(1)
  const createIndex = clearedLog.events.findIndex((event) => event.kind === 'create' && event.url === publishedUrl)
  const revokeIndex = clearedLog.events.findIndex((event) => event.kind === 'revoke' && event.url === publishedUrl)
  expect(createIndex).toBeGreaterThanOrEqual(0)
  expect(revokeIndex).toBeGreaterThan(createIndex)
  expect(await page.evaluate(async (url) => {
    try {
      await (await fetch(url)).arrayBuffer()
      return true
    } catch {
      return false
    }
  }, publishedUrl)).toBe(false)
  await settleArtifactGalleryObservation(page)
  const clearSuffix = (await artifactGallerySnapshots(page)).slice(clearCheckpoint)
  // The in-flight final manifest of the CURRENT attempt may legally publish
  // between the Clear click and the Clear commit — the attempt is still current
  // until the commit, and the abort still wins afterwards (verified by the
  // object-URL ledger above). Since #266's inter-raster drains moved that
  // finalize publish past the click on slower engines (CI webkit run
  // 34458980476), the suffix may begin with that attempt's prepared
  // transitions; it must never contain a NEW attempt, revisions must increase
  // strictly, and the Gallery must end absent.
  expect(clearSuffix.at(-1)).toEqual({
    present: false,
    attemptId: null,
    manifestIdentity: null,
    manifestRevision: null,
    phase: null,
  })
  let previousRevision = 0
  for (const snapshot of clearSuffix.slice(0, -1)) {
    expect(snapshot.present).toBe(true)
    expect(snapshot.attemptId).toBe(currentAttemptId)
    expect(snapshot.phase).toBe('prepared')
    const revision = Number(snapshot.manifestRevision)
    expect(revision).toBeGreaterThan(previousRevision)
    previousRevision = revision
  }
  await stopArtifactGalleryObservation(page)
})
