import { describe, expect, it } from 'vitest'
import type { PathKit } from 'pathkit-wasm/bin/pathkit.js'
import { getPathKit, setPathKitFactoryForTests } from './pathkit-engine'

describe('PathKit lazy loader', () => {
  it('shares an in-flight load but permits retry after a transient failure', async () => {
    const pathKit = {} as PathKit
    let attempts = 0
    const restore = setPathKitFactoryForTests(async () => {
      attempts += 1
      if (attempts === 1) throw new Error('transient fetch failure')
      return pathKit
    })
    try {
      await expect(getPathKit()).rejects.toThrow('transient fetch failure')
      await expect(getPathKit()).resolves.toBe(pathKit)
      await expect(getPathKit()).resolves.toBe(pathKit)
      expect(attempts).toBe(2)
    } finally {
      restore()
    }
  })
})
