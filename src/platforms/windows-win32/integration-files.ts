import type { PlatformSpecDocument } from '../fixtures/schema'
import type { WindowsWin32DeliveryPlan } from './types'

type FixturePlan = Readonly<{
  fixtures: Readonly<{
    spec: Extract<PlatformSpecDocument, { platform: 'windows-win32' }>
  }>
}>

type DeliveryFixturePlan = Pick<WindowsWin32DeliveryPlan, 'fixtures'>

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

export function serializeWindowsWin32DeliveryReadme(plan: DeliveryFixturePlan): string {
  const integration = plan.fixtures.spec.spec.resourceIntegration
  const sizes = plan.fixtures.spec.spec.ico.entries.map((entry) => entry.widthPx)
  const frameList = sizes.slice(0, -1).join(', ')
  return '# Windows Win32 application icon\n\n'
    + 'Windows Win32 is an opt-in Supported Target. Enable it explicitly for a project and Download adds the closed Windows Win32 delivery to the atomic ZIP.\n\n'
    + '## Integrate the application icon resource\n\n'
    + `1. Copy the \`${plan.fixtures.spec.platform}\` directory into the Win32 application project.\n`
    + `2. Compile \`${integration.scriptFilename}\` with the official Windows resource compiler and link the resulting resource into the executable.\n`
    + `3. \`${integration.headerFilename}\` fixes the application icon symbol as \`${integration.symbol}\` with numeric ID \`${integration.numericId}\`; \`${integration.scriptFilename}\` binds that symbol to the generated multi-image \`${plan.fixtures.spec.spec.ico.filename}\`.\n\n`
    + '## Delivery contract\n\n'
    + `- One closed multi-image \`${plan.fixtures.spec.spec.ico.filename}\` with ${frameList}, and ${sizes.at(-1)} pixel 32-bit PNG-compressed frames in ascending size order.\n`
    + `- Flattened ICO and resource integration files only; MSIX and WinUI asset families are intentionally absent from this Win32 delivery.\n`
    + '- The official Windows toolchain consumed this exact closed ICO contract with byte-identical resource binding before Windows Win32 became an opt-in Supported Target.\n'
}
