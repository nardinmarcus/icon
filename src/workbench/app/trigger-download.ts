export function triggerDownload(bytes: Uint8Array, filename: string, mediaType: string) {
  const blobBytes = Uint8Array.from(bytes)
  const url = URL.createObjectURL(new Blob([blobBytes.buffer], { type: mediaType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}
