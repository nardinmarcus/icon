import {
  assertArtifactPath,
  sha256Hex,
  textBytes,
} from '../../export/artifact'
import {
  pngEncoderDeclaration,
  textEncoderDeclaration,
  windowsWin32DeliveryRendererDeclaration,
} from '../../export/compiler-dependencies'
import { encodeIco } from '../../export/ico'
import { renderProjectPng } from '../../render/raster'
import {
  serializeWindowsWin32DeliveryReadme,
  serializeWindowsWin32ResourceHeader,
  serializeWindowsWin32ResourceScript,
} from './integration-files'
import type {
  WindowsWin32DeliveryArtifactNode,
  WindowsWin32DeliveryPlan,
  WindowsWin32PlatformAdapter,
} from './types'

async function createDeliveryArtifactNode(input: Readonly<{
  plan: WindowsWin32DeliveryPlan
  artifactId: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>): Promise<WindowsWin32DeliveryArtifactNode> {
  assertArtifactPath(input.relativePath)
  const bytes = input.bytes.slice()
  const fixtures = input.plan.fixtures
  return Object.freeze({
    artifactId: input.artifactId,
    target: 'windows-win32' as const,
    relativePath: input.relativePath,
    mediaType: input.mediaType,
    bytes,
    byteLength: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    sourceRuleIds: Object.freeze([...input.sourceRuleIds]),
    fixture: Object.freeze({
      specId: fixtures.spec.fixtureId,
      specVersion: fixtures.spec.fixtureVersion,
      specHash: fixtures.spec.fixtureHash,
      contractId: fixtures.artifacts.fixtureId,
      contractVersion: fixtures.artifacts.fixtureVersion,
      contractHash: fixtures.artifacts.fixtureHash,
      profile: 'mvp' as const,
    }),
  })
}

export const windowsWin32PlatformAdapter: WindowsWin32PlatformAdapter = Object.freeze({
  target: 'windows-win32',
  renderer: windowsWin32DeliveryRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal, observation) {
    signal?.throwIfAborted()
    const nodes: WindowsWin32DeliveryArtifactNode[] = []
    let firstDefinition = true
    for (const definition of plan.definitions) {
      // Attempt-8 (issue #204): inter-raster drain between consecutive
      // definitions keeps remaining-target renders from building one
      // unbreakable main-thread task.
      if (firstDefinition) firstDefinition = false
      else await observation?.drainBetweenRasters?.()
      signal?.throwIfAborted()
      let bytes: Uint8Array
      if (definition.artifactId === 'windows-win32-ico') {
        const frames = plan.fixtures.spec.spec.ico.entries.map((entry) => ({
          width: entry.widthPx,
          height: entry.heightPx,
          png: renderProjectPng(plan.renderProject, { size: entry.widthPx, safeZoneRatio: 1 }),
        }))
        bytes = encodeIco(frames)
      } else if (definition.artifactId === 'windows-win32-resource-header') {
        bytes = textBytes(serializeWindowsWin32ResourceHeader(plan))
      } else if (definition.artifactId === 'windows-win32-resource-script') {
        bytes = textBytes(serializeWindowsWin32ResourceScript(plan))
      } else if (definition.artifactId === 'windows-win32-integration-readme') {
        bytes = textBytes(serializeWindowsWin32DeliveryReadme(plan))
      } else {
        throw new Error(`Unsupported Windows Win32 delivery Artifact: ${definition.artifactId}.`)
      }
      nodes.push(await createDeliveryArtifactNode({
        plan,
        artifactId: definition.artifactId,
        relativePath: definition.pathTemplate,
        mediaType: definition.mediaType,
        sourceRuleIds: definition.sourceRuleIds,
        bytes,
      }))
    }
    return Object.freeze(nodes)
  },
})
