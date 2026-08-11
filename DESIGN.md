---
version: "1.1"
name: "Icon — Calibrated Gallery"
status: "project design source of truth"
last_updated: "2026-08-09"
description: "An Apple-influenced, artifact-first workbench for compiling and validating Android, iOS, and Web app icon assets. The icon preview is the exhibit; UI chrome recedes into precise surfaces, hairlines, and one Compiler Blue."
reference:
  - "/Users/dapeng/design/getdesign-design-md/DESIGN-apple.md"
product_contract:
  - "PLAN.md"
---

# Icon Design System

本文件是 Icon 项目的视觉与交互事实源。产品范围、平台合同、数据模型和发布门禁以
PLAN.md 为准；本文件负责把这些合同翻译为可实现的界面规则。发生冲突时，先遵守
PLAN.md，再修改本文件，不允许由运行时缓存、旧截图或临时样机反向覆盖两者。

参考 Apple 的产品优先、单一动作色、克制层级、材质与动效原则，但不复制 Apple 的
品牌、文案、图标、设备图、营销布局或专有素材。Workbench 的人类可见界面支持 English
与简体中文；machine ID、serialized contract、Artifact path、packaged file 与 copied diagnostics
保持 canonical English。本文使用中文描述规范。frontmatter 中的 reference
只记录设计来源，不是构建或运行时依赖。

## 0. 当前实现基线

完整实现账本与可变 Issue 状态以 PLAN 和 GitHub Issues tracker 为准；本节只保留会影响界面诚实性的必要摘要，防止把 domain core 或候选 target 误写成用户已可用能力。

| 层级 | 当前设计事实 |
|---|---|
| 已进入 Workbench | Icons/Image/Text/Examples Source tabs 与 Pasted SVG；Home Screen/Canvas、calibration guides、Scenario Gallery、A/B Compare、Layers；active-target Artifact Gallery；Manifest-backed Download Review；Icon Doctor/Fix 与 snapshot-bound Live Preflight；PNG Extras Bundle 双语 Workbench；Save/Open/Project Share；中英文 Display Locale；System/Light/Dark Appearance；command registry、shortcuts 与 Help。 |
| 当前限制 | Text UI 仍是 1–12 个 U+0020–U+007E 字符；#109 的 lazy Enabled Target coordinator 已存在，但 Artifact Gallery 的 App 表面只完整覆盖 active target；Project Share 仍缺真实支持设备证据；PNG Extras 仍缺显式 Cancel/focus 和有 authority 的 maximum-request performance 验收，状态见 PLAN。 |
| 有核心但无完整表面 | Unicode grapheme policy、Recipe Preset catalog/diff/apply-by-value domain、Extras SVG eligibility/serializer core，以及 Windows candidate compiler。它们不能显示成已完成入口、Supported Target 或可下载能力。 |
| Windows Reserved Target | macOS 是 default-off 的正式 AppIcon Target Slice：显式启用后进入 Target rail、Scenario/Artifact Gallery、Doctor 与 Download。Windows Win32 是唯一仍只可作为候选/保留状态出现在内部事实中的 Target，用户不可启用。 |
| 仍未交付 | 完整 Unicode Registered Font authoring、Recipe Preset UI/lifecycle、PNG Extras 的显式 Cancel/focus 与 maximum-request performance 闭合、WebP Extras、完整 SVG/combined Extras、所有 Enabled Targets Gallery、一个新的 Windows Supported Target 与跨能力收口。 |
| 发布语言 | 当前产品只能显示 Web Technical Preview。Public MVP 必须等待 future fresh candidate 的完整 qualification；历史证据、部署可访问或自动测试通过都不能改变该标签。 |

## 1. 视觉主题与氛围

### 1.1 核心概念：Calibrated Gallery

Icon 是“校准展台”，不是营销站，也不是通用图形编辑器。

- Gallery：图标预览是界面中唯一的视觉主角，像产品陈列在干净展台上。
- Calibrated：安全区、平台遮罩、尺寸、状态和 Doctor 诊断必须像仪器读数一样可信。
- Workbench：用户在同一工作台完成输入、调整、诊断、保存和原子导出，不经过营销首页。
- Local-first：素材默认不离开浏览器。离线、恢复与更新状态必须清楚，但不制造焦虑。

一句话记忆点：

> 一个被安静界面包围、带平台校准线的实时图标展台。

### 1.2 三秒功能契约

用户在三秒内必须看懂四件事：

1. 当前 Source 是什么，空项目时从哪里 Upload。
2. Android、iOS、Web 哪些目标已启用，当前正在预览哪个目标。
3. 图标在真实平台遮罩与 safe zone 中如何呈现。
4. Icon Doctor 是否允许 Download；Download 永远作用于全部已启用目标。

首次进入直接显示上传空态，主操作为 Upload，次操作为 Try a sample。样例必须明确标注，
不能让用户误以为它是自己的可交付项目。

### 1.3 Apple DNA 的项目化改写

| Apple 参考动作 | 本项目采用值 | 项目化改写 |
|---|---:|---|
| 单一 Action Blue | 改写为 Compiler Blue：#0B6BD3；暗底链接 #58A9FF | 保留单一动作色原则，不照搬 Apple 品牌色 |
| Parchment canvas | 改写为暖中性 #F4F4F2 | 用作工作区底色，让白色 Inspector 与 Preview surface 自然分层 |
| Near-black ink | 改写为 #20221F | 代替纯黑，与项目暖中性基底配套 |
| SF 式紧凑标题 | 600 字重，英文标题轻微负字距 | 只用于英文；中文禁止负字距 |
| 8 / 18 / pill 圆角 | 8px utility、18px modal/empty state、999px primary action | 不让所有控件都变成胶囊 |
| Frosted sub-nav | 88% surface + saturate(180%) blur(20px) | 只用于顶栏、移动 Download rail 和浮层，不铺满普通面板 |
| 单一 product shadow | 改写为 rgba(32,34,31,.20) 0 16px 38px -8px | 只给预览中的图标资产，不复刻 Apple 原值 |
| Active scale | 参考 0.95，工作台收敛为 0.97 | 保留按压感，避免高频控件跳动过大 |

### 1.4 设计拨杆

- 视觉冒险度：5 / 10。熟悉、克制，但用校准展台建立记忆点。
- 动效强度：4 / 10。只为反馈、连续性和状态变化服务。
- 信息密度：7 / 10。预览区低噪声，Inspector 与 Doctor 高密度但可扫描。

### 1.5 焦点顺序

1. 当前图标预览。
2. 阻断导出的 Doctor Error。
3. 唯一主动作 Download。
4. 当前编辑属性。
5. 次要文件、主题和帮助动作。

