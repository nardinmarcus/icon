import type { DoctorIssue } from '../../diagnostics/issues'
import type { Target } from '../../model/types'
import type { TargetScope } from '../target-recipe-editor'

export type DoctorFixControl = 'background' | 'effect' | 'foreground-scale' | 'ios-dark-transparent-background'

export type DoctorFixDestination = Readonly<{
  target: Target
  scope: TargetScope
  control: DoctorFixControl
  property: string
  severity: DoctorIssue['severity']
  alternative?: string
}>

export const doctorFixDestinations: Readonly<Record<string, DoctorFixDestination>> = Object.freeze({
  'android.launcher.adaptive.safe-zone': Object.freeze({
    target: 'android',
    scope: 'adaptive',
    control: 'foreground-scale',
    property: 'Foreground Scale',
    severity: 'warning',
    alternative: 'Position X/Y is an alternative',
  }),
  'android.play.icon.no-pre-mask': Object.freeze({
    target: 'android',
    scope: 'play-store',
    control: 'background',
    property: 'Background',
    severity: 'warning',
  }),
  'android.play.icon.no-outer-shadow': Object.freeze({
    target: 'android',
    scope: 'adaptive',
    control: 'effect',
    property: 'Effect',
    severity: 'warning',
  }),
  'web.maskable.safe-zone': Object.freeze({
    target: 'web',
    scope: 'maskable',
    control: 'foreground-scale',
    property: 'Foreground Scale',
    severity: 'warning',
    alternative: 'Position X/Y is an alternative',
  }),
  'web.maskable.transparency': Object.freeze({
    target: 'web',
    scope: 'maskable',
    control: 'background',
    property: 'Background',
    severity: 'warning',
  }),
  'ios.appicon.dark-has-transparency': Object.freeze({
    target: 'ios',
    scope: 'dark',
    control: 'ios-dark-transparent-background',
    property: 'Use transparent background',
    severity: 'error',
  }),
})

export function doctorFixDestination(issue: DoctorIssue): DoctorFixDestination | undefined {
  const destination = doctorFixDestinations[issue.ruleId]
  return destination?.target === issue.target && destination.severity === issue.severity
    ? destination
    : undefined
}
