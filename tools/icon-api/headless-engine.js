/**
 * Icon headless engine page (issue #275).
 *
 * Loaded by the minimal headless shell page served through
 * tools/icon-api/vite.headless.config.ts. It exposes exactly two capabilities
 * on `window.__iconHeadless`:
 *
 *   compile({projectBase64, acknowledgedWarnings})
 *     Drives the same public seam as the Workbench:
 *     openIconProject -> createExportService().exportProject -> atomic ZIP,
 *     Doctor v7 report, and final Delivery Manifest v1.
 *
 *   createSampleProject({mode})
 *     Builds a valid .icon-project from the offline catalog for bootstrap and
 *     integration testing (same flow as the R5 direct-seam page).
 *
 * This page adds no second compiler, manifest, or export path. Warning
 * acknowledgments are matched by the shared contract in warning-contract.mjs;
 * anything missing or unmatched cancels finalization.
 */

import { createDefaultProject } from '../../src/model/project'
import { createExportService } from '../../src/export/export-project'
import { openIconProject, saveIconProject } from '../../src/project-file/icon-project'
import { createCatalogSourceCompiler } from '../../src/source-icons/compiler'
import { createIconifySourceIconRegistry } from '../../src/source-icons/iconify-registry'
import { decideWarningReview } from './warning-contract.mjs'

function bytesToBase64(bytes) {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

function base64ToBytes(value) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const sampleModes = {
  generic: { query: 'home', category: 'all', collectionId: 'mdi', iconId: 'home', brand: false },
  brand: { query: 'github', category: 'brands', collectionId: 'simple-icons', iconId: 'github', brand: true },
}

async function createSampleProject({ mode = 'generic' } = {}) {
  const modeConfig = sampleModes[mode]
  if (!modeConfig) throw new Error(`Unknown sample mode '${String(mode)}'.`)
  const registry = createIconifySourceIconRegistry()
  const search = await registry.search({ query: modeConfig.query, category: modeConfig.category, limit: 32 })
  const entry = search.entries.find((candidate) => (
    candidate.provider === 'iconify'
    && candidate.collectionId === modeConfig.collectionId
    && candidate.iconId === modeConfig.iconId
    && candidate.brand === modeConfig.brand
  ))
  if (!entry) throw new Error(`Sample catalog entry '${mode}' was not discovered.`)
  const record = await registry.resolve({
    provider: entry.provider,
    collectionId: entry.collectionId,
    iconId: entry.iconId,
    variant: entry.variants[0].id,
  })
  const compiler = createCatalogSourceCompiler()
  const catalog = await compiler.compileCatalogSource(record, {})
  const project = createDefaultProject(catalog, { kind: 'catalog' })
  const saved = await saveIconProject(project)
  return {
    projectBase64: bytesToBase64(saved.bytes),
    project: { schemaVersion: project.schemaVersion, enabledTargets: [...project.enabledTargets] },
  }
}

const exportService = createExportService()

async function compile({ projectBase64, acknowledgedWarnings = [] }) {
  let projectBytes
  try {
    projectBytes = base64ToBytes(projectBase64)
  } catch {
    return { kind: 'rejected', code: 'project.open.failed', message: 'projectBase64 is not decodable base64.' }
  }

  let opened
  try {
    opened = await openIconProject(projectBytes)
  } catch (error) {
    return {
      kind: 'rejected',
      code: error && typeof error.code === 'string' ? error.code : 'project.open.failed',
      message: error?.message ?? 'The .icon-project document could not be opened.',
    }
  }
  if (opened.mode !== 'editable') {
    return {
      kind: 'rejected',
      code: 'project.read-only',
      message: `The .icon-project opened as '${opened.mode}'; only editable projects compile through the API.`,
    }
  }

  let capturedIssues = []
  let pendingWarningIdentities = null
  try {
    const exported = await exportService.exportProject(opened.project, {
      onIssues: (issues) => {
        capturedIssues = issues
      },
      reviewWarnings: async (warnings) => {
        const decision = decideWarningReview(warnings, acknowledgedWarnings)
        if (decision.kind === 'confirm') {
          return { kind: 'confirm', confirmationKeys: decision.confirmationKeys }
        }
        pendingWarningIdentities = warnings.map((warning) => ({ target: warning.target, ruleId: warning.ruleId }))
        return { kind: 'cancel' }
      },
    })
    const status = exported.report.status
    if (status !== 'passed' && status !== 'passed-with-warnings') {
      return {
        kind: 'failed',
        code: 'doctor.not-passed',
        message: `Icon Doctor status '${String(status)}' does not authorize delivery.`,
      }
    }
    // Fail closed on acknowledgments that match no pending warning (the review
    // callback only runs when warnings exist, so zero-warning projects would
    // otherwise silently accept them). The final Doctor report is the
    // authority for the pending warning set.
    const pendingIdentities = new Set(
      exported.report.issues
        .filter((issue) => issue.severity === 'warning')
        .map((warning) => `${warning.target}:${warning.ruleId}`),
    )
    const unmatched = acknowledgedWarnings
      .filter((acknowledgment) => !pendingIdentities.has(`${acknowledgment.target}:${acknowledgment.ruleId}`))
    if (unmatched.length > 0) {
      return {
        kind: 'rejected',
        code: 'warnings.unmatched-acknowledgment',
        message: `acknowledgedWarnings did not match any pending Doctor warning: ${unmatched.map((entry) => `${entry.target}:${entry.ruleId}`).join(', ')}.`,
      }
    }
    return {
      kind: status,
      filename: exported.filename,
      zipBytesBase64: bytesToBase64(exported.bytes),
      manifest: exported.report.deliveryManifest,
      doctorReport: exported.report,
    }
  } catch (error) {
    if (pendingWarningIdentities) {
      return { kind: 'warning-review-required', warnings: pendingWarningIdentities, issues: capturedIssues }
    }
    return {
      kind: 'failed',
      code: error && typeof error.code === 'string' ? error.code : 'compile.failed',
      message: error?.message ?? 'Compilation failed.',
    }
  }
}

window.__iconHeadless = Object.freeze({
  compile,
  createSampleProject,
})
window.__iconHeadlessReady = true
