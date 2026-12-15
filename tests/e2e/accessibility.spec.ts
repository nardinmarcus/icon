import path from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { compileEnabledTargets, openDownloadReview } from './helpers/download-flow'
import { openWorkbenchSheet } from './helpers/workbench-sheets'

test.use({ serviceWorkers: 'allow' }) // offline journeys; keeps the default

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const
/* WCAG 2.5.8 Target Size Minimum (AA) floor. The compact desktop workbench uses
   32px controls; tablet and phone viewports keep 44px physical targets via --control-h. */
const TARGET_SIZE_FLOOR = 24
const VIEWPORTS = [
  { label: 'desktop', width: 1440, height: 900 },
  { label: 'tablet', width: 768, height: 1024 },
  { label: 'mobile', width: 390, height: 844 },
  { label: 'compact mobile', width: 360, height: 640 },
] as const

test.beforeEach(async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.abort('blockedbyclient'))
})

async function importPathOnlySource(page: Page): Promise<void> {
  const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
  const drawer = page.locator('details').filter({ has: page.getByText('Source and settings', { exact: true }) })
  await openWorkbenchSheet(page, 'Source')
  // State-based open: the drawer open attribute is the controlled product state.
  // Under full-suite load a summary click can land on a node a recovery remount
  // just replaced, so the click is retried until the drawer actually opens.
  for (let attempt = 0; attempt < 5 && !(await imageTab.isVisible()); attempt += 1) {
    // dispatchEvent resolves the live node at dispatch time; a coordinate click
    // can land on a node a recovery remount just replaced under full-suite load.
    await page.getByText('Source and settings', { exact: true }).dispatchEvent('click')
    await expect.poll(async () => (await drawer.getAttribute('open')) !== null, { timeout: 10_000 }).toBe(true)
    await expect(imageTab).toBeVisible()
  }
  await imageTab.click()
  await page.getByLabel('Choose source image').setInputFiles(
    path.join(process.cwd(), 'tests/e2e/fixtures/path-only.svg'),
  )
  await expect(page.getByRole('group', { name: 'Current source' })).toContainText('path-only')
  await openWorkbenchSheet(page, 'Foreground')
  await expect(page.getByRole('slider', { name: 'Foreground scale', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeEnabled()
}

function getOpenProjectInput(page: Page) {
  return page.getByLabel('Open Project')
}

async function expectNoWcagViolations(page: Page, state: string, include?: string) {
  // Wait for lazy thumbnails to decode so contrast checks measure the designed
  // card presentation, then settle one frame. (Bounded: a hung image must not
  // wedge the gate.)
  await page.evaluate(async () => {
    // Deterministic presentation: measure from a top-of-page scroll rest so a
    // mid-scroll chip resting under the sticky app bar is not flagged as an
    // occluded touch target (same convention as the a11y 88 tablet fix).
    window.scrollTo(0, 0)
    const imagesDecoded = Promise.all([...document.images].map((img) => (
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true })
          img.addEventListener('error', () => resolve(), { once: true })
        })
    )))
    await Promise.race([imagesDecoded, new Promise((resolve) => setTimeout(resolve, 2000))])
    // Settle past the 150ms color/opacity transition scale before measuring.
    await new Promise((resolve) => setTimeout(resolve, 250))
    await new Promise((resolve) => requestAnimationFrame(() => resolve()))
  })
  let builder = new AxeBuilder({ page }).withTags([...WCAG_TAGS])
  if (include) builder = builder.include(include)
  const results = await builder.analyze()
  const summary = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target,
      checks: [...node.any, ...node.all, ...node.none].map((check) => ({
        id: check.id,
        message: check.message,
        data: check.data,
      })),
    })),
  }))
  expect(results.violations, `${state}: ${JSON.stringify(summary, null, 2)}`).toEqual([])
  return results
}

async function visibleFocusOutline(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })
}

test('keeps Open Project as the single visible Tab stop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  const fileSummary = page.locator('summary').filter({ hasText: 'File' })
  await fileSummary.focus()
  await page.keyboard.press('Enter')

  const openProject = page.getByRole('button', { name: 'Open Project' })
  await expect(openProject).toHaveCount(1)
  await fileSummary.focus()
  await page.keyboard.press('Tab')
  await expect(openProject).toBeFocused()
  expect(await openProject.evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })).toBe(true)
  await expect(getOpenProjectInput(page)).toHaveAttribute('hidden', '')
})

