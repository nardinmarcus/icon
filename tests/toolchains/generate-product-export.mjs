import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { chromium } from '@playwright/test'
import { unzipSync } from 'fflate'
import { build, preview } from 'vite'
import { inspectPng } from './png.mjs'
import { assertSafeToolchainOutput } from './safe-output-root.mjs'
import { deliveryArtifactsFromManifest, loadProductExportRuntime } from './fixture-catalog.mjs'

const root = process.cwd()
const evidenceRoot = path.join(root, '.tmp/toolchains/generated')
const scenario = process.argv[2] ?? 'default'
const iosAppearanceScenarios = Object.freeze({
  'ios-dark': Object.freeze(['dark']),
  'ios-tinted': Object.freeze(['tinted']),
  'ios-appearances': Object.freeze(['dark', 'tinted']),
})
const supportedScenarios = [
  'default',
  'background-image',
  'foreground-effect',
  ...Object.keys(iosAppearanceScenarios),
  'source-example',
  'source-text',
  'target-overrides',
]
if (!supportedScenarios.includes(scenario)) {
  throw new Error(`Expected one of: ${supportedScenarios.join(', ')}.`)
}
const enabledIosAppearances = iosAppearanceScenarios[scenario] ?? []
const expectedWarningCounts = Object.freeze({
  'background-image': 2,
  'target-overrides': 1,
})
const expectedWarningCount = expectedWarningCounts[scenario] ?? 0
const expectedWarningRuleIds = Object.freeze({
  'background-image': Object.freeze([
    'android.play.icon.no-pre-mask',
    'web.maskable.transparency',
  ]),
  'target-overrides': Object.freeze([
    'android.launcher.adaptive.safe-zone',
  ]),
})
const scenarioFilename = scenario === 'default' ? 'path-only' : scenario
const outputPath = path.join(evidenceRoot, `${scenarioFilename}.zip`)
const generationPath = path.join(evidenceRoot, scenario === 'default' ? 'generation.json' : `${scenario}.generation.json`)
const androidCanonicalSidecarPath = path.join(evidenceRoot, `${scenarioFilename}.android-canonical-rgba`)
const port = 4317

