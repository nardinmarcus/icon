import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sha256Hex, textBytes, type ArtifactNode } from '../export/artifact'
import { encodeIco } from '../export/ico'
import { encodeRgbaPng } from '../export/png'
import { importPathOnlySvg } from '../import/svg'
import { createDefaultProject, snapshotProject } from '../model/project'
import type { ImportedText } from '../model/types'
import { androidAdapter } from '../platforms/android/adapter'
import { iosAdapter } from '../platforms/ios/adapter'
import { webAdapter } from '../platforms/web/adapter'
import { resolveTargetDeliveryPlan, type TargetDeliveryPlan } from '../platforms/delivery-plan'
import { macosPlatformAdapter } from '../platforms/macos/platform-adapter'
import { validateArtifactGraph } from './validate-artifacts'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z" fill="#fff"/></svg>'
const targets = ['android', 'ios', 'web'] as const

function parseSolidColor(value: string): readonly [number, number, number, number] {
  const match = /^rgba\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4]) * 255)]
}

function plans(project: ReturnType<typeof snapshotProject>): readonly TargetDeliveryPlan[] {
  return targets.map((target) => resolveTargetDeliveryPlan(project, target))
}

function renderAndroid(project: ReturnType<typeof snapshotProject>) {
  return androidAdapter.render(resolveTargetDeliveryPlan(project, 'android'))
}

function renderWeb(project: ReturnType<typeof snapshotProject>) {
  return webAdapter.render(resolveTargetDeliveryPlan(project, 'web'))
}

function renderIos(project: ReturnType<typeof snapshotProject>) {
  return iosAdapter.render(resolveTargetDeliveryPlan(project, 'ios'))
}

function validate(project: ReturnType<typeof snapshotProject>, nodes: readonly ArtifactNode[]) {
  return validateArtifactGraph(project, nodes, plans(project))
}

