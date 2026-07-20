import { createContext, useContext } from 'react'
import type { UpdatePolicy } from './update-policy'

export type PwaRuntime = Readonly<{
  online: boolean
  offline: boolean
  offlineReady: boolean
  updateAvailable: boolean
  reloadRequired: boolean
  registrationFailed: boolean
  updatePolicy: UpdatePolicy
  canExport: () => boolean
  activateUpdate: () => Promise<void>
  dismissUpdate: () => void
}>

const defaultRuntime: PwaRuntime = Object.freeze({
  online: true,
  offline: false,
  offlineReady: false,
  updateAvailable: false,
  reloadRequired: false,
  registrationFailed: false,
  updatePolicy: { state: 'clear' } as const,
  canExport: () => true,
  activateUpdate: async () => undefined,
  dismissUpdate: () => undefined,
})

export const PwaRuntimeContext = createContext<PwaRuntime>(defaultRuntime)

export function usePwaRuntime(): PwaRuntime {
  return useContext(PwaRuntimeContext)
}
