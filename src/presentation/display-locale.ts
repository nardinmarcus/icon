export const DISPLAY_LOCALE_STORAGE_KEY = 'icon.display-locale.v1'
export const DEFAULT_DISPLAY_LOCALE = 'en' as const

export const displayLocaleOptions = Object.freeze([
  Object.freeze({ id: 'en', label: 'English' }),
  Object.freeze({ id: 'zh-CN', label: '简体中文' }),
] as const)

export type DisplayLocale = (typeof displayLocaleOptions)[number]['id']
export type DisplayExportPhase = 'render' | 'validate' | 'review' | 'report' | 'package' | 'verify' | 'complete'

type MessageValues = Readonly<{
  'locale.control.label': undefined
  'workbench.title': undefined
  'workbench.actions': undefined
  'workbench.online': undefined
  'workbench.output': undefined
  'workbench.exportActions': undefined
  'project.menu': undefined
  'project.actions': undefined
  'project.save': undefined
  'project.saving': undefined
  'project.share': undefined
  'project.sharing': undefined
  'project.open': undefined
  'project.clear': undefined
  'project.clearing': undefined
  'history.undo': undefined
  'history.redo': undefined
  'source.heading': undefined
  'source.current': undefined
  'source.type': undefined
  'source.tab.icons': undefined
  'source.tab.image': undefined
  'source.tab.text': undefined
  'source.state.sample': undefined
  'source.state.required': undefined
  'source.badge.sample': undefined
  'source.badge.none': undefined
  'source.none.title': undefined
  'source.none.help': undefined
  'preview.heading': undefined
  'preview.context': Readonly<{ target: string; scope: string; scene?: string }>
  'preview.scene.group': undefined
  'preview.scene.home': undefined
  'preview.scene.canvas': undefined
  'preview.canvas': undefined
  'preview.guidance.home': undefined
  'preview.guidance.canvas': undefined
  'preview.note.home': undefined
  'preview.note.canvas': undefined
  'preview.note.scope': undefined
  'preview.note.empty': undefined
  'download.action': undefined
  'download.cancel': undefined
  'doctor.heading': undefined
  'doctor.waiting': undefined
  'doctor.validating': undefined
  'doctor.reviewing': undefined
  'doctor.passed': undefined
  'doctor.passedWarnings': undefined
  'doctor.ready': undefined
  'doctor.prechecked': undefined
  'doctor.dock.ready': undefined
  'doctor.dock.checking': undefined
  'doctor.dock.prechecked': undefined
  'doctor.dock.precheckedWarnings': Readonly<{ count: number }>
  'doctor.dock.passedWarnings': undefined
  'doctor.dock.failed': undefined
  'doctor.precheckedWarnings': Readonly<{ count: number }>
  'doctor.failed': Readonly<{ phase: DisplayExportPhase }>
  'doctor.details.open': undefined
  'doctor.details.hide': undefined
  'doctor.details.show': undefined
  'doctor.intent.effect': Readonly<{ effect: string; monochrome: string }>
  'doctor.intent.sample': Readonly<{ sampleName: string; license: string }>
  'doctor.counts': undefined
  'doctor.count.error': undefined
  'doctor.count.warning': undefined
  'doctor.count.info': undefined
  'doctor.issue.groups': undefined
  'doctor.issue.group': Readonly<{ target: string }>
  'doctor.issue.nextAction': undefined
  'doctor.issue.appliesTo': undefined
  'doctor.issue.affectedArtifacts': undefined
  'doctor.issue.sources': undefined
  'doctor.issue.technical': undefined
  'doctor.issue.generic.title': Readonly<{ ruleId: string }>
  'doctor.issue.generic.summary': undefined
  'doctor.issue.generic.nextAction': undefined
  'doctor.copy': undefined
  'doctor.atomicNote': undefined
  'doctor.issue.iosClear.title': undefined
  'doctor.issue.iosClear.summary': undefined
  'doctor.issue.iosClear.nextAction': undefined
  'doctor.issue.webManifest.title': undefined
  'doctor.issue.webManifest.summary': undefined
  'doctor.issue.webManifest.nextAction': undefined
  'doctor.issue.androidSafeZone.title': undefined
  'doctor.issue.androidSafeZone.summary': undefined
  'doctor.issue.androidSafeZone.nextAction': undefined
  'doctor.issue.androidPlayMask.title': undefined
  'doctor.issue.androidPlayMask.summary': undefined
  'doctor.issue.androidPlayMask.nextAction': undefined
  'doctor.issue.androidPlayShadow.title': undefined
  'doctor.issue.androidPlayShadow.summary': undefined
  'doctor.issue.androidPlayShadow.nextAction': undefined
  'doctor.issue.webSafeZone.title': undefined
  'doctor.issue.webSafeZone.summary': undefined
  'doctor.issue.webSafeZone.nextAction': undefined
  'doctor.issue.webTransparency.title': undefined
  'doctor.issue.webTransparency.summary': undefined
  'doctor.issue.webTransparency.nextAction': undefined
  'doctor.issue.iosDarkTransparency.title': undefined
  'doctor.issue.iosDarkTransparency.summary': undefined
  'doctor.issue.iosDarkTransparency.nextAction': undefined
  'status.chooseSource': undefined
  'status.sampleSelected': Readonly<{ sampleName: string }>
  'status.recoverySaved': undefined
  'status.projectSaving': undefined
  'status.projectSaved': Readonly<{ filename: string }>
  'status.projectSharing': undefined
  'status.projectShared': undefined
  'status.projectShareFallback': Readonly<{ filename: string }>
  'status.exportProgress': Readonly<{ phase: DisplayExportPhase; target?: string }>
  'status.downloaded': Readonly<{ filename: string; artifactCount: number; breakdown: string }>
  'status.diagnosticsCopied': undefined
  'status.diagnosticsCopyFailed': undefined
}>

