// Workbench Redesign — copy dictionary (EN / zh-CN) + mock workbench data.
// Copy mirrors src/presentation/workbench-messages.ts and display-locale.ts wording.
// Content model mirrors src/model/types.ts (BackgroundRecipe, ForegroundRecipe).
const WB_EN = {
  'app.brand': 'Icon',
  'workbench.title': 'Icon workbench',
  'workbench.online': 'Online · Shared recipe',
  'workbench.recipeRegion': 'Recipe',
  'workbench.previewRegion': 'Live Preview',
  'appearance.control.label': 'Workbench Appearance',
  'appearance.light': 'Light', 'appearance.dark': 'Dark',
  'locale.control.label': 'Display Locale',
  'history.undo': 'Undo', 'history.redo': 'Redo',
  'project.actions': 'Project',
  'project.menu': 'Project menu',
  'project.open': 'Open…', 'project.save': 'Save', 'project.share': 'Save & Share',
  'commands.palette': '⌘K',

  'source.heading': 'Source',
  'source.current': 'Current source',
  'source.type': 'Source type',
  'source.tab.icons': 'Icons', 'source.tab.image': 'Image', 'source.tab.text': 'Text',
  'source.state.catalog': 'Catalog',
  'source.state.uploaded': 'Uploaded',
  'source.state.text': 'Text',
  'source.badge.icon': 'Icon', 'source.badge.upload': 'Upload', 'source.badge.text': 'Text',
  'source.none.title': 'No source selected',
  'source.none.help': 'Choose an icon, upload an image, or enter text.',
  'source.selected.provider': 'Provider · {provider}',
  'source.selected.license': 'MIT · 24×24 vector · 12 paths',
  'source.search.label': 'Search icons',
  'source.search.placeholder': 'Try home, star, or smile',
  'source.category.legend': 'Icon category',
  'source.category.all': 'All', 'source.category.openSource': 'Open source', 'source.category.brands': 'Brands', 'source.category.emoji': 'Emoji',
  'source.results.count': '{visible} of {retained} catalog results shown.',
  'source.text.label': 'Text',
  'source.text.font': 'Font',
  'source.text.rule': 'Use 1–12 ASCII characters without leading or trailing spaces.',
  'source.text.use': 'Use Text',
  'source.image.help': 'Choose, drop, or focus here and paste · 20 MB · 8192 px per side',
  'source.image.choose': 'Choose Image',

  'foreground.heading': 'Foreground',
  'foreground.scale': 'Scale',
  'foreground.position.x': 'Position X',
  'foreground.position.y': 'Position Y',
  'foreground.padding': 'Padding',
  'foreground.trim': 'Trim transparent edges',
  'foreground.effect': 'Effect',
  'foreground.effect.colorHelp': 'Effects render from the foreground color.',
  'effect.none': 'None',
  'effect.noneHelp': 'Render the foreground as-is.',
  'effect.drop-shadow': 'Drop Shadow',
  'effect.dropShadowHelp': 'Add a compact shadow behind the color foreground.',
  'effect.cast-shadow': 'Cast Shadow',
  'effect.castShadowHelp': 'Project a longer directional shadow from the color foreground.',
  'effect.score': 'Score',
  'effect.scoreHelp': 'Add a centered horizontal crease inside the foreground.',

  'background.heading': 'Background',
  'background.type': 'Background type',
  'background.solid': 'Solid', 'background.linear': 'Linear Gradient', 'background.image': 'Image',
  'background.hex': 'Hex', 'background.start': 'Start', 'background.end': 'End',
  'background.alpha': 'Alpha {value}',
  'background.angle': 'Angle',
  'background.fit': 'Fit', 'background.cover': 'Cover', 'background.contain': 'Contain',
  'background.image.choose': 'Choose background image',

  'presets.heading': 'Recipe Presets',
  'presets.offline': 'Offline · apply by value',
  'presets.apply': 'Apply',

  'targets.heading': 'Targets',
  'targets.included': 'Included', 'targets.excluded': 'Off',
  'targets.optIn': 'Opt-in',
  'targets.selectionNote': 'Target selection changes Download scope, Preview, and Icon Doctor.',
  'targets.shared': 'Shared',

  'preview.heading': 'Live Preview',
  'preview.context': 'Preview · {target} / {scope}',
  'preview.scene.group': 'Preview scene',
  'preview.scene.home': 'Home Screen', 'preview.scene.canvas': 'Canvas',
  'preview.calibration': 'Calibration',
  'preview.on': 'On', 'preview.off': 'Off',
  'preview.layers': 'Layers',
  'preview.compare': 'A/B Compare',
  'preview.exitCompare': 'Exit compare',
  'preview.baseline': 'A · Baseline', 'preview.current': 'B · Current',
  'layers.foreground': 'Foreground', 'layers.background': 'Background', 'layers.source': 'Source',

  'preflight.heading': 'Live Preflight',
  'preflight.boundary': 'Partial and snapshot-bound only · Icon Doctor remains the sole Download-readiness authority.',
  'preflight.ready': 'Ready · snapshot {identity}',
  'preflight.noIssues': 'No issues from the declared partial rules for this snapshot.',
  'preflight.check.safezone': 'Safe zone', 'preflight.check.alpha': 'Alpha channel', 'preflight.check.coverage': 'Glyph coverage',

  'doctor.heading': 'Icon Doctor',
  'doctor.ready': 'Ready to validate',
  'doctor.blocked': 'Blocked',
  'doctor.review': 'Review recommended',
  'doctor.details.show': 'Show details', 'doctor.details.open': 'Details open',
  'doctor.count.error': 'Error', 'doctor.count.warning': 'Warning', 'doctor.count.info': 'Info',
  'doctor.intent.effect': 'Effect · {effect} · monochrome {monochrome}',
  'doctor.intent.source': 'Source · {provider} · open source · MIT',
  'doctor.issue.android.safezone.title': 'Foreground exceeds the 66dp conservative safe zone',
  'doctor.issue.android.safezone.help': 'Reduce scale or recentre position so launcher masks never clip the Source.',
  'doctor.issue.ios.tinted.title': 'Tinted appearance renders the Source as a monochrome template',
  'doctor.issue.ios.tinted.help': 'Review tinted contrast; the multicolor Source is re-rendered as a single template color.',
  'doctor.issue.web.maskable.title': 'Maskable safe zone guide is available',
  'doctor.issue.web.maskable.help': 'Enable calibration guides to inspect the centered 80% diameter safe zone.',
  'doctor.confirm': 'Confirm', 'doctor.confirmed': 'Confirmed',

  'gallery.heading': 'Artifact Gallery',
  'gallery.description': 'Actual completed files from the active target in this Delivery Compilation Attempt.',
  'gallery.revision': 'Manifest revision {revision} · {count} active-target files',
  'gallery.inspectionOnly': 'Selection is inspection only.',

  'scenario.heading': 'Scenario Gallery',
  'scenario.description': 'Fixture-backed Preview Contexts for contextual simulation. Not compiled Artifacts or Download evidence.',
  'scenario.previewOnly': 'Preview only',
  'scenario.selected': 'Selected',
  'scenario.selectionNote': 'Selection changes only this read-only preview.',
  'scenario.fixtureBacked': 'Fixture authority · {fixture}',
  'scenario.all': 'All',
  'scenario.androidAdaptive': 'Adaptive', 'scenario.androidThemed': 'Themed', 'scenario.androidLegacy': 'Legacy', 'scenario.androidPlayStore': 'Play Store',
  'scenario.iosAny': 'Any', 'scenario.iosDark': 'Dark', 'scenario.iosTinted': 'Tinted',
  'scenario.webFavicon': 'favicon', 'scenario.webAppleTouch': 'Apple Touch', 'scenario.webRegularPwa': 'regular PWA', 'scenario.webMaskablePwa': 'maskable PWA',
  'scenario.macosAppicon': 'AppIcon',

  'download.action': 'Download ZIP',
  'delivery.scopeSummary': '{count} targets · {files} files',
  'delivery.revision': 'Revision {revision} · {count} Manifest files',
  'downloadScope.title': 'Download targets',
  'downloadScope.description': 'Confirm the Enabled Targets for this project. Changes here also update Preview and Icon Doctor before one atomic ZIP is compiled.',
  'downloadReview.title': 'Download Review',
  'downloadReview.eyebrow': 'Immutable Delivery Manifest',
  'downloadReview.summary': 'Revision {revision} · {count} Manifest files',
  'downloadReview.reviewing': 'Manifest complete · confirmation required',
  'downloadReview.files': 'Delivery Manifest files',
  'downloadReview.details': 'Selected Manifest entry',
  'downloadReview.select': 'Select a completed file to inspect its immutable facts.',
  'downloadReview.path': 'Canonical path',
  'downloadReview.mediaType': 'Format / media type',
  'downloadReview.byteCount': 'Byte count',
  'downloadReview.sha256': 'SHA-256',
  'downloadReview.confirmHelp': 'Confirm this immutable Manifest to finalize the same attempt and download one ZIP.',
  'downloadReview.confirm': 'Confirm & Download',
  'downloadReview.immutable': 'Selection changes inspection only. Manifest order, names, bytes, and Artifact identities are immutable.',
  'downloadReview.close': 'Close Download Review',
  'downloadReview.complete': 'Downloaded · {file}',
  'downloadReview.empty': 'Enable a target to compile its delivery Artifacts.',

  'extras.heading': 'Extras Bundle',
  'extras.separate': 'Separate package',
  'extras.sizeLabel': 'PNG square sizes',
  'extras.generate': 'Generate Extras Bundle',
  'extras.ready': '{count} entries · separate from delivery',

  'footer.label': 'Public information',
  'footer.privacy': 'Privacy', 'footer.notices': 'Third-party notices', 'footer.sources': 'Specification sources', 'footer.integration': 'Integration help',
  'footer.previewNote': 'Web technical preview · local-first · no accounts',

  'design.variant': 'Variant',
  'design.variantA': 'A · Delivery Ledger',
  'design.variantB': 'B · Focal Well',
  'design.controls': 'Design controls',
  'design.hide': 'Hide',
  'design.notes': 'Evolutionary redesign on the Platform Ledger system. Content mirrors the deployed workbench.',
};

