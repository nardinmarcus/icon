#!/usr/bin/env node
import process from 'node:process'
import {
  createDefaultEdgeTartTransportOperations,
  createEdgeTartAuthorityPlan,
  executeEdgeTartTransportCli,
} from './edge-tart-transport.mjs'

function readArguments(argv) {
  if (
    argv.length !== 4
    || argv[0] !== '--run-id'
    || argv[2] !== '--vm-name'
  ) {
    throw new Error('Usage: run-edge-tart-transport.mjs --run-id <id> --vm-name <name>')
  }
  return { runId: argv[1], vmName: argv[3] }
}

try {
  const { runId, vmName } = readArguments(process.argv.slice(2))
  const plan = createEdgeTartAuthorityPlan(runId, vmName)
  process.exitCode = await executeEdgeTartTransportCli(
    plan,
    createDefaultEdgeTartTransportOperations(plan),
  )
} catch (error) {
  const { formatCliErrorEnvelope } = await import('./cli-error.mjs')
  process.stderr.write(formatCliErrorEnvelope(error))
  process.exitCode = 1
}
