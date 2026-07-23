import { createHash } from 'node:crypto'
import { types } from 'node:util'
import {
  OPENSSH_CONTROL_INVALIDATION_REASONS,
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES,
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES,
  isParserProducedSshControlDiagnostic,
} from './open-ssh-control-diagnostic.mjs'

export const CLI_ERROR_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 64,
  maxAggregateErrors: 16,
  maxStringLength: 8_192,
})

const SSH_PHASE_IDS = new Set([
  'control-master',
  'control-readiness-check',
  'control-exit',
  'control-master-close',
  'guest-baseline',
  'guest-upload',
  'guest-identity-finalization',
  'guest-cleanup',
])
const sshPhaseEvidence = new WeakMap()
const sshPhaseFailures = new WeakMap()
const sshPhaseResults = new WeakSet()
const sshCollectedCommandResults = new WeakMap()
const sshTrustedOutputResults = new WeakSet()
const SSH_CONTROL_MILESTONES = Object.freeze([
  'actual-ssh-child-observed',
  'tcp-connected',
  'host-key-verified',
  'authenticated',
  'control-socket-observed',
])
const SSH_AUTHENTICATION_BOUNDARIES = new Set([
  'unproven',
  'method-attempted',
  'rejected-exhausted',
  'authenticated',
  'unknown',
])
const SSH_CONTROL_INVALIDATION_REASON_SET = new Set(OPENSSH_CONTROL_INVALIDATION_REASONS)
const SSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGE_SET = new Set(
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGES,
)
const SSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASS_SET = new Set(
  OPENSSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASSES,
)
const SSH_OPAQUE_OUTPUT_MAX_BYTES = 65_536

function truncation(reason) {
  return { truncated: { reason } }
}

function readDataProperty(value, key, includePrototype = false) {
  let current = value
  try {
    do {
      const descriptor = Object.getOwnPropertyDescriptor(current, key)
      if (descriptor) {
        return 'value' in descriptor
          ? { found: true, value: descriptor.value }
          : { found: false, value: undefined }
      }
      current = includePrototype ? Object.getPrototypeOf(current) : null
    } while (current)
  } catch {
    // Reflection failures are contained; accessors are never invoked.
  }
  return { found: false, value: undefined }
}

function readStackProperty(value) {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'stack')
    if (!descriptor || descriptor.enumerable) return { found: false, value: undefined }
    if ('value' in descriptor) return { found: true, value: descriptor.value }
  } catch {
    // A stack accessor is executable code and is outside the error protocol.
  }
  return { found: false, value: undefined }
}

function readArrayLength(value) {
  try {
    if (types.isProxy(value) || !Array.isArray(value)) {
      return { found: false, value: 0 }
    }
    const length = readDataProperty(value, 'length')
    if (
      length.found
      && Number.isSafeInteger(length.value)
      && length.value >= 0
    ) {
      return length
    }
  } catch {
    // Revoked values never escape the serialization boundary.
  }
  return { found: false, value: 0 }
}

function isError(value) {
  try {
    return value instanceof Error
  } catch {
    return false
  }
}

function isAggregateError(value) {
  try {
    return value instanceof AggregateError
  } catch {
    return false
  }
}

function boundedString(value) {
  if (value.length <= CLI_ERROR_LIMITS.maxStringLength) {
    return { value, omitted: 0 }
  }
  return {
    value: value.slice(0, CLI_ERROR_LIMITS.maxStringLength),
    omitted: value.length - CLI_ERROR_LIMITS.maxStringLength,
  }
}

function addString(record, key, value) {
  if (typeof value !== 'string') return
  const bounded = boundedString(value)
  record[key] = bounded.value
  if (bounded.omitted > 0) {
    record[`${key}Truncated`] = {
      reason: 'string-length',
      omitted: bounded.omitted,
    }
  }
}

function safeDataProperty(value, key) {
  try {
    if ((typeof value !== 'object' || value === null) || types.isProxy(value)) {
      return { found: false, value: undefined }
    }
    return readDataProperty(value, key)
  } catch {
    return { found: false, value: undefined }
  }
}