同一视口不得出现第二个与 Download 等权重的蓝色实心按钮。

### 1.6 明暗模式

- 首次访问跟随 prefers-color-scheme；用户选择持久化。
- Light 与 Dark 是同一设计系统的等价表达，不是两个产品。
- App theme 与 PreviewContext 独立。预览深色 Home Screen 时必须持续显示
  “Preview · Dark”之类的上下文标签，不能让用户误以为切换了 App theme。

### 1.7 产品交付与发布资格语言

- 工作台对外状态固定使用 **Web Technical Preview**；“limited release”只能作为补充描述，不能代替主标签。
- Product MVP 的用户可感知改进可以持续进入 Web Technical Preview，不等待 Public MVP Release Qualification。
- **Public MVP** 只用于同一冻结候选通过 PLAN 全部原生、真实浏览器、真人、用户任务和目标设备证据之后；线上可访问、自动化通过或历史证据都不能触发该文案。
- 发布资格缺口放在公共信息 footer 或发布说明中，不得变成遮挡 Source、Preview、Doctor 或 Download 的首屏主流程阻断。
- 产品变更导致资格候选失效时，只更新诚实状态；界面不得把“需要新候选”表达为用户不能继续使用 Web Technical Preview。
- Square、Squircle、Circle、Home Screen 和 Canvas 都是预览上下文；不暗示其像素级覆盖
  所有 OEM 或真实设备。

## 2. 色板与角色

### 2.1 Light theme

| Token | Value | Role |
|---|---|---|
| color-canvas | #F4F4F2 | 页面与工作区底色 |
| color-surface | #FFFFFF | Inspector、Doctor、顶栏的主 surface |
| color-surface-raised | #FAFAF8 | 选项、popover、空态内层 |
| color-surface-sunken | #E9EAE7 | 画布外场、禁用槽位、轨道 |
| color-ink | #20221F | 标题和高强调正文 |
| color-text | rgba(32,34,31,.88) | 默认正文 |
| color-text-secondary | rgba(32,34,31,.64) | 辅助说明和 metadata |
| color-text-tertiary | rgba(32,34,31,.46) | 非关键占位与禁用解释 |
| color-hairline | rgba(32,34,31,.12) | 面板分隔、输入边框 |
| color-hairline-strong | rgba(32,34,31,.22) | hover、选中前的结构边界 |
| color-action | #0B6BD3 | Compiler Blue：链接、主按钮、选中与 focus |
| color-action-hover | #075EBB | 细指针 hover；不可作为第二品牌色 |
| color-action-soft | rgba(11,107,211,.10) | 选中底、focus 外圈、信息背景 |

### 2.2 Dark theme

暗色模式不用纯黑背景，也不用纯白正文。

| Token | Value | Role |
|---|---|---|
| color-canvas | #171816 | 页面与工作区底色 |
| color-surface | #20211F | Inspector、Doctor、顶栏 |
| color-surface-raised | #2B2D29 | popover、选中项、输入 |
| color-surface-sunken | #11120F | 画布外场 |
| color-ink | rgba(255,255,255,.92) | 标题 |
| color-text | rgba(255,255,255,.85) | 默认正文；暗底目标对比度至少 7:1 |
| color-text-secondary | rgba(255,255,255,.62) | 辅助说明 |
| color-text-tertiary | rgba(255,255,255,.46) | 禁用与占位 |
| color-hairline | rgba(255,255,255,.14) | 面板分隔、输入边框 |
| color-hairline-strong | rgba(255,255,255,.24) | hover 与结构强调 |
| color-action | #58A9FF | 暗底 Compiler Blue：文本链接、选中与 focus |
| color-action-fill | #0B6BD3 | 暗色主题实心主按钮 |
| color-action-soft | rgba(88,169,255,.16) | 选中底、信息背景 |

### 2.3 语义色

语义色不进入品牌层级；它们必须同时配合图标、标题和可读文案，不能只靠颜色传达。

| Role | Light | Dark | Use |
|---|---|---|---|
| Success | #248A3D | #30D158 | 规则通过、目标 Ready |
| Warning | #A74B00 | #FF9F0A | 启发式风险、需确认 |
| Error | #D70015 | #FF8A84 | 确定性错误、阻断 Download；暗底对比度不低于 7:1 |
| Info | #0B6BD3 | #58A9FF | 集成建议、更新信息 |

### 2.4 颜色纪律

- 可点击 = Compiler Blue；不可点击的装饰、标题和数据不得随意变蓝。
- Success 绿不能承担“继续”或“下载”的按钮语义。
- Warning 与 Error 只在存在真实风险时出现，禁止用大面积红橙制造紧迫感。
- 不使用装饰性 CSS 渐变、紫蓝光晕、霓虹外发光或渐变标题。
- 用户资产可以拥有任意颜色；UI 不应与资产争色。
- safe zone、mask 和测量辅助线默认使用 Compiler Blue 的 55%–72% alpha；在复杂资产上增加
  1px 反差描边，而不是切换成第二个品牌色。
- 所有文本、边框、控件和语义状态至少满足 WCAG 2.2 AA；暗色中文正文按 7:1 设防。
- ::selection 使用 color-action-soft 背景与 color-ink 前景。

## 3. 排版规则

### 3.1 字体族

UI 英文与数字：

**font-ui** = -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable",
"Segoe UI", sans-serif

展示标题：

**font-display** = -apple-system, BlinkMacSystemFont, "SF Pro Display",
"Segoe UI Variable Display", "Segoe UI", sans-serif

技术读数：

**font-mono** = "SF Mono", "Cascadia Code", "Cascadia Mono", ui-monospace, monospace

规则：

- 不打包或分发 SF Pro；在 Apple 平台使用系统已有字体，在其他平台走系统 fallback。
- UI 字体与用户 Text source 的字体完全隔离。Text source 只能使用经过许可与覆盖校验的内置字体，
  不得把系统 UI 字体当作渲染回退。
- Text source 字体以延迟同源静态资产读取；同一会话同一字体只加载一次，界面不得请求第三方字体。
  干净项目依赖其内嵌 canonical PNG；未缓存字体的离线状态与预缓存由离线切片显式呈现。
- 文件路径、hash、尺寸、百分比、规则 ID 和时间使用 font-mono 或 tabular-nums。
- MVP 不依赖远程字体，确保首次完整加载后离线界面不漂移。

未来中文本地化：

**font-cjk** = -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
"Microsoft YaHei", "Noto Sans SC", sans-serif

中文正文 400，标题与强调 500 或 600；行高不低于 1.7；禁止斜体、伪粗体和负字距。

### 3.2 字阶

