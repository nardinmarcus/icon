import type { Target } from '../model/types'
import { definitionForSupportedTarget } from './supported-targets'

export type DeliveryProfile = 'slice1' | 'mvp'

export function deliveryProfileFor(target: Target): DeliveryProfile {
  return definitionForSupportedTarget(target).deliveryProfile
}
