import type { PathKit } from 'pathkit-wasm/bin/pathkit.js'

type PathKitFactory = () => Promise<PathKit>

async function loadProductionPathKit(): Promise<PathKit> {
  const [{ default: initializePathKit }, { default: wasmUrl }] = await Promise.all([
    import('pathkit-wasm/bin/pathkit.js'),
    import('pathkit-wasm/bin/pathkit.wasm?url'),
  ])
  return initializePathKit({
    locateFile: (filename) => filename === 'pathkit.wasm' ? wasmUrl : filename,
  })
}

let factory: PathKitFactory = loadProductionPathKit
let pathKitPromise: Promise<PathKit> | undefined

export function setPathKitFactoryForTests(nextFactory: PathKitFactory): () => void {
  if (import.meta.env.MODE !== 'test') throw new Error('The PathKit factory can only be replaced in tests.')
  const previousFactory = factory
  const previousPromise = pathKitPromise
  factory = nextFactory
  pathKitPromise = undefined
  return () => {
    factory = previousFactory
    pathKitPromise = previousPromise
  }
}

export function getPathKit(): Promise<PathKit> {
  if (!pathKitPromise) {
    const pending = factory()
    pathKitPromise = pending
    void pending.catch(() => {
      if (pathKitPromise === pending) pathKitPromise = undefined
    })
  }
  return pathKitPromise
}
