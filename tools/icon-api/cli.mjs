#!/usr/bin/env node
/**
 * Icon headless compile API CLI (issue #275).
 *
 *   node tools/icon-api/cli.mjs compile --project app.icon-project [--out dist-icons]
 *        [--ack-warning <target>:<ruleId>]...
 *
 *   node tools/icon-api/cli.mjs serve [--port 4620] [--vite-port 4649]
 *
 * Both subcommands drive the same Delivery Compilation Attempt authority as
 * the Workbench. The server binds 127.0.0.1 only; project material never
 * leaves the machine.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { createHeadlessCompileEngine } from './compile-engine.mjs'
import { createHeadlessApiServer } from './server.mjs'
import { parseAcknowledgedWarnings } from './warning-contract.mjs'

function usage() {
  process.stderr.write(`Usage:
  icon-api compile --project <file.icon-project> [--out <dir>] [--ack-warning <target>:<ruleId>]...
  icon-api compile --source <logo.svg|png|jpg|jpeg|webp> [--out <dir>] [--ack-warning <target>:<ruleId>]...
  icon-api serve [--port <port>] [--vite-port <port>]
`)
}

function fail(message, exitCode = 1) {
  process.stderr.write(`icon-api: ${message}\n`)
  process.exit(exitCode)
}

function parseArgs(argv) {
  const parsed = { _: [] }
  let index = 0
  while (index < argv.length) {
    const token = argv[index]
    if (token === '--ack-warning') {
      index += 1
      const value = argv[index]
      if (!value || !value.includes(':')) fail('--ack-warning expects <target>:<ruleId>.')
      const separator = value.indexOf(':')
      parsed.ackWarnings = [...(parsed.ackWarnings ?? []), { target: value.slice(0, separator), ruleId: value.slice(separator + 1) }]
    } else if (token.startsWith('--')) {
      const key = token.slice(2)
      index += 1
      const value = argv[index]
      if (value === undefined) fail(`--${key} expects a value.`)
      parsed[key] = value
    } else {
      parsed._.push(token)
    }
    index += 1
  }
  return parsed
}

async function compileCommand(argv) {
  const args = parseArgs(argv)
  const projectPath = args.project
  const sourcePath = args.source
  if (projectPath && sourcePath) {
    usage()
    fail('--project and --source are mutually exclusive.')
  }
  if (!projectPath && !sourcePath) {
    usage()
    fail('compile requires --project <file.icon-project> or --source <logo file>.')
  }
  const outDir = path.resolve(typeof args.out === 'string' ? args.out : 'icon-api-out')
  const acknowledgedWarnings = parseAcknowledgedWarnings(args.ackWarnings ?? [])

  process.stderr.write('icon-api: starting headless engine (Chromium + Vite)...\n')
  const engine = await createHeadlessCompileEngine()
  try {
    let outcome
    if (sourcePath) {
      const filename = path.basename(String(sourcePath))
      process.stderr.write(`icon-api: importing ${filename} and compiling...\n`)
      outcome = await engine.compile({
        sourceBytes: new Uint8Array(await readFile(sourcePath)),
        filename,
        acknowledgedWarnings,
      })
    } else {
      process.stderr.write(`icon-api: compiling ${path.basename(String(projectPath))}...\n`)
      outcome = await engine.compile({
        projectBytes: new Uint8Array(await readFile(String(projectPath))),
        acknowledgedWarnings,
      })
    }
    if (outcome.kind === 'passed' || outcome.kind === 'passed-with-warnings') {
      await mkdir(outDir, { recursive: true })
      const zipPath = path.join(outDir, 'icons.zip')
      await writeFile(zipPath, outcome.zipBytes)
      await writeFile(path.join(outDir, 'delivery-manifest.json'), `${JSON.stringify(outcome.manifest, null, 2)}\n`)
      await writeFile(path.join(outDir, 'icon-doctor.json'), `${JSON.stringify(outcome.doctorReport, null, 2)}\n`)
      process.stderr.write(`icon-api: ${outcome.kind} -> ${zipPath}\n`)
      process.stderr.write(`icon-api: manifest -> ${path.join(outDir, 'delivery-manifest.json')}\n`)
      process.stderr.write(`icon-api: doctor  -> ${path.join(outDir, 'icon-doctor.json')}\n`)
      if (outcome.projectBytes) {
        const projectOut = String(outcome.projectFilename ?? 'project.icon-project').replace(/[^A-Za-z0-9._-]/g, '_')
        await writeFile(path.join(outDir, projectOut), outcome.projectBytes)
        process.stderr.write(`icon-api: project -> ${path.join(outDir, projectOut)}\n`)
      }
      return 0
    }
    if (outcome.kind === 'warning-review-required') {
      process.stderr.write('icon-api: warning-review-required. Pending warnings:\n')
      for (const warning of outcome.warnings) {
        process.stderr.write(`  ${warning.target}:${warning.ruleId}\n`)
      }
      process.stderr.write('icon-api: retry with --ack-warning <target>:<ruleId> to confirm exactly these identities.\n')
      return 2
    }
    process.stderr.write(`icon-api: ${outcome.kind} (${outcome.code ?? 'unknown'}): ${outcome.message ?? ''}\n`)
    return 1
  } finally {
    await engine.close()
  }
}

async function serveCommand(argv) {
  const args = parseArgs(argv)
  const port = args.port ? Number(args.port) : 4620
  if (!Number.isInteger(port) || port <= 0 || port > 65535) fail('--port must be a TCP port number.')
  const vitePort = args['vite-port'] ? Number(args['vite-port']) : undefined
  if (vitePort !== undefined && (!Number.isInteger(vitePort) || vitePort <= 0 || vitePort > 65535)) {
    fail('--vite-port must be a TCP port number.')
  }

  process.stderr.write('icon-api: starting headless engine (Chromium + Vite)...\n')
  const engine = await createHeadlessCompileEngine(vitePort ? { vitePort } : {})
  const api = await createHeadlessApiServer({ engine, port })
  const baseUrl = `http://127.0.0.1:${api.port}`
  process.stderr.write(`icon-api: serving on ${baseUrl}\n`)
  process.stderr.write(`icon-api:   POST ${baseUrl}/v1/compilations  {"projectBase64": "...", "acknowledgedWarnings"?: [{"target","ruleId"}]}\n`)
  process.stderr.write(`icon-api:   GET  ${baseUrl}/v1/compilations/:id[/{manifest,doctor,artifacts.zip}]\n`)

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true
    process.stderr.write('\nicon-api: shutting down...\n')
    await api.close().catch(() => {})
    await engine.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  return new Promise(() => {})
}

const [command, ...rest] = process.argv.slice(2)
try {
  if (command === 'compile') {
    process.exit(await compileCommand(rest))
  } else if (command === 'serve') {
    await serveCommand(rest)
  } else {
    usage()
    process.exit(command === undefined ? 0 : 1)
  }
} catch (error) {
  fail(error?.message ?? 'Unexpected failure.', 1)
}