| Token | Desktop | Mobile | Weight | Line height | Use |
|---|---:|---:|---:|---:|---|
| type-display | 32px | 28px | 600 | 1.13 | 上传空态、只读恢复主标题 |
| type-title | 22px | 20px | 600 | 1.2 | 页面或浮层标题 |
| type-heading | 17px | 17px | 600 | 1.3 | Inspector、Doctor section |
| type-body-lg | 17px | 17px | 400 | 1.47 | 重要说明、空态说明 |
| type-body | 15px | 16px | 400 | 1.5 | 默认正文与移动输入 |
| type-control | 14px | 16px | 400 / 600 | 1.43 | 控件、按钮、标签 |
| type-caption | 12px | 13px | 400 / 600 | 1.4 | metadata、规则 ID、辅助标签 |
| type-micro | 11px | 12px | 400 / 600 | 1.4 | 仅限非关键技术读数 |

### 3.3 字距与数字

- 英文 display/title 可使用 -0.02em；17px heading 使用 -0.01em。
- 14px 以下不使用负字距。
- 中文始终 letter-spacing: 0；短创意标题也不靠压缩字距获得“Apple 感”。
- 所有数字比较、进度、尺寸和平台清单使用 font-variant-numeric: tabular-nums。
- 标题使用 text-wrap: balance；说明文本使用 text-wrap: pretty。
- 路径和 hash 可横向截断，但必须通过复制、tooltip 或展开动作获得完整内容。

### 3.4 文案语气

界面英文用短句、具体动词和明确后果：

- 主动作：Upload、Download、Save、Open、Cancel。
- 次动作：Try a sample、Customize、Reset to shared、Review warning、Fix。
- 错误格式：发生了什么 + 影响对象 + 下一步，例如：
  “The SVG contains an unsupported filter. Remove the filter and upload the file again.”
- 不写 Unknown error，不直接暴露异常堆栈，不用“magic”“effortless”“revolutionary”等营销词。
- 加载文案使用省略号字符，例如 “Validating…”。
- 项目名可以为空，不用错误态逼迫用户命名。

## 4. 组件样式

### 4.1 形状语法

| Token | Value | Use |
|---|---:|---|
| radius-none | 0 | 面板接缝、全宽进度轨 |
| radius-utility | 8px | 输入、菜单项、紧凑按钮、缩略图 |
| radius-control | 11px | segmented control、popover 内控件 |
| radius-container | 18px | 上传空态、modal、移动 sheet |
| radius-pill | 999px | Download、primary CTA、状态 chip、搜索 |
| radius-round | 50% | 纯图标圆形按钮、颜色 swatch |

不得为每个矩形都加圆角。相邻面板以 surface 变化和 hairline 分组，不使用“卡片汤”。

### 4.2 Button

**Primary**

- 仅用于当前页面唯一主动作：工作台为 Download，空项目为 Upload。
- 高度 44px，水平 padding 20px，radius-pill。
- Light / Dark fill：#0B6BD3 / white；fine-pointer hover：#075EBB / white。
- active：scale(.97)；focus-visible：2px Compiler Blue + 3px offset。
- 导出被 Error 阻断时按钮不可伪装成可点击；旁边或按钮下方必须说明阻断原因和 Fix 入口。

**Secondary**

- 白/深色 surface、1px hairline、radius-utility，文字使用 color-ink。
- 用于 Save、Open、Try a sample、Customize。
- 多个次动作优先进入 File 或 More 菜单，避免顶栏按钮堆积。

**Tertiary / text action**

- Compiler Blue 文字，无填充；最小 44px hit target。
- 用于 Replace、Reset to shared、Review warning、Show details。

**Destructive**

- 只有最终确认步骤使用 Error 色。
- 可撤销的 Disable target、Reset target、Reset to shared 不弹确认 modal；执行后 Toast 明确结果并提供 Undo。
- 不可逆操作才用确认 dialog。不得用 disabled 按钮隐藏解锁条件。

所有 icon-only button 必须有 aria-label。动作必须使用 button，导航必须使用 a。

### 4.3 App bar

- 桌面高度 52px，移动高度至少 52px，并适配 safe-area-inset-top。
- background 为 surface 的 88% alpha；backdrop-filter: saturate(180%) blur(20px)。
- 底部只有 1px hairline，无 box-shadow。
- 左：产品名；中：可空项目名与保存状态；右：Appearance、Display Locale、File actions（Save/Share/Open/Clear）、Undo/Redo、Help 与唯一 Download。
- 顶栏不复制 Apple global nav，不出现 Apple logo、设备图或营销导航。
- 离线、只读恢复、可用更新用顶栏下方的 full-width banner 表达，不挤进项目名。
- `Offline ready` 仅更新固定高度的 app-bar phase；不得在交互控件上方迟到插入成功 banner 并推动工作区。

### 4.4 Target rail

- Android、iOS、Web 默认全部 enabled。
- `macos` 是 default-off Supported Target，使用正式 AppIcon 交付；`windows-win32` 仍为 Reserved Target，不进入可交互 rail，也不能以 disabled option 暗示用户即将获得 Supported 输出。
- 每个 target item 包含平台名、enabled 状态、当前诊断摘要和是否存在 sparse override。
- activeTarget 只决定当前预览与编辑上下文；不得用视觉语言暗示 Download 只导出当前目标。
- active item 使用 Compiler Blue 文字、soft background 和 2px 内 focus ring；不使用左侧色条。
- Enable/Disable 使用 switch 或 checkbox 语义，保留覆盖。旁边文案明确：
  “Disabled targets are excluded from preview and Download.”
- Reset target 清除覆盖并进入 Undo；它不是 Disable。
- 移动端为横向 scroll-snap rail，当前 target 自动滚入视图；键盘与读屏顺序保持 DOM 顺序。

### 4.5 Source uploader 与空态

- 空项目直接进入工作台，不先显示营销 Hero。
- 上传区是一个 radius-container 的大 surface，明确列出 PNG、JPEG、静态 WebP、安全 SVG，
  以及 20 MB、8192px 和 50 MP 边界。
- Primary：Upload；Secondary：Try a sample；同时支持 drag/drop 与 paste。
- hover 只在 fine pointer 设备显示边框强化；拖入文件时用 Compiler Blue soft surface。
- 错误在上传区内联显示，说明文件、问题和下一步。拒绝文件时必须保留当前项目。
- Icons、Image、Text、Examples 是互斥 source mode，使用可访问 tabs；不混成四张同权卡片。Icons 提供 governed catalog search/category/results，来源、许可证、品牌标记和离线/缓存状态不能藏起。
- Pasted SVG 已通过独立验收；raw SVG text 使用与 SVG 文件一致的 safe-SVG 导入合同，拒绝时在 Source 表面显示错误并保留当前项目。
- Future AI 上线前不得在 MVP 留“Coming soon”按钮占位。

