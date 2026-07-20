import '@testing-library/jest-dom/vitest'
import { setPathKitFactoryForTests } from '../import/pathkit-engine'

setPathKitFactoryForTests(async () => {
  const [{ default: initializePathKit }, { readFile }] = await Promise.all([
    import('pathkit-wasm/bin/pathkit.js'),
    import('node:fs/promises'),
  ])
  const wasmBinary = await readFile('node_modules/pathkit-wasm/bin/pathkit.wasm')
  return initializePathKit({ wasmBinary })
})