for (const viewport of VIEWPORTS) {
  test(`passes empty and ready accessibility at ${viewport.label} ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Icon workbench' })).toBeVisible()
    if (viewport.width < 1180) {
      await page.getByText('Source and settings', { exact: true }).click()
    } else {
      await openWorkbenchSheet(page, 'Source')
    }
    await expect(page.getByRole('group', { name: 'Start with your icon' })).toBeVisible()
    await page.getByRole('tab', { name: 'Icons', exact: true }).click()
    await expect(page.getByRole('tab', { name: 'Icons', exact: true })).toHaveAttribute('aria-selected', 'true')
    const catalogSearch = page.getByRole('searchbox', { name: 'Search icons' })
    const searchBounds = await catalogSearch.boundingBox()
    expect(searchBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    expect(searchBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    const categoryHitAreas = await page.getByRole('radio', { name: /All|Open source|Brands|Emoji/ })
      .evaluateAll((radios) => radios.map((radio) => {
        const bounds = radio.parentElement?.getBoundingClientRect()
        return { width: bounds?.width ?? 0, height: bounds?.height ?? 0 }
      }))
    expect(categoryHitAreas.every(({ width, height }) => width >= TARGET_SIZE_FLOOR && height >= TARGET_SIZE_FLOOR)).toBe(true)
    await expectNoWcagViolations(page, `${viewport.label} empty Icons`)

    await catalogSearch.fill('home')
    const readyResults = page.getByLabel('Icon results')
    const firstCatalogResult = readyResults.getByRole('button').first()
    await expect(firstCatalogResult).toBeVisible()
    await firstCatalogResult.scrollIntoViewIfNeeded()
    await expect(firstCatalogResult.locator('img')).toBeVisible()
    const resultBounds = await firstCatalogResult.boundingBox()
    expect(resultBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    expect(resultBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    await firstCatalogResult.focus()
    const focusedCatalogResult = readyResults.locator('button:focus')
    await expect(focusedCatalogResult).toHaveCount(1)
    expect(await focusedCatalogResult.evaluate((element) => {
      const style = getComputedStyle(element)
      return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
    })).toBe(true)
    await expectNoWcagViolations(page, `${viewport.label} ready Icons`)

    await page.getByRole('tab', { name: 'Image', exact: true }).click()
    const intake = page.getByRole('group', { name: 'Image source intake' })
    await expect(intake).toHaveAccessibleDescription(/PNG.*JPEG.*static WebP.*safe SVG.*20 MB.*8192 px.*50 MP/i)
    const intakeBounds = await intake.boundingBox()
    expect(intakeBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    expect(intakeBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    await expect(page.getByRole('radiogroup', { name: 'Preview scene' })).toHaveCount(0)
    await expect(page.getByTestId('home-screen-scene')).toHaveCount(0)
    await expect(page.getByText('Preview · Android / Adaptive', { exact: true })).toBeVisible()
    await expect(page.getByText('Preview · Android / Adaptive · Home Screen', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('note', { name: 'Neutral contextual guidance · not device certification.' })).toHaveCount(0)
    await expect(page.getByText('Choose a source to begin the Live Preview.', { exact: true })).toBeVisible()
    await expect(page.getByText(/This canvas shows one variant/)).toHaveCount(0)
    await expectNoWcagViolations(page, `${viewport.label} empty Image`)

    await importPathOnlySource(page)
    if (viewport.width >= 1180) {
      await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Layers' })).toBeVisible()
    } else {
      await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Layers' })).toHaveCount(0)
    }
    await openWorkbenchSheet(page, 'Source')
    await expect(intake).toHaveAccessibleDescription(/PNG.*JPEG.*static WebP.*safe SVG.*20 MB.*8192 px.*50 MP/i)
    await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toBeVisible()
    const sceneSelector = page.getByRole('radiogroup', { name: 'Preview scene' })
    const sceneChoices = sceneSelector.getByRole('radio')
    await expect(sceneChoices).toHaveCount(2)
    await expect(sceneSelector.getByRole('radio', { name: 'Home Screen' })).toHaveAttribute('aria-checked', 'false')
    await expect(sceneSelector.getByRole('radio', { name: 'Canvas' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('note', { name: 'Exact view · 512 × 512 pixels.' })).toBeVisible()
    await openWorkbenchSheet(page, 'Foreground')
    const numericControls = page.getByRole('spinbutton')
    await expect(numericControls).toHaveCount(4)
    const numericMetrics = await numericControls.evaluateAll((controls) => controls.map((control) => {
      const bounds = control.parentElement?.getBoundingClientRect()
      return {
        fontSize: Number.parseFloat(getComputedStyle(control).fontSize),
        height: bounds?.height ?? 0,
        width: bounds?.width ?? 0,
      }
    }))
    expect(numericMetrics.every(({ fontSize, height, width }) => fontSize >= 16 && height >= TARGET_SIZE_FLOOR && width >= TARGET_SIZE_FLOOR)).toBe(true)
    const sceneHitAreas = await sceneChoices.evaluateAll((controls) => controls.map((control) => {
      const bounds = control.getBoundingClientRect()
      return { width: bounds.width, height: bounds.height }
    }))
    expect(sceneHitAreas.every(({ width, height }) => width >= TARGET_SIZE_FLOOR && height >= TARGET_SIZE_FLOOR)).toBe(true)
    const calibrationGuides = page.getByRole('button', { name: 'Calibration guides' })
    await expect(calibrationGuides).toHaveAttribute('aria-pressed', 'true')
    const calibrationBounds = await calibrationGuides.boundingBox()
    expect(calibrationBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    expect(calibrationBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR - 0.001)
    await openWorkbenchSheet(page, 'Icon Doctor')
    await expect(page.getByRole('heading', { name: 'Icon Doctor', level: 2 })).toBeVisible()
    await openWorkbenchSheet(page, 'Targets')
    await expect(page.getByRole('button', { name: 'Preview Android', exact: true })).toHaveAccessibleDescription(
      /Active preview.*Included in Preview and Download.*Diagnostic Ready.*Uses the shared recipe.*preview-only/i,
    )
    await expect(page.getByRole('button', { name: 'Preview iOS', exact: true })).toHaveAccessibleDescription(
      /Not active preview.*Included in Preview and Download.*Diagnostic Ready.*Uses the shared recipe.*preview-only/i,
    )
    // Present the scenario chips clear of the sticky app bar for the gate.
    await page.locator('[data-workbench-section="scenarios"]').scrollIntoViewIfNeeded()
    await expectNoWcagViolations(page, `${viewport.label} imported`)

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)

    const scenarioGeometry = await page.locator('[data-workbench-section="scenarios"] [role="radio"]')
      .evaluateAll((buttons) => buttons.map((button) => {
        const tile = button.getBoundingClientRect()
        const canvas = button.querySelector('canvas[data-scenario-preview]')?.getBoundingClientRect()
        return {
          // Tiles of a target excluded from the project (macOS by default) are not rendered.
          rendered: button.getClientRects().length > 0,
          platform: button.closest('[data-platform]')?.getAttribute('data-platform'),
          scenario: button.querySelector('[data-scenario]')?.getAttribute('data-scenario'),
          contained: Boolean(canvas)
            && (canvas?.left ?? 0) >= tile.left
            && (canvas?.right ?? 0) <= tile.right
            && (canvas?.top ?? 0) >= tile.top
            && (canvas?.bottom ?? 0) <= tile.bottom,
          centeredX: Boolean(canvas) && Math.abs(
            ((canvas?.left ?? 0) + (canvas?.width ?? 0) / 2) - (tile.left + tile.width / 2),
          ) <= 1,
          width: canvas?.width ?? 0,
          height: canvas?.height ?? 0,
        }
      }))
    expect(scenarioGeometry).toHaveLength(12)
    const renderedScenarios = scenarioGeometry.filter(({ rendered }) => rendered)
    expect(renderedScenarios).toHaveLength(11)
    expect(scenarioGeometry.filter(({ rendered }) => !rendered).map(({ platform }) => platform)).toEqual(['macos'])
    expect(renderedScenarios.every(({ contained }) => contained)).toBe(true)
    // The favicon tile is a browser-tab mock: the favicon sits top-left at its true 16-20px size.
    expect(renderedScenarios.filter(({ scenario }) => scenario !== 'web-favicon').every(({ centeredX, width, height }) => (
      centeredX && width >= 34 && height >= 34
    ))).toBe(true)
    const favicon = renderedScenarios.find(({ scenario }) => scenario === 'web-favicon')
    expect(favicon?.width ?? 0).toBeGreaterThanOrEqual(16)
    expect(favicon?.height).toBe(favicon?.width)

    const targetHitAreas = await page
      .locator('[data-workbench-section="targets"] button, [data-workbench-section="targets"] label')
      .evaluateAll((controls) => controls.filter((control) => {
        const style = getComputedStyle(control)
        return style.visibility !== 'hidden' && style.display !== 'none'
      }).map((control) => {
        const bounds = control.getBoundingClientRect()
        return { width: bounds.width, height: bounds.height }
      }))
    expect(targetHitAreas.every(({ width, height }) => width >= TARGET_SIZE_FLOOR && height >= TARGET_SIZE_FLOOR)).toBe(true)

    if (viewport.width < 1180) {
      const sectionOrder = await page.locator('[data-workbench-section]').evaluateAll((sections) => (
        sections.map((section) => section.getAttribute('data-workbench-section'))
      ))
      // Scene-wall redesign: the scenario rail precedes the Inspector (Doctor) in the single column.
      expect(sectionOrder).toEqual(['preview', 'scenarios', 'doctor', 'source', 'foreground', 'background', 'targets'])

      const positions = await Promise.all(
        ['preview', 'scenarios', 'doctor', 'source', 'foreground', 'background', 'targets'].map(async (name) => {
          const box = await page.locator(`[data-workbench-section="${name}"]`).boundingBox()
          return box?.y ?? Number.POSITIVE_INFINITY
        }),
      )
      expect(positions).toEqual([...positions].sort((left, right) => left - right))

      const rail = page.getByLabel('Export actions')
      const railBox = await rail.boundingBox()
      await expect(rail).toBeVisible()
      expect(await rail.evaluate((element) => getComputedStyle(element).position)).toBe('fixed')
      expect(Math.round((railBox?.y ?? 0) + (railBox?.height ?? 0))).toBe(viewport.height)

      await page.getByRole('tab', { name: 'Text', exact: true }).click()
      const textInput = page.getByRole('textbox', { name: 'Text' })
      const fontSelect = page.getByRole('combobox', { name: 'Font' })
      expect(Number.parseFloat(await textInput.evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)
      expect(Number.parseFloat(await fontSelect.evaluate((element) => getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)

      if (viewport.width <= 599) {
        const targetRail = page.locator('[data-workbench-section="targets"] ul')
        expect(await targetRail.evaluate((element) => getComputedStyle(element).overflowX)).toBe('auto')
        expect(await targetRail.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
      }
    } else {
      // Desktop editors are content-sized sheets (max-height: workspace - 176px); a shorter
      // window makes the tallest sheet (Foreground) overflow so its own scrolling is exercised.
      await openWorkbenchSheet(page, 'Foreground')
      await page.setViewportSize({ width: viewport.width, height: 720 })
      const editor = page.getByRole('complementary', { name: 'Source and settings' })
      const previewPanel = page.locator('[data-workbench-section="preview"]')
      const previewBefore = await previewPanel.boundingBox()

      expect(await editor.evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto')
      expect(await editor.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe('hidden')
      await page.evaluate(() => window.scrollTo(0, 100))
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeInViewport()

      await editor.evaluate((element) => { element.scrollTop = element.scrollHeight })
      const previewAfter = await previewPanel.boundingBox()
      expect(Math.round(previewAfter?.y ?? -1)).toBe(Math.round(previewBefore?.y ?? -2))
      expect(Math.round(previewAfter?.height ?? -1)).toBe(Math.round(previewBefore?.height ?? -2))
      await expect(previewPanel).toBeInViewport()
      await page.setViewportSize({ width: viewport.width, height: viewport.height })

      const workspace = await page.locator('main').boundingBox()
      expect(workspace?.width ?? 0).toBeGreaterThanOrEqual(1400)

      const fileSummary = page.getByText('File', { exact: true })
      await fileSummary.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('button', { name: 'Save Project' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Open Project' })).toBeEnabled()
      await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
      expect((await fileSummary.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    }

    if (viewport.width === 360) {
      const preview = await page.getByRole('img', { name: 'Rendered icon preview' }).boundingBox()
      expect(preview?.width ?? 0).toBeGreaterThanOrEqual(180)
    }
  })
}

for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
  test(`passes dark-mode accessibility at ${viewport.label}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    await expectNoWcagViolations(page, `${viewport.label} dark empty`)
    await importPathOnlySource(page)
    await expectNoWcagViolations(page, `${viewport.label} dark imported`)
    await page.getByRole('radio', { name: 'Canvas' }).click()
    await expectNoWcagViolations(page, `${viewport.label} dark canvas`)
  })
}

