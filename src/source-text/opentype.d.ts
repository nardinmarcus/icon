declare module 'opentype.js/dist/opentype.mjs' {
  export type PathCommand =
    | Readonly<{ type: 'M' | 'L'; x: number; y: number }>
    | Readonly<{ type: 'Q'; x1: number; y1: number; x: number; y: number }>
    | Readonly<{ type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }>
    | Readonly<{ type: 'Z' }>

  export type Glyph = Readonly<{
    index: number
    advanceWidth?: number
    path: Readonly<{ commands: readonly PathCommand[] }>
    getBoundingBox(): Readonly<{ x1: number; y1: number; x2: number; y2: number }>
  }>

  type LocalizedName = Readonly<Record<string, string>>
  type FontNameSet = Readonly<{
    fontFamily?: LocalizedName
    fontSubfamily?: LocalizedName
    fullName?: LocalizedName
    postScriptName?: LocalizedName
    version?: LocalizedName
  }>

  export type Font = Readonly<{
    names: Readonly<{
      windows?: FontNameSet
      unicode?: FontNameSet
      macintosh?: FontNameSet
    }>
    unitsPerEm: number
    charToGlyphIndex(character: string): number
    charToGlyph(character: string): Glyph
    getKerningValue(leftGlyph: Glyph, rightGlyph: Glyph): number
  }>

  export function parse(buffer: ArrayBuffer, options?: Readonly<{ lowMemory?: boolean }>): Font
}
