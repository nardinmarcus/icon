import type { AndroidVectorEligibility } from './eligibility'
import type { DeliveryProfile } from '../delivery-profile'

export function serializeAndroidIntegrationReadme(
  eligibility: AndroidVectorEligibility,
  profile: DeliveryProfile,
): string {
  if (profile === 'mvp') {
    const layerFormat = (layer: 'foreground' | 'background' | 'monochrome') => (
      eligibility[layer] === 'eligible' ? 'VectorDrawable' : 'density PNG'
    )
    const adaptive = Object.values(eligibility).every((value) => value === 'eligible')
      ? 'adaptive VectorDrawable resources'
      : `adaptive foreground ${layerFormat('foreground')}, background ${layerFormat('background')}, and monochrome ${layerFormat('monochrome')} resources`
    return `# Android launcher icon\n\nCopy the res directory into the Android app module. Set android:icon to @mipmap/ic_launcher and android:roundIcon to @mipmap/ic_launcher_round. The MVP profile emits Legacy and round density PNGs plus ${adaptive}. Upload play_store_512.png separately as the Google Play listing icon; it is a full square without a precomputed system mask or outer shadow.\n`
  }

  if (Object.values(eligibility).every((value) => value === 'eligible')) {
    return '# Android launcher icon\n\nCopy the res directory into the Android app module and set android:icon to @mipmap/ic_launcher. This Slice 1 profile emits adaptive VectorDrawable resources; Legacy, round, and Play listing assets arrive in the full MVP profile.\n'
  }

  const layerFormat = (layer: 'foreground' | 'background' | 'monochrome') => (
    eligibility[layer] === 'eligible' ? 'VectorDrawable' : 'density PNG'
  )
  return `# Android launcher icon\n\nCopy the res directory into the Android app module and set android:icon to @mipmap/ic_launcher. This Slice 1 profile emits adaptive foreground ${layerFormat('foreground')}, background ${layerFormat('background')}, and monochrome ${layerFormat('monochrome')} resources; Legacy, round, and Play listing assets arrive in the full MVP profile.\n`
}
