import type { Target } from '../model/types'

export type DeliveryProfile = 'slice1' | 'mvp'

const currentDeliveryProfiles: Readonly<Record<Target, DeliveryProfile>> = Object.freeze({
  android: 'mvp',
  ios: 'mvp',
  web: 'mvp',
})

export function deliveryProfileFor(target: Target): DeliveryProfile {
  return currentDeliveryProfiles[target]
}