### 4.6 Inspector 与属性控件

Inspector 固定显示三类用户意图：

1. Source。
2. Foreground。
3. Background。

原则：

- section 之间用 spacing + hairline，不套独立卡片。
- 常用共享配方默认展开；高级 target/appearance override 用 Disclosure。
- 进入 Customize 后必须持续显示 “Customizing: Android / Adaptive” 与 Reset to shared。
- Reset to shared 先在当前 surface 展示变更摘要并立即执行，可 Undo；不弹阻塞 modal。
- Sliders 同时显示 label、实时值和可编辑数字输入；支持方向键与 Page Up/Down。
- 连续拖动从 pointer down 到 pointer up 合并成一个 Undo step。
- Color control 包含 swatch、可编辑值、alpha 状态和最近颜色；颜色本身不能是唯一状态信号。
- 输入在 blur 后校验，输入过程中不抢焦点；错误靠近字段并关联 aria-describedby。
- disabled、read-only、hidden 必须语义分开。只读恢复模式显示 read-only，不把整个界面染灰。
- 关键错误、Download 范围和隐私披露不得藏进 tooltip 或折叠区。

字段合同：

- Source / Image：文件摘要、Replace、原始与规范化尺寸；损坏、多帧、格式伪装或超限时整文件拒绝。
- Source / Icons：搜索、分类、结果选择、style 和可用 color control 都复用 canonical catalog service；选中摘要持续显示 provider、collection、variant、license/attribution 与 brand/trademark 提示。
- Source / Text：当前输入明确标注 1–12 个 U+0020–U+007E 字符。Text 与 Font 使用单列原生表单，草稿通过明确的 Use Text / Update Text 操作原子编译并提交；一次成功 Apply 对应一次 Undo，失败保留当前有效 Source。12 款内置字体的选项继续使用 UI 字体显示，不用目标字体制造假预览。
- Source / Text 的 Unicode grapheme、weight 与 letter-spacing 控件只有在实际 font-bound shaping 和完整 lifecycle 关闭后才能替换当前 ASCII 表面；现有 grapheme policy module 本身不构成 UI 交付。
- Source / Text 状态：空输入显示版本化字符边界；检查/编译时使用局部 `aria-busy`；缺字、字体完整性或 outline/raster 失败以内联 Error 关联字段，且不得移动焦点。系统字体、CSS font、`FontFace` 与 Canvas `fillText` 不参与 Source 渲染。
- 已提交 Text 摘要显示原文、字体名与 glyph 数；项目保存 intent 与内嵌 canonical bitmap。历史项目即使字体 registry 已更新仍按内嵌资产预览和导出，只有再次编辑文字或字体时才要求精确字体版本可用。
- Source / Examples：Image 与 Examples 使用可访问 tabs；少量 Sample 来自带版本与完整性校验的 CC0 registry，选择后仍经同一安全 path-only SVG importer。项目嵌入规范化资产并保留 sample 身份，不依赖运行时 registry 还原画面。
- Foreground：Scale、X、Y、Padding、显式 Trim；Trim 只移除透明边缘。Raster 与 safe SVG 使用方向修正后的 canonical RGBA 非零 alpha bounds；path-only SVG 使用锁定 PathKit 在根 `viewBox` 内求得的 canonical filled-region bounds。没有可见填充区域时 Trim 明确不可用，不得回退到整个 `viewBox` 猜测内容。
- Foreground effects：None、Drop Shadow、Cast Shadow、Score；Score 不显示虚构参数。
- Monochrome：默认保留彩色资产；单色化必须由用户主动开启。
- Background：Solid Color、Linear Gradient、Background Image；图片包含 cover / contain 与 position。
  Linear Gradient 是用户资产能力，不是 UI 装饰背景，不受“界面禁装饰渐变”规则误伤。
- Target overrides：Android monochrome / Legacy shape / Play Store、Web maskable、Apple appearance
  都复用同一 Customize 与 sparse override 视觉语法。

#### Slice 3G Override interaction contract

- Target rail 的 active、enabled、diagnostic、override 是四个独立状态。active 使用独立 button，enabled 使用相邻 checkbox/switch；不得把交互控件嵌套进另一个 button。禁用目标保留覆盖并进入 Undo，至少保留一个 enabled target；若禁用当前 active target，焦点与 active 一起移动到下一个 enabled target。
- 选择 target 只改变 SessionState 和 Preview，不自动创建覆盖。默认属性面板持续编辑 shared recipe；只有显式 Customize 才进入目标、appearance 或 subconfig scope。
- Customize 面板持续显示 `Customizing: <target> / <scope>`。控件显示解析后的有效值；继承字段标记 Inherited，首次修改该字段才创建 sparse patch。Foreground 按字段稀疏；Background 是判别联合，首次修改时复制完整 background intent，避免跨 Solid / Linear / Image 产生无效半合并。
- Reset to shared 删除当前 scope 的 patch，并在 surface 内显示将清除的字段摘要；立即执行、可 Undo、不弹 modal。Reset target 清除该 target 的 base、appearance 与全部 subconfig patch；Disable target 不清除任何 patch。
- 解析顺序固定为 shared recipe → target recipe → appearance/subconfig recipe。Android monochrome 只开放 effect-free foreground framing；Web maskable 与 Play Store 只开放 scale、position 和 background；平台 safe zone、mask、alpha/color policy 与系统 shadow 永远来自 fixture/PreviewContext，不成为 override 字段。
- ≥1180px 完整展开 Customize；900–1179px 使用同一内容的 disclosure。<900px 不编辑高级 override，但 target rail 仍允许 active/enabled 操作，并显示 `N custom scopes preserved · edit on desktop`；orientation、Save/Open 与 recovery 不得丢失这些字段。
- 当前 Slice 4 已让 Android base/monochrome/Legacy/Play Store、iOS Any 与显式启用的 Dark/Tinted、Web regular/maskable 影响真实产物。disabled appearance 的预览必须明确标为 Not delivered，不能让 Download 或 Passed 暗示它已交付。
- 键盘进入/退出 Customize 后焦点留在触发 button 或 context heading；Reset 后回到 Customize button。读屏摘要必须同时读出 target 名、active/enabled、诊断级别、override 数量与当前 preview-only 状态。

### 4.7 Preview stage

Preview stage 是界面唯一视觉焦点。

