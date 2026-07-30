import type { WindowsWin32CandidateDeliveryPlan } from './types'

type FixturePlan = Pick<WindowsWin32CandidateDeliveryPlan, 'fixtures'>

export function serializeWindowsWin32ResourceHeader(plan: FixturePlan): string {
  const integration = plan.fixtures.spec.spec.resourceIntegration
  return `#pragma once\n\n#define ${integration.symbol} ${integration.numericId}\n`
}

export function serializeWindowsWin32ResourceScript(plan: FixturePlan): string {
  const integration = plan.fixtures.spec.spec.resourceIntegration
  return `#include "${integration.headerFilename}"\n\n${integration.symbol} ${integration.resourceType} "${plan.fixtures.spec.spec.ico.filename}"\n`
}

export function serializeWindowsWin32IntegrationReadme(plan: FixturePlan): string {
  const integration = plan.fixtures.spec.spec.resourceIntegration
  return '# Windows Win32 ICO candidate\n\n'
    + `Compile \`${integration.scriptFilename}\` with the official Windows resource compiler and link the resulting resource into the Win32 executable. \`${integration.headerFilename}\` fixes the application icon symbol as \`${integration.symbol}\` with numeric ID \`${integration.numericId}\`; \`${integration.scriptFilename}\` binds that symbol to the generated multi-image \`${plan.fixtures.spec.spec.ico.filename}\`.\n\n`
    + 'This governed Target Slice is dormant and default-disabled. It is not a Supported Target while separate official Windows toolchain acceptance in #125 is pending.\n\n'
    + 'MSIX and WinUI asset families are intentionally absent from this Win32 candidate.\n'
}
