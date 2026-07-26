import { describe, expect, it } from 'vitest'
import { isEditableControl, parseSourceTransfer } from './source-transfer'

function item(
  kind: 'file' | 'string',
  file?: File,
  directory = false,
): DataTransferItem {
  return {
    kind,
    type: file?.type ?? 'text/plain',
    getAsFile: () => file ?? null,
    getAsString: () => {},
    webkitGetAsEntry: () => directory
      ? { isDirectory: true, isFile: false }
      : { isDirectory: false, isFile: true },
  } as unknown as DataTransferItem
}

function transfer(items: readonly DataTransferItem[], files: readonly File[] = []): DataTransfer {
  return {
    items: Object.assign([...items], { item: (index: number) => items[index] ?? null }),
    files: Object.assign([...files], { item: (index: number) => files[index] ?? null }),
  } as unknown as DataTransfer
}

describe('Image Source transfer parsing', () => {
  const image = new File(['image'], 'icon.png', { type: 'image/png' })

  it('accepts exactly one local file for drop and paste', () => {
    expect(parseSourceTransfer(transfer([item('file', image)]), 'drop')).toEqual({ kind: 'file', file: image })
    expect(parseSourceTransfer(transfer([item('file', image)]), 'paste')).toEqual({ kind: 'file', file: image })
  })

  it('rejects empty drops, multiple files, directories, and mixed payloads atomically', () => {
    const second = new File(['second'], 'second.png', { type: 'image/png' })

    expect(parseSourceTransfer(transfer([]), 'drop')).toEqual({
      kind: 'reject',
      message: 'Drop exactly one local image file.',
    })
    expect(parseSourceTransfer(transfer([]), 'paste')).toEqual({
      kind: 'reject',
      message: 'Paste exactly one local image file.',
    })
    for (const kind of ['drop', 'paste'] as const) {
      const label = kind === 'drop' ? 'Drop' : 'Paste'
      expect(parseSourceTransfer(transfer([item('file', image), item('file', second)]), kind)).toEqual({
        kind: 'reject',
        message: `${label} one local image file at a time.`,
      })
      expect(parseSourceTransfer(transfer([item('file', image, true)]), kind)).toEqual({
        kind: 'reject',
        message: `Folders are not supported. ${label} one local image file.`,
      })
      expect(parseSourceTransfer(transfer([item('file', image), item('string')]), kind)).toEqual({
        kind: 'reject',
        message: `${label} only one local image file without text, links, or folders.`,
      })
      expect(parseSourceTransfer(transfer([item('string')], [image]), kind)).toEqual({
        kind: 'reject',
        message: `${label} only one local image file without text, links, or folders.`,
      })
    }
  })

  it('ignores clipboard text, HTML, URLs, and markup instead of treating them as files', () => {
    for (const type of ['text/plain', 'text/html', 'text/uri-list']) {
      const textItem = item('string')
      Object.defineProperty(textItem, 'type', { value: type })
      expect(parseSourceTransfer(transfer([textItem]), 'paste')).toEqual({ kind: 'ignore' })
    }
  })

  it('isolates editable controls from focused clipboard-file paste', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const select = document.createElement('select')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')

    expect(isEditableControl(input)).toBe(true)
    expect(isEditableControl(textarea)).toBe(true)
    expect(isEditableControl(select)).toBe(true)
    expect(isEditableControl(editable)).toBe(true)
    expect(isEditableControl(document.createElement('button'))).toBe(false)
  })
})
