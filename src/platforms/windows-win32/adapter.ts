import { assertArtifactPath, sha256Hex, textBytes } from '../../export/artifact'
import {
  icoEncoderDeclaration,
  pngEncoderDeclaration,
  textEncoderDeclaration,
  windowsWin32CandidateRendererDeclaration,
} from '../../export/compiler-dependencies'
import { encodeIco } from '../../export/ico'
import { renderProjectPng } from '../../render/raster'
import {
  serializeWindowsWin32IntegrationReadme,
  serializeWindowsWin32ResourceHeader,
  serializeWindowsWin32ResourceScript,
} from './integration-files'
import type {
  WindowsWin32CandidateAdapter,
  WindowsWin32CandidateArtifactNode,
  WindowsWin32CandidateDeliveryPlan,
} from './types'

async function createNode(input: Readonly<{
  plan: WindowsWin32CandidateDeliveryPlan
  artifactId: string
  relativePath: string
  mediaType: string
  sourceRuleIds: readonly string[]
  bytes: Uint8Array
}>): Promise<WindowsWin32CandidateArtifactNode> {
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

export const windowsWin32CandidateAdapter: WindowsWin32CandidateAdapter = Object.freeze({
  target: 'windows-win32',
  renderer: windowsWin32CandidateRendererDeclaration,
  encoders: Object.freeze([pngEncoderDeclaration, icoEncoderDeclaration, textEncoderDeclaration]),
  async render(plan, signal) {
    signal?.throwIfAborted()
    const nodes: WindowsWin32CandidateArtifactNode[] = []
    for (const definition of plan.definitions) {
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
        bytes = textBytes(serializeWindowsWin32IntegrationReadme(plan))
      } else {
        throw new Error(`Unsupported Windows Win32 candidate Artifact: ${definition.artifactId}.`)
      }
      nodes.push(await createNode({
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
