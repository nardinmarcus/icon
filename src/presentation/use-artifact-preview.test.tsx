import { useLayoutEffect } from 'react'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useArtifactPreview } from './use-artifact-preview'
import type { ArtifactPreviewDelivery, ArtifactPreviewInput, ArtifactPreviewPorts } from './artifact-preview'

function setup() {
  let sequence = 0
  const ports: ArtifactPreviewPorts = {
    available: () => true,
    createBlob: (bytes, type) => new Blob([bytes], { type }),
    createUrl: vi.fn(() => `blob:adapter-${++sequence}`),
    revokeUrl: vi.fn(),
    defer: (callback) => { void Promise.resolve().then(callback) },
    requestFrame: vi.fn(() => ++sequence), cancelFrame: vi.fn(),
  }
  const input: ArtifactPreviewInput = {
    reader: { attemptId: 'attempt-1', generation: 1, projectIdentity: 'project-1',
      readArtifactBytes: () => new Uint8Array([1, 2, 3, 4]), readDiagnostics: vi.fn() },
    artifactIdentity: 'artifact-1', target: 'android', byteLength: 4, mediaType: 'image/png',
  }
  const delivery: ArtifactPreviewDelivery = {
    observe: () => ({ project: {} as never, target: 'android', state: 'prepared', attempt: input.reader }),
    consumePreviewVisible: () => false,
  }
  return { input, ports, delivery }
}

describe('Artifact preview React adapter', () => {
  it('survives StrictMode, keeps equivalent committed input and releases every URL on unmount', async () => {
    const { input, ports, delivery } = setup()
    const { result, rerender, unmount } = renderHook((selected) => useArtifactPreview(selected, delivery, ports), {
      initialProps: input,
      reactStrictMode: true,
    })
    await act(async () => {})
    expect(result.current.preview?.url).toBe('blob:adapter-2')
    rerender({ ...input, reader: { ...input.reader } })
    await act(async () => {})
    expect(ports.createUrl).toHaveBeenCalledTimes(2)
    unmount()
    expect(ports.revokeUrl).toHaveBeenCalledTimes(2)
    expect(ports.revokeUrl).toHaveBeenNthCalledWith(1, 'blob:adapter-1')
    expect(ports.revokeUrl).toHaveBeenNthCalledWith(2, 'blob:adapter-2')
  })

  it('invalidates in layout before a sibling layout callback can load an old image', async () => {
    const { input, ports, delivery } = setup()
    const lateLoad: { current?: () => void } = {}
    const image = { isConnected: true, complete: true, naturalWidth: 32 } as HTMLImageElement
    const { result, rerender, unmount } = renderHook((selected) => {
      const adapter = useArtifactPreview(selected, delivery, ports)
      useLayoutEffect(() => { lateLoad.current?.() })
      return adapter
    }, { initialProps: input as ArtifactPreviewInput | undefined })
    await act(async () => {})
    const old = result.current
    lateLoad.current = () => old.imageLoaded(old.preview!, image)
    rerender(undefined)
    expect(ports.requestFrame).not.toHaveBeenCalled()
    expect(result.current.preview).toBeUndefined()
    unmount()
  })

  it('hides a released URL when the resource adapter is replaced', async () => {
    const { input, ports, delivery } = setup()
    const replacement = { ...ports, available: () => false }
    const { result, rerender, unmount } = renderHook(
      (currentPorts) => useArtifactPreview(input, delivery, currentPorts),
      { initialProps: ports },
    )
    await act(async () => {})
    expect(result.current.preview?.url).toBe('blob:adapter-1')
    rerender(replacement)
    await act(async () => {})
    expect(ports.revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:adapter-1')
    expect(result.current.preview).toBeUndefined()
    unmount()
  })

  it('does not publish no-op idle layouts', () => {
    const { ports, delivery } = setup()
    const render = vi.fn()
    const { rerender, unmount } = renderHook(() => { render(); return useArtifactPreview(undefined, delivery, ports) })
    expect(render).toHaveBeenCalledTimes(1)
    rerender()
    expect(render).toHaveBeenCalledTimes(2)
    expect(ports.createUrl).not.toHaveBeenCalled()
    unmount()
  })
})