const WB_ZH = {
  'app.brand': 'Icon',
  'workbench.title': 'Icon 工作台',
  'workbench.online': '在线 · 共享配方',
  'workbench.recipeRegion': '配方',
  'workbench.previewRegion': '实时预览',
  'appearance.control.label': '工作台外观',
  'appearance.light': '浅色', 'appearance.dark': '深色',
  'locale.control.label': '显示语言',
  'history.undo': '撤销', 'history.redo': '重做',
  'project.actions': '项目',
  'project.menu': '项目菜单',
  'project.open': '打开…', 'project.save': '保存', 'project.share': '保存并分享',
  'commands.palette': '⌘K',

  'source.heading': '来源',
  'source.current': '当前来源',
  'source.type': '来源类型',
  'source.tab.icons': '图标', 'source.tab.image': '图像', 'source.tab.text': '文字',
  'source.state.catalog': '目录',
  'source.state.uploaded': '已上传',
  'source.state.text': '文字',
  'source.badge.icon': '图标', 'source.badge.upload': '上传', 'source.badge.text': '文字',
  'source.none.title': '尚未选择来源',
  'source.none.help': '请选择图标、上传图像或输入文字。',
  'source.selected.provider': '提供方 · {provider}',
  'source.selected.license': 'MIT · 24×24 矢量 · 12 条路径',
  'source.search.label': '搜索图标',
  'source.search.placeholder': '试试 home、star 或 smile',
  'source.category.legend': '图标分类',
  'source.category.all': '全部', 'source.category.openSource': '开源', 'source.category.brands': '品牌', 'source.category.emoji': '表情',
  'source.results.count': '显示目录结果中的 {visible} / {retained} 个。',
  'source.text.label': '文字',
  'source.text.font': '字体',
  'source.text.rule': '使用 1–12 个 ASCII 字符，首尾不能有空格。',
  'source.text.use': '使用文字',
  'source.image.help': '选择、拖放、聚焦后粘贴 · 20 MB · 单边最长 8192 px',
  'source.image.choose': '选择图像',

  'foreground.heading': '前景',
  'foreground.scale': '缩放',
  'foreground.position.x': '水平位置',
  'foreground.position.y': '垂直位置',
  'foreground.padding': '内边距',
  'foreground.trim': '裁剪透明边缘',
  'foreground.effect': '效果',
  'foreground.effect.colorHelp': '效果以前景色渲染。',
  'effect.none': '无',
  'effect.noneHelp': '按原样渲染前景。',
  'effect.drop-shadow': '投影',
  'effect.dropShadowHelp': '在彩色前景后面添加紧凑的阴影。',
  'effect.cast-shadow': '投射阴影',
  'effect.castShadowHelp': '从彩色前景投射更长的方向性阴影。',
  'effect.score': '刻痕',
  'effect.scoreHelp': '在前景内添加居中的水平刻痕。',

  'background.heading': '背景',
  'background.type': '背景类型',
  'background.solid': '纯色', 'background.linear': '线性渐变', 'background.image': '图像',
  'background.hex': '十六进制', 'background.start': '起始', 'background.end': '结束',
  'background.alpha': '透明度 {value}',
  'background.angle': '角度',
  'background.fit': '适配', 'background.cover': '覆盖', 'background.contain': '包含',
  'background.image.choose': '选择背景图像',

  'presets.heading': '配方预设',
  'presets.offline': '离线 · 按值应用',
  'presets.apply': '应用',

  'targets.heading': '目标',
  'targets.included': '已包含', 'targets.excluded': '关闭',
  'targets.optIn': '需手动启用',
  'targets.selectionNote': '目标选择会同时改变下载范围、预览与 Icon 医生。',
  'targets.shared': '共享',

  'preview.heading': '实时预览',
  'preview.context': '预览 · {target} / {scope}',
  'preview.scene.group': '预览场景',
  'preview.scene.home': '主屏幕', 'preview.scene.canvas': '画布',
  'preview.calibration': '校准线',
  'preview.on': '开', 'preview.off': '关',
  'preview.layers': '图层',
  'preview.compare': 'A/B 对比',
  'preview.exitCompare': '退出对比',
  'preview.baseline': 'A · 基线', 'preview.current': 'B · 当前',
  'layers.foreground': '前景', 'layers.background': '背景', 'layers.source': '来源',

  'preflight.heading': '实时预检',
  'preflight.boundary': '仅为部分规则且绑定快照 · Icon 医生仍是下载就绪的唯一权威。',
  'preflight.ready': '就绪 · 快照 {identity}',
  'preflight.noIssues': '此快照在已声明的部分规则下没有问题。',
  'preflight.check.safezone': '安全区', 'preflight.check.alpha': '透明通道', 'preflight.check.coverage': '字形覆盖',

  'doctor.heading': 'Icon 医生',
  'doctor.ready': '已准备验证',
  'doctor.blocked': '已阻塞',
  'doctor.review': '建议复核',
  'doctor.details.show': '显示详情', 'doctor.details.open': '详情已展开',
  'doctor.count.error': '错误', 'doctor.count.warning': '警告', 'doctor.count.info': '信息',
  'doctor.intent.effect': '效果 · {effect} · 单色 {monochrome}',
  'doctor.intent.source': '来源 · {provider} · 开源 · MIT',
  'doctor.issue.android.safezone.title': '前景超出 66dp 保守安全区',
  'doctor.issue.android.safezone.help': '降低缩放或将位置居中，避免启动器遮罩裁切来源。',
  'doctor.issue.ios.tinted.title': '着色外观会将来源渲染为单色模板',
  'doctor.issue.ios.tinted.help': '请检查着色对比度；多彩来源会以单一模板色重新渲染。',
  'doctor.issue.web.maskable.title': '可遮罩安全区参考线可用',
  'doctor.issue.web.maskable.help': '开启校准线以查看居中 80% 直径的安全区。',
  'doctor.confirm': '确认', 'doctor.confirmed': '已确认',

  'gallery.heading': '产物画廊',
  'gallery.description': '本次交付编译 attempt 中当前目标的真实已完成文件。',
  'gallery.revision': '清单修订 {revision} · 当前目标 {count} 个文件',
  'gallery.inspectionOnly': '选择仅用于检查。',

  'scenario.heading': '场景画廊',
  'scenario.description': '由 fixture 支撑的预览上下文，仅用于情境模拟。不是已编译产物或下载证据。',
  'scenario.previewOnly': '仅预览',
  'scenario.selected': '已选择',
  'scenario.selectionNote': '选择只会改变此只读预览。',
  'scenario.fixtureBacked': 'Fixture 权威 · {fixture}',
  'scenario.all': '全部',
  'scenario.androidAdaptive': 'Adaptive', 'scenario.androidThemed': '主题图标', 'scenario.androidLegacy': 'Legacy', 'scenario.androidPlayStore': 'Play Store',
  'scenario.iosAny': '任意', 'scenario.iosDark': '深色', 'scenario.iosTinted': '着色',
  'scenario.webFavicon': 'favicon', 'scenario.webAppleTouch': 'Apple Touch', 'scenario.webRegularPwa': '常规 PWA', 'scenario.webMaskablePwa': '可遮罩 PWA',
  'scenario.macosAppicon': 'AppIcon',

  'download.action': '下载 ZIP',
  'delivery.scopeSummary': '{count} 个目标 · {files} 个文件',
  'delivery.revision': '修订 {revision} · {count} 个清单文件',
  'downloadScope.title': '下载目标',
  'downloadScope.description': '确认此项目的已启用目标。这里的更改也会同步更新预览与 Icon 医生，然后编译一个原子 ZIP。',
  'downloadReview.title': '下载复核',
  'downloadReview.eyebrow': '不可变交付清单',
  'downloadReview.summary': '修订 {revision} · {count} 个清单文件',
  'downloadReview.reviewing': '清单已完成 · 需要确认',
  'downloadReview.files': '交付清单文件',
  'downloadReview.details': '已选清单条目',
  'downloadReview.select': '选择一个已完成文件，检查其不可变事实。',
  'downloadReview.path': '规范路径',
  'downloadReview.mediaType': '格式 / 媒体类型',
  'downloadReview.byteCount': '字节数',
  'downloadReview.sha256': 'SHA-256',
  'downloadReview.confirmHelp': '确认这份不可变清单，以完成同一个 attempt 并下载一个 ZIP。',
  'downloadReview.confirm': '确认并下载',
  'downloadReview.immutable': '选择只会改变检查项。清单顺序、名称、字节和 Artifact 身份均不可变。',
  'downloadReview.close': '关闭下载复核',
  'downloadReview.complete': '已下载 · {file}',
  'downloadReview.empty': '启用一个目标以编译其交付产物。',

  'extras.heading': '额外资源包',
  'extras.separate': '独立包',
  'extras.sizeLabel': 'PNG 正方形尺寸',
  'extras.generate': '生成额外资源包',
  'extras.ready': '{count} 个条目 · 与交付分离',

  'footer.label': '公共信息',
  'footer.privacy': '隐私', 'footer.notices': '第三方声明', 'footer.sources': '规范来源', 'footer.integration': '集成帮助',
  'footer.previewNote': 'Web 技术预览 · 本地优先 · 无账户',

  'design.variant': '方案',
  'design.variantA': 'A · 交付台账',
  'design.variantB': 'B · 焦点预览井',
  'design.controls': '设计控件',
  'design.hide': '收起',
  'design.notes': '在「平台台账」设计系统上的演化式重排。内容与已上线工作台一致。',
};