- 外场使用 color-surface-sunken，内场按 Home Screen 或 Canvas context 渲染。
- 图标资产是唯一允许使用 product shadow 的元素。
- 默认 Home Screen；可切换 Canvas。context switch 是 preview-only，不写入配方。
- Safe zone、mask、中心线和尺寸标注按需覆盖；辅助线保持 1px，不盖住资产关键细节。
- Square、Squircle、Circle 标签必须包含 Preview 语义。
- Material You、Launcher mask、Web maskable safe zone 与 iOS 系统呈现建议都必须明确标为预览；iOS Dark/Tinted scope canvas 预览真实 appearance 配方，是否进入交付由显式 enabled 状态决定。
- 参数改变后立即更新低分辨率预览；不做会掩盖像素变化的 crossfade 或 morph。
- path-only SVG 在 Preview、raster 导出和 VectorDrawable 中都使用同一 canonical float32 根 `viewBox` bounds 做 framing 与裁剪；图形完全填满该 bounds 时，Trim 开关必须是严格几何 no-op。
- Loading 只覆盖正在重算的局部，保留上一帧预览并显示非阻塞 progress indicator。
- A/B Compare 与 Layers 只在对应桌面断点出现；A/B Compare 没有需要移动端保留的项目数据。
- 无资产时复用 Source uploader 空态，不显示空心设备框。

#### 4.7.1 A/B Compare

- 只在 `≥1180px`、存在有效可编辑项目且当前不 busy 时，在 Preview 标题区显示原生 button `Compare`。空 Source、只读项目与更窄布局不显示入口；进入后焦点保留在原控件位置，并用 polite 状态说明 Baseline 已捕获。
- 激活后 Preview stage 原位扩展为等宽两列，左侧 heading 为 `A · Baseline`，右侧为 `B · Current`；不新增第三侧栏、modal 或独立编辑器。每个 pane 的可访问名称同时包含 A/B、target、scope、scene 与 `Delivered` / `Preview only` 状态。
- A 与 B 共享现有 target、scope、Home Screen / Canvas 和 Calibration guides 控件。每侧各有同一完整 scene wrapper、canonical 512×512 surface 与自身 guide overlay；相同 context 的 guide legend、平台变化和非认证说明在双列下方只出现一次。
- 现有属性、Customize、target enabled 与 iOS appearance enabled 控件只编辑 B；A 不获得 pointer、键盘或表单编辑入口。切换 Preview Context 立即同步重绘两侧，不从 A 或当前 pane 派生 Download scope。
- 激活后的标题区只增加 `Update baseline` 与 `Exit compare`。前者用当前 B 刷新整个 A；当两份 ProjectDocument 相同时禁用，并在 stage 内持续显示 `No project changes since baseline`。后者丢弃 A 并把焦点返还给 `Compare`。不显示 Restore、Apply、Promote、Swap、差异热图或数值分数。
- Source 替换、Open、Clear 或有效宽度降到 `1180px` 以下时直接退出，并丢弃 Baseline；不跨重新进入、刷新或断点恢复。Save 保持 A/B 打开但只保存 B；Doctor、warning review 与 Download 只消费 B，A 始终是非权威视觉参照。
- A/B 开启、退出、scene/context/guides 切换和 Update baseline 都不得触发 dirty、history、recovery、Doctor 失效或 artifact 变化。固定时钟验收必须证明 Compare 前后 formal project、recovery、Doctor JSON、artifact pixels/hashes 与 raw ZIP bytes 完全不变。
- 两侧像素变化立即呈现，不 crossfade、morph 或动画布局尺寸；reduced motion 下同样直接切换。Compare、Update baseline、Exit compare 的 hit target 至少 44px，键盘顺序按标题控件 → A → B → 共用说明，visible focus 不依赖颜色或 shadow。

### 4.8 Segmented control、tabs 与 disclosure

- 2–4 个互斥视图使用 segmented control，例如 Home Screen / Canvas。
- Icons / Image / Text / Examples 使用 tabs；tab 支持方向键、Home、End。
- Android / iOS / Web target rail 不同时充当 enabled 控件和 tab；启用状态与 active 状态必须分开。
- Advanced、Customize 和平台细项使用 disclosure；Error 不能因 disclosure 收起而消失。
- selected surface 使用 1px hairline + Compiler Blue focus，不依赖 shadow。

### 4.9 Icon Doctor

Icon Doctor 是持久区域，不是导出后才出现的 modal。

结构：

- Summary：Error、Warning、Info 数量，以及全部 enabled targets 的总状态。
- Group：按 target 和 rule 分组。
- Item：severity icon、短标题、影响对象、明确下一步、rule ID / source details。
- Action：Fix 返回具体属性；Review warning 打开确认与说明；Copy diagnostics 不含素材与配方。

行为：

- Error 是可重复规则证明的阻断错误；Download 不产生 ZIP。
- Warning 是启发式风险；用户确认后才可导出，并记录到同一 Delivery Compilation Attempt。
- Info 不要求确认。
- 视觉 warning 不得自动修改配方；Fix 必须先回到 Preview。
- 过滤、展开和选中状态按实例管理，不能用一个全局布尔量控制全部条目。
- Doctor 为空时显示 “All enabled targets are ready.”，并列出已检查的目标，不只放绿色图标。
- 尚未对当前不可变项目快照完成校验时保持中性 “Ready to validate”；只有最近一次同一快照的完整导出通过后才显示绿色 Passed，失败、取消和配方变化都不能沿用旧绿灯。
- Doctor 必须显示当前 foreground effect intent，并明确 monochrome 使用 effect-free 派生；平台输出因效果从 vector 转为 raster 时仍要逐层显示实际格式与校验结果。
- 无结果、规则不可用、permission、error 必须与真正的零诊断区分。
- 更新后规则变化时展示 structured diff，要求用户确认；旧 runtime cache 不能覆盖当前 fixture。
- Live Preflight 已通过独立验收；它必须明确显示 `Partial` 与 snapshot identity，只投影 canonical Doctor rules；完整 Icon Doctor 仍是唯一 Download-readiness authority，普通 `Ready to validate` 状态不得冒充 Live Preflight。

### 4.10 Download、Download Review 与 Delivery Compilation Attempt