test('keeps the bounded Catalog result window and Show more focus keyboard-stable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await openWorkbenchSheet(page, 'Source')
  // Activate Icons from the keyboard so focus-visible modality stays keyboard.
  await page.getByRole('tab', { name: 'Image', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  const results = page.getByLabel('Icon results')
  await expect(results.getByRole('button')).toHaveCount(100)
  const showMore = page.getByRole('button', { name: 'Show more icons' })
  await showMore.focus()
  await expect(showMore).toBeFocused()
  expect(await showMore.evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })).toBe(true)
  await page.keyboard.press('Enter')

  await expect(results.getByRole('button')).toHaveCount(200)
  await expect(showMore).toHaveCount(0)

  const search = page.getByRole('searchbox', { name: 'Search icons' })
  await search.fill('face grinning')
  await expect(search).toBeFocused()
  await expect(results.getByRole('button', {
    name: 'Grinning face twemoji · Twemoji · color CC-BY-4.0 Twemoji graphics are licensed under CC-BY-4.0 by the Twemoji contributors and Twitter.',
    exact: true,
  })).toBeVisible()
  await expectNoWcagViolations(page, 'bounded Catalog result window')
})

test('keeps a pinned open-source Catalog result reachable and named on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByText('Source and settings', { exact: true }).click()
  await page.getByRole('tab', { name: 'Icons', exact: true }).click()
  const openSourceCategory = page.getByRole('radio', { name: 'Open source' })
  await page.locator('label').filter({ has: openSourceCategory }).click()
  const search = page.getByRole('searchbox', { name: 'Search icons' })
  await search.fill('air vent')
  const result = page.getByLabel('Icon results').getByRole('button', {
    name: 'Air Vent lucide · Lucide · outline ISC',
    exact: true,
  })
  await expect(result).toBeVisible()
  await result.scrollIntoViewIfNeeded()
  await expect(result.locator('img')).toBeVisible()
  const bounds = await result.boundingBox()
  expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  await search.focus()
  for (let step = 0; step < 8 && !await result.evaluate((element) => element === document.activeElement); step += 1) {
    await page.keyboard.press('Tab')
  }
  await expect(result).toBeFocused()
  expect(await result.evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })).toBe(true)
  await result.click()
  await expect(page.getByLabel('Current source')).toContainText('Lucide · outline · ISC')
  await expect(page.getByLabel('Icon color')).toBeVisible()
  await expectNoWcagViolations(page, 'pinned open-source Catalog result')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('keeps desktop Compare accessible, equal-width, focus-visible, and motion-free', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importPathOnlySource(page)
  // 426f991 made Canvas the default Preview scene; the Compare contract under test
  // is the Home Screen scene, so select it explicitly.
  await page.getByRole('radiogroup', { name: 'Preview scene' }).getByRole('radio', { name: 'Home Screen' }).click()

  const compare = page.getByRole('button', { name: 'Compare', exact: true })
  expect(await compare.evaluate((element) => element.tagName)).toBe('BUTTON')
  const compareBounds = await compare.boundingBox()
  expect(compareBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  expect(compareBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  await compare.focus()
  expect(await compare.evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })).toBe(true)
  await compare.click()

  await expect(page.getByRole('status')).toContainText('Baseline captured')
  const baseline = page.getByRole('group', { name: 'A · Baseline · Android · Adaptive · Home Screen · Delivered' })
  const current = page.getByRole('group', { name: 'B · Current · Android · Adaptive · Home Screen · Delivered' })
  const baselineBox = await baseline.boundingBox()
  const currentBox = await current.boundingBox()
  expect(Math.abs((baselineBox?.width ?? 0) - (currentBox?.width ?? 0))).toBeLessThanOrEqual(1)
  expect(Math.abs((baselineBox?.y ?? 0) - (currentBox?.y ?? 0))).toBeLessThanOrEqual(1)
  const compareStage = page.locator('[data-workbench-section="preview"] [data-compare="active"]')
  const deliveryNoteBox = await page.getByText(/Home Screen is a neutral contextual scene/).boundingBox()
  const compareStageBox = await compareStage.boundingBox()
  expect((compareStageBox?.y ?? 0) + (compareStageBox?.height ?? 0)).toBeLessThanOrEqual(deliveryNoteBox?.y ?? 0)
  expect(await compareStage.evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto')
  await compareStage.evaluate((element) => { element.scrollTop = element.scrollHeight })
  const legendBox = await page.getByRole('note', { name: 'Android Adaptive calibration legend' }).boundingBox()
  expect((legendBox?.y ?? 0) + (legendBox?.height ?? 0)).toBeLessThanOrEqual((compareStageBox?.y ?? 0) + (compareStageBox?.height ?? 0))

  const compareActions = page.getByRole('button', { name: /Update baseline|Exit compare/ })
  await expect(compareActions).toHaveCount(2)
  expect(await compareActions.evaluateAll((controls) => controls.every((control) => {
    const bounds = control.getBoundingClientRect()
    // WCAG 2.5.8 floor per the confirmed compact-desktop target-size policy.
    return control.tagName === 'BUTTON' && bounds.width >= 24 && bounds.height >= 24
  }))).toBe(true)
  const exit = page.getByRole('button', { name: 'Exit compare' })
  await expect(exit).toBeFocused()
  expect(await exit.evaluate((element) => {
    const style = getComputedStyle(element)
    return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
  })).toBe(true)

  const canvases = page.getByRole('img', { name: /rendered icon preview/ })
  expect(await canvases.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element)
    return { animation: style.animationName, transition: style.transitionDuration }
  }))).toEqual([
    { animation: 'none', transition: '0s' },
    { animation: 'none', transition: '0s' },
  ])
  await expectNoWcagViolations(page, 'desktop compare light')
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await expectNoWcagViolations(page, 'desktop compare dark reduced motion')
  expect(await canvases.evaluateAll((elements) => elements.every((element) => {
    const style = getComputedStyle(element)
    return style.animationName === 'none' && style.transitionDuration === '0s'
  }))).toBe(true)

  await exit.click()
  await expect(compare).toBeFocused()
})