function wbMakeTranslator(locale) {
  const dict = locale === 'zh' ? WB_ZH : WB_EN;
  return (key, values) => {
    let s = dict[key];
    if (s === undefined) {
      console.warn('[workbench-redesign] missing copy key:', key);
      s = key;
    }
    if (values) {
      for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, String(v));
    }
    return s;
  };
}

// Enabled-target defaults follow the current baseline: android/ios/web on, macos opt-in.
const WB_TARGETS = [
  { id: 'android', name: { en: 'Android', zh: 'Android' }, defaultOn: true },
  { id: 'ios', name: { en: 'iOS', zh: 'iOS' }, defaultOn: true },
  { id: 'web', name: { en: 'Web', zh: 'Web' }, defaultOn: true },
  { id: 'macos', name: { en: 'macOS', zh: 'macOS' }, defaultOn: false, optIn: true },
];

const WB_SCOPES = {
  'android-adaptive': { en: 'Adaptive', zh: 'Adaptive' },
  'android-themed': { en: 'Themed', zh: '主题' },
  'android-legacy': { en: 'Legacy', zh: 'Legacy' },
  'android-play-store': { en: 'Play Store', zh: 'Play Store' },
  'ios-any': { en: 'Any', zh: '任意' },
  'ios-dark': { en: 'Dark', zh: '深色' },
  'ios-tinted': { en: 'Tinted', zh: '着色' },
  'web-favicon': { en: 'favicon', zh: 'favicon' },
  'web-apple-touch': { en: 'Apple Touch', zh: 'Apple Touch' },
  'web-regular-pwa': { en: 'PWA', zh: 'PWA' },
  'web-maskable-pwa': { en: 'Maskable PWA', zh: '可遮罩 PWA' },
  'macos-appicon': { en: 'AppIcon', zh: 'AppIcon' },
};

