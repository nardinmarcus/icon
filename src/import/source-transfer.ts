export type SourceTransferKind = 'drop' | 'paste'

export type SourceTransferDecision =
  | Readonly<{ kind: 'file'; file: File }>
  | Readonly<{ kind: 'ignore' }>
  | Readonly<{ kind: 'reject'; message: string }>

function transferItems(transfer: DataTransfer): readonly DataTransferItem[] {
  return Array.from({ length: transfer.items.length }, (_, index) => transfer.items[index])
    .filter((item): item is DataTransferItem => item !== undefined)
}

function transferFiles(transfer: DataTransfer): readonly File[] {
  return Array.from({ length: transfer.files.length }, (_, index) => transfer.files.item(index))
    .filter((file): file is File => file !== null)
}

function action(kind: SourceTransferKind): 'Drop' | 'Paste' {
  return kind === 'drop' ? 'Drop' : 'Paste'
}

function isDirectory(item: DataTransferItem): boolean {
  const entry = item.webkitGetAsEntry?.()
  return Boolean(entry?.isDirectory)
}

export function parseSourceTransfer(
  transfer: DataTransfer,
  kind: SourceTransferKind,
): SourceTransferDecision {
  const items = transferItems(transfer)
  const fileItems = items.filter((item) => item.kind === 'file')
  const containsNonFile = items.some((item) => item.kind !== 'file')
  const files = fileItems.length > 0
    ? fileItems.map((item) => item.getAsFile()).filter((file): file is File => file !== null)
    : transferFiles(transfer)
  const label = action(kind)

  if (fileItems.some(isDirectory) || (fileItems.length > 0 && files.length !== fileItems.length)) {
    return { kind: 'reject', message: `Folders are not supported. ${label} one local image file.` }
  }
  if (containsNonFile && files.length > 0) {
    return { kind: 'reject', message: `${label} only one local image file without text, links, or folders.` }
  }
  if (files.length > 1) {
    return { kind: 'reject', message: `${label} one local image file at a time.` }
  }
  if (files.length === 1) return { kind: 'file', file: files[0] }
  if (kind === 'paste' && items.length > 0) return { kind: 'ignore' }
  if (kind === 'paste') return { kind: 'reject', message: 'Paste exactly one local image file.' }
  return { kind: 'reject', message: 'Drop exactly one local image file.' }
}

export function isEditableControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.matches('input, textarea, select')
    || target.closest('[contenteditable]:not([contenteditable="false"])') !== null
}
