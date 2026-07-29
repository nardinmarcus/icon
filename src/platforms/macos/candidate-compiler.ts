import { canonicalJson } from '../../core/canonical-json'
import { IconError } from '../../core/IconError'
import {
  createMacosCandidateDoctorReport,
  evaluateMacosCandidateDoctorIssues,
  macosCandidateArtifactIdentity,
  validateMacosCandidateArtifacts,
  validateMacosCandidateDoctorReport,
  type MacosCandidateDoctorIssue,
  type MacosCandidateDoctorReport,
} from '../../diagnostics/macos-candidate'
import { sha256Hex, textBytes } from '../../export/artifact'
import {
  createDeliveryManifestRevision,
  createDeliveryProjectIdentity,
  deliveryManifestArchivePath,
  type DeliveryManifestRevision,
  type DeliveryManifestTargetState,
} from '../../export/delivery-manifest'
import {
  macosCandidateCompilerDeclaration,
  zipEncoderDeclaration,
} from '../../export/compiler-dependencies'
import { packageZip, unpackZip } from '../../export/zip'
import { isolateProject } from '../../model/project'
import type { ProjectDocument } from '../../model/types'
import { fixtureCatalog } from '../fixtures'
import { macosCandidateAdapter } from './adapter'
import { resolveMacosCandidateDeliveryPlan } from './delivery-plan'
import { materializeMacosCandidateExport } from './materializer'
import type {
  MacosCandidateAdapter,
  MacosCandidateArtifactNode,
  MacosCandidateDeliveryPlan,
} from './types'

export type MacosCandidateResult = Readonly<{
  filename: string
  bytes: Uint8Array
  report: MacosCandidateDoctorReport
  manifest: DeliveryManifestRevision
}>

export type PreparedMacosCandidate = Readonly<{
  manifest: DeliveryManifestRevision
  issues: readonly MacosCandidateDoctorIssue[]
}>

export type MacosCandidateCompilationAttempt = Readonly<{
  attemptId: string
  projectIdentity: string
  dependencyIdentity: string
  readonly manifest: DeliveryManifestRevision
  prepare(): Promise<PreparedMacosCandidate>
  finalize(): Promise<MacosCandidateResult>
  readArtifactBytes(artifactIdentity: string): Uint8Array | undefined
}>

type MacosCandidateCompilerDependencies = Readonly<{
  adapter: MacosCandidateAdapter
  validateArtifacts(
    project: ProjectDocument,
    nodes: readonly MacosCandidateArtifactNode[],
    plan: MacosCandidateDeliveryPlan,
  ): Promise<void>
  evaluateIssues(
    plan: MacosCandidateDeliveryPlan,
    nodes: readonly MacosCandidateArtifactNode[],
  ): readonly MacosCandidateDoctorIssue[]
  createDoctor(
    project: ProjectDocument,
    plan: MacosCandidateDeliveryPlan,
    manifest: DeliveryManifestRevision,
    issues: readonly MacosCandidateDoctorIssue[],
  ): Promise<MacosCandidateDoctorReport>
  validateDoctor(report: MacosCandidateDoctorReport): Promise<void> | void
  package(entries: Readonly<Record<string, Uint8Array>>): Uint8Array
}>

export type MacosCandidateCompilerOverrides = Partial<MacosCandidateCompilerDependencies>

const defaults: MacosCandidateCompilerDependencies = Object.freeze({
  adapter: macosCandidateAdapter,
  validateArtifacts: validateMacosCandidateArtifacts,
  evaluateIssues: evaluateMacosCandidateDoctorIssues,
  createDoctor: createMacosCandidateDoctorReport,
  validateDoctor: validateMacosCandidateDoctorReport,
  package: packageZip,
})