test('keeps desktop Layers read-only, reachable, and bound to B · Current', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Layers' })).toHaveCount(0)
  await importPathOnlySource(page)

  const layers = page.getByRole('button', { name: 'Layers' })
  const bounds = await layers.boundingBox()
  expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
  await layers.focus()
  expect(await visibleFocusOutline(page, 'button[aria-controls="layers-summary"]')).toBe(true)
  await layers.click()

  const summary = page.getByRole('region', { name: 'Layers · Android / Adaptive' })
  await expect(summary.getByRole('listitem')).toHaveCount(3)
  await expect(summary).toContainText(/Foreground.*Shared.*Source.*Shared.*Background.*Shared/)
  await expectNoWcagViolations(page, 'desktop Layers light', '#layers-summary')

  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(summary).toContainText('B · Current · Android / Adaptive')
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toBeVisible()
  await summary.getByRole('button', { name: 'Go to Source' }).click()
  await expect(page.getByRole('tab', { name: 'Image' })).toBeFocused()

  await page.setViewportSize({ width: 1179, height: 900 })
  await expect(page.getByRole('button', { name: 'Layers' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: /Layers/ })).toHaveCount(0)
})

for (const width of [1179, 900, 768, 390, 360]) {
  test(`keeps ${width}px on the single Preview path without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await importPathOnlySource(page)
    await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Layers' })).toHaveCount(0)
    await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toHaveCount(1)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}

test('keeps source tabs, target previews, and focus indication keyboard-operable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  await openWorkbenchSheet(page, 'Source')
  const iconsTab = page.getByRole('tab', { name: 'Icons', exact: true })
  const imageTab = page.getByRole('tab', { name: 'Image', exact: true })
  const textTab = page.getByRole('tab', { name: 'Text', exact: true })
  await expect(imageTab).toHaveAttribute('aria-selected', 'true')
  await iconsTab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(imageTab).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(textTab).toBeFocused()
  await expect(textTab).toHaveAttribute('aria-selected', 'true')
  expect(await visibleFocusOutline(page, '#source-tab-text')).toBe(true)
  await page.keyboard.press('End')
  await expect(textTab).toBeFocused()
  await page.keyboard.press('Home')
  await expect(iconsTab).toBeFocused()

  await page.keyboard.press('ArrowRight')
  await expect(imageTab).toBeFocused()

  const intake = page.getByRole('group', { name: 'Image source intake' })
  await intake.focus()
  await expect(intake).toBeFocused()
  expect(await visibleFocusOutline(page, '[aria-label="Image source intake"]')).toBe(true)

  await importPathOnlySource(page)
  const homeScreen = page.getByRole('radio', { name: 'Home Screen' })
  const canvasScene = page.getByRole('radio', { name: 'Canvas' })
  await homeScreen.focus()
  await page.keyboard.press('ArrowDown')
  await expect(canvasScene).toBeFocused()
  await expect(canvasScene).toHaveAttribute('aria-checked', 'true')
  expect(await visibleFocusOutline(page, '[role="radiogroup"][aria-label="Preview scene"] button[role="radio"][aria-checked="true"]')).toBe(true)
  await page.keyboard.press('Home')
  await expect(homeScreen).toBeFocused()
  await page.keyboard.press('End')
  await expect(canvasScene).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(homeScreen).toBeFocused()

  const calibrationGuides = page.getByRole('button', { name: 'Calibration guides' })
  await calibrationGuides.focus()
  await page.keyboard.press('Space')
  await expect(calibrationGuides).toHaveAttribute('aria-pressed', 'false')
  expect(await visibleFocusOutline(page, 'button[aria-label="Calibration guides"]')).toBe(true)
  await page.keyboard.press('Space')
  await expect(calibrationGuides).toHaveAttribute('aria-pressed', 'true')

  await openWorkbenchSheet(page, 'Targets', { keyboard: true })
  const android = page.getByRole('button', { name: 'Preview Android', exact: true })
  const ios = page.getByRole('button', { name: 'Preview iOS', exact: true })
  await android.focus()
  await page.keyboard.press('ArrowRight')
  await expect(ios).toBeFocused()
  await expect(ios).toHaveAttribute('aria-pressed', 'true')
  expect(await visibleFocusOutline(page, 'button[aria-label="Preview iOS"]')).toBe(true)

  const includeIos = page.getByRole('checkbox', { name: 'Include iOS in Preview and Download' })
  await includeIos.focus()
  await page.keyboard.press('Space')
  await expect(includeIos).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Preview Web', exact: true })).toBeFocused()

  const customizeAndroid = page.getByRole('button', { name: 'Customize Android' })
  await customizeAndroid.click()
  await openWorkbenchSheet(page, 'Foreground')
  await page.getByRole('slider', { name: 'Foreground scale', exact: true }).fill('0.83')
  await openWorkbenchSheet(page, 'Targets')
  await page.getByRole('button', { name: 'Reset Android Adaptive to shared' }).click()
  await expect(customizeAndroid).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileAndroid = page.getByRole('button', { name: 'Preview Android', exact: true })
  const mobileWeb = page.getByRole('button', { name: 'Preview Web', exact: true })
  await expect(mobileAndroid).toBeFocused()
  await page.keyboard.press('End')
  await expect(mobileWeb).toBeFocused()
  await expect.poll(() => page.locator('[data-workbench-section="targets"] ul').evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await page.keyboard.press('Home')
  await expect(mobileAndroid).toBeFocused()
  await page.getByRole('tab', { name: 'Text', exact: true }).click()
  const textInput = page.getByRole('textbox', { name: 'Text' })
  await textInput.focus()
  await page.setViewportSize({ width: 1024, height: 844 })
  await expect(textInput).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(textInput).toBeFocused()

  const dropShadow = page.getByRole('radio', { name: 'Drop Shadow' })
  await dropShadow.focus()
  await page.setViewportSize({ width: 1024, height: 844 })
  await expect(dropShadow).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dropShadow).toBeFocused()

  const backgroundImage = page.getByRole('button', { name: 'Image', exact: true })
  await backgroundImage.focus()
  await page.setViewportSize({ width: 1024, height: 844 })
  await expect(backgroundImage).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(backgroundImage).toBeFocused()
})

test('keeps calibration guides stable for 200% zoom-equivalent reflow and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await importPathOnlySource(page)
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.getByRole('img', { name: /rendered icon preview/ })).toHaveCount(2)
  expect(await page.getByRole('img', { name: /rendered icon preview/ }).evaluateAll((elements) => (
    elements.every((element) => {
      const style = getComputedStyle(element)
      return style.animationName === 'none' && style.transitionDuration === '0s'
    })
  ))).toBe(true)

  await page.setViewportSize({ width: 720, height: 450 })
  await expect(page.getByRole('group', { name: /A · Baseline/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Rendered icon preview' })).toHaveCount(1)
  // The source rail (with the Image source intake) lives in the settings drawer at ≤1179px.
  await page.getByText('Source and settings', { exact: true }).click()
  const intake = page.getByRole('group', { name: 'Image source intake' })
  expect(await intake.evaluate((element) => {
    const style = getComputedStyle(element)
    return Math.max(...style.transitionDuration.split(',').map((duration) => Number.parseFloat(duration)))
  })).toBeLessThanOrEqual(0.1)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(720)

  const guides = page.getByRole('button', { name: 'Calibration guides' })
  const androidOverlay = page.getByRole('group', { name: 'Android Adaptive calibration guides' })
  await expect(androidOverlay).toBeVisible()
  expect(await androidOverlay.evaluate((element) => {
    const style = getComputedStyle(element)
    return { animation: style.animationName, transition: style.transitionDuration }
  })).toEqual({ animation: 'none', transition: '0s' })

  const homeScreen = page.getByRole('radio', { name: 'Home Screen' })
  const canvasScene = page.getByRole('radio', { name: 'Canvas' })
  await canvasScene.click()
  await expect(canvasScene).toHaveAttribute('aria-checked', 'true')
  await expect(androidOverlay).toBeVisible()
  expect(await page.getByTestId('canvas-scene').evaluate((element) => {
    const style = getComputedStyle(element)
    return { animation: style.animationName, transition: style.transitionDuration }
  })).toEqual({ animation: 'none', transition: '0s' })
  expect(await page.getByLabel('Rendered icon preview').evaluate((element) => {
    const style = getComputedStyle(element)
    return { animation: style.animationName, transition: style.transitionDuration }
  })).toEqual({ animation: 'none', transition: '0s' })
  await homeScreen.click()
  await expect(homeScreen).toHaveAttribute('aria-checked', 'true')

  await guides.click()
  await guides.click()
  await page.getByRole('button', { name: 'Preview Web', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Calibration guides' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(720)
})

test('keeps public information reachable and accessible on mobile', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  // The public-information footer lives in the settings drawer at ≤1179px.
  await page.getByText('Source and settings', { exact: true }).click()

  const footer = page.getByRole('contentinfo', { name: 'Public information' })
  await footer.scrollIntoViewIfNeeded()
  await expect(footer).not.toContainText('Web technical preview.')
  await expect(footer).not.toContainText(/Public MVP certification remains incomplete/)
  const links = footer.getByRole('link')
  await expect(links).toHaveCount(4)
  const hitAreas = await links.evaluateAll((entries) => entries.map((entry) => {
    const bounds = entry.getBoundingClientRect()
    return { width: bounds.width, height: bounds.height }
  }))
  expect(hitAreas.every(({ width, height }) => width >= TARGET_SIZE_FLOOR && height >= TARGET_SIZE_FLOOR)).toBe(true)

  const privacy = footer.getByRole('link', { name: 'Privacy' })
  // Enter the footer link via keyboard so the :focus-visible outline engages.
  // WebKit (Safari) excludes links from the default Tab cycle; Alt+Tab is the
  // keyboard route to links there.
  await privacy.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(privacy).toBeFocused()
  expect(await visibleFocusOutline(page, 'footer[aria-label="Public information"] a[href="/privacy.html"]')).toBe(true)

  for (const publicPage of [
    { path: '/privacy.html', heading: 'Privacy' },
    { path: '/notices.html', heading: 'Third-party notices' },
    { path: '/sources.html', heading: 'Specification sources' },
    { path: '/integration.html', heading: 'Integration help' },
  ]) {
    await page.goto(publicPage.path)
    await expect(page.getByRole('heading', { name: publicPage.heading, level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Icon Web technical preview' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await expectNoWcagViolations(page, publicPage.path)
  }
})

for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
  test(`associates validation errors at ${viewport.label}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/')
    await openWorkbenchSheet(page, 'Source')

    const sourceInput = page.getByLabel('Choose source image')
    await sourceInput.setInputFiles({
      name: 'unsafe.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    })
    await expect(sourceInput).toHaveAttribute('aria-invalid', 'true')
    await expect(sourceInput).toHaveAccessibleDescription(/not allowed|SVG/i)
    await expectNoWcagViolations(page, `${viewport.label} source error`)

    await page.reload()
    const fileSummary = page.locator('summary').filter({ hasText: 'File' })
    await fileSummary.focus()
    await page.keyboard.press('Enter')
    const openProjectInput = getOpenProjectInput(page)
    await openProjectInput.setInputFiles({
      name: 'wrong.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a project'),
    })
    const openProject = page.getByRole('button', { name: 'Open Project' })
    await expect(openProject).toHaveAttribute('aria-invalid', 'true')
    await expect(openProject).toHaveAccessibleDescription(/\.icon-project/i)
    await expectNoWcagViolations(page, `${viewport.label} project error`)

    await page.reload()
    await openWorkbenchSheet(page, 'Source')
    const textTab = page.getByRole('tab', { name: 'Text', exact: true })
    if (!(await textTab.isVisible())) {
      await page.getByText('Source and settings', { exact: true }).click()
    }
    await textTab.click()
    const textInput = page.getByRole('textbox', { name: 'Text' })
    await textInput.fill('ABCDEFGHIJKLM')
    await expect(textInput).toHaveAttribute('aria-invalid', 'true')
    await expect(textInput).toHaveAccessibleDescription(/Use 1–12 characters from the supported scripts/i)
    await expect(page.getByRole('alert')).toBeVisible()
    await expectNoWcagViolations(page, `${viewport.label} text error`)

    await page.getByRole('tab', { name: 'Image', exact: true }).click()
    await importPathOnlySource(page)
    const numeric = page.getByRole('spinbutton', { name: 'Foreground scale exact value' })
    await numeric.fill('151')
    await expect(numeric).toHaveAttribute('aria-invalid', 'true')
    await expect(numeric).toHaveAccessibleDescription(/25 to 150%.*1% steps/i)
    await expectNoWcagViolations(page, `${viewport.label} numeric error`)
    await numeric.blur()
    await expect(numeric).toHaveAttribute('aria-invalid', 'false')
    await expect(numeric).toHaveValue('73')

    await openWorkbenchSheet(page, 'Background')
    const hexInput = page.getByRole('textbox', { name: 'Background hex value' })
    await hexInput.fill('invalid')
    await hexInput.blur()
    await expect(hexInput).toHaveAttribute('aria-invalid', 'true')
    await expect(hexInput).toHaveValue('invalid')
    await expect(hexInput).toHaveAccessibleDescription(/hex/i)
    await expectNoWcagViolations(page, `${viewport.label} background error`)
    await hexInput.focus()
    await page.keyboard.press('Escape')
    await expect(hexInput).toHaveAttribute('aria-invalid', 'false')
    await expect(hexInput).toHaveValue('#0b6bd3')
    await expect(hexInput).toBeFocused()
  })
}