- Download 是唯一蓝色实心动作，始终表示全部 enabled targets。
- 点击后冻结 ProjectDocument、enabled targets 与 dependency identities，创建一个 immutable Delivery Compilation Attempt 并锁定编辑。
- 底部出现 64px frosted progress rail，按平台与 render / encode / validate / package 显示真实阶段。
- 已知进度使用 progress bar；未知阶段使用 indicator，禁止伪造百分比。
- 导出期间唯一可用动作是 Cancel。
- Cancel、任一 target Error、encode、package 或最终校验失败都销毁全部 staging artifacts。
- 失败后自动展开相关 Doctor group，并提供 Fix；不提供 partial ZIP。
- Download Review 随 attempt 展示 intermediate Manifest revisions，按 Enabled Target 呈现 pending/failed/ready、真实 path/format/byte/hash 和固定 Doctor envelope；不预测文件，也不允许编辑或选择部分交付。
- Review 的 tree selection 只改变检查。只有 final all-ready Manifest 才启用确认；用户显式确认后 finalize 同一个 attempt，不重新 render 或建立第二份清单；ZIP 复开校验完成才触发一次浏览器下载。
- Artifact Gallery 使用该 attempt 的真实 compiled bytes。当前表面只完整覆盖 active target；所有 Enabled Targets 的独立验收完成前，不能用 tab/rail 假装它们都已准备。
- Scenario Gallery 继续与 Artifact Gallery 分开：前者是 fixture-backed contextual simulation，后者是 compiled evidence；二者都不是 official-toolchain 或 device certification。
- 下载完成后用 Toast 告知文件名和覆盖目标。
- Export progress 使用 aria-live polite；失败与完成要把焦点移动到对应状态标题，Cancel 后返还 Download。

### 4.11 Dialog、popover、sheet 与 Toast

- Modal 仅用于真正需要阻断确认的操作、AI 首次发送披露或无法在原位完成的复杂任务。
- Reset to shared、Disable target 和可 Undo 的动作不得用 modal。
- Modal 打开后 focus trap，Esc 关闭，关闭后返还触发元素；遮罩点击行为必须明确。
- Popover 从触发源的 transform-origin 出现；modal 保持 center origin。
- 移动端复杂属性使用 bottom sheet 时必须支持直接拖动、pointer capture、速度交接和可中断回弹。
- Toast 位于视口底部安全区上方，3–5 秒消退，aria-live polite，可手动关闭；Undo Toast 在时限内保持可操作。
- 错误不能只存在于 Toast，必须在对应 surface 持久显示。

### 4.12 Save、Share、Open、恢复、离线与更新

- Save / Open 使用原生文件选择路径，状态文案明确为 .icon-project。
- Share 调用 canonical Save 一次，并把返回的同一组 `.icon-project` bytes 交给 system file sharing；unavailable 时回退 Save，rejected/cancelled/failed 时保留项目与显式下一步。不得出现 share URL、hosted project、loose JSON 或第二套 schema。
- 未保存修改时离开页面必须警告；自动恢复不能假装等同正式 Save。
- IndexedDB 不可用时显示 non-dismissible session banner：
  “Auto-recovery is unavailable. Save an .icon-project before leaving.”
- 只读恢复模式保留预览、摘要和资产提取；隐藏编辑与 Download，主动作变为 Save extracted assets。
- 常规更新使用 banner，不自动刷新。
- 更新前显示 snapshot → verify → activate 的真实进度；快照校验失败时要求先 Save project。
- 关键更新阻断 Download 时使用 persistent Error banner，但仍允许 Save、Open 和资产提取。
- Offline 是状态，不是风格。不要用云朵插画或网络动画占据主视觉。
- path-only SVG 的 `filledBounds` 是派生数据，不写入 `.icon-project`；Open 与 recovery 必须从内嵌 canonical SVG 重建。若项目任一共享或隐藏 target 配方仍保留 Trim，而新源没有可见填充区域，Open/Replace 原子失败并保留当前有效项目。
- PathKit JS/WASM 延迟加载但纳入首次完整加载后的离线缓存；WASM 加载或几何运算失败必须显示导入错误，不得转入 safe-SVG raster 路径掩盖失败。

### 4.13 Future AI source generator

AI 不进入 MVP。后续启用时遵守：

- 入口位于 Source 区，作为 Generate with AI 次动作，不与 Download 同级。
- 每个项目会话首次调用前用 disclosure dialog 逐项列出将发送的文本、颜色、target、配方参数、
  preview 和已有素材。
- 同意只对当前 project session 有效，不跨项目持久化，不后台自动调用。
- 生成结果作为新的可编辑 Image source 导入，并标记 “AI-generated source”。
- AI 只生成源图；不得用视觉文案暗示它负责平台尺寸、Asset Catalog、Adaptive XML、
  maskable、Doctor 或最终导出。
- 拒绝或调用失败必须保留原 Source 与全部编辑状态。
- AI 界面继续使用 Compiler Blue 与现有 surface，不引入“AI 紫色”、星光渐变或独立品牌视觉。

## 5. 布局原则

### 5.1 间距系统

结构使用 4px 基准：

| Token | Value | Use |
|---|---:|---|
| space-1 | 4px | icon / label 微间距 |
| space-2 | 8px | 紧凑控件内部 |
| space-3 | 12px | 字段组内 |
| space-4 | 16px | section 内常规间距 |
| space-5 | 20px | Inspector 横向 padding |
| space-6 | 24px | section 间距、modal padding |
| space-8 | 32px | 空态与主内容分组 |
| space-12 | 48px | 大型空态上下留白 |
| space-16 | 64px | 独立工作阶段与移动底部安全区 |

组内间距必须小于组间间距。不要用随机 13px、19px 修补结构；17px 只保留为排版字号，
不作为通用 spacing token。

### 5.2 Desktop workbench

1440 × 900 基准布局：

- App bar：52px。
- Workspace 占满 App bar 与系统状态条之外的剩余视口，宽度为带安全边距的流体布局，最大
  1440px；页面 body 不参与桌面工作区滚动。
- 两列 grid：clamp(400px, 32vw, 500px) Inspector + minmax(0, 1fr) Main；额外宽度优先交给
  Preview，而不是放大配置控件。
- Inspector 独立纵向滚动；Main 保持在首屏内，普通配置滚动不得带走 Live Preview。
- Main 使用两行：minmax(0, 1fr) Preview + auto Doctor。Doctor 默认只显示状态摘要与
  Download；Error、Warning 或用户操作可展开详情，详情在 Main 内独立滚动。
- Preview 内部以 icon 为中心，但 toolbar、target rail 和信息采用左对齐；A/B Compare 只在同一 Preview stage 内临时扩展为等宽双列。
- Doctor 展开状态是 UI preference，不进入 ProjectDocument 或 Undo history。
- File 收纳 Save / Open / Clear，Undo / Redo 保留为紧凑顶栏动作。Workbench 不显示营销式
  Hero；Web Technical Preview 标签与 Public MVP Release Qualification 状态移到配置区末尾的公共信息 footer。

不增加第三个永久侧栏。Layers 与高级 target override 可在 Main 的临时 panel 或 Inspector
上下文中出现；A/B Compare 只扩展 Main 中现有 Preview stage，保持 PLAN 的两列工作台合同。