beforeAll(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('ImageData', class {
    data: Uint8ClampedArray
    width: number
    height: number

    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data
      this.width = width
      this.height = height
    }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = new Uint8ClampedArray(this.width * this.height * 4)
    const centerOffset = Math.floor(this.width * this.height / 2) * 4
    let fillStyle: string | CanvasGradient | CanvasPattern = 'rgba(0 0 0 / 0)'
    return {
      canvas: this,
      beginPath() {},
      clearRect() {
        pixels.fill(0)
      },
      clip() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      drawImage() {},
      fill() {
        if (pixels.length >= 4 && typeof fillStyle === 'string') {
          pixels.set(parseSolidColor(fillStyle), centerOffset)
        }
      },
      fillRect() {
        const color = typeof fillStyle === 'string' ? parseSolidColor(fillStyle) : [0, 0, 0, 255] as const
        for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(color, offset)
      },
      get fillStyle() {
        return fillStyle
      },
      set fillStyle(value: string | CanvasGradient | CanvasPattern) {
        fillStyle = value
      },
      getImageData: () => ({ data: pixels }),
      putImageData(image: ImageData) {
        pixels.set(image.data.subarray(0, pixels.length))
      },
      rect() {},
      restore() {},
      save() {},
      scale() {},
      translate() {},
    } as unknown as CanvasRenderingContext2D
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function gradientProject() {
  const source = await importPathOnlySvg({ name: 'Gradient.svg', text: svg, byteLength: svg.length })
  const base = createDefaultProject(source)
  return snapshotProject({
    ...base,
    enabledTargets: ['android'],
    recipe: {
      ...base.recipe,
      background: {
        kind: 'linear-gradient',
        startColor: { red: 255, green: 0, blue: 0, alpha: 255 },
        endColor: { red: 0, green: 0, blue: 255, alpha: 255 },
        angleDegrees: 0,
      },
    },
  })
}

async function effectProject() {
  const source = await importPathOnlySvg({ name: 'Effect.svg', text: svg, byteLength: svg.length })
  const base = createDefaultProject(source)
  return snapshotProject({
    ...base,
    enabledTargets: ['android'],
    recipe: {
      ...base.recipe,
      foreground: { ...base.recipe.foreground, effect: 'drop-shadow' },
    },
  })
}

async function webProject() {
  const source = await importPathOnlySvg({ name: 'Web.svg', text: svg, byteLength: svg.length })
  return snapshotProject({ ...createDefaultProject(source), enabledTargets: ['web'] })
}

async function iosProject(
  appearances: Readonly<{
    dark?: Readonly<{ enabled: boolean; transparent?: boolean }>
    tinted?: Readonly<{ enabled: boolean }>
  }> = {},
) {
  const source = await importPathOnlySvg({ name: 'iOS.svg', text: svg, byteLength: svg.length })
  const base = createDefaultProject(source)
  return snapshotProject({
    ...base,
    enabledTargets: ['ios'],
    overrides: {
      ios: {
        appearances: {
          ...(appearances.dark
            ? {
                dark: {
                  enabled: appearances.dark.enabled,
                  recipe: appearances.dark.transparent
                    ? { background: { kind: 'solid' as const, color: { red: 0, green: 0, blue: 0, alpha: 0 } } }
                    : {},
                },
              }
            : {}),
          ...(appearances.tinted
            ? { tinted: { enabled: appearances.tinted.enabled, recipe: {} } }
            : {}),
        },
      },
    },
  })
}

function textProject() {
  const canonicalAsset = {
    kind: 'raster' as const,
    name: 'A',
    byteLength: 1,
    originalMediaType: 'image/png' as const,
    width: 1,
    height: 1,
    rgba: new Uint8ClampedArray([0, 0, 0, 255]),
    alphaBounds: { minX: 0, minY: 0, width: 1, height: 1 },
    normalizedPng: new Uint8Array([1]),
    sha256: 'c'.repeat(64),
  }
  const source: ImportedText = {
    kind: 'text',
    name: 'A',
    intent: {
      text: 'A',
      letterSpacing: 0,
      font: { id: 'abeezee-regular', version: '1.003', fingerprint: `sha256-${'a'.repeat(64)}` },
    },
    compilation: {
      registryId: 'builtin-fonts',
      registryVersion: '1.0.0',
      registryHash: `sha256-${'b'.repeat(64)}`,
      rendererId: 'text-renderer',
      rendererVersion: '1.0.0',
      rendererHash: `sha256-${'d'.repeat(64)}`,
    },
    canonicalAsset,
    sha256: canonicalAsset.sha256,
  }
  return snapshotProject({
    ...createDefaultProject(source, { kind: 'text' }),
    enabledTargets: ['android'],
  })
}

async function replaceRaster(
  nodes: readonly ArtifactNode[],
  artifactId: string,
  bytes: Uint8Array,
  variantId: string | null = 'mdpi',
) {
  const expectedVariantId = variantId ?? undefined
  return Promise.all(nodes.map(async (node) => {
    if (node.artifactId !== artifactId || node.variantId !== expectedVariantId) return node
    return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
  }))
}

describe('artifact graph validation', () => {
  it('rejects artifact rule provenance that differs from the resolved fixture definition', async () => {
    const project = await webProject()
    const nodes = await renderWeb(project)
    const tampered = nodes.map((node) => node.artifactId === 'web-icon-192'
      ? { ...node, sourceRuleIds: ['web.manifest.image-resource'] }
      : node)

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'artifact.contract-mismatch' })
  })

  it('validates Text Android bitmap artifacts against the canonical raster RenderPlan', async () => {
    const project = textProject()
    const nodes = await renderAndroid(project)

    await expect(validate(project, nodes)).resolves.toBeUndefined()
  })

  it('rejects a gradient background endpoint that differs from RenderPlan', async () => {
    const project = await gradientProject()
    const nodes = await renderAndroid(project)
    await expect(validate(project, nodes)).resolves.toBeUndefined()

    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'android-adaptive-background-vector') return node
      const bytes = textBytes(new TextDecoder().decode(node.bytes).replace('android:endX="108"', 'android:endX="107"'))
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))
    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.background-gradient' })
  })

  it('rejects Legacy and round density PNGs that do not match their distinct shape policies', async () => {
    const source = await importPathOnlySvg({ name: 'Legacy.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject({ ...createDefaultProject(source), enabledTargets: ['android'] })
    const nodes = await renderAndroid(project)
    const pixels = new Uint8ClampedArray(48 * 48 * 4).fill(255)

    await expect(validate(
      project,
      await replaceRaster(nodes, 'android-legacy-launcher', encodeRgbaPng(48, 48, pixels)),
    )).rejects.toMatchObject({ code: 'android.launcher.legacy.shape-geometry' })
    await expect(validate(
      project,
      await replaceRaster(nodes, 'android-round-launcher', encodeRgbaPng(48, 48, pixels)),
    )).rejects.toMatchObject({ code: 'android.launcher.legacy.shape-geometry' })
  })

  it('rejects a Play Store PNG that is not the resolved full-square 512 render', async () => {
    const source = await importPathOnlySvg({ name: 'Play.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject({ ...createDefaultProject(source), enabledTargets: ['android'] })
    const nodes = await renderAndroid(project)
    const pixels = new Uint8ClampedArray(512 * 512 * 4).fill(255)
    const tampered = await replaceRaster(
      nodes,
      'android-play-store-icon',
      encodeRgbaPng(512, 512, pixels),
      null,
    )

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.play-render' })
  })

  it('rejects an Android README that describes different layer formats', async () => {
    const project = await gradientProject()
    const nodes = await renderAndroid(project)
    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'android-integration-readme') return node
      const bytes = textBytes('# Android launcher icon\n\nWrong layer formats.\n')
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.readme-eligibility' })
  })

  it('rejects an effected Android foreground PNG that differs from RenderPlan', async () => {
    const project = await effectProject()
    const nodes = await renderAndroid(project)
    const visible = new Uint8ClampedArray(108 * 108 * 4).fill(255)
    const tampered = await replaceRaster(nodes, 'android-adaptive-foreground-raster', encodeRgbaPng(108, 108, visible))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.foreground-raster' })
  })

  it('rejects an Android monochrome PNG that differs from its effect-free RenderPlan', async () => {
    const source = {
      kind: 'raster' as const,
      name: 'Raster effect',
      byteLength: 1,
      originalMediaType: 'image/png' as const,
      width: 2,
      height: 2,
      rgba: new Uint8ClampedArray([
        255, 0, 0, 255, 0, 255, 0, 255,
        0, 0, 255, 255, 255, 255, 255, 255,
      ]),
      alphaBounds: { minX: 0, minY: 0, width: 2, height: 2 },
      normalizedPng: new Uint8Array([1]),
      sha256: 'c'.repeat(64),
    }
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      enabledTargets: ['android'],
      recipe: {
        ...base.recipe,
        foreground: { ...base.recipe.foreground, effect: 'score' },
      },
    })
    const nodes = await renderAndroid(project)
    const visible = new Uint8ClampedArray(108 * 108 * 4).fill(255)
    const tampered = await replaceRaster(nodes, 'android-adaptive-monochrome-raster', encodeRgbaPng(108, 108, visible))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.monochrome-raster' })
  })

  it('rejects an effected Android monochrome vector that differs from its effect-free RenderPlan', async () => {
    const project = await effectProject()
    const nodes = await renderAndroid(project)
    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'android-adaptive-monochrome-vector') return node
      const content = new TextDecoder().decode(node.bytes)
      expect(content).toContain('android:pathData="M 0 0 h 10 v 10 z"')
      const bytes = textBytes(content.replace(
        'android:pathData="M 0 0 h 10 v 10 z"',
        'android:pathData="M 0 0 h 9 v 10 z"',
      ))
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'android.monochrome-vector' })
  })

  it('rejects valid ICO frames whose pixels differ from the Web regular RenderPlan', async () => {
    const project = await webProject()
    const nodes = await renderWeb(project)
    const pixels16 = new Uint8ClampedArray(16 * 16 * 4).fill(255)
    const pixels32 = new Uint8ClampedArray(32 * 32 * 4).fill(255)
    const bytes = encodeIco([
      { width: 16, height: 16, png: encodeRgbaPng(16, 16, pixels16) },
      { width: 32, height: 32, png: encodeRgbaPng(32, 32, pixels32) },
    ])
    const tampered = await Promise.all(nodes.map(async (node) => node.artifactId === 'web-favicon'
      ? { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
      : node))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'web.favicon-render' })
  })

  it('accepts exact iOS Any, transparent Dark, grayscale Tinted, and dynamic selectors', async () => {
    const project = await iosProject({ dark: { enabled: true, transparent: true }, tinted: { enabled: true } })
    const nodes = await renderIos(project)

    await expect(validate(project, nodes)).resolves.toBeUndefined()
  }, 10_000)

  it('rejects an exact enabled Dark render that has no transparency', async () => {
    const project = await iosProject({ dark: { enabled: true } })
    const nodes = await renderIos(project)

    await expect(validate(project, nodes)).rejects.toMatchObject({ code: 'ios.appicon.dark-has-transparency' })
  })

  it('rejects colored Tinted pixels before accepting their render provenance', async () => {
    const project = await iosProject({ tinted: { enabled: true } })
    const nodes = await renderIos(project)
    const pixels = new Uint8ClampedArray(1024 * 1024 * 4)
    for (let offset = 0; offset < pixels.length; offset += 4) pixels.set([20, 40, 60, 255], offset)
    const tampered = await replaceRaster(
      nodes,
      'ios-appicon-tinted',
      encodeRgbaPng(1024, 1024, pixels),
      null,
    )

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'ios.appicon.tinted-grayscale' })
  })

  it('rejects grayscale Tinted pixels that are not the exact resolved render', async () => {
    const project = await iosProject({ tinted: { enabled: true } })
    const nodes = await renderIos(project)
    const pixels = new Uint8ClampedArray(1024 * 1024 * 4)
    for (let offset = 0; offset < pixels.length; offset += 4) pixels.set([42, 42, 42, 255], offset)
    const tampered = await replaceRaster(
      nodes,
      'ios-appicon-tinted',
      encodeRgbaPng(1024, 1024, pixels),
      null,
    )

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'ios.appicon-render' })
  })

  it('rejects iOS Contents selectors that differ from the delivered appearance set', async () => {
    const project = await iosProject({ tinted: { enabled: true } })
    const nodes = await renderIos(project)
    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'ios-contents-json') return node
      const bytes = textBytes(new TextDecoder().decode(node.bytes).replace('"value": "tinted"', '"value": "dark"'))
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))

    await expect(validate(project, tampered)).rejects.toMatchObject({ code: 'ios.appicon.contents-file-reference' })
  })

  it('rejects macOS Contents.json that differs from the formal AppIcon slots', async () => {
    const source = await importPathOnlySvg({ name: 'macOS.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject({ ...createDefaultProject(source), enabledTargets: ['macos'] })
    const plan = resolveTargetDeliveryPlan(project, 'macos')
    const nodes = await macosPlatformAdapter.render(plan)
    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'macos-appicon-contents') return node
      const bytes = textBytes(new TextDecoder().decode(node.bytes).replace('AppIcon-16x16@1x.png', 'Layered.png'))
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))

    await expect(validateArtifactGraph(project, tampered, [plan])).rejects.toMatchObject({
      code: 'macos.appicon.contents-file-reference',
    })
  })

  it('rejects a formal macOS AppIcon PNG that differs from the resolved RenderPlan', async () => {
    const source = await importPathOnlySvg({ name: 'macOS render.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject({ ...createDefaultProject(source), enabledTargets: ['macos'] })
    const plan = resolveTargetDeliveryPlan(project, 'macos')
    const nodes = await macosPlatformAdapter.render(plan)
    const bytes = encodeRgbaPng(16, 16, new Uint8ClampedArray(16 * 16 * 4).fill(255))
    const tampered = await Promise.all(nodes.map(async (node) => node.artifactId === 'macos-appicon-images'
      && node.variantId === '16-1x'
      ? { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
      : node))

    await expect(validateArtifactGraph(project, tampered, [plan])).rejects.toMatchObject({
      code: 'macos.appicon-render',
    })
  })

  it('rejects a formal macOS integration README with candidate wording', async () => {
    const source = await importPathOnlySvg({ name: 'macOS README.svg', text: svg, byteLength: svg.length })
    const project = snapshotProject({ ...createDefaultProject(source), enabledTargets: ['macos'] })
    const plan = resolveTargetDeliveryPlan(project, 'macos')
    const nodes = await macosPlatformAdapter.render(plan)
    const tampered = await Promise.all(nodes.map(async (node) => {
      if (node.artifactId !== 'macos-integration-readme') return node
      const bytes = textBytes('# macOS candidate\n\nCandidate-only delivery.\n')
      return { ...node, bytes, byteLength: bytes.byteLength, sha256: await sha256Hex(bytes) }
    }))

    await expect(validateArtifactGraph(project, tampered, [plan])).rejects.toMatchObject({
      code: 'macos.appicon.readme-formal',
    })
  })

  it('rejects an exact but fully transparent iOS appearance', async () => {
    const source = {
      kind: 'raster' as const,
      name: 'Invisible.png',
      byteLength: 1,
      originalMediaType: 'image/png' as const,
      width: 1,
      height: 1,
      rgba: new Uint8ClampedArray([0, 0, 0, 0]),
      alphaBounds: undefined,
      normalizedPng: new Uint8Array([1]),
      sha256: '0'.repeat(64),
    }
    const base = createDefaultProject(source)
    const project = snapshotProject({
      ...base,
      enabledTargets: ['ios'],
      overrides: {
        ios: {
          recipe: { background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 0 } } },
        },
      },
    })
    const nodes = await renderIos(project)

    await expect(validate(project, nodes)).rejects.toMatchObject({ code: 'ios.appicon.visible-pixels' })
  })
})
