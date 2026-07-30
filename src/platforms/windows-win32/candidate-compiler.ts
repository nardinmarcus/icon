import { canonicalJson } from '../../core/canonical-json'
import { IconError } from '../../core/IconError'
import {
  createWindowsWin32CandidateDoctorReport,
  evaluateWindowsWin32CandidateDoctorIssues,
  serializeWindowsWin32CandidateDoctorReport,
  validateWindowsWin32CandidateArtifacts,
  validateWindowsWin32CandidateDoctorReport,
  windowsWin32CandidateArtifactIdentity,
  type WindowsWin32CandidateDoctorIssue,
  type WindowsWin32CandidateDoctorReport,
} from '../../diagnostics/windows-win32-candidate'
import { sha256Hex, textBytes } from '../../export/artifact'
import {
  windowsWin32CandidateCompilerDeclaration,
  zipEncoderDeclaration,
} from '../../export/compiler-dependencies'
import {
  createDeliveryManifestRevision,
  createDeliveryProjectIdentity,
  deliveryManifestArchivePath,
  type DeliveryManifestRevision,
  type DeliveryManifestTargetState,
} from '../../export/delivery-manifest'
import { packageZip } from '../../export/zip'
import { isolateProject } from '../../model/project'
import type { ProjectDocument } from '../../model/types'
import { fixtureCatalog } from '../fixtures'
import { windowsWin32CandidateAdapter } from './adapter'
import { extractWindowsWin32CandidateArchive } from './archive-preflight'
import { resolveWindowsWin32CandidateDeliveryPlan } from './delivery-plan'
import { materializeWindowsWin32CandidateExport } from './materializer'
import type {
  WindowsWin32CandidateAdapter,
  WindowsWin32CandidateArtifactNode,
  WindowsWin32CandidateDeliveryPlan,
} from './types'

export type WindowsWin32CandidateResult = Readonly<{
  filename: string
  bytes: Uint8Array
  report: WindowsWin32CandidateDoctorReport
  manifest: DeliveryManifestRevision
}>

export type PreparedWindowsWin32Candidate = Readonly<{
  manifest: DeliveryManifestRevision
  issues: readonly WindowsWin32CandidateDoctorIssue[]
}>

export type WindowsWin32CandidateCompilationAttempt = Readonly<{
  attemptId: string
  projectIdentity: string
  dependencyIdentity: string
  readonly manifest: DeliveryManifestRevision
  prepare(): Promise<PreparedWindowsWin32Candidate>
  finalize(): Promise<WindowsWin32CandidateResult>
  readArtifactBytes(artifactIdentity: string): Uint8Array | undefined
}>

type WindowsWin32CandidateCompilerDependencies = Readonly<{
  adapter: WindowsWin32CandidateAdapter
  validateArtifacts(
    project: ProjectDocument,
    nodes: readonly WindowsWin32CandidateArtifactNode[],
    plan: WindowsWin32CandidateDeliveryPlan,
  ): Promise<void>
  evaluateIssues(
    plan: WindowsWin32CandidateDeliveryPlan,
    nodes: readonly WindowsWin32CandidateArtifactNode[],
  ): readonly WindowsWin32CandidateDoctorIssue[]
  createDoctor(
    project: ProjectDocument,
    plan: WindowsWin32CandidateDeliveryPlan,
    manifest: DeliveryManifestRevision,
    issues: readonly WindowsWin32CandidateDoctorIssue[],
  ): Promise<WindowsWin32CandidateDoctorReport>
  validateDoctor(report: WindowsWin32CandidateDoctorReport): Promise<void> | void
  package(entries: Readonly<Record<string, Uint8Array>>): Uint8Array
}>

export type WindowsWin32CandidateCompilerOverrides = Partial<WindowsWin32CandidateCompilerDependencies>

const defaults: WindowsWin32CandidateCompilerDependencies = Object.freeze({
  adapter: windowsWin32CandidateAdapter,
  validateArtifacts: validateWindowsWin32CandidateArtifacts,
  evaluateIssues: evaluateWindowsWin32CandidateDoctorIssues,
  createDoctor: createWindowsWin32CandidateDoctorReport,
  validateDoctor: validateWindowsWin32CandidateDoctorReport,
  package: packageZip,
})