export type MessageId = keyof MessageValues
export type MessageArguments<Key extends MessageId> = MessageValues[Key] extends undefined
  ? []
  : [MessageValues[Key]]

export type LocalizedMessage = {
  readonly [Key in MessageId]: MessageValues[Key] extends undefined
    ? Readonly<{ id: Key }>
    : Readonly<{ id: Key; values: MessageValues[Key] }>
}[MessageId]

type MessageCatalog = {
  readonly [Key in MessageId]: (values: MessageValues[Key]) => string
}

function defineCatalog(catalog: MessageCatalog): MessageCatalog {
  return Object.freeze(catalog)
}

const englishPhases: Readonly<Record<DisplayExportPhase, string>> = Object.freeze({
  render: 'Rendering',
  validate: 'Validating',
  review: 'Reviewing issues',
  report: 'Writing report',
  package: 'Packaging',
  verify: 'Verifying ZIP',
  complete: 'Ready',
})

const chinesePhases: Readonly<Record<DisplayExportPhase, string>> = Object.freeze({
  render: '正在渲染',
  validate: '正在验证',
  review: '正在复核问题',
  report: '正在写入报告',
  package: '正在打包',
  verify: '正在验证 ZIP',
  complete: '就绪',
})

const englishFailedPhases: Readonly<Record<DisplayExportPhase, string>> = Object.freeze({
  render: 'rendering',
  validate: 'validation',
  review: 'issue review',
  report: 'report writing',
  package: 'packaging',
  verify: 'ZIP verification',
  complete: 'download handoff',
})

const chineseFailedPhases: Readonly<Record<DisplayExportPhase, string>> = Object.freeze({
  render: '渲染',
  validate: '验证',
  review: '问题复核',
  report: '报告写入',
  package: '打包',
  verify: 'ZIP 验证',
  complete: '下载交接',
})

const chineseDoctorTerm = (term: string): string => ({
  None: '无',
  'Drop Shadow': '贴合阴影',
  'Cast Shadow': '投射阴影',
  Score: '刻痕',
  none: '无',
  excluded: '已排除',
}[term] ?? term)

