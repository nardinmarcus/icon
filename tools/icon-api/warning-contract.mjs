/**
 * Shared warning-acknowledgment contract for the Icon headless compile API.
 *
 * Doctor warnings may only be confirmed through explicit acknowledgment bound
 * to the warning identity (`target` + `ruleId`). The acknowledgment set must
 * match the pending set exactly: anything missing or unmatched cancels the
 * finalization so no artifact bytes can ship with silently dismissed warnings.
 *
 * This module is plain ESM so the browser engine page, the Node server, and
 * the tests share one implementation (see issue #275).
 */

/** @typedef {{target: string, ruleId: string}} WarningIdentity */

/**
 * @param {WarningIdentity} warning
 * @returns {string}
 */
export function warningIdentity(warning) {
  return `${warning.target}:${warning.ruleId}`
}

/**
 * Validates and normalizes the caller-supplied acknowledgment list.
 * Throws a contract error (`.statusCode = 400`) on any malformed entry.
 *
 * @param {unknown} value
 * @returns {readonly WarningIdentity[]}
 */
export function parseAcknowledgedWarnings(value) {
  if (!Array.isArray(value)) {
    return throwBadRequest('acknowledgedWarnings must be an array of {target, ruleId}.')
  }
  const normalized = value.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throwBadRequest('acknowledgedWarnings entries must be objects with target and ruleId.')
    }
    const { target, ruleId } /** @type {Record<string, unknown>} */ = entry
    if (typeof target !== 'string' || target.length === 0 || typeof ruleId !== 'string' || ruleId.length === 0) {
      throwBadRequest('acknowledgedWarnings entries must carry non-empty string target and ruleId.')
    }
    return { target, ruleId }
  })
  const identities = normalized.map(warningIdentity)
  if (new Set(identities).size !== identities.length) {
    throwBadRequest('acknowledgedWarnings must not contain duplicate target:ruleId identities.')
  }
  return Object.freeze(normalized)
}

/**
 * Decides the `reviewWarnings` callback result for one compile attempt.
 *
 * @param {readonly {target: string, ruleId: string, confirmation?: {key: string}}[]} pendingWarnings
 *   Doctor warnings awaiting review (as delivered by the Delivery Compiler).
 * @param {readonly WarningIdentity[]} acknowledged
 *   Caller acknowledgments for this attempt.
 * @returns {{kind: 'confirm', confirmationKeys: readonly string[]} |
 *           {kind: 'cancel', missing: readonly WarningIdentity[], unmatched: readonly WarningIdentity[]}}
 */
export function decideWarningReview(pendingWarnings, acknowledged) {
  const pendingIdentities = pendingWarnings.map(warningIdentity)
  const acknowledgedIdentities = acknowledged.map(warningIdentity)
  const acknowledgedSet = new Set(acknowledgedIdentities)
  const pendingSet = new Set(pendingIdentities)
  const missing = pendingWarnings.filter((warning) => !acknowledgedSet.has(warningIdentity(warning)))
    .map((warning) => ({ target: warning.target, ruleId: warning.ruleId }))
  const unmatched = acknowledged.filter((warning) => !pendingSet.has(warningIdentity(warning)))
  const everyPendingConfirmed = pendingWarnings.every((warning) => warning.confirmation && typeof warning.confirmation.key === 'string')
  if (missing.length === 0 && unmatched.length === 0 && everyPendingConfirmed) {
    return {
      kind: 'confirm',
      confirmationKeys: Object.freeze(pendingWarnings.map((warning) => warning.confirmation.key)),
    }
  }
  return { kind: 'cancel', missing: Object.freeze(missing), unmatched: Object.freeze(unmatched) }
}

function throwBadRequest(message) {
  const error = new Error(message)
  error.statusCode = 400
  error.code = 'request.invalid'
  throw error
}