function hasExactOwnDataKeys(value, expectedKeys) {
  try {
    if ((typeof value !== 'object' || value === null) || types.isProxy(value)) return false
    const keys = Reflect.ownKeys(value)
    if (keys.length !== expectedKeys.length || keys.some((key) => typeof key !== 'string')) {
      return false
    }
    const actual = [...keys].sort()
    const expected = [...expectedKeys].sort()
    if (actual.some((key, index) => key !== expected[index])) return false
    return keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      return descriptor && 'value' in descriptor && descriptor.enumerable
    })
  } catch {
    return false
  }
}

function safeString(value, key, fallback = '') {
  const property = safeDataProperty(value, key)
  return typeof property.value === 'string' ? property.value : fallback
}

function safeNullableString(value, key) {
  const property = safeDataProperty(value, key)
  return property.value === null || typeof property.value === 'string' ? property.value : null
}

function safeNullableInteger(value, key) {
  const property = safeDataProperty(value, key)
  return property.value === null || Number.isSafeInteger(property.value) ? property.value : null
}

function sanitizeErrorRecord(
  value,
  fallbackCode = 'SSH_RESULT_ERROR_UNAVAILABLE',
  fallbackMessage = 'SSH command result error was unavailable.',
) {
  const record = {}
  addString(record, 'code', safeString(value, 'code', fallbackCode))
  addString(record, 'message', safeString(value, 'message', fallbackMessage))
  return record
}

function sanitizeFailureRecord(value) {
  const record = sanitizeErrorRecord(value)
  const systemCode = safeNullableString(value, 'systemCode')
  if (systemCode !== null) addString(record, 'systemCode', systemCode)
  return record
}

function sanitizeFailures(value) {
  const length = readArrayLength(value)
  if (!length.found) return { records: [], truncated: { reason: 'unavailable' } }
  const result = []
  const limit = Math.min(length.value, CLI_ERROR_LIMITS.maxAggregateErrors)
  for (let index = 0; index < limit; index += 1) {
    result.push(sanitizeFailureRecord(safeDataProperty(value, String(index)).value))
  }
  return {
    records: result,
    truncated: length.value > limit
      ? { reason: 'child-count', omitted: length.value - limit }
      : null,
  }
}

function sanitizeCleanupRecord(value, includeNestedTermination = false) {
  if (!value || typeof value !== 'object' || types.isProxy(value)) return null
  const record = {}
  addString(record, 'status', safeString(value, 'status', 'unavailable'))
  for (const key of ['termSent', 'killSent', 'groupGone']) {
    const property = safeDataProperty(value, key)
    if (typeof property.value === 'boolean') record[key] = property.value
  }
  for (const key of ['graceMs', 'reapMs']) {
    const property = safeDataProperty(value, key)
    if (Number.isSafeInteger(property.value) && property.value >= 0) record[key] = property.value
  }
  const error = safeDataProperty(value, 'error')
  if (error.found) record.error = sanitizeErrorRecord(error.value)
  const failures = safeDataProperty(value, 'failures')
  if (failures.found) {
    const sanitized = sanitizeFailures(failures.value)
    record.failures = sanitized.records
    if (sanitized.truncated) record.failuresTruncated = sanitized.truncated
  }
  if (includeNestedTermination) {
    const termination = safeDataProperty(value, 'termination')
    if (termination.found) record.termination = sanitizeCleanupRecord(termination.value)
  }
  return record
}