test('moves export completion focus to Doctor and returns Cancel to Download', async ({ page }) => {
  // Two full compiles with the Drop Shadow effect on a fresh page; under
  // full-serial webkit load the first review materialization has exceeded
  // the 30s default (same budget family as the a11y 801 Doctor Fix loop).
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await importPathOnlySource(page)
  await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()

  await compileEnabledTargets(page)
  const warning = page.getByRole('button', { name: /^Review warning:/ })
  await expect(warning).toHaveCount(1)
  await warning.click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Continue & Download' }).click()
  const download = await downloadPromise
  await download.path()
  const doctorHeading = page.getByRole('heading', { name: 'Icon Doctor', level: 2 })
  await expect(doctorHeading).toBeFocused()
  await expect(doctorHeading).toBeInViewport()
  await download.delete()

  await openDownloadReview(page)
  // Maintainer decision 1 (#226): the reviewed outer-shadow warning persists across
  // attempts, so the second compile is not re-presented a warning review.
  await expect(page.getByRole('button', { name: /^Review warning:/ })).toHaveCount(0)
  const cancel = page.getByRole('button', { name: 'Cancel Export' })
  await cancel.click()
  await expect(page.getByRole('status')).toContainText('Export cancelled')
  // Post-cancel design: the attempt is recorded as cancelled in the Artifact Gallery
  // and Download stays disabled until the user explicitly prepares again.
  const gallery = page.getByRole('region', { name: 'Generated files' })
  await expect(gallery).toHaveAttribute('data-gallery-phase', 'cancelled')
  await expect(page.getByRole('button', { name: 'Download ZIP' })).toBeDisabled()
  await expect(gallery.getByRole('button', { name: 'Prepare again' })).toBeVisible()
})

