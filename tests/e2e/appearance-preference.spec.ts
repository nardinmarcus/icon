import { expect, test, type Page } from '@playwright/test'
import { openDisplayMenu } from './helpers/workbench-sheets'

test.use({ serviceWorkers: 'block' })

type AppearanceSnapshot = Readonly<{
  tokens: Readonly<{
    ink: string
    frostedSurface: string
    hairline: string
  }>
  themeColor: string | null
}>

async function appearanceSnapshot(page: Page): Promise<AppearanceSnapshot> {
  return page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return {
      tokens: {
        ink: style.getPropertyValue('--color-ink').trim(),
        frostedSurface: style.getPropertyValue('--color-surface-frosted').trim(),
        hairline: style.getPropertyValue('--color-hairline').trim(),
      },
      themeColor: [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
        .find((meta) => !meta.media || window.matchMedia(meta.media).matches)?.content ?? null,
    }
  })
}

async function canonicalInkContrast(page: Page): Promise<number> {
  return page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement)
    const resolveColor = (value: string): readonly [number, number, number, number] => {
      const probe = document.createElement('span')
      probe.style.color = value
      document.body.append(probe)
      const channels = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? []
      probe.remove()
      return [channels[0] ?? 0, channels[1] ?? 0, channels[2] ?? 0, channels[3] ?? 1]
    }
    const composite = (
      foreground: readonly [number, number, number, number],
      background: readonly [number, number, number, number],
    ): readonly [number, number, number] => [
      foreground[0] * foreground[3] + background[0] * (1 - foreground[3]),
      foreground[1] * foreground[3] + background[1] * (1 - foreground[3]),
      foreground[2] * foreground[3] + background[2] * (1 - foreground[3]),
    ]
    const luminance = (color: readonly [number, number, number]): number => {
      const [red, green, blue] = color.map((channel) => {
        const normalized = channel / 255
        return normalized <= 0.04045
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }

    const canvas = resolveColor(rootStyle.getPropertyValue('--color-canvas'))
    const ink = composite(resolveColor(rootStyle.getPropertyValue('--color-ink')), canvas)
    const canvasLuminance = luminance([canvas[0], canvas[1], canvas[2]])
    const inkLuminance = luminance(ink)
    return (Math.max(canvasLuminance, inkLuminance) + 0.05)
      / (Math.min(canvasLuminance, inkLuminance) + 0.05)
  })
}

function cssTimeToMilliseconds(value: string): number {
  const match = value.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)$/)
  if (!match) {
    throw new Error(`Invalid CSS time token: ${value}`)
  }

  const milliseconds = Number(match[1]) * (match[2] === 's' ? 1000 : 1)
  if (!Number.isFinite(milliseconds)) {
    throw new Error(`Invalid CSS time number: ${value}`)
  }
  return milliseconds
}

test('keeps exactly one OS-matching theme color when all built modules abort', async ({ page }) => {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') {
      await route.abort('blockedbyclient')
      return
    }
    await route.continue()
  })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')

  expect(await page.locator('#root').evaluate((root) => root.childElementCount)).toBe(0)

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const metas = await page.locator('meta[name="theme-color"]').evaluateAll((elements) => (
      elements.map((element) => {
        const meta = element as HTMLMetaElement
        return {
          id: meta.id,
          content: meta.content,
          media: meta.getAttribute('media'),
          matches: window.matchMedia(meta.media).matches,
        }
      })
    ))

    expect(metas).toEqual([
      {
        id: 'workbench-theme-color-light',
        content: '#FFFFFF',
        media: '(prefers-color-scheme: light)',
        matches: colorScheme === 'light',
      },
      {
        id: 'workbench-theme-color-dark',
        content: '#0F1828',
        media: '(prefers-color-scheme: dark)',
        matches: colorScheme === 'dark',
      },
    ])
    expect(new Set(metas.map(({ id }) => id)).size).toBe(2)
    expect(metas.filter(({ matches }) => matches)).toHaveLength(1)
  }
})

test('keeps forced Dark coherent on a light OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')

  const appearance = page.getByRole('group', { name: 'Workbench Appearance' })
  await expect(appearance.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'dark')
  const systemDark = await appearanceSnapshot(page)

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'light')
  await appearance.getByRole('button', { name: 'Dark' }).click()
  await expect(appearance.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'dark')
  const forcedDark = await appearanceSnapshot(page)

  expect(forcedDark.themeColor).toBe(systemDark.themeColor)
  expect(forcedDark.tokens).toEqual(systemDark.tokens)
})

test('keeps forced Light and theme color coherent on a dark OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')

  const appearance = page.getByRole('group', { name: 'Workbench Appearance' })
  const systemLight = await appearanceSnapshot(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'dark')
  await appearance.getByRole('button', { name: 'Light' }).click()
  await expect(appearance.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'light')

  expect(await appearanceSnapshot(page)).toEqual(systemLight)
})

test('reloads only the device-local preference and fails malformed storage to System', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')

  const appearance = page.getByRole('group', { name: 'Workbench Appearance' })
  await appearance.getByRole('button', { name: 'Dark' }).click()
  await page.reload()
  await expect(appearance.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'dark')

  await page.evaluate(() => localStorage.setItem('icon.appearance-preference.v1', 'sepia'))
  await page.reload()
  await expect(appearance.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-workbench-appearance', 'light')
  await expect.poll(() => page.evaluate(
    () => localStorage.getItem('icon.appearance-preference.v1'),
  )).toBe('system')
})

test('retains focus, contrast, reduced motion, and the 360px responsive boundary', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await openDisplayMenu(page, { keyboard: true })

  const appearance = page.getByRole('group', { name: 'Workbench Appearance' })
  for (const name of ['Light', 'Dark'] as const) {
    const option = appearance.getByRole('button', { name })
    await option.focus()
    await page.keyboard.press('Enter')
    await expect(option).toBeFocused()
    await expect(option).toHaveAttribute('aria-pressed', 'true')
    expect(await option.evaluate((element) => {
      const style = getComputedStyle(element)
      return style.outlineStyle !== 'none' && style.outlineWidth !== '0px'
    })).toBe(true)
    expect(await canonicalInkContrast(page)).toBeGreaterThanOrEqual(4.5)
  }

  const reducedMotion = await page.evaluate(() => ({
    press: getComputedStyle(document.documentElement).getPropertyValue('--motion-press').trim(),
    panel: getComputedStyle(document.documentElement).getPropertyValue('--motion-panel').trim(),
    fitsViewport: document.documentElement.scrollWidth <= window.innerWidth,
  }))
  expect(cssTimeToMilliseconds(reducedMotion.press)).toBe(0)
  expect(cssTimeToMilliseconds(reducedMotion.panel)).toBe(0)
  expect(reducedMotion.fitsViewport).toBe(true)
  await expect(appearance).toBeVisible()
})
