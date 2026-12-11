import type { createTranslator } from '../../presentation/display-locale'
import type { createWorkbenchTranslator } from '../../presentation/workbench-messages'

export type Translator = ReturnType<typeof createTranslator>
export type WorkbenchTranslator = ReturnType<typeof createWorkbenchTranslator>
