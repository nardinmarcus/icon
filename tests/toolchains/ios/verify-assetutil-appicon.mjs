import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const optionalAppearances = Object.freeze(['dark', 'tinted'])

function appearanceToken(appearance) {
  return appearance === 'tinted' ? 'tint' : appearance
}

function renditionAppearanceTokens(rendition) {
  const appearanceMetadata = Object.entries(rendition)
    .filter(([key]) => key.toLowerCase().includes('appearance'))
    .map(([, value]) => value)
  const serialized = JSON.stringify(appearanceMetadata).toLowerCase()
  return Object.freeze({
    hasAppearanceMetadata: appearanceMetadata.length > 0,
    tokens: Object.freeze(optionalAppearances.filter(
      (appearance) => serialized.includes(appearanceToken(appearance)),
    )),
  })
}

export function inspectAppIconRenditions(assetInfo, enabledAppearances) {
  if (
    !Array.isArray(enabledAppearances)
    || new Set(enabledAppearances).size !== enabledAppearances.length
    || enabledAppearances.some((appearance) => !optionalAppearances.includes(appearance))
  ) {
    throw new Error('Expected each supported optional iOS appearance at most once.')
  }

  const renditions = Array.isArray(assetInfo)
    ? assetInfo.filter((entry) => (
        entry
        && typeof entry === 'object'
        && typeof entry.Name === 'string'
        && (entry.Name === 'AppIcon' || entry.Name.startsWith('AppIcon/'))
      ))
    : []
  const renditionAppearances = renditions.map(renditionAppearanceTokens)
  const verifiedAppearances = [
    ...(renditionAppearances.some(({ hasAppearanceMetadata }) => !hasAppearanceMetadata) ? ['any'] : []),
    ...optionalAppearances.filter((appearance) => renditionAppearances.some(
      ({ tokens }) => tokens.includes(appearance),
    )),
  ]
  const unsupportedAppearanceRenditions = renditions.filter(
    (_, index) => renditionAppearances[index].hasAppearanceMetadata
      && renditionAppearances[index].tokens.length === 0,
  )
  const missingAppearances = ['any', ...enabledAppearances].filter(
    (appearance) => !verifiedAppearances.includes(appearance),
  )

  return Object.freeze({
    renditions: Object.freeze(renditions),
    verifiedAppearances: Object.freeze(verifiedAppearances),
    missingAppearances: Object.freeze(missingAppearances),
    unsupportedAppearanceRenditions: Object.freeze(unsupportedAppearanceRenditions),
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inputPath, appearancesArgument = ''] = process.argv.slice(2)
  if (!inputPath) throw new Error('Expected an assetutil JSON path.')
  const assetInfo = JSON.parse(await readFile(inputPath, 'utf8'))
  const result = inspectAppIconRenditions(assetInfo, appearancesArgument.split(',').filter(Boolean))
  process.stdout.write(`${JSON.stringify({
    appIconRenditions: result.renditions.length,
    verifiedAppearances: result.verifiedAppearances,
    missingAppearances: result.missingAppearances,
    unsupportedAppearanceRenditions: result.unsupportedAppearanceRenditions.length,
  })}\n`)
  if (result.missingAppearances.length > 0 || result.unsupportedAppearanceRenditions.length > 0) {
    process.exitCode = 1
  }
}
