import type { ProjectShareAdapter, ProjectSharePayload } from './project-share'

type BrowserProjectShareNavigator = Pick<Navigator, 'canShare' | 'share'>

export function createBrowserProjectShareAdapter(
  browser: BrowserProjectShareNavigator = navigator,
): ProjectShareAdapter {
  const files = new WeakMap<ProjectSharePayload, File>()
  const fileFor = (payload: ProjectSharePayload): File => {
    const existing = files.get(payload)
    if (existing) return existing
    const file = new File([Uint8Array.from(payload.bytes).buffer], payload.filename, {
      type: payload.mediaType,
    })
    files.set(payload, file)
    return file
  }

  return Object.freeze({
    canShare(payload) {
      return typeof browser.canShare === 'function'
        && typeof browser.share === 'function'
        && browser.canShare({ files: [fileFor(payload)] })
    },
    async share(payload) {
      if (typeof browser.share !== 'function') throw new Error('File sharing is unavailable.')
      try {
        await browser.share({ files: [fileFor(payload)] })
        return 'shared'
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
        if (error instanceof DOMException && error.name === 'NotAllowedError') return 'rejected'
        throw error
      }
    },
  })
}

export const browserProjectShareAdapter = createBrowserProjectShareAdapter()
