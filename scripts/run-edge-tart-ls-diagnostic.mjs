#!/usr/bin/env node
import process from 'node:process'
import {
  createDefaultEdgeLaunchServicesDiagnosticOperations,
  createEdgeLaunchServicesDiagnosticPlan,
  executeEdgeLaunchServicesDiagnosticCli,
} from './edge-tart-ls-diagnostic.mjs'

function argumentsFor(argv) {
  if (argv.length !== 4 || argv[0] !== '--run-id' || argv[2] !== '--vm-name') {
    throw new Error('Usage: run-edge-tart-ls-diagnostic.mjs --run-id <id> --vm-name <name>')
  }
  return { runId: argv[1], vmName: argv[3] }
}

try {
  const { runId, vmName } = argumentsFor(process.argv.slice(2))
  const plan = createEdgeLaunchServicesDiagnosticPlan(runId, vmName)
  process.exitCode = await executeEdgeLaunchServicesDiagnosticCli(
    plan,
    createDefaultEdgeLaunchServicesDiagnosticOperations(plan),
  )
} catch (error) {
  const { formatCliErrorEnvelope } = await import('./cli-error.mjs')
  process.stderr.write(formatCliErrorEnvelope(error))
  process.exitCode = 1
}
