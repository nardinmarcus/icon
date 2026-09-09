import { IconError } from '../core/IconError'
import type { ProjectDocument } from '../model/types'
import {
  artifactArchivePath,
  isAuxiliaryArtifact,
  isPlatformArtifact,
  sha256Hex,
  textBytes,
  type ArtifactNode,
  type StagedArtifactNode,
} from '../export/artifact'
import { validateSourceLicenseArtifacts } from '../export/source-license-artifacts'
import {
  resolveFinalDeliveryManifestArtifacts,
  type DeliveryManifestArtifactReader,
  type DeliveryManifestRevision,
} from '../export/delivery-manifest'
import { encodeIco, inspectIco } from '../export/ico'
import { decodeCanonicalRgbaPng, inspectPng } from '../export/png'
import type { ArtifactDefinition } from '../platforms/fixtures/schema'
import type {
  AndroidTargetDeliveryPlan,
  IosTargetDeliveryPlan,
  TargetDeliveryPlan,
  WebTargetDeliveryPlan,
} from '../platforms/delivery-plan'
import { createRenderPlan } from '../render/plan'
import type { RenderProject } from '../render/plan'
import type { Color } from '../model/types'
import { renderBackgroundPng, renderForegroundPng, renderProjectPng } from '../render/raster'
import { serializeAndroidIntegrationReadme } from '../platforms/android/integration-readme'
import { resolveAndroidLegacyClip } from '../platforms/android/legacy-shape'
import { serializeForegroundVector } from '../platforms/android/vector-drawable'
import { renderIosAppearancePng, type IosAppearance } from '../platforms/ios/appearance'
import { createIosContentsDocument } from '../platforms/ios/contents'
import { serializeIosIntegrationReadme } from '../platforms/ios/integration-readme'
import { createMacosContentsDocument } from '../platforms/macos/contents'
import { serializeMacosFormalIntegrationReadme } from '../platforms/macos/integration-readme'
import type { MacosDeliveryPlan } from '../platforms/macos/types'
import { inspectWindowsWin32Ico } from '../platforms/windows-win32/ico-structure'
import {
  serializeWindowsWin32DeliveryReadme,
  serializeWindowsWin32ResourceHeader,
  serializeWindowsWin32ResourceScript,
} from '../platforms/windows-win32/integration-files'
import type { WindowsWin32DeliveryPlan } from '../platforms/windows-win32/types'

function fail(code: string, message: string, node?: StagedArtifactNode): never {
  throw new IconError(code, message, {
    ...(node
      ? {
          ...('target' in node ? { target: node.target } : { scope: node.scope }),
          path: node.relativePath,
          artifactId: node.artifactId,
        }
      : {}),
  })
}

function parseXml(node: ArtifactNode): XMLDocument {
  const document = new DOMParser().parseFromString(new TextDecoder().decode(node.bytes), 'application/xml')
  if (document.querySelector('parsererror')) fail('artifact.xml-invalid', 'Artifact XML is not well formed.', node)
  return document
}

