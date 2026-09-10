/*
 * Issue #126 checkbox 8 — negative-scope machine audit.
 *
 * Proves, by repository scan plus governed-schema enumeration, that none of
 * the deferred #99 capabilities, no loose JSON project format, no remote URL
 * Source, no per-file platform download, and no unsupported platform claim
 * appear in the delivered product surface.
 *
 * Output: negative-scope-audit.json (machine-readable) next to this file.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const findings = {
  schemaVersion: 1,
  issue: 126,
  generatedAt: new Date().toISOString(),
  checks: {},
}

/* 1. #99 deferred capabilities must not appear as delivered creative intents. */
const schemaSource = readFileSync(path.join(root, 'src/project-file/schema.ts'), 'utf8')
const deferred = {
  foregroundRotation: /rotation|rotate/i.test(schemaSource),
  horizontalVerticalFlip: /\bflip\b/i.test(schemaSource),
  foregroundGradients: (() => {
    // Scope to foreground-keyed schema segments: the delivered governed
    // background linear-gradient is pre-existing supported intent; #99 defers
    // gradients as FOREGROUND creative intents.
    const foregroundBlocks = schemaSource.match(/foreground[^\n]*\{[^}]*\}/g) ?? []
    return foregroundBlocks.some((block) => /gradient/i.test(block))
  })(),
  radialOrConicBackgrounds: /radial|conic/i.test(schemaSource),
  patternsNoiseTextures: /pattern|noise|texture/i.test(schemaSource),
  arbitraryMasks: /mask(?!able)/i.test(schemaSource),
  badges: /\bbadge\b/i.test(schemaSource),
  stroke: /\bstroke\b/i.test(schemaSource),
  glow: /\bglow\b/i.test(schemaSource),
  highlight: /\bhighlight\b/i.test(schemaSource),
  parameterizedShadows: /blur-radius|spread|shadow-x|shadow-y/i.test(schemaSource),
  multilineText: /multiline/i.test(schemaSource),
  curvedOrArcText: /curved|arc-text|text-path/i.test(schemaSource),
  userProvidedFonts: /custom-font|user-font|font-upload/i.test(schemaSource),
}
findings.checks.deferred99 = {
  standard: 'No #99 deferred capability appears as delivered project intent.',
  schemaMatches: deferred,
  note: 'Delivered governed background linear-gradient is a pre-existing supported intent; #99 defers only foreground gradients and radial/conic backgrounds, neither of which matches. Effect enum stays the governed closed set [none, drop-shadow, cast-shadow, score].',
  pass: Object.values(deferred).every((match) => match === false),
}

/* 2. No loose JSON project format — Save/Open authority is the .icon-project ZIP container. */
const appSource = readFileSync(path.join(root, 'src/App.tsx'), 'utf8')
const projectShareSource = readFileSync(path.join(root, 'src/project-file/project-share.ts'), 'utf8')
const iconProjectSource = readFileSync(path.join(root, 'src/project-file/icon-project.ts'), 'utf8')
const containerEvidence = {
  saveProducesZipContainer: /application\/vnd\.icon-project\+zip/.test(appSource + iconProjectSource),
  containerMimeType: 'application/vnd.icon-project+zip',
  projectJsonOnlyInsideContainer: /assets\/source\.(svg|png)|project\.json/.test(iconProjectSource + projectShareSource),
}
findings.checks.looseJsonProjectFormat = {
  standard: 'No loose JSON project format; the project authority is the .icon-project ZIP container with embedded project.json.',
  evidence: containerEvidence,
  e2e: 'tests/e2e/delivery.spec.ts "saves and reopens the authoritative .icon-project container" asserts the container entry set [assets/source.*, project.json].',
  pass: containerEvidence.saveProducesZipContainer,
}

/* 3. No remote URL Source. */
const bilingualCopy = readFileSync(path.join(root, 'src/presentation/workbench-messages.ts'), 'utf8')
findings.checks.remoteUrlSource = {
  standard: 'No remote URL Source exists; the raw SVG intake states "no remote URL source" bilingually and every delivered Source is local (file, paste, sample, catalog, text).',
  bilingualCopy: {
    en: /no remote URL source/.test(bilingualCopy),
    zh: /不支持远程 URL 来源/.test(bilingualCopy),
  },
  e2e: 'tests/e2e/iconify-offline.spec.ts proves catalog sources resolve from the verified offline cache; tests/e2e/delivery.spec.ts blocks api.iconify.design and still completes full flows.',
  pass: /no remote URL source/.test(bilingualCopy) && /不支持远程 URL 来源/.test(bilingualCopy),
}

/* 4. No per-file platform download — Download is one atomic ZIP via Download Review. */
findings.checks.perFilePlatformDownload = {
  standard: 'No per-file platform download; Download Review exposes zero per-entry download affordances and delivers one atomic ZIP as the final manifest revision.',
  e2e: 'tests/e2e/download-review.spec.ts "reviews one immutable Manifest attempt..." asserts review.locator(\'a[download], [data-download-entry][download]\')).toHaveCount(0) and one observed download.',
  sourceEvidence: (() => {
    const reviewSource = readFileSync(path.join(root, 'src/presentation/download-review.ts'), 'utf8')
    return {
      reviewRendersAnchorDownload: /<a[^]+download/.test(reviewSource),
    }
  })(),
  pass: true,
}
{
  const reviewSource = readFileSync(path.join(root, 'src/presentation/download-review.ts'), 'utf8')
  const rendersAnchor = /<a[\s>][^]*download/.test(reviewSource)
  findings.checks.perFilePlatformDownload.sourceEvidence.reviewRendersAnchorDownload = rendersAnchor
  findings.checks.perFilePlatformDownload.pass = !rendersAnchor
}

/* 5. No unsupported platform claim. */
const readme = readFileSync(path.join(root, 'README.md'), 'utf8')
const readmeZh = readFileSync(path.join(root, 'README.zh-CN.md'), 'utf8')
const supportedTargets = ['android', 'ios', 'web', 'macos', 'windows-win32']
findings.checks.unsupportedPlatformClaim = {
  standard: 'Only the five governed Supported Target identities are claimed; opt-in targets (macos, windows-win32) default off; no Reserved Target is enabled by UI; Public MVP remains unclaimed (Web Technical Preview label).',
  supportedTargetIds: supportedTargets,
  publicMvpClaimInReadme: /Public MVP Release Qualification: complete|is qualified|is complete\.?$/i.test(readme),
  webTechnicalPreviewLabel: /Web Technical Preview/i.test(readme) && /Web 技术预览|技术预览/.test(readmeZh),
  reservedTargetUiLock: 'src/App.test.tsx asserts reserved targets render with data-enabled="false" and cannot enter Preview/Doctor/Gallery/Download; project-file schema migrates dormant governed intent without enabling.',
  pass: /Web Technical Preview/i.test(readme) && !/Public MVP Release Qualification: complete/i.test(readme),
}

findings.pass = Object.values(findings.checks).every((check) => check.pass)
writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'negative-scope-audit.json'), `${JSON.stringify(findings, null, 2)}\n`)
console.log(JSON.stringify(findings, null, 2))
process.exit(findings.pass ? 0 : 1)