const catalogs: Readonly<Record<DisplayLocale, MessageCatalog>> = Object.freeze({
  en: defineCatalog({
    'locale.control.label': () => 'Display Locale',
    'workbench.title': () => 'Icon workbench',
    'workbench.actions': () => 'Workbench actions',
    'workbench.online': () => 'Online',
    'workbench.output': () => 'Preview and export',
    'workbench.exportActions': () => 'Export actions',
    'project.menu': () => 'File',
    'project.actions': () => 'Project actions',
    'project.save': () => 'Save Project',
    'project.saving': () => 'Saving…',
    'project.share': () => 'Share Project',
    'project.sharing': () => 'Sharing…',
    'project.open': () => 'Open Project',
    'project.clear': () => 'Clear Project',
    'project.clearing': () => 'Clearing…',
    'history.undo': () => 'Undo',
    'history.redo': () => 'Redo',
    'source.heading': () => 'Source',
    'source.current': () => 'Current source',
    'source.type': () => 'Source type',
    'source.tab.icons': () => 'Icons',
    'source.tab.image': () => 'Image',
    'source.tab.text': () => 'Text',
    'source.state.sample': () => 'Sample',
    'source.state.required': () => 'Required',
    'source.badge.sample': () => 'Sample',
    'source.badge.none': () => 'None',
    'source.none.title': () => 'No source selected',
    'source.none.help': () => 'Choose an icon, upload an image, enter text, or try a built-in sample.',
    'preview.heading': () => 'Live Preview',
    'preview.context': ({ target, scope, scene }) => `Preview · ${target} / ${scope}${scene ? ` · ${scene}` : ''}`,
    'preview.scene.group': () => 'Preview scene',
    'preview.scene.home': () => 'Home Screen',
    'preview.scene.canvas': () => 'Canvas',
    'preview.canvas': () => 'Rendered icon preview',
    'preview.guidance.home': () => 'Neutral contextual guidance · not device certification.',
    'preview.guidance.canvas': () => 'Exact view · 512 × 512 pixels.',
    'preview.note.home': () => 'Home Screen is a neutral contextual scene, not a device or launcher certification. ',
    'preview.note.canvas': () => 'Canvas shows the exact rendered pixels. ',
    'preview.note.scope': () => 'This canvas shows one variant. Download includes every variant for each enabled platform.',
    'preview.note.empty': () => 'Choose a source to begin the Live Preview.',
    'download.action': () => 'Download ZIP',
    'download.cancel': () => 'Cancel Export',
    'doctor.heading': () => 'Icon Doctor',
    'doctor.waiting': () => 'Waiting for source',
    'doctor.validating': () => 'Checking the current version',
    'doctor.reviewing': () => 'Warnings require review',
    'doctor.passed': () => 'Last export passed',
    'doctor.passedWarnings': () => 'Passed with confirmed warnings',
    'doctor.ready': () => 'Checks run when you download',
    'doctor.prechecked': () => 'No problems found so far · final check runs when you download',
    'doctor.dock.ready': () => 'Checks on download',
    'doctor.dock.checking': () => 'Checking…',
    'doctor.dock.prechecked': () => 'No problems so far',
    'doctor.dock.precheckedWarnings': ({ count }) => `${count} ${count === 1 ? 'warning' : 'warnings'} to review`,
    'doctor.dock.passedWarnings': () => 'Passed with warnings',
    'doctor.dock.failed': () => 'Export failed',
    'doctor.precheckedWarnings': ({ count }) => `${count} ${count === 1 ? 'warning' : 'warnings'} to review when you download`,
    'doctor.failed': ({ phase }) => `Export failed during ${englishFailedPhases[phase]}`,
    'doctor.details.open': () => 'Details open',
    'doctor.details.hide': () => 'Hide details',
    'doctor.details.show': () => 'Show details',
    'doctor.intent.effect': ({ effect, monochrome }) => monochrome === 'none' ? `Foreground effect · ${effect}` : `Foreground effect · ${effect} · not applied to the Android monochrome icon`,
    'doctor.intent.sample': ({ sampleName, license }) => `Source · Sample ${sampleName} · ${license}`,
    'doctor.counts': () => 'Doctor issue counts',
    'doctor.count.error': () => 'Error',
    'doctor.count.warning': () => 'Warning',
    'doctor.count.info': () => 'Info',
    'doctor.issue.groups': () => 'Doctor issue groups',
    'doctor.issue.group': ({ target }) => `${target} Doctor issues`,
    'doctor.issue.nextAction': () => 'Next action',
    'doctor.issue.appliesTo': () => 'Applies to',
    'doctor.issue.affectedArtifacts': () => 'Affected artifacts',
    'doctor.issue.sources': () => 'Sources',
    'doctor.issue.technical': () => 'Technical details',
    'doctor.issue.generic.title': ({ ruleId }) => `Diagnostic issue · ${ruleId}`,
    'doctor.issue.generic.summary': () => 'This check did not pass; see the rule and the affected files.',
    'doctor.issue.generic.nextAction': () => 'Correct the project and run Download validation again.',
    'doctor.copy': () => 'Copy diagnostics',
    'doctor.atomicNote': () => 'Download checks every platform first and starts only when everything passes.',
    'doctor.issue.iosClear.title': () => 'Clear appearance is system-derived',
    'doctor.issue.iosClear.summary': () => 'Nothing to fix. iOS builds the Clear appearance from your icon, so the ZIP has no separate file for it.',
    'doctor.issue.iosClear.nextAction': () => "No action needed. The ZIP uses Xcode's single-size app icon (one 1024 px image, Xcode 14 or later); ios/README.md explains how to add it.",
    'doctor.issue.webManifest.title': () => 'Manifest fragment integration',
    'doctor.issue.webManifest.summary': () => 'The ZIP includes the icon list for your web app manifest, not a complete manifest file.',
    'doctor.issue.webManifest.nextAction': () => "Copy the icons list from web/manifest-icons.fragment.json into your site's manifest; web/README.md shows how.",
    'doctor.issue.androidSafeZone.title': () => 'Adaptive icon safe-zone review',
    'doctor.issue.androidSafeZone.summary': () => 'Important logo detail outside the conservative 66dp zone requires review; the 72dp masked viewport remains a separate value.',
    'doctor.issue.androidSafeZone.nextAction': () => 'Open Customize Android / Adaptive and reduce Scale or recenter Position, then review the mask preview.',
    'doctor.issue.androidPlayMask.title': () => 'Google Play mask review',
    'doctor.issue.androidPlayMask.summary': () => 'The listing icon should remain a full square because Google Play applies its own mask.',
    'doctor.issue.androidPlayMask.nextAction': () => 'Open Customize Android / Play Store and use an opaque full-square background without a baked mask.',
    'doctor.issue.androidPlayShadow.title': () => 'Google Play outer-shadow review',
    'doctor.issue.androidPlayShadow.summary': () => 'The listing icon should not bake the outer shadow that Google Play adds dynamically.',
    'doctor.issue.androidPlayShadow.nextAction': () => 'Open Customize Android / Adaptive and remove Drop Shadow or Cast Shadow; the Play Store icon inherits this Effect setting.',
    'doctor.issue.webSafeZone.title': () => 'Maskable icon safe-zone review',
    'doctor.issue.webSafeZone.summary': () => 'Important content outside the centered circle with radius 40 percent of the minimum dimension requires review.',
    'doctor.issue.webSafeZone.nextAction': () => 'Open Customize Web / Maskable and reduce Scale or recenter Position, then review the safe-zone preview.',
    'doctor.issue.webTransparency.title': () => 'Maskable transparency review',
    'doctor.issue.webTransparency.summary': () => 'Transparent maskable pixels require review because the user agent may composite an arbitrary solid fill.',
    'doctor.issue.webTransparency.nextAction': () => 'Open Customize Web / Maskable and use an opaque background, or confirm arbitrary browser compositing is acceptable.',
    'doctor.issue.iosDarkTransparency.title': () => 'Dark appearance requires transparency',
    'doctor.issue.iosDarkTransparency.summary': () => 'An enabled iOS Dark appearance must contain transparent pixels.',
    'doctor.issue.iosDarkTransparency.nextAction': () => 'Use a transparent Dark background, or disable the Dark appearance before Download.',
    'status.chooseSource': () => 'Choose an icon or another source to begin.',
    'status.sampleSelected': ({ sampleName }) => `Sample selected · ${sampleName} · ready to export`,
    'status.recoverySaved': () => 'Auto-saved in this browser · save a project file to keep it long term',
    'status.projectSaving': () => 'Saving project · verifying round trip',
    'status.projectSaved': ({ filename }) => `Saved ${filename} · verified project round trip`,
    'status.projectSharing': () => 'Sharing project · preparing exact Save bytes',
    'status.projectShared': () => 'Project shared · exact project file handed to the system',
    'status.projectShareFallback': ({ filename }) => `File sharing unavailable · saved ${filename} instead`,
    'status.exportProgress': ({ phase, target }) => `${englishPhases[phase]}${target ? ` · ${target}` : ''}`,
    'status.downloaded': ({ filename, artifactCount, breakdown }) => `Downloaded ${filename} · ${artifactCount} icon ${artifactCount === 1 ? 'file' : 'files'}${breakdown ? ` (${breakdown})` : ''} + Icon Doctor report`,
    'status.diagnosticsCopied': () => 'Doctor diagnostics copied · project data excluded',
    'status.diagnosticsCopyFailed': () => 'Doctor diagnostics could not be copied · project unchanged',
  }),
  'zh-CN': defineCatalog({
    'locale.control.label': () => '显示语言',
    'workbench.title': () => 'Icon 工作台',
    'workbench.actions': () => '工作台操作',
    'workbench.online': () => '在线',
    'workbench.output': () => '预览与导出',
    'workbench.exportActions': () => '导出操作',
    'project.menu': () => '文件',
    'project.actions': () => '项目操作',
    'project.save': () => '保存项目',
    'project.saving': () => '正在保存…',
    'project.share': () => '共享项目',
    'project.sharing': () => '正在共享…',
    'project.open': () => '打开项目',
    'project.clear': () => '清除项目',
    'project.clearing': () => '正在清除…',
    'history.undo': () => '撤销',
    'history.redo': () => '重做',
    'source.heading': () => '来源',
    'source.current': () => '当前来源',
    'source.type': () => '来源类型',
    'source.tab.icons': () => '图标',
    'source.tab.image': () => '图像',
    'source.tab.text': () => '文字',
    'source.state.sample': () => '示例',
    'source.state.required': () => '必填',
    'source.badge.sample': () => '示例',
    'source.badge.none': () => '无',
    'source.none.title': () => '尚未选择来源',
    'source.none.help': () => '请选择图标、上传图像、输入文字或尝试内置示例。',
    'preview.heading': () => '实时预览',
    'preview.context': ({ target, scope, scene }) => `预览 · ${target} / ${scope}${scene ? ` · ${scene}` : ''}`,
    'preview.scene.group': () => '预览场景',
    'preview.scene.home': () => '主屏幕',
    'preview.scene.canvas': () => '画布',
    'preview.canvas': () => '已渲染的图标预览',
    'preview.guidance.home': () => '中性场景参考 · 不代表设备认证。',
    'preview.guidance.canvas': () => '精确视图 · 512 × 512 像素。',
    'preview.note.home': () => '主屏幕是中性场景参考，不代表设备或启动器认证。',
    'preview.note.canvas': () => '画布显示实际渲染的像素。',
    'preview.note.scope': () => '画布只显示其中一种变体。下载会包含每个已启用平台的全部变体。',
    'preview.note.empty': () => '请选择来源以开始实时预览。',
    'download.action': () => '下载 ZIP',
    'download.cancel': () => '取消导出',
    'doctor.heading': () => 'Icon 医生',
    'doctor.waiting': () => '等待来源',
    'doctor.validating': () => '正在检查当前版本',
    'doctor.reviewing': () => '警告需要复核',
    'doctor.passed': () => '上次导出已通过',
    'doctor.passedWarnings': () => '已通过，包含已确认警告',
    'doctor.ready': () => '下载时自动检查',
    'doctor.prechecked': () => '目前未发现问题 · 下载时做最终检查',
    'doctor.dock.ready': () => '下载时检查',
    'doctor.dock.checking': () => '正在检查…',
    'doctor.dock.prechecked': () => '目前未发现问题',
    'doctor.dock.precheckedWarnings': ({ count }) => `${count} 条警告待确认`,
    'doctor.dock.passedWarnings': () => '已通过，有警告',
    'doctor.dock.failed': () => '导出失败',
    'doctor.precheckedWarnings': ({ count }) => `下载时有 ${count} 条警告需要确认`,
    'doctor.failed': ({ phase }) => `导出失败 · ${chineseFailedPhases[phase]}`,
    'doctor.details.open': () => '详情已展开',
    'doctor.details.hide': () => '隐藏详情',
    'doctor.details.show': () => '显示详情',
    'doctor.intent.effect': ({ effect, monochrome }) => monochrome === 'none' ? `前景效果 · ${chineseDoctorTerm(effect)}` : `前景效果 · ${chineseDoctorTerm(effect)} · 不应用到 Android 单色图标`,
    'doctor.intent.sample': ({ sampleName, license }) => `来源 · 示例 ${sampleName} · ${license}`,
    'doctor.counts': () => 'Icon 医生问题计数',
    'doctor.count.error': () => '错误',
    'doctor.count.warning': () => '警告',
    'doctor.count.info': () => '信息',
    'doctor.issue.groups': () => 'Icon 医生问题分组',
    'doctor.issue.group': ({ target }) => `${target} 诊断问题`,
    'doctor.issue.nextAction': () => '下一步',
    'doctor.issue.appliesTo': () => '适用于',
    'doctor.issue.affectedArtifacts': () => '受影响的产物',
    'doctor.issue.sources': () => '来源',
    'doctor.issue.technical': () => '技术细节',
    'doctor.issue.generic.title': ({ ruleId }) => `诊断问题 · ${ruleId}`,
    'doctor.issue.generic.summary': () => '此项检查未通过；请查看规则和受影响的文件。',
    'doctor.issue.generic.nextAction': () => '修正项目后重新运行下载验证。',
    'doctor.copy': () => '复制诊断信息',
    'doctor.atomicNote': () => '下载前会先检查所有平台，全部通过后才开始下载。',
    'doctor.issue.iosClear.title': () => 'iOS 会自动生成 Clear 外观',
    'doctor.issue.iosClear.summary': () => '无需处理。iOS 会根据你的图标自动生成 Clear 外观，所以 ZIP 里没有单独的文件。',
    'doctor.issue.iosClear.nextAction': () => '无需操作。ZIP 使用 Xcode 的单尺寸 App 图标（一张 1024 px 图片，需要 Xcode 14 或更高版本），添加方法见 ios/README.md。',
    'doctor.issue.webManifest.title': () => 'Web 图标需要手动合并一步',
    'doctor.issue.webManifest.summary': () => 'ZIP 里提供的是 Web App Manifest 中的图标列表，不是完整的 manifest 文件。',
    'doctor.issue.webManifest.nextAction': () => '把 web/manifest-icons.fragment.json 里的 icons 列表复制到你网站的 manifest 中，做法见 web/README.md。',
    'doctor.issue.androidSafeZone.title': () => 'Adaptive 图标安全区复核',
    'doctor.issue.androidSafeZone.summary': () => '保守 66dp 区域外的重要标志细节需要复核；72dp 遮罩视口是独立数值。',
    'doctor.issue.androidSafeZone.nextAction': () => '打开“自定义 Android / Adaptive”，减小缩放或重新居中位置，然后复核遮罩预览。',
    'doctor.issue.androidPlayMask.title': () => 'Google Play 遮罩复核',
    'doctor.issue.androidPlayMask.summary': () => '上架图标应保持完整方形，因为 Google Play 会应用自己的遮罩。',
    'doctor.issue.androidPlayMask.nextAction': () => '打开“自定义 Android / Play Store”，使用不含预制遮罩的不透明完整方形背景。',
    'doctor.issue.androidPlayShadow.title': () => 'Google Play 外阴影复核',
    'doctor.issue.androidPlayShadow.summary': () => '上架图标不应预制 Google Play 动态添加的外阴影。',
    'doctor.issue.androidPlayShadow.nextAction': () => '打开“自定义 Android / Adaptive”并移除贴合阴影或投射阴影；Play Store 图标会继承此效果设置。',
    'doctor.issue.webSafeZone.title': () => 'Maskable 图标安全区复核',
    'doctor.issue.webSafeZone.summary': () => '最小尺寸 40% 半径的居中圆之外的重要内容需要复核。',
    'doctor.issue.webSafeZone.nextAction': () => '打开“自定义 Web / Maskable”，减小缩放或重新居中位置，然后复核安全区预览。',
    'doctor.issue.webTransparency.title': () => 'Maskable 透明度复核',
    'doctor.issue.webTransparency.summary': () => '透明的 Maskable 像素需要复核，因为用户代理可能用任意纯色合成。',
    'doctor.issue.webTransparency.nextAction': () => '打开“自定义 Web / Maskable”并使用不透明背景，或确认可接受任意浏览器合成。',
    'doctor.issue.iosDarkTransparency.title': () => 'Dark 外观需要透明度',
    'doctor.issue.iosDarkTransparency.summary': () => '已启用的 iOS Dark 外观必须包含透明像素。',
    'doctor.issue.iosDarkTransparency.nextAction': () => '使用透明的 Dark 背景，或在下载前禁用 Dark 外观。',
    'status.chooseSource': () => '请选择图标或其他来源以开始。',
    'status.sampleSelected': ({ sampleName }) => `已选择示例 · ${sampleName} · 可导出`,
    'status.recoverySaved': () => '已在此浏览器自动保存 · 如需长期保留请保存项目文件',
    'status.projectSaving': () => '正在保存项目 · 验证往返一致性',
    'status.projectSaved': ({ filename }) => `已保存 ${filename} · 项目往返验证通过`,
    'status.projectSharing': () => '正在共享项目 · 准备精确的保存字节',
    'status.projectShared': () => '项目已共享 · 已将精确项目文件交给系统',
    'status.projectShareFallback': ({ filename }) => `文件共享不可用 · 已改为保存 ${filename}`,
    'status.exportProgress': ({ phase, target }) => `${chinesePhases[phase]}${target ? ` · ${target}` : ''}`,
    'status.downloaded': ({ filename, artifactCount, breakdown }) => `已下载 ${filename} · ${artifactCount} 个图标文件${breakdown ? `（${breakdown}）` : ''}+ Icon 医生报告`,
    'status.diagnosticsCopied': () => '已复制 Icon 医生诊断信息 · 已排除项目数据',
    'status.diagnosticsCopyFailed': () => '无法复制 Icon 医生诊断信息 · 项目未改变',
  }),
})