function sanitizeSshDiagnostic(value) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return null
  const schemaVersion = safeDataProperty(value, 'schemaVersion').value
  const classification = safeDataProperty(value, 'classification').value
  const authenticationBoundary = safeDataProperty(value, 'authenticationBoundary').value
  const invalidationReason = safeDataProperty(value, 'invalidationReason').value
  const milestonesValue = safeDataProperty(value, 'milestones').value
  const byteCount = safeDataProperty(value, 'byteCount').value
  const sha256 = safeDataProperty(value, 'sha256').value
  const fingerprintProperty = safeDataProperty(value, 'unsupportedDiagnosticFingerprint')
  const length = readArrayLength(milestonesValue)
  const parserProduced = isParserProducedSshControlDiagnostic(value)
  const baseKeys = [
    'schemaVersion',
    'classification',
    'authenticationBoundary',
    'invalidationReason',
    'milestones',
    'byteCount',
    'sha256',
  ]
  if (
    schemaVersion !== 1
    || !['complete', 'partial', 'unknown'].includes(classification)
    || !SSH_AUTHENTICATION_BOUNDARIES.has(authenticationBoundary)
    || !(invalidationReason === null || SSH_CONTROL_INVALIDATION_REASON_SET.has(invalidationReason))
    || !length.found
    || length.value > SSH_CONTROL_MILESTONES.length
    || !Number.isSafeInteger(byteCount)
    || byteCount < 0
    || byteCount > 65_537
    || typeof sha256 !== 'string'
    || !/^sha256-[0-9a-f]{64}$/.test(sha256)
    || !hasExactOwnDataKeys(
      value,
      invalidationReason === 'unsupported-diagnostic'
        ? [...baseKeys, 'unsupportedDiagnosticFingerprint']
        : baseKeys,
    )
  ) return null
  const milestones = []
  for (let index = 0; index < length.value; index += 1) {
    const milestone = safeDataProperty(milestonesValue, String(index)).value
    if (milestone !== SSH_CONTROL_MILESTONES[index]) return null
    milestones.push(milestone)
  }
  const emptySha256 = 'sha256-e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  const hasHostKey = milestones.includes('host-key-verified')
  const hasAuthenticated = milestones.includes('authenticated')
  let unsupportedDiagnosticFingerprint = null
  if (invalidationReason === 'unsupported-diagnostic') {
    const fingerprint = fingerprintProperty.value
    if (!hasExactOwnDataKeys(fingerprint, [
      'schemaVersion', 'parserStage', 'lineClass', 'byteCount', 'sha256',
    ])) return null
    const fingerprintSchemaVersion = safeDataProperty(fingerprint, 'schemaVersion').value
    const parserStage = safeDataProperty(fingerprint, 'parserStage').value
    const lineClass = safeDataProperty(fingerprint, 'lineClass').value
    const fingerprintByteCount = safeDataProperty(fingerprint, 'byteCount').value
    const fingerprintSha256 = safeDataProperty(fingerprint, 'sha256').value
    if (
      fingerprintSchemaVersion !== 1
      || !SSH_UNSUPPORTED_DIAGNOSTIC_PARSER_STAGE_SET.has(parserStage)
      || !SSH_UNSUPPORTED_DIAGNOSTIC_LINE_CLASS_SET.has(lineClass)
      || !Number.isSafeInteger(fingerprintByteCount)
      || fingerprintByteCount < 2
      || fingerprintByteCount > 4_097
      || fingerprintByteCount > byteCount
      || typeof fingerprintSha256 !== 'string'
      || !/^sha256-[0-9a-f]{64}$/.test(fingerprintSha256)
    ) return null
    unsupportedDiagnosticFingerprint = fingerprint
  }
  if (
    (classification === 'complete' && milestones.length !== SSH_CONTROL_MILESTONES.length)
    || (classification === 'partial' && (milestones.length === 0 || milestones.length === SSH_CONTROL_MILESTONES.length))
    || (classification === 'unknown' && milestones.length === SSH_CONTROL_MILESTONES.length)
    || (classification === 'complete' && authenticationBoundary !== 'authenticated')
    || (authenticationBoundary === 'authenticated' && !hasAuthenticated)
    || (classification !== 'unknown' && hasAuthenticated && authenticationBoundary !== 'authenticated')
    || (['method-attempted', 'rejected-exhausted'].includes(authenticationBoundary) && !hasHostKey)
    || (['method-attempted', 'rejected-exhausted'].includes(authenticationBoundary) && hasAuthenticated)
    || (authenticationBoundary === 'unknown' && classification !== 'unknown')
    || (classification === 'unknown' && !['unproven', 'unknown'].includes(authenticationBoundary))
    || (authenticationBoundary === 'unproven' && hasAuthenticated)
    || (invalidationReason !== null && (classification !== 'unknown' || authenticationBoundary !== 'unknown'))
    || (classification === 'unknown' && authenticationBoundary === 'unknown' && invalidationReason === null)
    || (byteCount === 0 && sha256 !== emptySha256)
    || (byteCount === 0 && milestones.length > 1)
    || (byteCount === 0 && authenticationBoundary !== 'unproven')
  ) return null
  const sanitized = {
    schemaVersion: 1,
    classification,
    authenticationBoundary,
    invalidationReason,
    milestones,
    byteCount,
    sha256,
    ...(unsupportedDiagnosticFingerprint === null
      ? {}
      : { unsupportedDiagnosticFingerprint }),
  }
  if (
    ['method-attempted', 'rejected-exhausted'].includes(authenticationBoundary)
    || invalidationReason !== null
  ) {
    if (!parserProduced) return null
    return value
  }
  return sanitized
}

