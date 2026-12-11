import type { SourceIconSearchWindow } from '../../source-icons/service'

export const sourceTabs = [
  { id: 'icons', messageId: 'source.tab.icons' },
  { id: 'image', messageId: 'source.tab.image' },
  { id: 'text', messageId: 'source.tab.text' },
] as const

export const catalogCategories = [
  { id: 'all', messageId: 'source.category.all' },
  { id: 'open-source', messageId: 'source.category.openSource' },
  { id: 'brands', messageId: 'source.category.brands' },
  { id: 'emoji', messageId: 'source.category.emoji' },
] as const

export type SourceView = (typeof sourceTabs)[number]['id']

export type CatalogCategory = (typeof catalogCategories)[number]['id']

export type CatalogSearchState = Readonly<
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; window: SourceIconSearchWindow; onlineLoading?: boolean }
  | { state: 'error'; message: string }
>
