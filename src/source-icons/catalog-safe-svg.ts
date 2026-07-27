import { IconError } from '../core/IconError'

const SVG_NAMESPACE_ATTRIBUTE = ' xmlns="http://www.w3.org/2000/svg"'
const namedColors = Object.freeze({
  green: '#008000',
  navy: '#000080',
  red: '#ff0000',
} as const)

function fail(message: string): never {
  throw new IconError('catalog.twemoji-canonicalization', message)
}

export function canonicalizeVerifiedTwemojiSvg(rawSvg: string): string {
  const rootEnd = rawSvg.indexOf('>')
  if (rootEnd < 0 || !rawSvg.startsWith(`<svg${SVG_NAMESPACE_ATTRIBUTE}`)) {
    fail('Verified Twemoji artwork must have the canonical SVG root.')
  }
  let root = rawSvg.slice(0, rootEnd + 1)
  let body = rawSvg.slice(rootEnd + 1)

  root = root.replace(' xml:space="preserve"', '')
  body = body.replaceAll(SVG_NAMESPACE_ATTRIBUTE, '')

  if (rawSvg.includes('clip-rule=')) {
    if (rawSvg.includes('<clipPath')) {
      fail('Verified Twemoji clip-rule requires an explicit clipping semantic review.')
    }
    root = root.replace(/\sclip-rule="(?:evenodd|nonzero)"/g, '')
    body = body.replace(/\sclip-rule="(?:evenodd|nonzero)"/g, '')
  }

  const canonicalizeNamedColors = (_match: string, attribute: string, color: keyof typeof namedColors) => (
    `${attribute}="${namedColors[color]}"`
  )
  root = root.replace(/\b(fill|stroke|stop-color)="(green|navy|red)"/g, canonicalizeNamedColors)
  body = body.replace(/\b(fill|stroke|stop-color)="(green|navy|red)"/g, canonicalizeNamedColors)
  body = body.replace(/<clipPath(?![^>]*\bclipPathUnits=)/g, '<clipPath clipPathUnits="userSpaceOnUse"')

  if (
    root.includes('viewBox="0 0 36 25.22"')
    && !/\swidth=/.test(root)
    && !/\sheight=/.test(root)
  ) {
    root = `${root.slice(0, -1)} width="1800" height="1261">`
  }

  return `${root}${body}`
}