async function downloadBytes(download) {
  const stream = await download.createReadStream()
  if (!stream) throw new Error('Product download stream is unavailable.')
  const chunks = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

// Downloads one product ZIP through the current Download Review confirmation
// flow (mirrors tests/e2e/helpers/download-flow.ts): 'Download ZIP' opens the
// Download targets scope dialog, the Compile action opens the immutable
// Download Review, and 'Confirm & Download' delivers the attempt — pausing on
// the expected warning review when the scenario produces Doctor warnings.
async function downloadProductZip(page, scenario, expectedWarningCount) {
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP' }).click()
  const scope = page.getByRole('dialog', { name: 'Download targets' })
  await scope.getByRole('button', { name: /^Compile/ }).click()
  const review = page.getByRole('dialog', { name: 'Download Review' })
  await review.getByRole('button', { name: 'Confirm & Download' }).click()
  const reviewButtons = page.getByRole('button', { name: /^Review warning:/ })
  if (expectedWarningCount > 0) {
    await reviewButtons.first().waitFor()
    if (await reviewButtons.count() !== expectedWarningCount) {
      throw new Error(`${scenario} did not produce the expected ${expectedWarningCount} Doctor warnings.`)
    }
    while (await reviewButtons.count() > 0) await reviewButtons.first().click()
    await page.getByRole('button', { name: 'Continue & Download' }).click()
  } else {
    const outcome = await Promise.race([
      downloadPromise.then(() => 'download'),
      reviewButtons.first().waitFor().then(() => 'review'),
    ])
    if (outcome === 'review') {
      throw new Error(`${scenario} produced an unexpected Doctor warning.`)
    }
  }
  return downloadPromise
}

await assertSafeToolchainOutput(root, evidenceRoot)
await rm(outputPath, { force: true })
if (scenario === 'default') await rm(androidCanonicalSidecarPath, { recursive: true, force: true })
await rm(generationPath, { force: true })
await writeFile(generationPath, `${JSON.stringify({
  status: 'running',
  scenario,
  startedAt: new Date().toISOString(),
}, null, 2)}\n`)
const consoleErrors = []
const failedRequests = []
let server
let browser
let passedGeneration
let failure

try {
  const runtime = await loadProductExportRuntime(root)
  const { validateClosedDoctorReport } = runtime
  await build({ configFile: path.join(root, 'vite.config.ts'), mode: 'production' })
  server = await preview({
    configFile: path.join(root, 'vite.config.ts'),
    preview: { host: '127.0.0.1', port, strictPort: true },
  })
  browser = await chromium.launch()
  const page = await browser.newPage()
  let targetOverrideBaseline
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => failedRequests.push(request.url()))
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.locator('input[accept^=".svg"]').setInputFiles(path.join(root, 'tests/e2e/fixtures/path-only.svg'))
  if (scenario === 'source-example') {
    await page.getByRole('tab', { name: 'Examples', exact: true }).click()
    const orbit = page.getByRole('radio', { name: /Orbit/ })
    await page.locator('label').filter({ has: orbit }).click()
    await page.waitForFunction(() => document.querySelector('input[name="source-example"][value="orbit"]')?.checked === true)
  }
  if (scenario === 'source-text') {
    await page.getByRole('tab', { name: 'Text', exact: true }).click()
    await page.getByRole('combobox', { name: 'Font' }).selectOption('press-start-2p')
    await page.getByRole('textbox', { name: 'Text' }).fill('ICON42')
    await page.getByText('Coverage complete · 6 grapheme clusters').waitFor()
    await page.getByRole('button', { name: 'Use Text' }).click()
    await page.getByRole('group', { name: 'Current source' }).getByText('“ICON42”').waitFor()
  }
  if (scenario === 'background-image') {
    const encoded = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 4
      canvas.height = 2
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable in browser fixture.')
      context.fillStyle = '#ff0000'
      context.fillRect(0, 0, 2, 2)
      context.fillStyle = '#00ff00'
      context.fillRect(2, 0, 2, 2)
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Unable to encode PNG fixture.')), 'image/png')
      })
      return Array.from(new Uint8Array(await blob.arrayBuffer()))
    })
    await page.getByLabel('Choose background image').setInputFiles({
      name: 'generated-background.png',
      mimeType: 'image/png',
      buffer: Buffer.from(encoded),
    })
    await page.getByText('generated-background', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Contain', exact: true }).click()
    await page.getByRole('slider', { name: 'Position Y' }).last().fill('1')
  }
  if (scenario === 'foreground-effect') {
    await page.getByRole('group', { name: 'Effect' }).getByText('Score', { exact: true }).click()
  }
  if (enabledIosAppearances.length > 0) {
    await page.getByRole('button', { name: 'Customize iOS' }).click()
    const iosScopes = page.getByRole('group', { name: 'iOS override scope' })
    if (enabledIosAppearances.includes('dark')) {
      await iosScopes.getByRole('button', { name: 'Dark' }).click()
      await page.getByRole('button', { name: 'Enable iOS Dark appearance' }).click()
      await page.getByRole('button', { name: 'Use transparent background' }).click()
    }
    if (enabledIosAppearances.includes('tinted')) {
      await iosScopes.getByRole('button', { name: 'Tinted' }).click()
      await page.getByRole('button', { name: 'Enable iOS Tinted appearance' }).click()
      await page.locator('#foreground-scale').fill('0.83')
    }
  }
  if (scenario === 'target-overrides') {
    targetOverrideBaseline = unzipSync(await downloadBytes(await downloadProductZip(page, scenario, 0)))

    await page.getByRole('button', { name: 'Customize Android' }).click()
    await page.locator('#foreground-scale').fill('0.91')
    const androidScopes = page.getByRole('group', { name: 'Android override scope' })
    await androidScopes.getByRole('button', { name: 'Monochrome' }).click()
    await page.locator('#foreground-position-x').fill('0.24')
    await androidScopes.getByRole('button', { name: 'Legacy' }).click()
    const squircle = page.getByRole('radio', { name: 'Squircle' })
    await page.locator('label').filter({ has: squircle }).click()
    await androidScopes.getByRole('button', { name: 'Play Store' }).click()
    await page.locator('#foreground-scale').fill('0.86')
    await page.getByLabel('Background hex value').fill('#1b7f5c')
    await page.getByLabel('Background hex value').blur()

    await page.getByRole('button', { name: 'Customize iOS' }).click()
    await page.getByLabel('Background hex value').fill('#d7263d')
    await page.getByLabel('Background hex value').blur()

    await page.getByRole('button', { name: 'Customize Web' }).click()
    await page.getByRole('group', { name: 'Web override scope' }).getByRole('button', { name: 'Maskable' }).click()
    await page.locator('#foreground-scale').fill('0.84')
  }
  const download = await downloadProductZip(page, scenario, expectedWarningCount)
  await download.saveAs(outputPath)

  const zipBytes = await readFile(outputPath)
  const entries = unzipSync(zipBytes)
  const report = JSON.parse(Buffer.from(entries['icon-doctor.json']).toString('utf8'))
  await validateClosedDoctorReport(report)
  const deliveryArtifacts = await deliveryArtifactsFromManifest(runtime, report, entries)
  const expectedArtifacts = scenario === 'source-text'
    ? 36
    : enabledIosAppearances.length > 0
      ? 28 + enabledIosAppearances.length
    : ['default', 'source-example', 'target-overrides'].includes(scenario)
      ? 28
      : 32
  const expectedStatus = expectedWarningCount > 0 ? 'passed-with-warnings' : 'passed'
  const warnings = Array.isArray(report.issues)
    ? report.issues.filter((issue) => issue?.severity === 'warning')
    : []
  const warningRuleIds = warnings.map((issue) => issue.ruleId).sort()
  const expectedRules = [...(expectedWarningRuleIds[scenario] ?? [])].sort()
  if (
    report.status !== expectedStatus
    || warnings.length !== expectedWarningCount
    || JSON.stringify(warningRuleIds) !== JSON.stringify(expectedRules)
    || warnings.some((issue) => issue?.confirmation?.acknowledged !== true)
    || deliveryArtifacts.length !== expectedArtifacts
    || Object.keys(entries).length !== expectedArtifacts + 1
  ) {
    throw new Error('Generated product ZIP does not match the current delivery contract.')
  }
  for (const artifact of deliveryArtifacts) {
    const bytes = entries[`${artifact.target}/${artifact.path}`]
    if (
      !bytes ||
      bytes.byteLength !== artifact.byteLength ||
      createHash('sha256').update(bytes).digest('hex') !== artifact.sha256
    ) {
      throw new Error(`Generated artifact failed Doctor verification: ${artifact.target}/${artifact.path}.`)
    }
  }
  if (scenario === 'target-overrides') {
    const scope = (target, name) => report.resolvedScopes?.find((candidate) => (
      candidate.target === target && candidate.scope === name
    ))
    const resolvedScopeKeys = report.resolvedScopes?.map(({ target, scope: name, delivery }) => (
      `${target}:${name}:${delivery}`
    ))
    const artifactCounts = deliveryArtifacts.reduce((counts, artifact) => ({
      ...counts,
      [artifact.target]: (counts[artifact.target] ?? 0) + 1,
    }), {})
    const expectedScopes = [
      [scope('android', 'adaptive'), ['android.recipe.foreground.scale'], 0.91],
      [scope('android', 'monochrome'), [
        'android.recipe.foreground.scale',
        'android.subconfigs.monochrome.recipe.foreground.positionX',
      ], 0.91],
      [scope('android', 'legacy'), [
        'android.recipe.foreground.scale',
        'android.subconfigs.legacy.shape',
      ], 0.91],
      [scope('android', 'play-store'), [
        'android.recipe.foreground.scale',
        'android.subconfigs.playStore.recipe.background',
        'android.subconfigs.playStore.recipe.foreground.scale',
      ], 0.86],
      [scope('ios', 'any'), ['ios.recipe.background'], undefined],
      [scope('web', 'maskable'), ['web.subconfigs.maskable.recipe.foreground.scale'], 0.84],
    ]
    const changedPaths = Object.keys(entries)
      .filter((relativePath) => relativePath !== 'icon-doctor.json')
      .filter((relativePath) => {
        const before = targetOverrideBaseline?.[relativePath]
        const after = entries[relativePath]
        return !before || createHash('sha256').update(before).digest('hex')
          !== createHash('sha256').update(after).digest('hex')
      })
      .sort()
    if (
      !targetOverrideBaseline
      || report.schemaVersion !== 7
      || JSON.stringify(resolvedScopeKeys) !== JSON.stringify([
        'android:adaptive:mvp',
        'android:monochrome:mvp',
        'android:legacy:mvp',
        'android:play-store:mvp',
        'ios:any:mvp',
        'web:regular:mvp',
        'web:maskable:mvp',
      ])
      || JSON.stringify(artifactCounts) !== JSON.stringify({ android: 17, ios: 3, web: 8 })
      || expectedScopes.some(([resolved, fields, scale]) => (
        !resolved
        || JSON.stringify(resolved.overrideFields) !== JSON.stringify(fields)
        || (scale !== undefined && resolved.recipe.foreground.scale !== scale)
      ))
      || scope('android', 'monochrome')?.recipe.foreground.positionX !== 0.24
      || scope('android', 'legacy')?.shape !== 'squircle'
      || scope('android', 'play-store')?.recipe.background.kind !== 'solid'
      || scope('android', 'play-store')?.recipe.background.color.red !== 27
      || scope('android', 'play-store')?.recipe.background.color.green !== 127
      || scope('android', 'play-store')?.recipe.background.color.blue !== 92
      || scope('ios', 'any')?.recipe.background.kind !== 'solid'
      || scope('ios', 'any')?.recipe.background.color.red !== 215
      || scope('ios', 'any')?.recipe.background.color.green !== 38
      || scope('ios', 'any')?.recipe.background.color.blue !== 61
      || scope('web', 'regular')?.overrideFields.length !== 0
      || JSON.stringify(changedPaths) !== JSON.stringify([
        'android/play_store_512.png',
        'android/res/drawable/ic_launcher_foreground.xml',
        'android/res/drawable/ic_launcher_monochrome.xml',
        'android/res/mipmap-hdpi/ic_launcher.png',
        'android/res/mipmap-hdpi/ic_launcher_round.png',
        'android/res/mipmap-mdpi/ic_launcher.png',
        'android/res/mipmap-mdpi/ic_launcher_round.png',
        'android/res/mipmap-xhdpi/ic_launcher.png',
        'android/res/mipmap-xhdpi/ic_launcher_round.png',
        'android/res/mipmap-xxhdpi/ic_launcher.png',
        'android/res/mipmap-xxhdpi/ic_launcher_round.png',
        'android/res/mipmap-xxxhdpi/ic_launcher.png',
        'android/res/mipmap-xxxhdpi/ic_launcher_round.png',
        'ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Any-1024.png',
        'web/icon-192-maskable.png',
        'web/icon-512-maskable.png',
      ])
    ) {
      throw new Error('Generated target override provenance does not match the current resolved scopes.')
    }
  }
  if (enabledIosAppearances.length > 0) {
    const iosScopes = report.resolvedScopes?.filter((scope) => scope.target === 'ios')
    const contents = JSON.parse(Buffer.from(
      entries['ios/Assets.xcassets/AppIcon.appiconset/Contents.json'],
    ).toString('utf8'))
    const dark = enabledIosAppearances.includes('dark')
      ? inspectPng(Buffer.from(entries['ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Dark-1024.png']))
      : undefined
    const tinted = enabledIosAppearances.includes('tinted')
      ? inspectPng(Buffer.from(entries['ios/Assets.xcassets/AppIcon.appiconset/AppIcon-Tinted-1024.png']))
      : undefined
    const expectedScopes = [
      { scope: 'any', delivery: 'mvp', overrideFields: [] },
      ...(enabledIosAppearances.includes('dark')
        ? [{
            scope: 'dark',
            delivery: 'mvp',
            enabled: true,
            overrideFields: ['ios.appearances.dark.enabled', 'ios.appearances.dark.recipe.background'],
          }]
        : []),
      ...(enabledIosAppearances.includes('tinted')
        ? [{
            scope: 'tinted',
            delivery: 'mvp',
            enabled: true,
            overrideFields: ['ios.appearances.tinted.enabled', 'ios.appearances.tinted.recipe.foreground.scale'],
          }]
        : []),
    ]
    const expectedImages = [
      {
        filename: 'AppIcon-Any-1024.png',
        idiom: 'universal',
        platform: 'ios',
        size: '1024x1024',
      },
      ...(enabledIosAppearances.includes('dark')
        ? [{
            appearances: [{ appearance: 'luminosity', value: 'dark' }],
            filename: 'AppIcon-Dark-1024.png',
            idiom: 'universal',
            platform: 'ios',
            size: '1024x1024',
          }]
        : []),
      ...(enabledIosAppearances.includes('tinted')
        ? [{
            appearances: [{ appearance: 'luminosity', value: 'tinted' }],
            filename: 'AppIcon-Tinted-1024.png',
            idiom: 'universal',
            platform: 'ios',
            size: '1024x1024',
          }]
        : []),
    ]
    if (
      JSON.stringify(iosScopes?.map(({ scope, delivery, enabled, overrideFields }) => ({
        scope,
        delivery,
        ...(enabled === undefined ? {} : { enabled }),
        overrideFields,
      }))) !== JSON.stringify(expectedScopes)
      || JSON.stringify(contents.images) !== JSON.stringify(expectedImages)
      || (dark && (!dark.hasTransparency || !dark.hasVisiblePixels))
      || (tinted && (!tinted.grayscale || !tinted.hasVisiblePixels))
    ) {
      throw new Error('Generated iOS appearance delivery does not match the MVP pixel and selector contract.')
    }
  }
  if (consoleErrors.length > 0 || failedRequests.length > 0) {
    throw new Error(`Product export emitted runtime errors: ${JSON.stringify({ consoleErrors, failedRequests })}`)
  }
  let androidCanonicalSidecar
  if (scenario === 'default') {
    const sidecar = spawnSync(process.execPath, [
      'tests/toolchains/android/generate-canonical-sidecar.mjs',
      outputPath,
      androidCanonicalSidecarPath,
      'default',
    ], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    process.stdout.write(sidecar.stdout ?? '')
    process.stderr.write(sidecar.stderr ?? '')
    if (sidecar.status !== 0) throw new Error('Android canonical RGBA sidecar generation failed.')
    const manifestBytes = await readFile(path.join(androidCanonicalSidecarPath, 'manifest.json'))
    const manifest = JSON.parse(manifestBytes.toString('utf8'))
    if (manifest.candidateZipSha256 !== createHash('sha256').update(zipBytes).digest('hex')) {
      throw new Error('Android canonical RGBA sidecar is not bound to the generated product ZIP.')
    }
    androidCanonicalSidecar = {
      path: path.relative(root, androidCanonicalSidecarPath),
      manifestSha256: createHash('sha256').update(manifestBytes).digest('hex'),
    }
  }
  passedGeneration = {
    status: 'passed',
    scenario,
    source: 'production Vite build loaded in Chromium',
    outputPath: path.relative(root, outputPath),
    zipSha256: createHash('sha256').update(zipBytes).digest('hex'),
    entries: Object.keys(entries).sort(),
    artifacts: deliveryArtifacts.length,
    exportedAt: report.exportedAt,
    ...(androidCanonicalSidecar ? { androidCanonicalSidecar } : {}),
  }
} catch (caught) {
  failure = caught
}