const WB_SCENARIOS = [
  { id: 'android-adaptive', target: 'android', mask: 'circle', fixture: 'android.adaptive#foregroundLayers' },
  { id: 'android-themed', target: 'android', mask: 'mono', fixture: 'android.adaptive#monochrome' },
  { id: 'android-legacy', target: 'android', mask: 'squircle', fixture: 'android.legacy#squareLegacy' },
  { id: 'android-play-store', target: 'android', mask: 'square', fixture: 'android.playstore#storeListing512' },
  { id: 'ios-any', target: 'ios', mask: 'ios', fixture: 'ios.appicon#spec.assetCatalog' },
  { id: 'ios-dark', target: 'ios', mask: 'ios', appearance: 'dark', fixture: 'ios.appicon#spec.assetCatalog.appearances.dark' },
  { id: 'ios-tinted', target: 'ios', mask: 'ios', appearance: 'tinted', fixture: 'ios.appicon#spec.assetCatalog.appearances.tinted' },
  { id: 'web-favicon', target: 'web', mask: 'favicon', fixture: 'web.site#favicon.ico' },
  { id: 'web-apple-touch', target: 'web', mask: 'squircle', fixture: 'web.site#apple-touch-icon.png' },
  { id: 'web-regular-pwa', target: 'web', mask: 'squircle', fixture: 'web.pwa#icons.192' },
  { id: 'web-maskable-pwa', target: 'web', mask: 'circle', safezone: 0.4, fixture: 'web.pwa#icons.maskable' },
  { id: 'macos-appicon', target: 'macos', mask: 'macos', fixture: 'macos.appicon#spec.assetCatalog' },
];

