declare module 'pathkit-wasm/bin/pathkit.js' {
  export type PathKitBounds = Readonly<{
    fLeft: number
    fTop: number
    fRight: number
    fBottom: number
  }>

  export type PathKitPath = {
    setFillType: (fillType: number) => void
    simplify: () => PathKitPath | null
    op: (other: PathKitPath, operation: number) => PathKitPath | null
    moveTo: (x: number, y: number) => PathKitPath
    lineTo: (x: number, y: number) => PathKitPath
    close: () => PathKitPath
    rect: (x: number, y: number, width: number, height: number) => PathKitPath
    computeTightBounds: () => PathKitBounds
    toCmds: () => number[][]
    delete: () => void
  }

  export type PathKit = Readonly<{
    MOVE_VERB: number
    LINE_VERB: number
    QUAD_VERB: number
    CONIC_VERB: number
    CUBIC_VERB: number
    CLOSE_VERB: number
    FillType: Readonly<{
      WINDING: number
      EVENODD: number
    }>
    PathOp: Readonly<{
      INTERSECT: number
    }>
    NewPath: () => PathKitPath
    FromSVGString: (data: string) => PathKitPath | null
    FromCmds: (commands: readonly (readonly number[])[]) => PathKitPath | null
  }>

  export type PathKitInitOptions = Readonly<{
    locateFile?: (filename: string) => string
    wasmBinary?: Uint8Array
  }>

  const initializePathKit: (options?: PathKitInitOptions) => Promise<PathKit>
  export default initializePathKit
}