test('keeps Doctor Fix reachable and focus-visible across responsive and zoom-equivalent layouts', async ({ page }) => {
  // Six full compile-and-fix scenarios; slower engines exceed the 90s slow
  // multiplier under release-e2e load.
  test.setTimeout(180_000)
  const scenarios = [
    { label: 'desktop light', width: 1440, height: 900, colorScheme: 'light', reducedMotion: 'no-preference' },
    { label: '900px dark reduced', width: 900, height: 900, colorScheme: 'dark', reducedMotion: 'reduce' },
    { label: '899px light', width: 899, height: 900, colorScheme: 'light', reducedMotion: 'no-preference' },
    { label: 'mobile light reduced', width: 390, height: 844, colorScheme: 'light', reducedMotion: 'reduce' },
    { label: 'compact dark', width: 360, height: 640, colorScheme: 'dark', reducedMotion: 'no-preference' },
    { label: '200% zoom-equivalent dark reduced', width: 720, height: 450, colorScheme: 'dark', reducedMotion: 'reduce' },
  ] as const

  let downloads = 0
  page.on('download', () => { downloads += 1 })

  for (const scenario of scenarios) {
    downloads = 0
    await page.emulateMedia({ colorScheme: scenario.colorScheme, reducedMotion: scenario.reducedMotion })
    await page.setViewportSize({ width: scenario.width, height: scenario.height })
    await page.goto('/')
    await importPathOnlySource(page)
    await page.getByRole('group', { name: 'Effect' }).getByText('Drop Shadow', { exact: true }).click()
    await compileEnabledTargets(page)

    const issue = page.getByRole('listitem').filter({ hasText: 'android.play.icon.no-outer-shadow' })
    const fix = issue.getByRole('button', { name: 'Fix: Google Play outer-shadow review' })
    const issueActions = issue.getByRole('button')
    await expect(issueActions).toHaveCount(2)
    await expect(issueActions.first()).toHaveAccessibleName('Review warning: Google Play outer-shadow review')
    await expect(issueActions.last()).toHaveAccessibleName('Fix: Google Play outer-shadow review')
    await expect(fix).toHaveJSProperty('tagName', 'BUTTON')
    const fixBounds = await fix.boundingBox()
    expect(fixBounds?.width ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    expect(fixBounds?.height ?? 0).toBeGreaterThanOrEqual(TARGET_SIZE_FLOOR)
    await fix.scrollIntoViewIfNeeded()
    await expect(fix).toBeInViewport()
    await expectNoWcagViolations(page, `${scenario.label} Doctor Fix`, '[data-doctor-issue]')
    await issueActions.first().focus()
    await page.keyboard.press('Tab')
    await expect(fix).toBeFocused()
    expect(await visibleFocusOutline(page, 'button[aria-label="Fix: Google Play outer-shadow review"]')).toBe(true)

    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Cancel Export' })).toHaveCount(0)
    expect(downloads).toBe(0)

    const destination = page.locator(
      `[data-doctor-fix-destination="${scenario.width >= 900 ? 'effect' : 'preview-context'}"]`,
    )
    await expect(destination).toBeFocused()
    await expect(destination).toBeInViewport()
    expect(await visibleFocusOutline(
      page,
      `[data-doctor-fix-destination="${scenario.width >= 900 ? 'effect' : 'preview-context'}"]`,
    )).toBe(true)

    if (scenario.width >= 900) {
      // The Fix lands in the Foreground sheet; Customize Android lives in the (closed) Targets sheet.
      await expect(page.getByRole('button', { name: 'Customize Android', includeHidden: true })).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('status')).toContainText('Fix · Android / Adaptive / Effect · make the correction')
    } else {
      await expect(page.getByRole('button', { name: 'Customize Android' })).toHaveCount(0)
      await expect(page.getByRole('status')).toContainText('requires a window at least 900px wide')
    }

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(scenario.width)

    if (scenario.width === 720) {
      await page.setViewportSize({ width: 900, height: 450 })
      await expect(page.getByRole('button', { name: 'Customize Android' })).toHaveAttribute('aria-expanded', 'false')
      await expect(page.locator('[data-doctor-fix-destination="preview-context"]')).toBeFocused()
    }
  }
})

