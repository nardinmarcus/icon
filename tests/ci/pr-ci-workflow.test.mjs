import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workflowUrl = new URL('../../.github/workflows/verify.yml', import.meta.url)
const playwrightConfigUrl = new URL('../../playwright.config.ts', import.meta.url)
const packageJsonUrl = new URL('../../package.json', import.meta.url)
const smokeJourneys = [
  [new URL('../e2e/accessibility.spec.ts', import.meta.url), 'keeps Open Project as the single visible Tab stop'],
  [new URL('../e2e/appearance-preference.spec.ts', import.meta.url), 'keeps exactly one OS-matching theme color when all built modules abort'],
  [new URL('../e2e/delivery.spec.ts', import.meta.url), 'imports a safe SVG and downloads one verified atomic ZIP'],
  [new URL('../e2e/delivery.spec.ts', import.meta.url), 'preserves representative Recipe Preset Doctor and Download bytes through schema 11 Save/Open'],
  [new URL('../e2e/scene-wall.spec.ts', import.meta.url), 'advances focus through warning review to Continue & Download with the mouse'],
  [new URL('../e2e/artifact-gallery.spec.ts', import.meta.url), 'cancels obsolete Artifact Gallery work across rapid target switching, Open, and Clear without leaking object URLs'],
  [new URL('../e2e/system-notice.spec.ts', import.meta.url), 'keeps the desktop update notice visible and clickable below the app bar'],
  [new URL('../e2e/system-notice.spec.ts', import.meta.url), 'keeps the File menu usable while a desktop system notice is showing'],
]

const jobSource = (workflow, id) => {
  const start = workflow.indexOf(`  ${id}:\n`)
  assert.notEqual(start, -1, `missing ${id} job`)
  const remainder = workflow.slice(start)
  const nextJob = remainder.slice(1).search(/^  [a-z][\w-]*:\n/m)
  return nextJob === -1 ? remainder : remainder.slice(0, nextJob + 1)
}

const runSteps = (source) =>
  [...source.matchAll(/^\s+- run: ([^|\n].*)$/gm)].map((match) => match[1])

test('CI contract collects every repository CI contract test', async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, 'utf8'))

  assert.equal(packageJson.scripts['test:ci-contract'], 'node --test tests/ci/*.test.mjs')
})

test('PR verification builds once and reuses the artifact across three browsers', async () => {
  const workflow = await readFile(workflowUrl, 'utf8')
  const playwrightConfig = await readFile(playwrightConfigUrl, 'utf8')
  const quality = jobSource(workflow, 'quality')
  const browser = jobSource(workflow, 'browser')
  const verification = jobSource(workflow, 'pr-verification')
  const allRunSteps = runSteps(workflow)

  assert.match(workflow, /pull_request:/)
  assert.match(workflow, /workflow_dispatch:/)
  assert.doesNotMatch(workflow, /^\s+push:/m, 'main is verified on its PR; do not rerun the full suite on push')
  assert.match(workflow, /paths-ignore:\s*\n\s+- '\*\*\/\*\.md'\s*\n\s+- 'docs\/\*\*'/)
  assert.match(workflow, /permissions:\s*\n\s+contents: read/)
  assert.match(workflow, /cancel-in-progress: true/)
  assert.doesNotMatch(quality, /^\s+- run: [|>]/m)
  assert.doesNotMatch(browser, /^\s+- run: [|>]/m)
  assert.deepEqual(runSteps(quality), [
    'npm ci',
    'npm run test:ci-contract',
    'npm run lint',
    'npm run typecheck',
    'npm test -- --maxWorkers=1',
    'npm run build',
  ])
  assert.deepEqual(runSteps(browser), [
    'npm ci',
    'npx playwright install --with-deps "${{ matrix.browser }}"',
    'npx playwright test --project="${{ matrix.browser }}" --workers=1 --retries=0 --reporter=list,html --grep="keeps Open Project as the single visible Tab stop|keeps exactly one OS-matching theme color when all built modules abort|imports a safe SVG and downloads one verified atomic ZIP|preserves representative Recipe Preset Doctor and Download bytes through schema 11 Save/Open|advances focus through warning review to Continue & Download with the mouse|cancels obsolete Artifact Gallery work across rapid target switching, Open, and Clear without leaking object URLs$|keeps the desktop update notice visible and clickable below the app bar|keeps the File menu usable while a desktop system notice is showing"',
  ])
  assert.equal(allRunSteps.filter((step) => step === 'npm run build').length, 1)
  assert.match(browser, /needs: quality/)
  assert.match(browser, /matrix:\s*\n\s+browser: \[chromium, firefox, webkit\]/)
  assert.match(quality, /actions\/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a/)
  assert.match(browser, /actions\/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c/)
  assert.match(quality, /name: production-dist\s*\n\s+path: dist/)
  assert.match(quality, /include-hidden-files: true/)
  assert.match(browser, /name: production-dist\s*\n\s+path: dist/)
  assert.match(browser, /playwright test --project="\$\{\{ matrix\.browser \}\}" --workers=1 --retries=0 --reporter=list,html --grep=/)
  assert.match(browser, /name: playwright-report-\$\{\{ matrix\.browser \}\}/)
  assert.match(verification, /name: PR verification/)
  assert.match(verification, /needs: \[quality, browser\]/)

  for (const pinnedAction of [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@820762786026740c76f36085b0efc47a31fe5020',
    'actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a',
    'actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c',
  ]) {
    assert.match(workflow, new RegExp(pinnedAction))
  }

  for (const forbidden of [
    'npm run test:e2e',
    'npm run test:a11y',
    'npm run test:golden',
    'npm run test:performance',
    'npm run test:release',
    'release:',
    'verify:mvp-evidence',
    'toolchain:android',
    'toolchain:ios',
    'authority:physical',
    'installer:',
  ]) {
    assert.equal(workflow.includes(forbidden), false)
  }

  for (const browser of ['chromium', 'firefox', 'webkit']) {
    assert.match(playwrightConfig, new RegExp(`name: '${browser}'`))
  }
  assert.match(playwrightConfig, /command: 'npm run preview(?: |')/)
  assert.doesNotMatch(playwrightConfig, /command: .*build/)

  for (const [specUrl, title] of smokeJourneys) {
    const spec = await readFile(specUrl, 'utf8')
    const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const executableDeclaration = new RegExp(`^[ \\t]*test\\('${escapedTitle}',`, 'gm')
    assert.equal([...spec.matchAll(executableDeclaration)].length, 1, `smoke journey must be executable exactly once: ${title}`)
  }
})