// Mock Delivery Manifest — representative real file shapes per Supported Target.
const WB_MANIFEST = {
  android: [
    ['ic_launcher-playstore.png', 'image/png', 48213],
    ['ic_launcher_adaptive-background.webp', 'image/webp', 18120],
    ['ic_launcher_adaptive-foreground.webp', 'image/webp', 9482],
    ['ic_launcher_monochrome.webp', 'image/webp', 5211],
    ['ic_launcher_round.png', 'image/png', 21044],
    ['ic_launcher_square_legacy.webp', 'image/webp', 14320],
    ['mipmap-xxxhdpi/ic_launcher.png', 'image/png', 18720],
    ['mipmap-xxhdpi/ic_launcher.png', 'image/png', 12042],
  ],
  ios: [
    ['Assets.xcassets/AppIcon.appiconset/Icon-1024.png', 'image/png', 201442],
    ['Assets.xcassets/AppIcon.appiconset/Icon-83.5@2x.png', 'image/png', 9820],
    ['Assets.xcassets/AppIcon.appiconset/Icon-76@2x.png', 'image/png', 9124],
    ['Assets.xcassets/AppIcon.appiconset/Icon-60@3x.png', 'image/png', 8421],
    ['Assets.xcassets/AppIcon.appiconset/Icon-60@2x.png', 'image/png', 6120],
    ['Assets.xcassets/AppIcon.appiconset/Icon-dark-1024.png', 'image/png', 198422],
    ['Assets.xcassets/AppIcon.appiconset/Icon-tinted-1024.png', 'image/png', 84222],
    ['Assets.xcassets/AppIcon.appiconset/Contents.json', 'application/json', 4120],
  ],
  web: [
    ['favicon.ico', 'image/x-icon', 15422],
    ['favicon-16x16.png', 'image/png', 612],
    ['favicon-32x32.png', 'image/png', 1104],
    ['apple-touch-icon.png', 'image/png', 22410],
    ['icons/icon-192.png', 'image/png', 19120],
    ['icons/icon-512.png', 'image/png', 44210],
    ['icons/icon-maskable-192.png', 'image/png', 17222],
    ['icons/icon-maskable-512.png', 'image/png', 41092],
  ],
  macos: [
    ['AppIcon.appiconset/icon_16x16.png', 'image/png', 812],
    ['AppIcon.appiconset/icon_16x16@2x.png', 'image/png', 1142],
    ['AppIcon.appiconset/icon_32x32.png', 'image/png', 1408],
    ['AppIcon.appiconset/icon_32x32@2x.png', 'image/png', 2418],
    ['AppIcon.appiconset/icon_128x128.png', 'image/png', 8220],
    ['AppIcon.appiconset/icon_128x128@2x.png', 'image/png', 21442],
    ['AppIcon.appiconset/icon_256x256@2x.png', 'image/png', 71204],
    ['AppIcon.appiconset/icon_512x512@2x.png', 'image/png', 241182],
  ],
};

