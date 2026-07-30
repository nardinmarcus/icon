import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import process from 'node:process'

const governedFixturePaths = (
  await Promise.all(['platform-specs', 'artifact-contracts'].map(async (directory) => (
    (await readdir(`fixtures/${directory}`))
      .filter((filename) => filename.endsWith('.json'))
      .map((filename) => `fixtures/${directory}/${filename}`)
  )))
).flat().sort()

const fixturePaths = [
  ...governedFixturePaths,
  'fixtures/rendering/foreground-effects.v1.json',
  'fixtures/source-examples/source-examples.v1.json',
  'fixtures/source-text/coverage.v1.json',
  'fixtures/source-text/renderer.v1.json',
  'fixtures/source-text/font-registry.v1.json',
]

function canonicalize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`
  }

  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(',')}}`
}

for (const fixturePath of fixturePaths) {
  const document = JSON.parse(await readFile(fixturePath, 'utf8'))
  if (document.fixtureId === 'source-examples') {
    const noticePath = `fixtures/source-examples/${document.licenseNotice.path}`
    const notice = await readFile(noticePath)
    const noticeHash = createHash('sha256').update(notice).digest('hex')
    process.stdout.write(`${noticePath}\t${notice.byteLength} bytes\t${noticeHash}\n`)
    for (const sample of document.samples) {
      const assetPath = `fixtures/source-examples/${sample.assetPath}`
      const asset = await readFile(assetPath)
      const hash = createHash('sha256').update(asset).digest('hex')
      process.stdout.write(`${assetPath}\t${asset.byteLength} bytes\t${hash}\n`)
    }
  }
  if (document.fixtureId === 'source-text-fonts') {
    const noticePath = `fixtures/source-text/${document.notice.path}`
    const notice = await readFile(noticePath)
    const noticeHash = createHash('sha256').update(notice).digest('hex')
    process.stdout.write(`${noticePath}\t${notice.byteLength} bytes\t${noticeHash}\n`)
    for (const font of document.fonts) {
      const fontPath = `fixtures/source-text/${font.assetPath}`
      const bytes = await readFile(fontPath)
      const hash = createHash('sha256').update(bytes).digest('hex')
      process.stdout.write(`${fontPath}\t${bytes.byteLength} bytes\t${hash}\n`)
      const licensePath = `fixtures/source-text/${font.license.licensePath}`
      const license = await readFile(licensePath)
      const licenseHash = createHash('sha256').update(license).digest('hex')
      process.stdout.write(`${licensePath}\t${license.byteLength} bytes\t${licenseHash}\n`)
    }
  }
  delete document.fixtureHash
  const hash = createHash('sha256').update(canonicalize(document)).digest('hex')
  process.stdout.write(`${fixturePath}\tsha256-${hash}\n`)
}
