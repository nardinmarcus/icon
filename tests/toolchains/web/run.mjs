import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { resetToolchainOutput } from '../safe-output-root.mjs'

const root = process.cwd()
const bin = (name) => path.join(root, 'node_modules', '.bin', name)
const evidenceRoot = path.join(root, '.tmp/toolchains/web')
const runPath = path.join(evidenceRoot, 'run.json')

async function writeRun(value) {
  await writeFile(runPath, `${JSON.stringify(value, null, 2)}\n`)
}

await resetToolchainOutput(root, evidenceRoot)
await writeRun({ status: 'running', startedAt: new Date().toISOString() })

const commands = [
  [process.execPath, ['tests/toolchains/web/verify.mjs']],
  [bin('vite'), ['build', '--config', 'tests/toolchains/web/vite.config.ts']],
  [bin('playwright'), ['test', '--config', 'tests/toolchains/web/playwright.config.ts']],
]

for (const [command, args] of commands) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) {
    await writeRun({
      status: 'failed',
      failedCommand: [command, ...args],
      exitCode: result.status,
      signal: result.signal,
      finishedAt: new Date().toISOString(),
    })
    process.exit(result.status ?? 1)
  }
}

const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
await writeRun({
  status: 'passed',
  node: process.version,
  vite: packageJson.devDependencies.vite,
  playwright: packageJson.devDependencies['@playwright/test'],
  browsers: ['chromium', 'firefox', 'webkit'],
  finishedAt: new Date().toISOString(),
  note: 'Playwright WebKit is regression evidence, not real Safari or iOS Safari evidence.',
  input: process.env.ICON_EXPORT_ZIP
    ? { kind: 'product-export', zip: path.relative(root, path.resolve(root, process.env.ICON_EXPORT_ZIP)) }
    : { kind: 'fixed-fixture' },
})

process.stdout.write('Web toolchain completed. Evidence is in .tmp/toolchains/web/.\n')