function candidateFilename(name: string): string {
  const normalized = name.normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${normalized || 'icon-project'}-windows-win32-candidate.zip`
}

async function verifyPackagedDoctor(
  bytes: Uint8Array,
  report: WindowsWin32CandidateDoctorReport,
  expectedReportBytes: Uint8Array,
  expectedReportSha256: string,
): Promise<void> {
  const packagedReportBytes = extractWindowsWin32CandidateArchive(bytes)['icon-doctor.json']
  if (!packagedReportBytes) throw new IconError('zip.report-integrity', 'ZIP is missing its Doctor envelope.')
  if (
    packagedReportBytes.byteLength !== expectedReportBytes.byteLength
    || await sha256Hex(packagedReportBytes) !== expectedReportSha256
    || !packagedReportBytes.every((value, index) => value === expectedReportBytes[index])
  ) {
    throw new IconError('zip.report-integrity', 'Doctor envelope bytes changed after canonical serialization.')
  }
  const packagedReport = JSON.parse(
    new TextDecoder().decode(packagedReportBytes),
  ) as WindowsWin32CandidateDoctorReport
  if (canonicalJson(packagedReport) !== canonicalJson(report)) {
    throw new IconError('zip.report-integrity', 'Packaged Doctor report differs from the validated report.')
  }
}

function targetState(
  status: 'pending' | 'ready' | 'failed',
  failure?: Readonly<{ phase: string; code: string }>,
): DeliveryManifestTargetState {
  return {
    target: 'windows-win32',
    candidate: {
      status: 'governed-dormant',
      supported: false,
      defaultEnabled: false,
      officialWindowsToolchainAcceptance: 'pending',
    },
    status,
    ...(failure ? { failure } : {}),
  }
}

async function dependencyIdentity(
  plan: WindowsWin32CandidateDeliveryPlan,
  adapter: WindowsWin32CandidateAdapter,
): Promise<string> {
  const content = {
    compiler: windowsWin32CandidateCompilerDeclaration,
    renderer: adapter.renderer,
    encoders: [...adapter.encoders, zipEncoderDeclaration],
    fixtures: [
      {
        id: plan.fixtures.spec.fixtureId,
        version: plan.fixtures.spec.fixtureVersion,
        hash: plan.fixtures.spec.fixtureHash,
      },
      {
        id: plan.fixtures.artifacts.fixtureId,
        version: plan.fixtures.artifacts.fixtureVersion,
        hash: plan.fixtures.artifacts.fixtureHash,
      },
    ],
  }
  return `sha256-${await sha256Hex(textBytes(canonicalJson(content)))}`
}

export function createWindowsWin32CandidateCompiler(
  overrides: WindowsWin32CandidateCompilerOverrides = {},
) {
  const dependencies = Object.freeze({ ...defaults, ...overrides })
  return Object.freeze({
    async createAttempt(project: ProjectDocument): Promise<WindowsWin32CandidateCompilationAttempt> {
      const snapshot = isolateProject(project)
      if (!snapshot.enabledTargets.includes('windows-win32')) {
        throw new IconError(
          'windows-win32.candidate.opt-in-required',
          'The governed Windows Win32 candidate requires explicit schema 10 opt-in.',
        )
      }
      if (snapshot.enabledTargets.includes('macos')) {
        throw new IconError(
          'windows-win32.candidate.target-closure',
          'The Windows Win32 candidate cannot compile another reserved target.',
        )
      }
      const adapter = Object.freeze({
        ...dependencies.adapter,
        encoders: Object.freeze([...dependencies.adapter.encoders]),
      })
      const plan = resolveWindowsWin32CandidateDeliveryPlan(snapshot)
      const [projectIdentity, resolvedDependencyIdentity] = await Promise.all([
        createDeliveryProjectIdentity(snapshot),
        dependencyIdentity(plan, adapter),
      ])
      const attemptId = `windows-win32-candidate-attempt-${await sha256Hex(textBytes(canonicalJson({
        projectIdentity,
        dependencyIdentity: resolvedDependencyIdentity,
      })))}`
      let revision = 0
      let nodes: readonly WindowsWin32CandidateArtifactNode[] = Object.freeze([])
      let nodeByIdentity = new Map<string, WindowsWin32CandidateArtifactNode>()
      let manifest = await createDeliveryManifestRevision({
        attemptId,
        revision,
        projectIdentity,
        dependencyIdentity: resolvedDependencyIdentity,
        project: snapshot,
        isFinal: false,
        targets: [targetState('pending')],
        nodes,
      })
      let preparePromise: Promise<PreparedWindowsWin32Candidate> | undefined
      let finalizePromise: Promise<WindowsWin32CandidateResult> | undefined

      const publish = async (
        isFinal: boolean,
        state: DeliveryManifestTargetState,
      ): Promise<DeliveryManifestRevision> => {
        revision += 1
        manifest = await createDeliveryManifestRevision({
          attemptId,
          revision,
          projectIdentity,
          dependencyIdentity: resolvedDependencyIdentity,
          project: snapshot,
          isFinal,
          targets: [state],
          nodes,
        })
        return manifest
      }

      const failClosed = async (phase: string, caught: unknown): Promise<never> => {
        nodes = Object.freeze([])
        nodeByIdentity = new Map()
        await publish(false, targetState('failed', {
          phase,
          code: caught instanceof IconError ? caught.code : `windows-win32.candidate.${phase}-failed`,
        }))
        throw caught
      }

      const prepare = (): Promise<PreparedWindowsWin32Candidate> => {
        preparePromise ??= (async () => {
          try {
            const fixtureIds = new Set([plan.fixtures.spec.fixtureId, plan.fixtures.artifacts.fixtureId])
            const invalidFixtures = (await fixtureCatalog.verifyIntegrity())
              .filter((result) => fixtureIds.has(result.fixtureId) && !result.valid)
            if (invalidFixtures.length > 0) {
              throw new IconError(
                'fixture.integrity',
                'One or more Windows Win32 candidate fixtures failed their current content hash.',
              )
            }
            nodes = Object.freeze([...(await adapter.render(plan))])
            nodeByIdentity = new Map(nodes.map((node) => [windowsWin32CandidateArtifactIdentity(node), node]))
            await dependencies.validateArtifacts(snapshot, nodes, plan)
            const finalManifest = await publish(true, targetState('ready'))
            const issues = Object.freeze([...dependencies.evaluateIssues(plan, nodes)])
            return Object.freeze({ manifest: finalManifest, issues })
          } catch (caught) {
            return failClosed('prepare', caught)
          }
        })()
        return preparePromise
      }

      const finalize = (): Promise<WindowsWin32CandidateResult> => {
        finalizePromise ??= (async () => {
          try {
            const prepared = await prepare()
            const report = await dependencies.createDoctor(snapshot, plan, prepared.manifest, prepared.issues)
            await dependencies.validateDoctor(report)
            const canonicalReportBytes = serializeWindowsWin32CandidateDoctorReport(report)
            const canonicalReportSha256 = await sha256Hex(canonicalReportBytes)
            const packageEntries: Record<string, Uint8Array> = {}
            for (const entry of prepared.manifest.entries) {
              const node = nodeByIdentity.get(entry.artifactIdentity)
              if (!node) {
                throw new IconError(
                  'delivery.manifest-byte-reference',
                  `Windows Win32 candidate Artifact bytes are unavailable: ${entry.artifactIdentity}.`,
                )
              }
              packageEntries[deliveryManifestArchivePath(entry)] = node.bytes.slice()
            }
            packageEntries['icon-doctor.json'] = canonicalReportBytes.slice()
            const bytes = dependencies.package(packageEntries)
            await verifyPackagedDoctor(bytes, report, canonicalReportBytes, canonicalReportSha256)
            await materializeWindowsWin32CandidateExport(bytes)
            return Object.freeze({
              filename: candidateFilename(snapshot.name),
              bytes,
              report,
              manifest: prepared.manifest,
            })
          } catch (caught) {
            if (!manifest.isFinal) throw caught
            return failClosed('finalize', caught)
          }
        })()
        return finalizePromise
      }

      return Object.freeze({
        attemptId,
        projectIdentity,
        dependencyIdentity: resolvedDependencyIdentity,
        get manifest() { return manifest },
        prepare,
        finalize,
        readArtifactBytes(artifactIdentity: string) {
          if (!manifest.entries.some((entry) => entry.artifactIdentity === artifactIdentity)) return undefined
          return nodeByIdentity.get(artifactIdentity)?.bytes.slice()
        },
      })
    },
  })
}

export async function compileWindowsWin32Candidate(
  project: ProjectDocument,
): Promise<WindowsWin32CandidateResult> {
  const attempt = await createWindowsWin32CandidateCompiler().createAttempt(project)
  return attempt.finalize()
}
