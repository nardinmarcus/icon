import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import {
  resolveReleaseCandidateId,
  verifyReleaseCandidateBinding,
} from './release-candidate-binding.mjs'

const args = process.argv.slice(2)
const target = args.shift()
const scenario = args[0] && !args[0].startsWith('--') ? args.shift() : 'default'
let requestedCandidateId = process.env.ICON_RELEASE_CANDIDATE_ID
let requireCandidate = false
while (args.length > 0) {
  const argument = args.shift()
  if (argument === '--require-candidate') {
    requireCandidate = true
    continue
  }
  if (argument === '--candidate-id') {
    const value = args.shift()
    if (!value || value.startsWith('--')) throw new Error('--candidate-id requires a value.')
    requestedCandidateId = value
    continue
  }
  throw new Error(`Unknown native runner argument: ${argument}`)
}

if (target !== 'android' && target !== 'ios') throw new Error('Expected android or ios target.')
const expectedProfiles = { android: 'mvp', ios: 'mvp' }
if (!['default', 'background-image', 'foreground-effect', 'ios-dark', 'ios-tinted', 'ios-appearances', 'source-example', 'source-text', 'target-overrides'].includes(scenario)) {
  throw new Error('Expected default, background-image, foreground-effect, ios-dark, ios-tinted, ios-appearances, source-example, source-text, or target-overrides scenario.')
}

const root = process.cwd()
const candidateId = await resolveReleaseCandidateId(root, requestedCandidateId, { required: requireCandidate })
const childEnvironment = {
  ...process.env,
  ...(candidateId ? { ICON_RELEASE_CANDIDATE_ID: candidateId } : {}),
}

await verifyReleaseCandidateBinding(root, candidateId, 'Native export preflight')
const generated = spawnSync(process.execPath, ['tests/toolchains/generate-product-export.mjs', scenario], {
  cwd: root,
  stdio: 'inherit',
  env: childEnvironment,
})
if (generated.status !== 0) process.exit(generated.status ?? 1)
await verifyReleaseCandidateBinding(root, candidateId, 'Native toolchain preflight')

const exportZip = path.join(
  root,
  '.tmp/toolchains/generated',
  `${scenario === 'default' ? 'path-only' : scenario}.zip`,
)
const androidCanonicalSidecar = path.join(
  root,
  '.tmp/toolchains/generated',
  'path-only.android-canonical-rgba',
)
const consumed = spawnSync(process.execPath, [`tests/toolchains/${target}/run.mjs`], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...childEnvironment,
    ICON_EXPORT_ZIP: exportZip,
    ICON_EXPECTED_PROFILE: expectedProfiles[target],
    ...(target === 'android' && scenario === 'default'
      ? { ICON_ANDROID_CANONICAL_SIDECAR: androidCanonicalSidecar }
      : {}),
  },
})
await verifyReleaseCandidateBinding(root, candidateId, 'Native toolchain postflight')
process.exit(consumed.status ?? 1)
