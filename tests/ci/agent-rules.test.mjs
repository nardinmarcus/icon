// Repository rules that used to live as agent prose in AGENTS.md and
// docs/agents/verification.md. Each one is enforced here instead.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../../', import.meta.url)
const guard = 'node scripts/frozen-qualification-guard.mjs && '
const packageJson = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))

const isFrozenQualificationScript = (name) =>
  name.startsWith('release:') || ['verify:mvp-evidence', 'test:release', 'test:golden'].includes(name)

test('every frozen Public MVP Release Qualification script runs the guard first (#297)', () => {
  const frozen = Object.keys(packageJson.scripts).filter(isFrozenQualificationScript)
  assert.ok(frozen.length >= 16, `expected the frozen release scripts, found ${frozen.join(', ')}`)
  for (const name of frozen) {
    assert.ok(packageJson.scripts[name].startsWith(guard), `${name} must start with "${guard}"`)
  }
})

test('the frozen-tier guard fails closed unless the tier is explicitly revived', () => {
  const run = (env) => spawnSync(process.execPath, ['scripts/frozen-qualification-guard.mjs'], {
    cwd: root,
    env: { ...process.env, ICON_QUALIFICATION_REVIVED: undefined, ...env },
    encoding: 'utf8',
  })
  const frozen = run({})
  assert.equal(frozen.status, 1)
  assert.match(frozen.stderr, /frozen \(#297\)/)
  assert.equal(run({ ICON_QUALIFICATION_REVIVED: '1' }).status, 0)
})

test('the production build keeps the public-release honesty gates', () => {
  const build = packageJson.scripts.build
  assert.match(build, /^npm run prepare:public-release && /)
  assert.match(build, / && npm run verify:public-release$/)
  assert.ok(!build.includes('frozen-qualification-guard'), 'honesty gates are not part of the frozen tier')
})

test('every E2E spec declares its service-worker mode explicitly (#321)', async () => {
  // Choose 'block' unless the spec exercises offline delivery: under host load,
  // Firefox can stall a reload through a freshly activated service worker.
  const dir = new URL('tests/e2e/', root)
  const specs = (await readdir(dir)).filter((name) => name.endsWith('.spec.ts'))
  assert.ok(specs.length > 0)
  for (const spec of specs) {
    const source = await readFile(new URL(spec, dir), 'utf8')
    assert.match(
      source,
      /^test\.use\(\{ serviceWorkers: '(block|allow)' \}\)/m,
      `${spec} needs a top-level test.use({ serviceWorkers: 'block' }) (or 'allow' if it exercises offline delivery)`,
    )
  }
})

test('Vitest disables Node built-in Web Storage so jsdom localStorage is used on Node 25+', async () => {
  const config = await readFile(new URL('vite.config.ts', root), 'utf8')
  assert.match(config, /execArgv: \['--no-experimental-webstorage'\]/)
})

test('global stacking order uses the --layer-* tokens, not raw z-index numbers (#346)', async () => {
  // Small raw values (-1..3) order siblings inside one component. Anything that
  // competes with app-level layers (app bar, notices, menus, sheets, toasts)
  // must be expressed through src/styles/tokens.css so the order stays legible.
  const files = []
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir)
      if (entry.isDirectory()) await walk(url)
      else if (entry.name.endsWith('.css')) files.push(url)
    }
  }
  await walk(new URL('src/', root))
  const offenders = []
  for (const file of files) {
    const lines = (await readFile(file, 'utf8')).split('\n')
    lines.forEach((line, index) => {
      const raw = line.match(/z-index:\s*(-?\d+)\s*;/)
      if (raw && Math.abs(Number(raw[1])) > 3) offenders.push(`${file.pathname.split('/src/')[1]}:${index + 1} ${line.trim()}`)
    })
  }
  assert.deepEqual(offenders, [], 'use var(--layer-*) (optionally in calc()) for app-level z-index')
})
