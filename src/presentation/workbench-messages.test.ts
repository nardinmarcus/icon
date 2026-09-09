import { describe, expect, it } from 'vitest'
import { translateWorkbenchMessage } from './workbench-messages'

describe('Scenario Gallery workbench messages', () => {
  it('keeps the explicit raw SVG text entry surface bilingual and separate from remote sources', () => {
    const messageIds = [
      'source.rawSvg.group',
      'source.rawSvg.label',
      'source.rawSvg.help',
      'source.rawSvg.use',
    ] as const

    expect(messageIds.map((id) => translateWorkbenchMessage('en', id))).toEqual([
      'Raw SVG text source',
      'Raw SVG text',
      'Paste SVG markup here · local only · no remote URL source',
      'Use pasted SVG',
    ])
    expect(messageIds.map((id) => translateWorkbenchMessage('zh-CN', id))).toEqual([
      '原始 SVG 文本来源',
      '原始 SVG 文本',
      '在此粘贴 SVG 标记 · 仅限本地 · 不支持远程 URL 来源',
      '使用粘贴的 SVG',
    ])
  })

  it('keeps the English surface explicitly preview-only and separate from delivery evidence', () => {
    expect(translateWorkbenchMessage('en', 'scenario.heading')).toBe('Scenario Gallery')
    expect(translateWorkbenchMessage('en', 'scenario.description')).toBe(
      'Fixture-backed Preview Contexts for contextual simulation. Separate from Artifact Gallery: not compiled Artifacts, platform proof, device certification, or Download evidence.',
    )
    expect(translateWorkbenchMessage('en', 'scenario.selectionNote')).toBe(
      'Selection changes only this read-only preview.',
    )
    expect(translateWorkbenchMessage('en', 'scenario.previewOnly')).toBe('Preview only')
  })

  it('provides Chinese boundary copy and every governed scenario name', () => {
    expect(translateWorkbenchMessage('zh-CN', 'scenario.heading')).toBe('场景画廊')
    expect(translateWorkbenchMessage('zh-CN', 'scenario.description')).toBe(
      '由 fixture 支撑的预览上下文，仅用于情境模拟。它与产物画廊分离：不是已编译产物、平台证明、设备认证或下载证据。',
    )
    expect(translateWorkbenchMessage('zh-CN', 'scenario.selectionNote')).toBe('选择只会改变此只读预览。')

    expect(([
      'scenario.androidAdaptive',
      'scenario.androidThemed',
      'scenario.androidLegacy',
      'scenario.androidPlayStore',
      'scenario.iosAny',
      'scenario.iosDark',
      'scenario.iosTinted',
      'scenario.webFavicon',
      'scenario.webAppleTouch',
      'scenario.webRegularPwa',
      'scenario.webMaskablePwa',
      'scenario.macosAppIcon',
    ] as const).map((id) => translateWorkbenchMessage('zh-CN', id))).toEqual([
      'Adaptive',
      '主题图标',
      'Legacy',
      'Play Store',
      'Any',
      '深色',
      '着色',
      'favicon',
      'Apple Touch',
      '常规 PWA',
      '可遮罩 PWA',
      'AppIcon',
    ])
  })

  it('localizes fixture-backed authority values without changing their governed numbers', () => {
    const values = { sizes: '192/512', purpose: 'maskable' as const, safeZone: 80 }
    expect(translateWorkbenchMessage('en', 'scenario.authority.webPwa', values)).toBe(
      '192/512px · maskable · 80% safe zone',
    )
    expect(translateWorkbenchMessage('zh-CN', 'scenario.authority.webPwa', values)).toBe(
      '192/512px · 可遮罩 · 80% 安全区',
    )
    expect(translateWorkbenchMessage('zh-CN', 'scenario.authority.iosAppearance', {
      widthPx: 1024,
      heightPx: 1024,
      alphaPolicy: 'requires-transparency',
      colorPolicy: 'srgb',
    })).toBe('1024×1024px · 需要透明度 · sRGB')
    const macosValues = { pointSizes: '16/32/128/256/512', scales: '1x/2x', slotCount: 10 }
    expect(translateWorkbenchMessage('en', 'scenario.authority.macosAppIcon', macosValues)).toBe(
      '16/32/128/256/512pt · 1x/2x · 10 AppIcon slots',
    )
    expect(translateWorkbenchMessage('zh-CN', 'scenario.authority.macosAppIcon', macosValues)).toBe(
      '16/32/128/256/512pt · 1x/2x · 10 个 AppIcon 槽位',
    )
  })

  it('centralizes every bilingual Workbench Appearance control message', () => {
    expect(([
      'appearance.control.label',
      'appearance.system',
      'appearance.light',
      'appearance.dark',
    ] as const).map((id) => translateWorkbenchMessage('en', id))).toEqual([
      'Workbench Appearance',
      'System',
      'Light',
      'Dark',
    ])
    expect(([
      'appearance.control.label',
      'appearance.system',
      'appearance.light',
      'appearance.dark',
    ] as const).map((id) => translateWorkbenchMessage('zh-CN', id))).toEqual([
      '工作台外观',
      '跟随系统',
      '浅色',
      '深色',
    ])
  })

  it('freezes the bilingual Workbench command help labels', () => {
    const messageIds = [
      'commands.help.title',
      'commands.help.description',
      'commands.help.close',
      'commands.project.save',
      'commands.project.open',
      'commands.history.undo',
      'commands.history.redo',
      'commands.comparison.start',
      'commands.comparison.updateBaseline',
      'commands.comparison.exit',
      'commands.preview.targetSelect',
      'commands.preview.scenarioSelect',
      'commands.doctor.open',
      'commands.downloadReview.open',
      'commands.help.open',
      'commands.shortcut.unassigned',
    ] as const

    expect(messageIds.map((id) => translateWorkbenchMessage('en', id))).toEqual([
      'Keyboard shortcuts',
      'Visible controls and keyboard shortcuts use the same guarded Workbench commands.',
      'Close keyboard shortcuts',
      'Save Project',
      'Open Project',
      'Undo',
      'Redo',
      'Start Compare',
      'Update Compare Baseline',
      'Exit Compare',
      'Select Preview Context',
      'Select Scenario',
      'Open Icon Doctor',
      'Open Download Review',
      'Open Keyboard Shortcuts',
      'Not assigned',
    ])
    expect(messageIds.map((id) => translateWorkbenchMessage('zh-CN', id))).toEqual([
      '键盘快捷键',
      '可见控件与键盘快捷键使用同一组受保护的工作台命令。',
      '关闭键盘快捷键',
      '保存项目',
      '打开项目',
      '撤销',
      '重做',
      '开始对比',
      '更新对比基线',
      '退出对比',
      '选择预览上下文',
      '选择场景',
      '打开 Icon Doctor',
      '打开下载复核',
      '打开键盘快捷键',
      '未分配',
    ])
  })

  it('keeps unsuccessful Project Share outcomes bilingual and action-specific', () => {
    const messageIds = [
      'error.projectShare',
      'status.projectShareRejected',
      'status.projectShareCancelled',
      'status.projectShareStopped',
    ] as const

    expect(messageIds.map((id) => translateWorkbenchMessage('en', id))).toEqual([
      'Project share failed. The project is unchanged; use Save Project to keep it.',
      'System sharing was not allowed · use Save Project to keep this project',
      'Share cancelled · project remains unsaved',
      'Project share stopped · project unchanged',
    ])
    expect(messageIds.map((id) => translateWorkbenchMessage('zh-CN', id))).toEqual([
      '项目共享失败。项目未改变；请使用“保存项目”保留此项目。',
      '系统不允许共享 · 请使用“保存项目”保留此项目',
      '已取消共享 · 项目仍未保存',
      '项目共享已停止 · 项目未改变',
    ])
  })

  it('keeps the Windows Win32 application icon scope bilingual', () => {
    expect(translateWorkbenchMessage('en', 'scope.win32AppIcon')).toBe('Application Icon')
    expect(translateWorkbenchMessage('zh-CN', 'scope.win32AppIcon')).toBe('应用程序图标')
  })
})