const doctorIssueMessageIds = Object.freeze({
  'android.launcher.adaptive.safe-zone': Object.freeze({
    title: 'doctor.issue.androidSafeZone.title',
    summary: 'doctor.issue.androidSafeZone.summary',
    nextAction: 'doctor.issue.androidSafeZone.nextAction',
  }),
  'android.play.icon.no-pre-mask': Object.freeze({
    title: 'doctor.issue.androidPlayMask.title',
    summary: 'doctor.issue.androidPlayMask.summary',
    nextAction: 'doctor.issue.androidPlayMask.nextAction',
  }),
  'android.play.icon.no-outer-shadow': Object.freeze({
    title: 'doctor.issue.androidPlayShadow.title',
    summary: 'doctor.issue.androidPlayShadow.summary',
    nextAction: 'doctor.issue.androidPlayShadow.nextAction',
  }),
  'web.maskable.safe-zone': Object.freeze({
    title: 'doctor.issue.webSafeZone.title',
    summary: 'doctor.issue.webSafeZone.summary',
    nextAction: 'doctor.issue.webSafeZone.nextAction',
  }),
  'web.maskable.transparency': Object.freeze({
    title: 'doctor.issue.webTransparency.title',
    summary: 'doctor.issue.webTransparency.summary',
    nextAction: 'doctor.issue.webTransparency.nextAction',
  }),
  'ios.appicon.dark-has-transparency': Object.freeze({
    title: 'doctor.issue.iosDarkTransparency.title',
    summary: 'doctor.issue.iosDarkTransparency.summary',
    nextAction: 'doctor.issue.iosDarkTransparency.nextAction',
  }),
  'ios.appicon.clear-system-derived': Object.freeze({
    title: 'doctor.issue.iosClear.title',
    summary: 'doctor.issue.iosClear.summary',
    nextAction: 'doctor.issue.iosClear.nextAction',
  }),
  'web.integration.partial-manifest': Object.freeze({
    title: 'doctor.issue.webManifest.title',
    summary: 'doctor.issue.webManifest.summary',
    nextAction: 'doctor.issue.webManifest.nextAction',
  }),
} as const satisfies Readonly<Record<string, Readonly<Record<'title' | 'summary' | 'nextAction', MessageId>>>>)

