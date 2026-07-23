import { types } from 'node:util'

export const CLI_ERROR_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 64,
  maxAggregateErrors: 16,
  maxStringLength: 8_192,
})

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