function candidateFilename(name: string): string {
  const normalized = name.normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${normalized || 'icon-project'}-macos-candidate.zip`
}

async function verifyPackagedDoctor(
  bytes: Uint8Array,
  report: MacosCandidateDoctorReport,
  expectedReportBytes: Uint8Array,
  expectedReportSha256: string,
): Promise<void> {
  const packagedReportBytes = unpackZip(bytes)['icon-doctor.json']
  if (!packagedReportBytes) {
    throw new IconError('zip.report-integrity', 'ZIP is missing its Doctor envelope.')
  }
  const packagedReportSha256 = await sha256Hex(packagedReportBytes)
  if (
    packagedReportBytes.byteLength !== expectedReportBytes.byteLength
    || packagedReportSha256 !== expectedReportSha256
    || !packagedReportBytes.every((value, index) => value === expectedReportBytes[index])
  ) {
    throw new IconError('zip.report-integrity', 'Doctor envelope bytes changed after canonical serialization.')
  }
  const packagedReport = JSON.parse(new TextDecoder().decode(packagedReportBytes)) as MacosCandidateDoctorReport
  if (JSON.stringify(packagedReport) !== JSON.stringify(report)) {
    throw new IconError('zip.report-integrity', 'Packaged Doctor report differs from the validated report.')
  }
}

function targetState(
  status: 'pending' | 'ready' | 'failed',
  failure?: Readonly<{ phase: string; code: string }>,
): DeliveryManifestTargetState {
  return {
    target: 'macos',
    candidate: {
      status: 'governed-dormant',
      supported: false,
      defaultEnabled: false,
      officialXcodeAcceptance: 'pending',
    },
    status,
    ...(failure ? { failure } : {}),
  }
}

async function dependencyIdentity(plan: MacosCandidateDeliveryPlan, adapter: MacosCandidateAdapter): Promise<string> {
  const content = {
    compiler: macosCandidateCompilerDeclaration,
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

export function createMacosCandidateCompiler(
  overrides: MacosCandidateCompilerOverrides = {},
) {
  const dependencies = Object.freeze({ ...defaults, ...overrides })
  return Object.freeze({
    async createAttempt(project: ProjectDocument): Promise<MacosCandidateCompilationAttempt> {
      const snapshot = isolateProject(project)
      if (!snapshot.enabledTargets.includes('macos')) {
        throw new IconError(
          'macos.candidate.opt-in-required',
          'The governed macOS candidate requires explicit schema 10 opt-in.',
        )
      }
      if (snapshot.enabledTargets.includes('windows-win32')) {
        throw new IconError(
          'macos.candidate.target-closure',
          'The macOS candidate cannot compile another reserved target.',
        )
      }
      const adapter = Object.freeze({
        ...dependencies.adapter,
        encoders: Object.freeze([...dependencies.adapter.encoders]),
      })
      const plan = resolveMacosCandidateDeliveryPlan(snapshot)
      const [projectIdentity, resolvedDependencyIdentity] = await Promise.all([
        createDeliveryProjectIdentity(snapshot),
        dependencyIdentity(plan, adapter),
      ])
      const attemptId = `macos-candidate-attempt-${await sha256Hex(textBytes(canonicalJson({
        projectIdentity,
        dependencyIdentity: resolvedDependencyIdentity,
      })))}`
      let revision = 0
      let nodes: readonly MacosCandidateArtifactNode[] = Object.freeze([])
      let nodeByIdentity = new Map<string, MacosCandidateArtifactNode>()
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
      let preparePromise: Promise<PreparedMacosCandidate> | undefined
      let finalizePromise: Promise<MacosCandidateResult> | undefined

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
          code: caught instanceof IconError ? caught.code : `macos.candidate.${phase}-failed`,
        }))
        throw caught
      }

      const prepare = (): Promise<PreparedMacosCandidate> => {
        preparePromise ??= (async () => {
          try {
            const fixtureIds = new Set([plan.fixtures.spec.fixtureId, plan.fixtures.artifacts.fixtureId])
            const invalidFixtures = (await fixtureCatalog.verifyIntegrity())
              .filter((result) => fixtureIds.has(result.fixtureId) && !result.valid)
            if (invalidFixtures.length > 0) {
              throw new IconError(
                'fixture.integrity',
                'One or more macOS candidate fixtures failed their current content hash.',
              )
            }
            nodes = Object.freeze([...(await adapter.render(plan))])
            nodeByIdentity = new Map(nodes.map((node) => [macosCandidateArtifactIdentity(node), node]))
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

      const finalize = (): Promise<MacosCandidateResult> => {
        finalizePromise ??= (async () => {
          try {
            const prepared = await prepare()
            const report = await dependencies.createDoctor(snapshot, plan, prepared.manifest, prepared.issues)
            await dependencies.validateDoctor(report)
            const canonicalReportBytes = textBytes(`${JSON.stringify(report, null, 2)}\n`)
            const canonicalReportSha256 = await sha256Hex(canonicalReportBytes)
            const packageEntries: Record<string, Uint8Array> = {}
            for (const entry of prepared.manifest.entries) {
              const node = nodeByIdentity.get(entry.artifactIdentity)
              if (!node) {
                throw new IconError(
                  'delivery.manifest-byte-reference',
                  `macOS candidate Artifact bytes are unavailable: ${entry.artifactIdentity}.`,
                )
              }
              packageEntries[deliveryManifestArchivePath(entry)] = node.bytes.slice()
            }
            packageEntries['icon-doctor.json'] = canonicalReportBytes.slice()
            const bytes = dependencies.package(packageEntries)
            await verifyPackagedDoctor(bytes, report, canonicalReportBytes, canonicalReportSha256)
            await materializeMacosCandidateExport(bytes)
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
        get manifest() {
          return manifest
        },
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

export async function compileMacosCandidate(project: ProjectDocument): Promise<MacosCandidateResult> {
  const attempt = await createMacosCandidateCompiler().createAttempt(project)
  return attempt.finalize()
}