const cleanupErrors = []
try {
  await browser?.close()
} catch (caught) {
  cleanupErrors.push(caught)
}
try {
  if (server) {
    await new Promise((resolve, reject) => {
      server.httpServer.close((error) => error ? reject(error) : resolve())
    })
  }
} catch (caught) {
  cleanupErrors.push(caught)
}
if (cleanupErrors.length > 0) {
  failure = failure
    ? new AggregateError([failure, ...cleanupErrors], 'Product export generation and cleanup failed.')
    : cleanupErrors.length === 1
      ? cleanupErrors[0]
      : new AggregateError(cleanupErrors, 'Product export cleanup failed.')
}

if (failure || !passedGeneration) {
  await rm(outputPath, { force: true })
  if (scenario === 'default') await rm(androidCanonicalSidecarPath, { recursive: true, force: true })
  await writeFile(generationPath, `${JSON.stringify({
    status: 'failed',
    scenario,
    checkedAt: new Date().toISOString(),
    message: failure instanceof Error ? failure.message : 'Product export generation failed.',
  }, null, 2)}\n`)
  throw failure ?? new Error('Product export completed without pass evidence.')
}

await writeFile(generationPath, `${JSON.stringify(passedGeneration, null, 2)}\n`)
process.stdout.write(`Generated and verified ${path.relative(root, outputPath)} from the production app.\n`)
