import { describe, expect, it, vi } from 'vitest'
import { ICON_PROJECT_MEDIA_TYPE, type ProjectSharePayload } from './project-share'
import { createBrowserProjectShareAdapter } from './browser-project-share'

function payload(): ProjectSharePayload {
  return Object.freeze({
    filename: 'Share.icon-project',
    mediaType: ICON_PROJECT_MEDIA_TYPE,
    bytes: new Uint8Array([9, 4, 1, 1, 4]),
  })
}

describe('browser Project Share', () => {
  it('checks and shares one File with the canonical filename, media type, and bytes', async () => {
    const checkedFiles: File[] = []
    const sharedFiles: File[] = []
    const browser = {
      canShare: vi.fn((data?: ShareData) => {
        checkedFiles.push(...(data?.files ?? []))
        return true
      }),
      share: vi.fn(async (data?: ShareData) => {
        sharedFiles.push(...(data?.files ?? []))
      }),
    }
    const adapter = createBrowserProjectShareAdapter(browser)
    const canonical = payload()

    expect(adapter.canShare(canonical)).toBe(true)
    await expect(adapter.share(canonical)).resolves.toBe('shared')

    expect(checkedFiles).toHaveLength(1)
    expect(sharedFiles).toEqual(checkedFiles)
    expect(sharedFiles[0]).toMatchObject({
      name: canonical.filename,
      type: canonical.mediaType,
    })
    expect(new Uint8Array(await sharedFiles[0].arrayBuffer())).toEqual(canonical.bytes)
    expect(browser.canShare).toHaveBeenCalledWith({ files: checkedFiles })
    expect(browser.share).toHaveBeenCalledWith({ files: checkedFiles })
  })

  it('reports unavailable unless both file capability and system sharing exist', () => {
    const canonical = payload()
    const withoutShare = createBrowserProjectShareAdapter({
      canShare: vi.fn(() => true),
    } as unknown as Navigator)
    const withoutCapability = createBrowserProjectShareAdapter({
      share: vi.fn(async () => undefined),
    } as unknown as Navigator)
    const rejectedCapability = createBrowserProjectShareAdapter({
      canShare: vi.fn(() => false),
      share: vi.fn(async () => undefined),
    })

    expect(withoutShare.canShare(canonical)).toBe(false)
    expect(withoutCapability.canShare(canonical)).toBe(false)
    expect(rejectedCapability.canShare(canonical)).toBe(false)
  })

  it.each([
    ['AbortError', 'cancelled'],
    ['NotAllowedError', 'rejected'],
  ] as const)('classifies %s without weakening other failures', async (name, outcome) => {
    const adapter = createBrowserProjectShareAdapter({
      canShare: vi.fn(() => true),
      share: vi.fn(async () => { throw new DOMException('System share stopped.', name) }),
    })

    await expect(adapter.share(payload())).resolves.toBe(outcome)
  })

  it('leaves an unclassified browser failure for the Project Share core to report', async () => {
    const failure = new DOMException('The document is not active.', 'InvalidStateError')
    const adapter = createBrowserProjectShareAdapter({
      canShare: vi.fn(() => true),
      share: vi.fn(async () => { throw failure }),
    })

    await expect(adapter.share(payload())).rejects.toBe(failure)
  })
})