export function isDisplayLocale(value: unknown): value is DisplayLocale {
  return displayLocaleOptions.some((option) => option.id === value)
}

export function readDisplayLocale(storage?: Pick<Storage, 'getItem'>): DisplayLocale {
  try {
    const resolvedStorage = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage)
    const stored = resolvedStorage?.getItem(DISPLAY_LOCALE_STORAGE_KEY)
    return isDisplayLocale(stored) ? stored : DEFAULT_DISPLAY_LOCALE
  } catch {
    return DEFAULT_DISPLAY_LOCALE
  }
}

export function persistDisplayLocale(
  locale: DisplayLocale,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const resolvedStorage = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage)
    resolvedStorage?.setItem(DISPLAY_LOCALE_STORAGE_KEY, locale)
  } catch {
    // The in-memory preference remains usable when device storage is unavailable.
  }
}

export function translate<Key extends MessageId>(
  locale: DisplayLocale,
  id: Key,
  ...args: MessageArguments<Key>
): string {
  return catalogs[locale][id](args[0] as MessageValues[Key])
}

export function createTranslator(locale: DisplayLocale) {
  return <Key extends MessageId>(id: Key, ...args: MessageArguments<Key>): string => (
    translate(locale, id, ...args)
  )
}

export function localizedMessage<Key extends MessageId>(
  id: Key,
  ...args: MessageArguments<Key>
): LocalizedMessage {
  return (args.length === 0 ? { id } : { id, values: args[0] }) as LocalizedMessage
}

export function translateLocalizedMessage(locale: DisplayLocale, value: LocalizedMessage): string {
  const catalogEntry = catalogs[locale][value.id] as (values: unknown) => string
  return catalogEntry('values' in value ? value.values : undefined)
}

export function translateDoctorIssue(
  locale: DisplayLocale,
  issue: Readonly<{ ruleId: string; title: string; summary: string; nextAction: string }>,
): Readonly<{ title: string; summary: string; nextAction: string }> {
  const ids = doctorIssueMessageIds[issue.ruleId as keyof typeof doctorIssueMessageIds]
  return ids
    ? Object.freeze({
        title: translate(locale, ids.title),
        summary: translate(locale, ids.summary),
        nextAction: translate(locale, ids.nextAction),
      })
    : locale === 'en'
      ? Object.freeze({ title: issue.title, summary: issue.summary, nextAction: issue.nextAction })
      : Object.freeze({
          title: translate(locale, 'doctor.issue.generic.title', { ruleId: issue.ruleId }),
          summary: translate(locale, 'doctor.issue.generic.summary'),
          nextAction: translate(locale, 'doctor.issue.generic.nextAction'),
        })
}