function sanitizeSshOutputDiagnostic(value) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return null
  const schemaVersion = safeDataProperty(value, 'schemaVersion').value
  const classification = safeDataProperty(value, 'classification').value
  const byteCount = safeDataProperty(value, 'byteCount').value
  const sha256 = safeDataProperty(value, 'sha256').value
  const emptySha256 = 'sha256-e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  if (
    schemaVersion !== 1
    || classification !== 'opaque'
    || !Number.isSafeInteger(byteCount)
    || byteCount < 0
    || byteCount > SSH_OPAQUE_OUTPUT_MAX_BYTES + 1
    || typeof sha256 !== 'string'
    || !/^sha256-[0-9a-f]{64}$/.test(sha256)
    || (byteCount === 0 && sha256 !== emptySha256)
  ) return null
  return { schemaVersion: 1, classification: 'opaque', byteCount, sha256 }
}

function summarizeSshOpaqueOutput(value) {
  const hash = createHash('sha256')
  let byteCount = 0
  for (const output of [safeString(value, 'stdout'), safeString(value, 'stderr')]) {
    if (byteCount >= SSH_OPAQUE_OUTPUT_MAX_BYTES + 1) break
    const remaining = SSH_OPAQUE_OUTPUT_MAX_BYTES + 1 - byteCount
    const bounded = Buffer.from(output).subarray(0, remaining)
    hash.update(bounded)
    byteCount += bounded.length
  }
  return {
    schemaVersion: 1,
    classification: 'opaque',
    byteCount,
    sha256: `sha256-${hash.digest('hex')}`,
  }
}

function summarizeSshOpaqueOutputChunks(stdoutChunks, stderrChunks) {
  if (!Array.isArray(stdoutChunks) || !Array.isArray(stderrChunks)) {
    throw new Error('Opaque SSH output evidence requires stdout and stderr Buffer arrays.')
  }
  const hash = createHash('sha256')
  let byteCount = 0
  for (const chunks of [stdoutChunks, stderrChunks]) {
    for (let index = 0; index < chunks.length; index += 1) {
      if (byteCount >= SSH_OPAQUE_OUTPUT_MAX_BYTES + 1) break
      const chunk = chunks[index]
      if (!Buffer.isBuffer(chunk)) {
        throw new Error('Opaque SSH output evidence accepts Buffer chunks only.')
      }
      const remaining = SSH_OPAQUE_OUTPUT_MAX_BYTES + 1 - byteCount
      const bounded = chunk.subarray(0, remaining)
      hash.update(bounded)
      byteCount += bounded.length
    }
    if (byteCount >= SSH_OPAQUE_OUTPUT_MAX_BYTES + 1) break
  }
  const diagnostic = deepFreeze({
    schemaVersion: 1,
    classification: 'opaque',
    byteCount,
    sha256: `sha256-${hash.digest('hex')}`,
  })
  return diagnostic
}

export function createSshCollectedCommandResult(commandResult, stdoutChunks, stderrChunks) {
  if (!commandResult || typeof commandResult !== 'object' || Array.isArray(commandResult)) {
    throw new Error('Collected SSH output requires one command result object.')
  }
  const collected = Object.freeze({
    ...commandResult,
    stdout: Buffer.concat(stdoutChunks).toString('utf8'),
    stderr: Buffer.concat(stderrChunks).toString('utf8'),
  })
  sshCollectedCommandResults.set(collected, Object.freeze({
    outputDiagnostic: summarizeSshOpaqueOutputChunks(stdoutChunks, stderrChunks),
  }))
  return collected
}

export function createSshPhaseErrorFromCollectedOutput(
  phaseId,
  commandResult,
  collectedCommandResult,
  fallbackCode,
  fallbackMessage,
) {
  const collected = sshCollectedCommandResults.get(collectedCommandResult)
  if (!collected) return null
  const trustedResult = {
    ...commandResult,
    stdout: collectedCommandResult.stdout,
    stderr: collectedCommandResult.stderr,
    outputDiagnostic: collected.outputDiagnostic,
  }
  sshTrustedOutputResults.add(trustedResult)
  return createSshPhaseError(
    phaseId,
    trustedResult,
    fallbackCode,
    fallbackMessage,
  )
}