function androidColor(color: Color): string {
  return `#${[color.alpha, color.red, color.green, color.blue]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

function closeNumber(value: string | null, expected: number): boolean {
  const actual = Number(value)
  return Number.isFinite(actual) && Math.abs(actual - expected) <= 0.00000001
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((value, index) => value === right[index])
}

function androidSafeZoneRatio(plan: AndroidTargetDeliveryPlan): number {
  const fixtures = plan.fixtures
  if (fixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
  return fixtures.spec.spec.adaptive.guaranteedSafeZoneDp / fixtures.spec.spec.adaptive.layerCanvasDp
}

function validateAndroidBackground(
  project: RenderProject,
  node: ArtifactNode,
  document: XMLDocument,
  canvas: number,
): void {
  const androidNamespace = 'http://schemas.android.com/apk/res/android'
  const aaptNamespace = 'http://schemas.android.com/aapt'
  const path = document.querySelector('path')
  const plan = createRenderPlan(project, { size: canvas, safeZoneRatio: 1, composition: 'background' })
  const background = plan.layers[0]
  if (!path || !background || background.kind === 'source') {
    fail('android.background-plan', 'Android background does not match its RenderPlan layer.', node)
  }
  const gradients = [...document.getElementsByTagName('gradient')]
  const inlineColors = [...document.getElementsByTagNameNS(aaptNamespace, 'attr')]
  if (background.kind === 'solid') {
    if (
      path.getAttributeNS(androidNamespace, 'fillColor') !== androidColor(background.color)
      || gradients.length !== 0
      || inlineColors.length !== 0
    ) {
      fail('android.background-solid', 'Android solid background differs from RenderPlan.', node)
    }
    return
  }
  if (background.kind !== 'linear-gradient') {
    fail('android.background-plan', 'Android vector background requires a solid or linear-gradient RenderPlan layer.', node)
  }

  const gradient = gradients[0]
  const inlineColor = inlineColors[0]
  if (
    document.documentElement.lookupNamespaceURI('aapt') !== aaptNamespace
    || path.hasAttributeNS(androidNamespace, 'fillColor')
    || gradients.length !== 1
    || inlineColors.length !== 1
    || inlineColor?.getAttribute('name') !== 'android:fillColor'
    || gradient.getAttributeNS(androidNamespace, 'type') !== 'linear'
    || gradient.getAttributeNS(androidNamespace, 'tileMode') !== 'clamp'
    || !closeNumber(gradient.getAttributeNS(androidNamespace, 'startX'), background.startX)
    || !closeNumber(gradient.getAttributeNS(androidNamespace, 'startY'), background.startY)
    || !closeNumber(gradient.getAttributeNS(androidNamespace, 'endX'), background.endX)
    || !closeNumber(gradient.getAttributeNS(androidNamespace, 'endY'), background.endY)
    || gradient.getAttributeNS(androidNamespace, 'startColor') !== androidColor(background.startColor)
    || gradient.getAttributeNS(androidNamespace, 'endColor') !== androidColor(background.endColor)
  ) {
    fail('android.background-gradient', 'Android linear gradient differs from RenderPlan.', node)
  }
}

function validateAndroidForegroundVector(
  deliveryPlan: AndroidTargetDeliveryPlan,
  project: RenderProject,
  node: ArtifactNode,
  canvas: number,
  monochrome: boolean,
): void {
  const renderPlan = createRenderPlan(project, {
    size: canvas,
    safeZoneRatio: androidSafeZoneRatio(deliveryPlan),
    composition: 'foreground',
    monochrome,
  })
  if (new TextDecoder().decode(node.bytes) !== serializeForegroundVector(renderPlan)) {
    fail(
      monochrome ? 'android.monochrome-vector' : 'android.foreground-vector',
      monochrome
        ? 'Android VectorDrawable monochrome differs from the effect-free RenderPlan.'
        : 'Android VectorDrawable foreground differs from RenderPlan.',
      node,
    )
  }
}

function validateAndroidXml(
  plan: AndroidTargetDeliveryPlan,
  node: ArtifactNode,
  definition: ArtifactDefinition,
  nodes: readonly ArtifactNode[],
): void {
  const document = parseXml(node)
  const root = document.documentElement
  if (definition.kind === 'vector-xml') {
    if (root.localName !== 'vector' || root.namespaceURI !== null) {
      fail('android.vector-root', 'VectorDrawable must use a vector root element.', node)
    }
    const androidNamespace = 'http://schemas.android.com/apk/res/android'
    const viewport = definition.vectorViewport
    if (
      !viewport ||
      root.getAttributeNS(androidNamespace, 'width') !== `${viewport.widthDp}dp` ||
      root.getAttributeNS(androidNamespace, 'height') !== `${viewport.heightDp}dp` ||
      Number(root.getAttributeNS(androidNamespace, 'viewportWidth')) !== viewport.viewportWidth ||
      Number(root.getAttributeNS(androidNamespace, 'viewportHeight')) !== viewport.viewportHeight ||
      document.querySelectorAll('path').length === 0
    ) {
      fail('android.launcher.adaptive.layer-canvas', 'VectorDrawable viewport or path content violates the fixture.', node)
    }
    if (node.artifactId === 'android-adaptive-background-vector') {
      validateAndroidBackground(plan.renderProjects.base, node, document, viewport.viewportWidth)
    } else if (node.artifactId === 'android-adaptive-foreground-vector') {
      validateAndroidForegroundVector(
        plan,
        plan.renderProjects.base,
        node,
        viewport.viewportWidth,
        false,
      )
    } else if (node.artifactId === 'android-adaptive-monochrome-vector') {
      validateAndroidForegroundVector(
        plan,
        plan.renderProjects.monochrome,
        node,
        viewport.viewportWidth,
        true,
      )
    }
  } else {
    if (root.localName !== 'adaptive-icon') fail('android.adaptive-root', 'Adaptive icon XML requires adaptive-icon root.', node)
    for (const layer of ['background', 'foreground', 'monochrome']) {
      const element = root.querySelector(layer)
      const raster = nodes.some((candidate) => candidate.artifactId === `android-adaptive-${layer}-raster`)
      const expected = `@${raster ? 'mipmap' : 'drawable'}/ic_launcher_${layer}`
      if (element?.getAttributeNS('http://schemas.android.com/apk/res/android', 'drawable') !== expected) {
        fail('android.launcher.xml.reference-integrity', `Adaptive icon is missing ${layer} reference.`, node)
      }
    }
  }
}

function validateJson(
  node: ArtifactNode,
  nodes: readonly ArtifactNode[],
  plan: IosTargetDeliveryPlan | MacosDeliveryPlan | WebTargetDeliveryPlan | WindowsWin32DeliveryPlan,
): void {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(node.bytes))
  } catch {
    fail('artifact.json-invalid', 'Artifact JSON is not parseable.', node)
  }

  if (node.target === 'ios') {
    if (plan.target !== 'ios') fail('ios.delivery-plan', 'iOS JSON requires the iOS delivery plan.', node)
    const expected = createIosContentsDocument(plan.definitions, plan.fixtures)
    if (JSON.stringify(value) !== JSON.stringify(expected)) {
      fail(
        'ios.appicon.contents-file-reference',
        'Contents.json selectors must exactly match the delivered Any, Dark, and Tinted PNGs in appearance order.',
        node,
      )
    }
    const directory = node.relativePath.slice(0, node.relativePath.lastIndexOf('/') + 1)
    for (const selector of expected.images) {
      const referenced = `${directory}${selector.filename}`
      if (!nodes.some((candidate) => candidate.target === 'ios' && candidate.relativePath === referenced)) {
        fail('ios.appicon.contents-file-reference', `Contents.json references missing ${selector.filename}.`, node)
      }
    }
  }

  if (node.target === 'web') {
    if (plan.target !== 'web') fail('web.delivery-plan', 'Web JSON requires the Web delivery plan.', node)
    const fixtures = plan.fixtures
    if (fixtures.spec.platform !== 'web') throw new Error('Expected Web fixture.')
    const expected = { icons: fixtures.spec.spec.manifestFragment.icons }
    if (JSON.stringify(value) !== JSON.stringify(expected)) {
      fail('web.manifest.image-resource', 'Web manifest fragment does not match the fixture.', node)
    }
    for (const icon of expected.icons) {
      if (!nodes.some((candidate) => candidate.target === 'web' && candidate.relativePath === icon.src)) {
        fail('web.manifest.image-resource', `Web fragment references missing ${icon.src}.`, node)
      }
    }
  }

  if (node.target === 'macos') {
    if (plan.target !== 'macos') fail('macos.delivery-plan', 'macOS JSON requires the formal macOS delivery plan.', node)
    const expected = createMacosContentsDocument(plan)
    if (JSON.stringify(value) !== JSON.stringify(expected)) {
      fail(
        'macos.appicon.contents-file-reference',
        'macOS Contents.json selectors must exactly match the formal AppIcon slots.',
        node,
      )
    }
    const directory = node.relativePath.slice(0, node.relativePath.lastIndexOf('/') + 1)
    for (const selector of expected.images) {
      const referenced = `${directory}${selector.filename}`
      if (!nodes.some((candidate) => candidate.target === 'macos' && candidate.relativePath === referenced)) {
        fail('macos.appicon.contents-file-reference', `Contents.json references missing ${selector.filename}.`, node)
      }
    }
  }
}

function validateIosRaster(
  plan: IosTargetDeliveryPlan,
  node: ArtifactNode,
  appearance: IosAppearance,
  size: number,
): void {
  const decoded = decodeCanonicalRgbaPng(node.bytes)
  let visible = false
  let transparent = false
  let grayscale = true
  for (let offset = 0; offset < decoded.rgba.length; offset += 4) {
    const alpha = decoded.rgba[offset + 3]
    if (alpha > 0) visible = true
    if (alpha < 255) transparent = true
    if (decoded.rgba[offset] !== decoded.rgba[offset + 1] || decoded.rgba[offset] !== decoded.rgba[offset + 2]) {
      grayscale = false
    }
  }

  if (!visible) fail('ios.appicon.visible-pixels', `iOS ${appearance} appearance must contain visible pixels.`, node)
  if (appearance === 'dark' && !transparent) {
    fail(
      'ios.appicon.dark-has-transparency',
      'Enabled iOS Dark appearance must contain at least one transparent pixel.',
      node,
    )
  }
  if (appearance === 'tinted' && !grayscale) {
    fail('ios.appicon.tinted-grayscale', 'Enabled iOS Tinted appearance must be grayscale sRGB.', node)
  }

  const renderProject = plan.renderProjects[appearance]
  if (!renderProject) fail('ios.appicon-render', `Missing iOS ${appearance} RenderProject.`, node)
  if (!equalBytes(node.bytes, renderIosAppearancePng(renderProject, appearance, plan.fixtures, size))) {
    fail('ios.appicon-render', `iOS ${appearance} raster differs from its resolved appearance RenderPlan.`, node)
  }
}

function expectedPath(definition: ArtifactDefinition): string {
  if (definition.pathTemplate.includes('{')) {
    throw new IconError('artifact.unresolved-template', `Profile selected unresolved path template: ${definition.pathTemplate}.`)
  }
  return definition.pathTemplate
}

function artifactKey(artifactId: string, variantId?: string): string {
  return variantId ? `${artifactId}:${variantId}` : artifactId
}

export async function validateArtifactGraph(
  project: ProjectDocument,
  nodes: readonly StagedArtifactNode[],
  plans: readonly TargetDeliveryPlan[],
): Promise<void> {
  const platformNodes = nodes.filter(isPlatformArtifact)
  const auxiliaryNodes = nodes.filter(isAuxiliaryArtifact)
  const globalPaths = new Set<string>()
  for (const node of nodes) {
    const globalPath = artifactArchivePath(node)
    const normalized = globalPath.toLowerCase()
    if (globalPaths.has(normalized)) fail('artifact.duplicate-path', `Duplicate artifact path: ${globalPath}.`, node)
    globalPaths.add(normalized)
    if (node.byteLength !== node.bytes.byteLength || node.sha256 !== (await sha256Hex(node.bytes))) {
      fail('artifact.integrity', 'Artifact bytes changed after staging.', node)
    }
  }

  for (const target of project.enabledTargets) {
    const plan = plans.find((candidate) => candidate.target === target)
    if (!plan) fail('artifact.delivery-plan-missing', `Missing ${target} delivery plan.`)
    const { definitions, fixtures, profile } = plan
    const targetNodes = platformNodes.filter((node) => node.target === target)
    const expectedIds = definitions.flatMap((definition) =>
      definition.variants?.map((variant) => artifactKey(definition.artifactId, variant.variantId)) ?? [definition.artifactId],
    ).sort()
    const actualIds = targetNodes.map((node) => artifactKey(node.artifactId, node.variantId)).sort()
    if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
      fail('artifact.profile-mismatch', `${target} artifact set does not match the ${profile} profile.`)
    }

    for (const definition of definitions) {
      const variants = definition.variants ?? [undefined]
      for (const variant of variants) {
        const node = targetNodes.find(
          (candidate) => candidate.artifactId === definition.artifactId && candidate.variantId === variant?.variantId,
        )
        if (!node) fail('artifact.missing', `Missing ${artifactKey(definition.artifactId, variant?.variantId)}.`)
        const relativePath = variant?.path ?? expectedPath(definition)
        if (
          node.relativePath !== relativePath ||
          node.mediaType !== definition.mediaType ||
          JSON.stringify(node.sourceRuleIds) !== JSON.stringify(definition.sourceRuleIds) ||
          node.fixture.specId !== fixtures.spec.fixtureId ||
          node.fixture.specVersion !== fixtures.spec.fixtureVersion ||
          node.fixture.specHash !== fixtures.spec.fixtureHash ||
          node.fixture.contractId !== fixtures.artifacts.fixtureId ||
          node.fixture.contractVersion !== fixtures.artifacts.fixtureVersion ||
          node.fixture.contractHash !== fixtures.artifacts.fixtureHash ||
          node.fixture.profile !== profile
        ) {
          fail('artifact.contract-mismatch', 'Artifact metadata does not match the fixture contract.', node)
        }

        if (definition.kind === 'raster') {
          const png = inspectPng(node.bytes)
          const width = variant?.widthPx ?? definition.widthPx
          const height = variant?.heightPx ?? definition.heightPx
          if (!width || !height || png.width !== width || png.height !== height) {
            fail('artifact.png-dimensions', 'PNG dimensions do not match the fixture contract.', node)
          }
          if (node.artifactId === 'android-legacy-launcher') {
            if (plan.target !== 'android') fail('android.delivery-plan', 'Legacy PNG requires Android plan.', node)
            if (!equalBytes(node.bytes, renderProjectPng(plan.renderProjects.legacy, {
              size: width,
              safeZoneRatio: 1,
              clip: resolveAndroidLegacyClip(plan.fixtures, plan.legacyShape),
            }))) {
              fail(
                'android.launcher.legacy.shape-geometry',
                'Android Legacy raster differs from its resolved recipe and shape.',
                node,
              )
            }
          }
          if (node.artifactId === 'android-round-launcher') {
            if (plan.target !== 'android') fail('android.delivery-plan', 'Round PNG requires Android plan.', node)
            if (plan.fixtures.spec.platform !== 'android') throw new Error('Expected Android fixture.')
            if (!equalBytes(node.bytes, renderProjectPng(plan.renderProjects.legacy, {
              size: width,
              safeZoneRatio: 1,
              clip: resolveAndroidLegacyClip(
                plan.fixtures,
                plan.fixtures.spec.spec.legacy.roundResourceShape,
              ),
            }))) {
              fail(
                'android.launcher.legacy.shape-geometry',
                'Android round raster must use the Legacy recipe with the fixture Circle mask.',
                node,
              )
            }
          }
          if (node.artifactId === 'android-play-store-icon') {
            if (plan.target !== 'android') fail('android.delivery-plan', 'Play Store PNG requires Android plan.', node)
            if (!equalBytes(node.bytes, renderProjectPng(plan.renderProjects.playStore, {
              size: width,
              safeZoneRatio: 1,
            }))) {
              fail('android.play-render', 'Play Store PNG differs from its full-square resolved recipe.', node)
            }
            if (
              plan.fixtures.spec.platform !== 'android'
              || node.byteLength > plan.fixtures.spec.spec.playStore.maxBytes
            ) {
              fail('android.play.icon.max-bytes', 'Play Store PNG exceeds the fixture byte limit.', node)
            }
          }
          if (
            node.artifactId === 'android-adaptive-background-raster'
            && (plan.target !== 'android' || !equalBytes(node.bytes, renderBackgroundPng(plan.renderProjects.base, {
              size: width,
              safeZoneRatio: 1,
            })))
          ) {
            fail('android.background-raster', 'Android raster background differs from RenderPlan.', node)
          }
          if (
            node.artifactId === 'android-adaptive-foreground-raster'
            && (plan.target !== 'android' || !equalBytes(node.bytes, renderForegroundPng(plan.renderProjects.base, {
              size: width,
              safeZoneRatio: androidSafeZoneRatio(plan),
            })))
          ) {
            fail('android.foreground-raster', 'Android raster foreground differs from RenderPlan.', node)
          }
          if (
            node.artifactId === 'android-adaptive-monochrome-raster'
            && (plan.target !== 'android' || !equalBytes(node.bytes, renderForegroundPng(
              plan.renderProjects.monochrome,
              {
              size: width,
              safeZoneRatio: androidSafeZoneRatio(plan),
              monochrome: true,
              },
            )))
          ) {
            fail('android.monochrome-raster', 'Android raster monochrome differs from the effect-free RenderPlan.', node)
          }
          if (node.target === 'ios') {
            if (plan.target !== 'ios') fail('ios.delivery-plan', 'iOS raster requires the iOS delivery plan.', node)
            if (!definition.appearance) fail('ios.appicon-render', 'iOS raster requires an appearance.', node)
            validateIosRaster(plan, node, definition.appearance, width)
          }
          if (node.target === 'web') {
            if (plan.target !== 'web') fail('web.delivery-plan', 'Web raster requires the Web delivery plan.', node)
            const fixtures = plan.fixtures
            if (fixtures.spec.platform !== 'web') throw new Error('Expected Web fixture.')
            const maskable = node.artifactId.includes('maskable')
            const safeZoneRatio = maskable
              ? fixtures.spec.spec.maskableSafeZone.radiusOfMinimumDimensionRatio * 2
              : 1
            if (!equalBytes(node.bytes, renderProjectPng(
              maskable ? plan.renderProjects.maskable : plan.renderProjects.regular,
              { size: width, safeZoneRatio },
            ))) {
              fail('web.icon-render', 'Web raster differs from the resolved target RenderPlan.', node)
            }
          }
          if (node.target === 'macos') {
            if (plan.target !== 'macos') fail('macos.delivery-plan', 'macOS raster requires the formal macOS delivery plan.', node)
            if (!equalBytes(node.bytes, renderProjectPng(plan.renderProject, { size: width, safeZoneRatio: 1 }))) {
              fail('macos.appicon-render', 'macOS AppIcon PNG differs from the formal resolved RenderPlan.', node)
            }
          }
        } else if (definition.kind === 'vector-xml' || definition.kind === 'resource-xml') {
          if (plan.target !== 'android') fail('android.delivery-plan', 'Android XML requires the Android delivery plan.', node)
          validateAndroidXml(plan, node, definition, platformNodes)
        } else if (definition.kind === 'json') {
          if (plan.target === 'android') fail('artifact.json-target', 'Android delivery does not define JSON artifacts.', node)
          validateJson(node, platformNodes, plan)
        } else if (definition.kind === 'ico') {
          if (target === 'windows-win32') {
            if (plan.target !== 'windows-win32') {
              fail('windows-win32.delivery-plan', 'Windows ICO requires the formal Windows Win32 delivery plan.', node)
            }
            const windowsPlan = plan as WindowsWin32DeliveryPlan
            const frames = windowsPlan.fixtures.spec.spec.ico.entries
            inspectWindowsWin32Ico(node.bytes, frames)
            const expectedBytes = encodeIco(frames.map((entry) => ({
              width: entry.widthPx,
              height: entry.heightPx,
              png: renderProjectPng(windowsPlan.renderProject, { size: entry.widthPx, safeZoneRatio: 1 }),
            })))
            if (!equalBytes(node.bytes, expectedBytes)) {
              fail(
                'windows-win32.ico.canonical-directory',
                'Windows Win32 ICO bytes differ from the formal resolved RenderPlan.',
                node,
              )
            }
            continue
          }
          if (plan.target !== 'web') fail('web.delivery-plan', 'Web favicon requires the Web delivery plan.', node)
          const frames = definition.frames
          if (!frames || node.artifactId !== 'web-favicon') {
            fail('web.artifact.favicon.frames', 'Web favicon contract frames are unavailable.', node)
          }
          const inspected = inspectIco(node.bytes)
          const expectedFrames = frames.map(({ widthPx, heightPx }) => ({ width: widthPx, height: heightPx }))
          if (JSON.stringify(inspected) !== JSON.stringify(expectedFrames)) {
            fail('web.artifact.favicon.frames', 'Web favicon frame directory differs from the fixture.', node)
          }
          const expectedBytes = encodeIco(frames.map(({ widthPx, heightPx }) => {
            if (widthPx !== heightPx) {
              fail('web.artifact.favicon.frames', 'Web favicon RenderPlan requires square frames.', node)
            }
            return {
              width: widthPx,
              height: heightPx,
              png: renderProjectPng(plan.renderProjects.regular, {
                size: widthPx,
                safeZoneRatio: 1,
              }),
            }
          }))
          if (!equalBytes(node.bytes, expectedBytes)) {
            fail('web.favicon-render', 'Web favicon frames differ from the resolved regular RenderPlan.', node)
          }
        } else if (definition.kind === 'markdown') {
          const content = new TextDecoder().decode(node.bytes)
          if (content.trim().length === 0) {
            fail('artifact.readme-empty', 'Integration README must not be empty.', node)
          }
          if (
            target === 'android'
            && (plan.target !== 'android' || content !== serializeAndroidIntegrationReadme(
              plan.vectorEligibility,
              plan.profile,
            ))
          ) {
            fail('android.readme-eligibility', 'Android integration README differs from the selected layer formats.', node)
          }
          if (
            target === 'ios'
            && (plan.target !== 'ios' || content !== serializeIosIntegrationReadme())
          ) {
            fail('ios.readme-profile', 'iOS integration README differs from the MVP appearance contract.', node)
          }
          if (
            target === 'macos'
            && (plan.target !== 'macos' || content !== serializeMacosFormalIntegrationReadme())
          ) {
            fail('macos.appicon.readme-formal', 'macOS integration README differs from the formal AppIcon contract.', node)
          }
          if (
            target === 'windows-win32'
            && (plan.target !== 'windows-win32' || content !== serializeWindowsWin32DeliveryReadme(plan as WindowsWin32DeliveryPlan))
          ) {
            fail(
              'windows-win32.resource.integration-guidance',
              'Windows Win32 integration README differs from the formal delivery contract.',
              node,
            )
          }
        } else if (definition.kind === 'text') {
          if (target === 'windows-win32') {
            if (plan.target !== 'windows-win32') {
              fail('windows-win32.delivery-plan', 'Windows resource files require the formal Windows Win32 delivery plan.', node)
            }
            const windowsPlan = plan as WindowsWin32DeliveryPlan
            const expectedText = definition.artifactId === 'windows-win32-resource-header'
              ? serializeWindowsWin32ResourceHeader(windowsPlan)
              : definition.artifactId === 'windows-win32-resource-script'
                ? serializeWindowsWin32ResourceScript(windowsPlan)
                : undefined
            if (expectedText === undefined || !equalBytes(node.bytes, textBytes(expectedText))) {
              fail(
                'windows-win32.resource.closed-integration',
                `Windows Win32 resource file differs from the formal delivery contract: ${node.relativePath}.`,
                node,
              )
            }
          }
        }
      }
    }
  }
  await validateSourceLicenseArtifacts(project, auxiliaryNodes)
}

export async function validateManifestArtifactGraph(
  project: ProjectDocument,
  manifest: DeliveryManifestRevision,
  readArtifact: DeliveryManifestArtifactReader,
  plans: readonly TargetDeliveryPlan[],
): Promise<void> {
  const nodes = await resolveFinalDeliveryManifestArtifacts(manifest, readArtifact)
  await validateArtifactGraph(project, nodes, plans)
}