test('exposes the offline notice as a named reachable status', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await context.setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  const notice = page.getByRole('region', { name: 'Network status' })
  await expect(notice).toContainText('Offline')
  await expect(notice).toHaveAttribute('aria-live', 'polite')
  await expectNoWcagViolations(page, 'offline notice')
  await context.setOffline(false)
})

test('keeps the blocked Service Worker update notice above AA contrast', async ({ page }) => {
  await page.addInitScript(() => { window.__ICON_E2E_PWA_UPDATE_AVAILABLE__ = true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  const notice = page.getByRole('region', { name: 'Application update' })
  await expect(notice).toContainText('Update available')
  await openWorkbenchSheet(page, 'Source')
  await page.getByRole('tab', { name: 'Text', exact: true }).click()
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Blocked update draft')
  await expect(notice).toContainText('Apply or discard the pending Text draft first.')
  await expect(notice.getByRole('button', { name: 'Secure work and update' })).toBeDisabled()

  const results = await expectNoWcagViolations(
    page,
    'blocked Service Worker update notice',
    '[aria-label="Application update"]',
  )
  const copyContrast = results.passes
    .find((rule) => rule.id === 'color-contrast')
    ?.nodes.find((node) => node.html.includes('The current version stays active'))
    ?.any.find((check) => check.id === 'color-contrast')
    ?.data as { bgColor?: string; contrastRatio?: number } | undefined
  // Assert the AA ratio, not a frozen background color: the notice tint token
  // moved to #cedfe3 with the platform-ledger redesign.
  expect(copyContrast?.contrastRatio, JSON.stringify(copyContrast)).toBeGreaterThanOrEqual(4.6)
})