function sanitizeSshResult(value, fallbackCode, fallbackMessage, phaseId) {
  const record = {}
  addString(record, 'status', safeString(value, 'status', 'unavailable'))
  record.exitCode = safeNullableInteger(value, 'exitCode')
  const signal = safeNullableString(value, 'signal')
  if (signal === null) {
    record.signal = null
  } else {
    addString(record, 'signal', signal)
  }
  const diagnosticProperty = safeDataProperty(value, 'diagnostic')
  const diagnostic = diagnosticProperty.found
    ? sanitizeSshDiagnostic(diagnosticProperty.value)
    : null
  if (phaseId === 'control-exit' && diagnostic) {
    record.stdout = ''
    record.stderr = ''
    const outputDiagnostic = safeDataProperty(value, 'outputDiagnostic').value
    const provided = sshPhaseResults.has(value) || sshTrustedOutputResults.has(value)
      ? sanitizeSshOutputDiagnostic(outputDiagnostic)
      : null
    record.outputDiagnostic = provided ?? summarizeSshOpaqueOutput(value)
  } else {
    addString(record, 'stdout', safeString(value, 'stdout'))
    addString(record, 'stderr', safeString(value, 'stderr'))
  }
  for (const key of ['timedOut', 'cancelled']) {
    const property = safeDataProperty(value, key)
    if (typeof property.value === 'boolean') record[key] = property.value
  }
  const error = safeDataProperty(value, 'error')
  record.error = sanitizeErrorRecord(error.value, fallbackCode, fallbackMessage)
  const termination = safeDataProperty(value, 'termination')
  if (termination.found) record.termination = sanitizeCleanupRecord(termination.value)
  const lifecycleCleanup = safeDataProperty(value, 'lifecycleCleanup')
  if (lifecycleCleanup.found) {
    record.lifecycleCleanup = sanitizeCleanupRecord(lifecycleCleanup.value, true)
  }
  if (diagnostic) record.diagnostic = diagnostic
  return record
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

export function createSshPhaseError(phaseId, commandResult, fallbackCode, fallbackMessage) {
  if (!SSH_PHASE_IDS.has(phaseId)) {
    throw new Error('SSH phase evidence requires a closed phase identifier.')
  }
  if (typeof fallbackCode !== 'string' || typeof fallbackMessage !== 'string') {
    throw new Error('SSH phase evidence requires a fallback code and message.')
  }
  const result = deepFreeze(sanitizeSshResult(commandResult, fallbackCode, fallbackMessage, phaseId))
  sshPhaseResults.add(result)
  const evidence = new Error('Bounded Tart SSH phase result.')
  evidence.name = 'SSH_PHASE_RESULT'
  delete evidence.stack
  const phaseEvidence = deepFreeze({
    id: phaseId,
    result,
  })
  sshPhaseEvidence.set(evidence, phaseEvidence)
  Object.freeze(evidence)
  const failure = new Error(result.error.message, { cause: evidence })
  failure.name = result.error.code
  failure.code = result.error.code
  delete failure.stack
  sshPhaseFailures.set(failure, phaseEvidence)
  return failure
}

export function withSshPhaseTerminalResult(error, terminal, output, termination, diagnostic) {
  const evidence = sshPhaseFailures.get(error)
  if (!evidence) return error
  return createSshPhaseError(
    evidence.id,
    {
      ...evidence.result,
      exitCode: safeNullableInteger(terminal, 'exitCode'),
      signal: safeNullableString(terminal, 'signal'),
      stdout: safeString(output, 'stdout'),
      stderr: safeString(output, 'stderr'),
      termination,
      ...(diagnostic === undefined ? {} : { diagnostic }),
    },
    evidence.result.error.code,
    evidence.result.error.message,
  )
}

export function canonicalizeSshPhaseError(error) {
  const evidence = sshPhaseFailures.get(error)
  if (!evidence) return null
  return Object.freeze(createSshPhaseError(
    evidence.id,
    evidence.result,
    evidence.result.error.code,
    evidence.result.error.message,
  ))
}

function nonErrorMessage(value) {
  if (value === null) return 'null'
  switch (typeof value) {
    case 'undefined': return 'undefined'
    case 'string': return value
    case 'boolean': return String(value)
    case 'number':
      if (Number.isNaN(value)) return 'NaN'
      if (Object.is(value, -0)) return '-0'
      return String(value)
    case 'bigint': return `${value}n`
    case 'symbol': return 'Thrown non-Error symbol.'
    case 'function': return 'Thrown non-Error function.'
    default: return 'Thrown non-Error object.'
  }
}

function serializeNonError(value) {
  const record = { name: 'NonError' }
  addString(record, 'message', nonErrorMessage(value))
  return record
}

function serializeSshEvidence(value, depth, state) {
  if (!value || typeof value !== 'object') return value
  if (depth > CLI_ERROR_LIMITS.maxDepth) return truncation('depth')
  if (Array.isArray(value)) {
    const result = []
    const limit = Math.min(value.length, CLI_ERROR_LIMITS.maxAggregateErrors)
    for (let index = 0; index < limit; index += 1) {
      if (state.nodes >= CLI_ERROR_LIMITS.maxNodes) {
        result.push(truncation('node-count'))
        break
      }
      result.push(serializeSshEvidence(value[index], depth + 1, state))
    }
    if (value.length > limit) result.push(truncation('child-count'))
    return result
  }
  if (state.nodes >= CLI_ERROR_LIMITS.maxNodes) return truncation('node-count')

  state.nodes += 1
  const record = {}
  for (const [key, child] of Object.entries(value)) {
    record[key] = serializeSshEvidence(child, depth + 1, state)
  }
  return record
}

function serializeValue(value, depth, ancestors, state) {
  if (depth > CLI_ERROR_LIMITS.maxDepth) return truncation('depth')
  const canReferenceItself = (typeof value === 'object' && value !== null) || typeof value === 'function'
  if (canReferenceItself && ancestors.has(value)) return truncation('cycle')
  if (state.nodes >= CLI_ERROR_LIMITS.maxNodes) return truncation('node-count')

  state.nodes += 1
  if (!isError(value)) return serializeNonError(value)

  const aggregate = isAggregateError(value)
  const record = {}
  const name = readDataProperty(value, 'name', true)
  const message = readDataProperty(value, 'message', true)
  const stack = readStackProperty(value)
  addString(record, 'name', typeof name.value === 'string' ? name.value : (aggregate ? 'AggregateError' : 'Error'))
  addString(record, 'message', typeof message.value === 'string' ? message.value : '')
  if (stack.found) addString(record, 'stack', stack.value)
  const sshPhase = sshPhaseEvidence.get(value)
  if (sshPhase) record.sshPhase = serializeSshEvidence(sshPhase, depth + 1, state)

  const descendants = new Set(ancestors)
  descendants.add(value)
  const cause = readDataProperty(value, 'cause')
  if (cause.found) {
    record.cause = serializeValue(cause.value, depth + 1, descendants, state)
  }

  if (aggregate) {
    const aggregateErrors = readDataProperty(value, 'errors')
    if (aggregateErrors.found) {
      const errors = aggregateErrors.value
      const length = readArrayLength(errors)
      if (!length.found) {
        record.errorsTruncated = { reason: 'unavailable' }
        return record
      }
      const childLimit = Math.min(length.value, CLI_ERROR_LIMITS.maxAggregateErrors)
      record.errors = []
      for (let index = 0; index < childLimit; index += 1) {
        if (state.nodes >= CLI_ERROR_LIMITS.maxNodes) {
          record.errorsTruncated = {
            reason: 'node-count',
            omitted: length.value - index,
          }
          break
        }
        const child = readDataProperty(errors, String(index))
        record.errors.push(serializeValue(child.value, depth + 1, descendants, state))
      }
      if (!record.errorsTruncated && length.value > childLimit) {
        record.errorsTruncated = {
          reason: 'child-count',
          omitted: length.value - childLimit,
        }
      }
    }
  }
  return record
}

export function serializeCliError(error) {
  return serializeValue(error, 0, new Set(), { nodes: 0 })
}

export function formatCliErrorEnvelope(error) {
  return `${JSON.stringify({
    schemaVersion: 1,
    status: 'failed',
    error: serializeCliError(error),
  })}\n`
}