### 5.3 空项目

- 仍显示完整 App bar 与轻量 target rail，让用户知道输出范围。
- Main 中心是一块最大 680px 宽的上传 surface，周围保留至少 48px 空气。
- Inspector 显示 Source 说明，不展示一列 disabled controls。
- Doctor 显示“等待 source 后检查 Android、iOS、Web”，不是绿色 Ready。

### 5.4 信息密度

- Preview stage 低密度：一个主图标、一组上下文控制、一套辅助线。
- Inspector 中密度：每屏 3–5 个字段组，section 可折叠但常用项默认可见。
- Doctor 高密度：使用紧凑 list 和分组，不用每条诊断一张 card。
- 规则、hash 和产物表格可展开；默认只显示解决问题所需内容。
- 列表超过 50 项时使用虚拟化或 content-visibility，不用无界 map。

### 5.5 对齐与网格

- App bar、Inspector、Preview toolbar 和 Doctor summary 共享 20px 水平基线。
- 控件 label 列与 value 列在同一 section 内对齐，不强迫跨 section 形成僵硬表格。
- 数字列右对齐，文本列左对齐。
- flex 文本子项必须 min-width: 0；文件名与路径用 ellipsis。
- 不使用左侧彩色竖线表示选中、推荐或 Error。

### 5.6 主要工作流布局

Entry → Progress → Result → Exception → Recovery → Exit 必须完整：

1. Entry：Upload / Open / Try a sample。
2. Progress：局部 normalization 与 preview loading。
3. Result：实时 Preview + Doctor。
4. Exception：内联输入错误或 Doctor group。
5. Recovery：Fix、Replace、Reset、Undo、只读提取。
6. Exit：Save project 或原子 Download。

## 6. 深度层级

### 6.1 Layer tokens

| Layer | z-index | Treatment |
|---|---:|---|
| Base canvas | 0 | color-canvas |
| Panels / stage | 1 | surface color + hairline |
| Sticky app/progress rail | 20 | translucent surface + blur + hairline |
| Popover / menu | 30 | opaque raised surface + hairline |
| Toast | 40 | near-black / light inverse surface |
| Modal / sheet | 50 | dim backdrop + opaque surface + hairline |

层级数值只用于建立顺序，不允许业务组件临时写 9999。

### 6.2 Elevation

- 普通 panel、card、button、input、text：无 box-shadow。
- Icon preview：允许唯一 product shadow，rgba(32,34,31,.20) 0 16px 38px -8px。
- Modal：依靠 dim backdrop、surface 与 hairline 分层；默认无投影。
- Popover：优先使用 1px hairline；只有与复杂 Preview 重叠且对比不足时，允许一层极弱的
  rgba(0,0,0,.14) 0 8px 30px，并视为例外。
- sticky app bar 与 export rail 使用 blur 表示悬浮，但必须提供不支持 backdrop-filter 时的
  95% opaque fallback。

### 6.3 Calibration material

安全区与测量系统是本项目的签名材质：

- 1px hairline 网格，正文区域透明度不超过 3%。
- 中心 crosshair 只在 Canvas / safe-zone context 出现。
- 尺寸 label 使用 font-mono、tabular-nums 和 surface-raised 底，避免穿透资产。
- platform mask 使用实线；safe zone 使用短虚线；用户可编辑边界使用带 handle 的 Compiler Blue。
- 辅助线不进入导出，也不在截图中冒充真实设备 UI。

## 7. Do’s / Don’ts

### Do

- 让 Preview 成为每个工作态的唯一视觉焦点。
- 用 Compiler Blue 统一链接、选中、focus 与唯一 primary action。
- 用 surface 色差、hairline 和 spacing 组织信息，只有真正需要 z 轴时才使用 container。
- 在每个 target 上同时表达 active、enabled、diagnostic 和 override 四种独立状态。
- 让 Error 文案包含对象、原因和下一步。
- 让 Download 始终明确表示全部 enabled targets。
- 在导出时显示真实平台和阶段，不用循环动画掩盖未知状态。
- 在 Light / Dark 中分别检查复杂彩色资产、纯白资产和近黑资产的边界。
- 保持 44 × 44px 最小目标、可见 focus 和完整键盘路径。
- 让 Save / Open、离线、恢复和更新文案区分正式文件与临时缓存。
- 使用原创场景包装与平台中性图形，不使用参考品牌素材。

### Don’t

- 不复制 Apple 官网的 global nav、营销 tile、文案、logo、设备图或摄影构图。
- 不用纯黑 #000000、装饰性渐变、紫色 AI 光晕、霓虹、玻璃拟态泛滥。
- 不给 card、button、heading 堆 shadow；Preview asset 之外默认无阴影。
- 不把每个 section 包成圆角 card，不做三等分卡片墙。
- 不用左侧色条表示选中、Error 或推荐。
- 不用颜色作为唯一状态，不用绿色按钮代替 Download。
- 不把 active target 等同于 Download scope。
- 不把 PreviewContext 静默写回 recipe，也不把 mask 烘焙进不该包含 mask 的资产。
- 不在 Error 时自动修图、自动 disable target 或生成 partial ZIP。
- 不用 tooltip 承载完成任务必需的信息。
- 不把 disabled、read-only 和 hidden 混为一种灰态。
- 不阻止 paste，不裸用 div/span 充当 button。
- 不使用 transition: all、ease-in、scale(0) 或超过 300ms 的常规 UI 动效。
- 不在高频键盘操作上播放入场动画。
- 不用运行时缓存、旧预览或 AI 输出覆盖 fixture 与 PLAN 合同。

## 8. 响应式行为

### 8.1 Breakpoints

| Range | Layout | Key behavior |
|---|---|---|
| ≥ 1180px | Full desktop | 328px Inspector + Main；Preview / Doctor 上下布局；完整 Customize、Layers、A/B Compare |
| 900–1179px | Compact desktop | 288px Inspector；toolbar 收纳次动作；Doctor 默认 180px；隐藏 A/B Compare |
| 768–899px | Tablet single-column | target rail → Preview → Properties → Doctor；隐藏 Layers / A/B Compare |
| 480–767px | Mobile | 单列、横向 target rail、sticky Download rail、section disclosure |
| 320–479px | Small mobile | 8px 外边距、全宽控件、简化 toolbar；不删减核心导入/诊断/导出能力 |

固定回归视口：360 × 640、390 × 844、768 × 1024、1440 × 900。

### 8.2 Mobile order

移动端 DOM 与视觉顺序：

1. App bar。
2. Target rail。
3. Preview stage。
4. Source / Foreground / Background properties。
5. Icon Doctor。
6. Sticky Download rail。

