#!/usr/bin/env node
import { lstatSync, readFileSync } from 'node:fs'
import process from 'node:process'
import {
  PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES,
  validatePhysicalMacosAuthorityResult,
} from './physical-macos-authority-result.mjs'

const invalidEnvelope = Object.freeze({
  schemaVersion: 1,
  validationKind: 'schema-only',
  status: 'invalid',
  structurallyValid: false,
  error: 'Physical macOS authority result validation failed.',
})

try {
  if (process.argv.length !== 3) throw new Error('invalid arguments')
  const inputPath = process.argv[2]
  const stat = lstatSync(inputPath)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES) {
    throw new Error('invalid input file')
  }
  const bytes = readFileSync(inputPath)
  if (bytes.length > PHYSICAL_MACOS_AUTHORITY_RESULT_MAX_BYTES) throw new Error('invalid input size')
  const result = validatePhysicalMacosAuthorityResult(JSON.parse(bytes.toString('utf8')))
  process.stdout.write(`${JSON.stringify({
    schemaVersion: 1,
    validationKind: 'schema-only',
    resultStatus: result.status,
    structurallyValid: true,
  })}\n`)
} catch {
  process.stderr.write(`${JSON.stringify(invalidEnvelope)}\n`)
  process.exitCode = 1
}
