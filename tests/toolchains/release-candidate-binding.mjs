import { verifyReleaseCandidate } from '../../scripts/release-candidate.mjs'

const candidatePattern = /^sha256-[0-9a-f]{64}$/

export function parseReleaseCandidateId(value, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error('A release candidate ID is required.')
    return null
  }
  if (typeof value !== 'string' || !candidatePattern.test(value)) {
    throw new Error('Release candidate ID must be a sha256-prefixed 64-hex digest.')
  }
  return value
}

export async function resolveReleaseCandidateId(repositoryRoot, value, { required = false } = {}) {
  const candidateId = parseReleaseCandidateId(value)
  if (candidateId !== null || !required) return candidateId
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  return candidate.candidateId
}

export async function verifyReleaseCandidateBinding(repositoryRoot, candidateId, phase) {
  if (candidateId === null) return null
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  if (candidate.candidateId !== candidateId) {
    throw new Error(`${phase} candidate ID does not match the current verified release candidate.`)
  }
  return candidate
}