高级 override 与 Layers 只在桌面编辑；移动端必须读取、保留并用 summary 提示已有覆盖，
不能在 Save 时丢失。A/B Compare 是非持久化会话状态，不属于移动端需要保留的项目数据。

### 8.3 Touch 与输入

- 所有触控目标至少 44 × 44px；相邻目标间至少 8px。
- 移动 input、select、textarea 字号至少 16px，避免浏览器自动放大。
- 使用 touch-action: manipulation；拖拽时临时禁用文本选择。
- sticky rail padding 包含 env(safe-area-inset-bottom)。
- 不使用 user-scalable=no。
- Slider 在窄屏变为 label/value 一行、control 下一行；数字输入不被截断。

### 8.4 Preview scaling

- 图标预览在 360px 视口仍至少保留 180px 可视尺寸。
- 辅助 panel 不得覆盖图标；空间不足时将 overlay legend 移到 Preview 下方。
- Home Screen scene 使用比例缩放或移动 art direction，不横向裁掉 active icon。
- 复杂设备场景只作包装，不能使真实 icon 小于可检查尺寸。

### 8.5 Overflow 与长内容

- 项目名、文件名、规则标题按一行 ellipsis；重要错误正文允许换行。
- hash 默认缩写，提供 Copy full hash。
- target rail 可横向滚动，但页面本身不得出现横向 scrollbar。
- Modal 宽度 min(520px, calc(100vw - 32px))；内容过长时内部滚动并
  overscroll-behavior: contain。
- 本地化后按钮文案变长时优先扩大按钮或收纳次动作，主 Download 不换行。

### 8.6 Accessibility responsive checks

- 200% zoom 时仍可完成 Upload、编辑、Doctor 修复、Save 和 Download。
- 200% zoom 使有效布局低于 `1180px` 时退出 A/B Compare 并丢弃 Baseline；单预览主流程、焦点与页面无横向 overflow。
- 键盘顺序跟随可见顺序；响应式重排不使用破坏读屏顺序的 CSS order。
- screen reader 能读出 target 的 active / enabled / error / override 状态。
- orientation change 不丢当前字段焦点、未保存更改或 PreviewContext。

## 9. Motion 哲学

### 9.1 原则

动效服务三件事：确认输入、解释空间关系、表达真实状态。它不能装饰编译器，也不能遮蔽像素变化。

- 高频操作越频繁，动效越少。
- 键盘触发的 target、tab、Undo/Redo 和属性编辑不播放入场动画。
- Preview 参数改变立即重绘，不对图标形状做 tween、morph 或 crossfade。
- Export progress 只根据真实阶段变化，不制造“快完成了”的假节奏。
- 所有动效可中断；用户反向操作时从当前视觉值继续。

### 9.2 Motion tokens

| Token | Value | Use |
|---|---|---|
| motion-press | 120ms cubic-bezier(.23,1,.32,1) | button active scale |
| motion-color | 150ms ease | color、background、border-color |
| motion-popover | 180ms cubic-bezier(.23,1,.32,1) | popover / menu |
| motion-panel | 200ms cubic-bezier(.77,0,.175,1) | panel、disclosure、dialog |
| motion-toast-in | 200ms cubic-bezier(.23,1,.32,1) | toast enter |
| motion-toast-out | 140ms cubic-bezier(.23,1,.32,1) | toast exit |
| motion-spring | duration .4s, bounce 0–.2 | 只用于直接拖动 sheet 的释放 |

禁止 transition: all。只动画 transform 与 opacity；颜色变化可动画 color、background-color
和 border-color。不得动画 width、height、margin、padding、top 或 left。

### 9.3 Component motion

- Button：pointer down 立即 scale(.97)，release 回到 1；键盘激活只保留原生 pressed feedback。
- Popover：从触发源 origin 以 opacity 0 + translateY(4px) + scale(.98) 进入。
- Modal：中心 origin，opacity 0 + translateY(8px) + scale(.96) 进入；Esc 立即响应。
- Disclosure：内容高度变化优先使用可访问的 CSS grid rows 或无动画切换；不得用固定 max-height。
- Toast：从固定底部位置进入，退出更快；标签页隐藏时暂停自动消退。
- Appearance Preference change：直接切换 token，不做全页长时间 crossfade，避免掩盖 PreviewContext。
- Doctor item：新增诊断用短暂 background-color 提示，不位移整列。
- Export rail：从底部 translateY 进入；Cancel 后在 staging 清理完成前显示 “Canceling…”。
- Success：不播放烟花、彩屑或弹跳；一次轻量 check transition 足够。

hover 动效只写在 @media (hover: hover) and (pointer: fine) 中。

### 9.4 Reduced motion

prefers-reduced-motion: reduce 时：

- 移除位移、缩放、spring 和 stagger。
- 保留必要的颜色、focus 与进度状态变化，时长不超过 100ms。
- Preview、Doctor 和 Export 的信息量不得减少。
- 不用动画作为成功、Warning 或 Error 的唯一信号。

### 9.5 实现签名与交付门禁

每个正式页面至少落地以下五个项目签名细节：

1. Preview asset 专属 product shadow。
2. safe zone / mask / measurement 的校准线体系。
3. Compiler Blue 的统一 focus 与 selection。
4. frosted App bar 或 Export rail，且有 opaque fallback。
5. Icon Doctor 的真实 target / rule / recovery 信息。
6. 技术数字 tabular-nums，路径与 hash 使用 font-mono。
7. 品牌化 ::selection 与克制的 scrollbar。

实现顺序：

1. 先从本文件建立 CSS Variables 与组件 token。
2. 实现 Entry、Progress、Result、Exception、Recovery、Exit 全状态。
3. 第一轮在 1440 × 900、390 × 844 真实渲染截图。
4. 从艺术总监、工程师、甲方、读者四个视角各找至少一个问题。
5. 第二轮只修最弱的 3–5 处，再跑键盘、screen reader smoke、固定视口与对比度检查。

验收时必须证明：

- 三秒功能契约成立。
- Web Technical Preview 是当前主标签；Public MVP 只在 PLAN 资格合同完整通过后出现。
- 开放的 Public MVP 资格门禁不会禁用 Web Technical Preview 的正常产品工作流。
- Download 的视觉和行为范围与全部 enabled targets 一致。
- Error、Warning、Info、empty、loading、offline、read-only、update 和 success 状态完整。
- Light / Dark、reduced motion、200% zoom 和固定四视口可用。
- 页面没有横向溢出、重复 primary CTA、左侧强调色条、装饰渐变、无意义 shadow 或品牌挪用。
