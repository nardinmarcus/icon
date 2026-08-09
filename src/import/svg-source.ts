import { IconError } from '../core/IconError'
import type { ImportedSource } from '../model/types'
import { safeSvgImporter } from './safe-svg'
import { importPathOnlySvg } from './svg'

export type SvgSourceInput = Readonly<
  | { name: string; bytes: Uint8Array }
  | { name: string; text: string }
>

const safeSvgFallbackErrorCodes = new Set([
  'svg.incomplete-size',
  'svg.paths-required',
  'svg.text-forbidden',
  'svg.unsupported-attribute',
  'svg.unsupported-element',
  'svg.unsupported-fill',
  'svg.unsupported-fill-rule',
  'svg.unsupported-length',
  'svg.viewbox-required',
])

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new IconError('source.invalid-utf8', 'SVG source must be valid UTF-8.')
  }
}

function encodeUtf8(text: string): Uint8Array {
  for (let index = 0; index < text.length; index += 1) {
    const codeUnit = text.charCodeAt(index)
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = text.charCodeAt(index + 1)
      if (next < 0xdc00 || next > 0xdfff) {
        throw new IconError('source.invalid-utf8', 'SVG source must contain valid Unicode scalar values.')
      }
      index += 1
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      throw new IconError('source.invalid-utf8', 'SVG source must contain valid Unicode scalar values.')
    }
  }
  return new TextEncoder().encode(text)
}

function canRetryAsSafeSvg(error: unknown): boolean {
  return error instanceof IconError && safeSvgFallbackErrorCodes.has(error.code)
}

export async function importSvgSource(input: SvgSourceInput): Promise<ImportedSource> {
  const bytes = 'bytes' in input ? input.bytes : encodeUtf8(input.text)
  const text = decodeUtf8(bytes)
  const normalizedInput = { name: input.name, text, byteLength: bytes.byteLength }
  try {
    return await importPathOnlySvg(normalizedInput)
  } catch (pathOnlyError) {
    if (!canRetryAsSafeSvg(pathOnlyError)) throw pathOnlyError
    return safeSvgImporter.importSafeSvg(normalizedInput)
  }
}
