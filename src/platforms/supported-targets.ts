import { canonicalJson } from '../core/canonical-json'

const currentSupportedTargets = [
  {
    id: 'android',
    name: 'Android',
    detail: 'Adaptive · Legacy · Monochrome · Play Store',
    status: 'supported',
    defaultEnabled: true,
    deliveryProfile: 'mvp',
    integrationKey: 'android',
  },
  {
    id: 'ios',
    name: 'iOS',
    detail: 'AppIcon · Any · Dark · Tinted',
    status: 'supported',
    defaultEnabled: true,
    deliveryProfile: 'mvp',
    integrationKey: 'ios',
  },
  {
    id: 'web',
    name: 'Web',
    detail: 'Regular · Maskable · Manifest',
    status: 'supported',
    defaultEnabled: true,
    deliveryProfile: 'mvp',
    integrationKey: 'web',
  },
  {
    id: 'macos',
    name: 'macOS',
    detail: 'AppIcon · 1x · 2x',
    status: 'supported',
    defaultEnabled: false,
    deliveryProfile: 'mvp',
    integrationKey: 'macos',
  },
  {
    id: 'windows-win32',
    name: 'Windows Win32',
    detail: 'ICO · Resource · README',
    status: 'supported',
    defaultEnabled: false,
    deliveryProfile: 'mvp',
    integrationKey: 'windows-win32',
  },
] as const

const reservedTargets = [] as const

export type SupportedTargetDefinition = (typeof currentSupportedTargets)[number]
export type ReservedTargetDefinition = (typeof reservedTargets)[number]
export type GovernedTargetDefinition = SupportedTargetDefinition | ReservedTargetDefinition
export type SupportedTarget = SupportedTargetDefinition['id']
export type GovernedTargetId = GovernedTargetDefinition['id']
export type SupportedTargetRegistryEntry = Readonly<{
  id: string
  name: string
  status: 'supported' | 'reserved'
  defaultEnabled: boolean
  deliveryProfile?: string
  integrationKey?: string
}>

function frozenDefinitions<const T extends readonly GovernedTargetDefinition[]>(definitions: T): T {
  return Object.freeze(definitions.map((definition) => Object.freeze({ ...definition }))) as unknown as T
}

export const supportedTargetRegistry = frozenDefinitions([
  ...currentSupportedTargets,
  ...reservedTargets,
])

export function createSupportedTargetRegistryDeclaration(
  registry: readonly SupportedTargetRegistryEntry[],
) {
  return Object.freeze({
    id: 'icon-supported-target-registry',
    version: '1.0.0',
    contract: canonicalJson(registry),
  })
}

export const supportedTargetRegistryDeclaration = createSupportedTargetRegistryDeclaration(
  supportedTargetRegistry,
)

export const supportedTargets = Object.freeze(
  supportedTargetRegistry.filter((target): target is SupportedTargetDefinition => target.status === 'supported'),
)

export const governedTargetIds = Object.freeze(
  supportedTargetRegistry.map((target) => target.id),
)

export const defaultEnabledTargets = Object.freeze(
  supportedTargets.filter((target) => target.defaultEnabled).map((target) => target.id),
)

const governedTargetIdSet = new Set<string>(governedTargetIds)
const supportedTargetIdSet = new Set<string>(supportedTargets.map((target) => target.id))

export function isGovernedTargetId(value: unknown): value is GovernedTargetId {
  return typeof value === 'string' && governedTargetIdSet.has(value)
}

export function isSupportedTarget(value: unknown): value is SupportedTarget {
  return typeof value === 'string' && supportedTargetIdSet.has(value)
}

export function definitionForSupportedTarget(target: SupportedTarget): SupportedTargetDefinition {
  const definition = supportedTargets.find((candidate) => candidate.id === target)
  if (!definition) throw new Error(`Unknown Supported Target: ${target}.`)
  return definition
}

export function orderSupportedTargets(targets: readonly SupportedTarget[]): readonly SupportedTarget[] {
  const included = new Set(targets)
  return Object.freeze(supportedTargets.flatMap((target) => included.has(target.id) ? [target.id] : []))
}