function wbSha(path) {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i += 1) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let out = '';
  let x = h;
  for (let i = 0; i < 4; i += 1) {
    out += x.toString(16).padStart(8, '0');
    x = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  }
  return out.slice(0, 32);
}

function wbManifestFiles(enabledTargets) {
  const rows = [];
  enabledTargets.forEach((target) => {
    (WB_MANIFEST[target] || []).forEach(([path, format, bytes]) => {
      rows.push({ target, path, format, bytes, sha: wbSha(`${target}/${path}`) });
    });
  });
  return rows;
}

const WB_PRESETS = [
  { id: 'mineral-slide', name: { en: 'Mineral Slide', zh: '矿物滑移' }, version: 'v3', fingerprint: 'b41f…c92a' },
  { id: 'ink-field', name: { en: 'Ink Field', zh: '墨色场' }, version: 'v5', fingerprint: '7d02…e184' },
];

const WB_CATALOG_ICONS = [
  { id: 'compass', collection: 'Tabler', category: 'openSource' },
  { id: 'bolt', collection: 'Tabler', category: 'openSource' },
  { id: 'leaf', collection: 'Tabler', category: 'openSource' },
  { id: 'camera', collection: 'Tabler', category: 'openSource' },
  { id: 'globe', collection: 'Tabler', category: 'openSource' },
  { id: 'layers', collection: 'Tabler', category: 'openSource' },
];

// Canonical default recipe from the deployed model: scale 48/66, padding 0,
// trim off, effect none; background solid #0b6bd3 (App default color).
const WB_RECIPE_DEFAULT = {
  scale: 73,
  posX: 0,
  posY: 0,
  padding: 0,
  trim: false,
  effect: 'none',
  bgKind: 'solid',
  colorA: '#0b6bd3',
  alphaA: 100,
  colorB: '#0b3a80',
  alphaB: 100,
  angle: 165,
  bgFit: 'cover',
  fgColor: '#111418',
};

function wbScenarioLabelKey(id) {
  return `scenario.${id.replace(/-(\w)/g, (m, c) => c.toUpperCase())}`;
}

Object.assign(window, {
  wbMakeTranslator,
  WB_TARGETS,
  WB_SCOPES,
  WB_SCENARIOS,
  WB_MANIFEST,
  wbManifestFiles,
  WB_PRESETS,
  WB_CATALOG_ICONS,
  WB_RECIPE_DEFAULT,
  wbScenarioLabelKey,
});
