import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSshPhaseError } from '../../../scripts/cli-error.mjs'
import {
  createDefaultEdgeTartTransportOperations,
  createEdgeTartAuthorityPlan,
  executeEdgeTartTransportCli,
  runOwnedHostCommand,
  validateEdgeTartTransportPlan,
} from '../../../scripts/edge-tart-transport.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const plan = {
  repositoryRoot,
  runId: 'issue42-cli-harness',
  vmName: 'icon-issue42-cli-harness',
  rows: [
    {
      version: '150.0.4078.83',
      sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-150.0.4078.83-macos-universal-846f6322/expanded/MicrosoftEdge-150.0.4078.83.pkg/MicrosoftEdge-150.0.4078.83.pkg/Payload/Microsoft Edge.app',
    },
    {
      version: '149.0.4022.98',
      sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-149.0.4022.98-macos-universal-0165f110/expanded/MicrosoftEdge-149.0.4022.98.pkg/MicrosoftEdge-149.0.4022.98.pkg/Payload/Microsoft Edge.app',
    },
  ],
}

const mode = process.argv[2]
const authorityRows = validateEdgeTartTransportPlan(plan).rows
const finalEvidence = {
  preFinalLaunchServices: 0,
  rows: authorityRows.map((row, index) => ({
    version: row.version,
    postFinalPreRegistrationLaunchServices: index + 1,
    finalClosureValidated: true,
    entryCount: 1169,
    relativeSymlinkCount: 9,
    signedUnitCount: 10,
    writableCount: 0,
    teamIdentifier: 'UBF8T346G9',
    transportManifestSha256: row.transportManifestSha256,
    vendorManifestSha256: row.vendorManifestSha256,
    executableSha256: row.executableSha256,
    frameworkSha256: row.frameworkSha256,
    architectures: ['arm64', 'x86_64'],
    allSliceSignatures: true,
  })),
}
const hostPostflight = authorityRows.map((row) => ({
  version: row.version,
  entryCount: 1169,
  relativeSymlinkCount: 9,
  signedUnitCount: 10,
  writableCount: 0,
  provenanceCount: 1169,
  transportManifestSha256: row.transportManifestSha256,
  vendorManifestSha256: row.vendorManifestSha256,
  executableSha256: row.executableSha256,
  frameworkSha256: row.frameworkSha256,
  architectures: ['arm64', 'x86_64'],
  allSliceSignatures: true,
  teamIdentifier: 'UBF8T346G9',
}))
if (mode === 'default-production-observability') {
  const productionPlan = createEdgeTartAuthorityPlan('issue47-cli-harness', 'icon-issue47-cli-harness')
  const externalEffects = {
    establishHostOwnership() {
      throw createSshPhaseError(
        'guest-baseline',
        {
          status: 'failed',
          exitCode: 1,
          signal: null,
          stdout: '',
          stderr: 'remote verifier rejected archive\n',
          error: { code: 'REMOTE_STDERR', message: 'Remote command emitted stderr.' },
          command: 'raw-command-must-not-appear',
          credential: 'raw-credential-must-not-appear',
        },
        'GUEST_BASELINE_FAILED',
        'Clean guest baseline failed.',
      )
    },
  }
  process.exitCode = await executeEdgeTartTransportCli(
    productionPlan,
    createDefaultEdgeTartTransportOperations(productionPlan, externalEffects),
  )
} else if (mode === 'default-production-assembly') {
  if (createDefaultEdgeTartTransportOperations.length !== 2) {
    process.stderr.write('{"schemaVersion":1,"status":"failed","error":{"name":"EXTERNAL_EFFECTS_SEAM_MISSING","message":"Default production operations do not expose the defined external-effects seam."}}\n')
    process.exitCode = 1
  } else {
    const productionPlan = createEdgeTartAuthorityPlan('issue46-cli-harness', 'icon-issue46-cli-harness')
    const externalEffects = {
      establishHostOwnership(authorityPlan) {
        if (
          authorityPlan.hostWorkingRoot !== '/private/tmp/icon-edge-upload-issue46-cli-harness'
          || !Object.isFrozen(authorityPlan)
          || !Object.isFrozen(authorityPlan.rows)
          || validateEdgeTartTransportPlan(authorityPlan) !== authorityPlan
        ) {
          throw Object.assign(new Error('Default prepareHost received an invalid internal authority plan.'), {
            code: 'INTERNAL_AUTHORITY_PLAN_INVALID',
          })
        }
        throw Object.assign(new Error('Default prepareHost reached the first external effect.'), {
          code: 'DEFAULT_PREPARE_HOST_ENTERED',
        })
      },
    }
    process.exitCode = await executeEdgeTartTransportCli(
      productionPlan,
      createDefaultEdgeTartTransportOperations(productionPlan, externalEffects),
    )
  }
} else if (mode === 'missing-host-command') {
  try {
    await runOwnedHostCommand('/private/tmp/icon-definitely-missing-host-command', [])
    process.stdout.write('{"status":"unexpected-pass"}\n')
    process.exitCode = 2
  } catch (error) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    process.stdout.write(`${JSON.stringify({ status: 'failed', code: error.code, message: error.message })}\n`)
    process.exitCode = 0
  }
} else {
const channel = {
  async close() { return { status: 'passed', failures: [] } },
}
const operations = ['passed', 'lossy-success', 'missing-host-postflight'].includes(mode)
  ? {
      prepareHost: async () => {},
      openChannel: async () => channel,
      assertInitialGuest: async () => {},
      transportRow: async (row) => (mode !== 'lossy-success' && row.version === '149.0.4022.98'
        ? { version: row.version, ...finalEvidence }
        : { version: row.version }),
      cleanupGuest: async () => {},
      cleanupHost: async () => (mode === 'missing-host-postflight' ? [] : hostPostflight),
    }
  : {
      prepareHost: async () => {
        throw Object.assign(new Error('authority failed'), { code: 'AUTHORITY_FAILED' })
      },
      openChannel: async () => channel,
      assertInitialGuest: async () => {},
      transportRow: async () => {},
      cleanupGuest: async () => {},
      cleanupHost: async () => {},
    }

process.exitCode = await executeEdgeTartTransportCli(plan, operations)
}
