# Icon：开发者级 App Icon 资产编译器产品与实施计划

> 日期：2026-08-09
> 版本：v2.2（权威性增量盘点版）
> 状态：产品与发布合同已冻结为两条独立路线。**Product MVP / Web Technical Preview** 可以持续交付和改善，不等待发布资格路线；**Public MVP Release Qualification** 仍要求同一冻结候选完成 Android、iOS、Web、真实浏览器、真人无障碍、用户任务和目标设备的全部证据。旧 #62/#65 macOS 资格路线已停止，不得阻断产品路线，也不得被解释为 Public MVP 已通过。对外冻结边界保持：当前线上 Web 仅为 **Web technical preview / limited release**。
> 项目目录：`/Users/dapeng/projects/icon`  
> 内部代号：`Icon`，不作为最终公开品牌

## 0. 文档权威性

本文是产品范围、平台输出、项目格式和发布门禁的单一事实源；所有实施、维护、交付和资格工作的实时 tracker 是完整 GitHub Issues 集合。#100 只负责其产品 program 与子票，不覆盖独立的 #84、#157 或 Public MVP Release Qualification 路线。文档与 tracker 发生账实冲突时必须对账，不能用 Issue 状态替代代码，也不能用已存在的候选代码替代 Supported Target 验收。旧版计划、访谈过程和运行时缓存均不能覆盖本文；实施任务可以拆分本文，但不得悄悄改变本文的硬合同。

实现细节若不改变产品范围、用户数据安全或发布承诺，由实现者按“最小、确定、可验证”原则决定，不再逐项发起产品访谈。只有无法合理推断且会改变硬合同的事项才重新请求决策。

## 1. 执行结论

本项目不是以视觉玩法为中心的 Logo 设计器，而是一个 **开发者级 App Icon 资产编译器与校验器**：用户带着已有 Logo、图形或短文本进入工具，建立一份共享配方，预览平台呈现方式，并一次生成可进入真实 Android、iOS 和 Web 项目的资产包。

产品采用 clean-room 独立实现：可以参考公开产品的一般交互模型，但不使用其生产代码、Logo、名称、文案、设备图或成套视觉表达，也不追求像素级复刻。

核心能力在浏览器本地完成，公开部署但代码仓库保持私有。MVP 不建设账号、数据库、云端项目库、图片上传服务、付费系统或生产分析埋点。

## 2. 不可妥协的产品合同

| 领域 | 硬合同 |
|---|---|
| MVP 完整性 | Android、iOS、Web 必须一起达到公共 MVP；单平台只能称技术预览 |
| 交付路线 | Product MVP 通过 Web Technical Preview 交付；只有 Android、iOS、Web 与全部资格证据在同一候选上闭合后，才可称 Public MVP |
| 默认项目 | 新项目默认启用 Android、iOS、Web，Android 为当前编辑目标 |
| 导出原子性 | Download 导出所有已启用目标；任一目标出现阻断错误则不生成任何 ZIP |
| 编辑模型 | 普通编辑修改共享配方；目标和 appearance 只保存稀疏覆盖 |
| 视觉变更 | 导出器不得静默改变用户像素；需要视觉修复时必须回到预览并取得明确操作 |
| 规范优先级 | 当前官方规范与本地版本化 fixture 优先于旧项目、参考产品和运行时缓存 |
| 可追溯性 | 每次导出记录应用、schema、规范 fixture、检查结果和产物 hash |
| 项目事实源 | `.icon-project` 是项目交换与长期保存的正式载体；IndexedDB 仅用于恢复 |
| 本地优先 | 首次成功加载后，核心应用、当前项目、已用素材和默认三目标导出可离线工作 |
| 浏览器支持 | 被声明支持的浏览器必须完整导出默认三目标，不允许只支持部分目标 |
| Raster/Vector | 栅格正确性始终是硬合同；满足明确白名单的场景还必须通过 VectorDrawable 门禁 |
| 隐私 | MVP 素材不离开浏览器；无自动错误上报或生产行为分析 |
| 发布证据 | 结构测试、固定渲染环境、真实工具链和用户任务验证共同决定发布，不凭肉眼判断 |

### 2.1 两条独立交付路线

| 路线 | 目标 | 依赖与声明边界 |
|---|---|---|
| Product MVP / Web Technical Preview | 让用户持续获得可用、可感知的浏览器工作台改进 | 只受当前产品变更自身的规格、测试、安全与 Web 交付质量约束；Public MVP 的原生、浏览器、真人和设备资格缺口对本路线明确为非阻断 |
| Public MVP Release Qualification | 判定一个冻结候选是否可以获得 Public MVP 声明 | 必须保持第 14 节和第 17.1 节的完整证据合同；任何开放门禁只阻断 Public MVP 声明，不阻断 Product MVP / Web Technical Preview 的交付与改进 |

两条路线共享产品合同，但不共享完成状态。产品变更可以使旧资格候选失效，并要求资格路线以后从当时的 clean `main` 冻结新候选；这不构成暂停产品路线的理由。Web Technical Preview 必须持续使用诚实的预览标签，不能把线上可访问、自动测试通过或历史候选证据写成 Public MVP 资格通过。

### 2.2 当前实施基线与剩余承诺

下表是以 `main` `1d553652166262036439aa6902c48ea97ee392f8` 为基线形成的本次实施对账快照；后续状态以对应 GitHub Issue 的新证据更新，而不是一律归入 #100。“Issue 已关闭”“存在 branch/候选模块”或“focused test 通过”都不能单独提升产品声明。

| 状态 | 当前事实 |
|---|---|
| Supported Targets | Android、iOS、Web；新项目默认全部启用。`macos` 与 `windows-win32` 也是 Supported，但新项目默认关闭；显式启用后进入 Preview、Delivery Compiler、Download Review、Artifact Gallery、Icon Doctor 和原子 Download，分别交付正式 AppIcon Asset Catalog 与正式 Win32 ICO/resource 交付。 |
| Reserved Targets | 当前无 Reserved Target。Windows Win32 的 candidate compiler、fixture、materializer 与验证 harness 已由 #125 官方工具链验收（WINDOWS_NATIVE_RUN_TERMINAL/v1.3 PASS）后晋级为 default-off Supported Target；历史 candidate fixture 仅作为候选边界保留。 |
| 已进入 Workbench | 中英文 Display Locale、System/Light/Dark Appearance、命令 registry 与快捷键帮助、Scenario Gallery、Manifest-backed Download Review、active-target Artifact Gallery、Project Share、A/B Compare、Layers、Icon Doctor Fix、snapshot-bound Live Preflight、Pasted SVG，以及 PNG Extras Bundle 双语 Workbench。 |
| 已有部分核心、尚未形成完整用户能力 | #109 的 lazy Enabled Target coordinator 已合入，但 App 表面仍只完整展示 active target；#116 的 Unicode grapheme policy；#117 的 preset catalog/diff/apply-by-value domain；#118 的 deterministic PNG compiler/service 与双语 Workbench 已存在，但显式 Cancel/focus 与 maximum-request performance authority 未闭合；#120 的 Extras SVG eligibility/serializer core；#122/#124 及后续合入的 macOS/Windows candidate infrastructure。 |
| 仍需闭合 | #84、#109、#114、#116–#121、#123、#125、#126，以及 triage 后继续保留的原始 backlog。#118 已提供 1–20 个唯一正方形 PNG 尺寸、inventory/provenance 与六类双语验证错误；PR #174 已关闭且未合入，因此 current `main` 仍缺显式 Cancel/focus，最大请求性能阈值也没有 authority。 |
| Tracker 对账 | #78 Layers、#111 Live Preflight 与 #115 Pasted SVG 的能力已在 `main`，三票均已 CLOSED。#109 仍为 `ready-for-agent`，#118 与 #157 为 `needs-info`，#100/#120/#121/#126 为 `needs-triage`。 |
| 发布状态 | Product MVP 核心链可作为 Web Technical Preview 使用；线上 Web Technical Preview（icon.namooca.com）由 `main` 部署到 Cloudflare Pages（项目 `icon`，生产分支 `main`），每次生产部署都记录来源 commit；#157 已建立该可追溯交付通道并关闭。Public MVP 的 fresh-candidate 全量资格是另一条独立路线，目前未获声明。 |

## 3. 用户目标与成功指标

### 3.1 核心用户任务

用户无需手工掌握 density、Asset Catalog、maskable safe zone 或 XML/JSON 结构，即可：

1. 从 governed Icons catalog 选择图标、上传已有 Logo/源图、输入短文本，或试用少量示例素材。
2. 调整前景构图、背景和确定性效果。
3. 在 Android、iOS、Web 的 Preview Context 与 Scenario Gallery 中检查安全区和外观，并在 Artifact Gallery 中检查真实 active-target 产物。
4. 处理 Icon Doctor 的阻断错误或确认启发式警告。
5. 在 Download Review 中检查 intermediate Manifest 状态，只确认 final all-ready file tree，再一次下载包含全部启用目标、集成说明和验证报告的原子 ZIP。
6. 保存或通过系统 file sharing 传递可完整往返的 `.icon-project`，以后继续编辑。

### 3.2 MVP 指标

| 指标 | 目标与证明方式 |
|---|---|
| 首次成功 | 桌面端从页面打开、使用统一标准素材，到下载有效默认三目标原子 ZIP，中位数不超过 3 分钟 |
| 用户验证 | 5–10 名目标用户使用测试方提供的统一标准资产完成任务；产品内置 Try a sample 或单目标导出不计成功 |
| 预览响应 | 普通参数变化到稳定预览 P95 不超过 300ms |
| 默认导出 | 近三年主流笔记本上默认三目标完整导出 P95 不超过 3 秒 |
| 输出结构 | Android、iOS、Web 资产契约测试 100% 通过 |
| 无障碍 | WCAG 2.2 AA 关键路径通过，完整键盘操作可用 |
| 稳定性 | 阻断级控制台错误为 0；恶意或损坏输入不能破坏当前项目 |

3 分钟指标仅约束桌面端。移动端有独立的功能、固定视口与性能验收，不用桌面时限替代。MVP 不使用生产分析埋点证明指标；性能由自动化基准证明，任务时间由观察式用户测试证明。

## 4. 范围边界

### 4.1 MVP 范围

#### 素材来源

- **Icons**：可搜索的 governed catalog，包含离线核心、固定版本开源集合、Emoji/Brands 分类与 Iconify discovery；选中后保存 canonical asset、来源与许可证信息，不把运行时目录当项目事实源。
- **Image**：本地选择、拖放、粘贴 PNG、JPEG、静态 WebP 或安全 SVG。
- **Text（当前）**：单行 1–12 个 U+0020–U+007E 字符，使用 12 款许可证已核对、版本锁定的内置字体。
- **Examples**：少量明确标为示例的内置矢量素材。

首次进入是空白上传态，主操作为上传素材，次操作为 Try a sample。样例不会让空白项目在用户不知情时变成可直接导出的默认作品。

当前 Text 保持单行短文本与 12 款内置字体；精确边界由下一段的 Slice 3F v1 合同固定。#116 的 Unicode 扩展同样要求所选 Registered Font 包含全部字形，字体未加载、缺字或 provenance 漂移时阻断提交，且不得使用系统字体或 Inter 静默回退。

Slice 3F v1 将输入冻结为 NFC 后 1–12 个 U+0020–U+007E Unicode 标量，拒绝首尾空格、控制字符、换行、combining mark、emoji 与双向文本。内置字体固定为 ABeeZee、Anton、Bungee、Crimson Text、DM Serif Display、Pacifico、Press Start 2P、Space Mono、UnifrakturCook、Righteous、Saira Stencil One、Rubik Mono One 的单一静态 style；字体字节、family/version/style、许可证、来源 commit 与 SHA-256 全部进入版本化 registry。

#116 承诺把当前 ASCII 边界扩展为 1–12 个 Unicode grapheme clusters、CJK 等受治理字形、Registered Font weights 与确定性 letter spacing。Current `main` 已包含 grapheme policy 核心，但 Workbench 仍使用上述 ASCII 校验，且实际 font-bound shaping 与完整生命周期未闭合；不得把该核心模块描述为用户已可用的 Unicode Text Source。

Text 只在一个版本锁定的 compiler seam 中读取内置字体、逐 code point 校验 cmap、应用固定 advance/kerning 并生成 outline，随后一次栅格化为透明 sRGB canonical PNG。ProjectDocument 同时保存可编辑 Text intent、font/registry/renderer provenance 与内嵌 bitmap；Preview、RenderPlan 和 Android/iOS/Web adapter 永远只消费该 bitmap。不得使用 `FontFace`、CSS font、Canvas `fillText`/`measureText` 或系统 fallback，Text/Monogram 固定不具备 VectorDrawable 资格。

字体文件是延迟加载、带内容 hash 的同源静态资产，不计入初始 JS gzip；每个应用会话首次编辑某款字体时最多读取一次，读取后先校验 SHA-256 再解析。不得请求第三方或跨域字体。已提交、恢复或打开的干净 Text 项目只使用内嵌 canonical PNG，不重新读取字体。Slice 5 的 Service Worker / 离线状态工作负责预缓存当前使用字体、标注未缓存字体，并在此后关闭完整离线 MVP 门禁；Slice 3F 不以把约 1.4 MiB TTF 内嵌进主 JS 冒充离线完成。

#### 前景与背景编辑

- 前景：等比缩放、X/Y 位置、统一 Padding、显式透明边缘 Trim。Raster 与 safe SVG 基于方向修正后的 canonical 8-bit alpha 非零包围盒；path-only SVG 基于锁定 Skia PathKit 在根 `viewBox` 内求得的 canonical filled-region bounds。Trim 只移除透明边缘，绝不裁掉可见填充，并保持原始长宽比；没有可见区域时禁用，不回退整个 `viewBox`。
- 不做任意裁剪、旋转、路径编辑或自动抠图；可以检测疑似背景并给出非阻断提示。
- 前景效果：None、Drop Shadow、Cast Shadow、Score。
- Score 是本项目独立定义的无参数效果：在前景可见范围的水平中心建立明暗分界，效果裁切到前景 alpha，形成“横向压痕”；混合参数进入版本化渲染 fixture，不复刻参考产品像素。
- 彩色图片默认保留原色；单色化必须由用户主动开启。
- 背景：Solid Color、Linear Gradient、本地 Background Image；支持 cover/contain 和位置。
- Mesh Gradient 与 12 种纹理是完整版本承诺，不进入 MVP。

#### 输出与通用能力

- Android：Legacy、Adaptive、Themed、round icon 和独立 Play Store 512 子配置。
- iOS：经当前 Xcode 验证的 AppIcon Asset Catalog，支持 Any 及用户显式启用的 Dark/Tinted 变体。
- Web：favicon、touch icon、普通 PWA icon、maskable icon 和可合并的 manifest `icons` 片段。
- `.icon-project` Save/Open/Project Share、恢复快照、会话内 Undo/Redo。
- 中英文 Display Locale、System/Light/Dark Appearance、桌面与移动响应式布局、命令快捷键与 Help。
- Scenario Gallery、active-target Artifact Gallery、Manifest-backed Download Review、Icon Doctor、原子 ZIP 与基础离线能力。

### 4.2 MVP 明确不做

- 账号、团队协作、云端素材或项目同步。
- 远程图片 URL、GIF、动画 WebP、APNG、HEIC、PSD。
- 背景移除或无治理的素材市场。
- 自定义字体上传、Mesh、纹理和通用图层编辑器。
- URL 配方分享；项目分享只使用 `.icon-project`。
- Badge 资产导出。系统通知 badge 以后只能作为 `PreviewContext` 模拟层。
- Apple Icon Composer 原生文件生成承诺。
- 当前 Supported Target 包含 opt-in 的 macOS 与 Windows Win32，但不包含 watchOS、tvOS 或 Android TV；其他平台仍延期。visionOS 不在已承诺路线中。
- AI 生成或任何需要上传当前素材的能力。

### 4.3 #100 后续已承诺闭环

以下承诺按依赖推进，但无阻塞且文件边界独立的 Issue 可以在不同 task/worktree 中并行。每一项仍由自己的 Issue 验收，不能用本表代替 tracker：

1. **交付检查闭环**：#111 已交付 canonical Icon Doctor Live Preflight 并关闭；#109 的 lazy Enabled Target coordinator 已合入，仍需补齐 App 表面的全部 Enabled Targets Gallery。
2. **受控创作与工作流**：#115 已交付经同一 safe-SVG 合同的 Pasted SVG 并关闭；#114 补真实支持设备 Share Sheet 证据；#116 完成 Unicode Text 与 Registered Fonts；#117 完成 preset diff、UI、Undo/Redo、recovery 与 Save/Open 生命周期。
3. **独立 Extras Compiler**：#118 已合入 deterministic PNG compiler/service、双语 Workbench 与六类请求错误，仍需闭合显式 Cancel/focus 和有 authority 的 maximum-request performance 验收；其关闭后 #119 与 #120 可并行补齐 deterministic WebP 和完整 SVG 闭环；#121 最后关闭三格式最大请求、archive bound、取消和性能合同。Extras 始终独立于平台 Delivery Manifest 与 Download。
4. **独立平台 Target Slices**：macOS Asset Catalog 与 Windows Win32 ICO/resource 交付均已以 default-off Supported Target 进入 Workbench；#125 的 UI integration slice 已合入。它们不与 watchOS/tvOS/Android TV 捆绑成一次批次。
5. **跨能力收口**：所有前置 Issue 关闭后，由 #126 做代表性的 real-build、offline、accessibility、performance 与 cross-browser 一致性验证；不把这些高成本门禁复制到每个普通 Issue。

#99 继续承载明确延期的通用创作能力，例如任意旋转/翻转、渐变与纹理扩展、任意 mask、badge、丰富文字布局和通用图层编辑器。它们只有经过独立 compiler-first 规格与子票后才进入交付；AI source generator、Apple layered Icon Composer、watchOS/tvOS/Android TV 等也保持 deferred，不属于 #100 当前闭环。

## 5. 交互与状态规则

### 5.1 共享配方与覆盖

- `activeTargetId` 只决定当前预览和编辑上下文，不改变 Download 范围。
- 普通模式始终编辑共享配方。
- 只有用户显式进入 Customize，才创建目标、appearance 或子配置的稀疏字段覆盖。
- Reset to shared 直接显示变更摘要并执行，不弹确认模态框；操作可 Undo。
- Android monochrome、Android Legacy shape、Play Store、Web maskable 和 Apple appearance 都使用同一稀疏覆盖机制。
- 解析顺序固定为 shared recipe → target recipe → appearance/subconfig recipe；Foreground 按字段继承，Background 作为完整判别联合替换。Adapter、Preview 和 validator 不得各自合并覆盖。
- Android Adaptive/monochrome/Legacy/round/Play Store、iOS Any 与显式启用的 Dark/Tinted、Web regular/maskable 均已进入当前 MVP Download 和 Doctor Passed 闭包；disabled appearance 继续只保留编辑意图，不计入 Download 或 Passed。
- Square、Squircle、Circle 是共享的系统遮罩预览上下文，不烘焙进 Android Adaptive 或 iOS 输出。
- Android Legacy 另有目标级形状，默认 round 资源使用 Circle。

### 5.2 目标生命周期

- 新项目默认启用三目标。
- 当前 registry 的 Supported Targets 是 Android、iOS、Web 与 default-off `macos`、`windows-win32`；无 Reserved Target。
- Remove target 实际为禁用：排除预览矩阵与导出，但保留该目标覆盖。
- Reset target 才清除其覆盖；该操作进入 Undo 历史。
- Download 总是处理全部启用目标；用户必须显式禁用目标，不能由导出器自动跳过。

### 5.3 Undo/Redo 与命名

- Undo/Redo 覆盖 source、配方、启用目标与稀疏覆盖等 ProjectDocument 编辑；主题、分栏宽度、Preview scene 与 A/B Compare 等 UI 状态不进入历史。
- 连续拖动从 pointer down 到 pointer up 合并成一个历史项。
- 项目名可空；首次上传后根据文件名提供建议，但不强制采用。
- 项目名只影响工程文件、ZIP 和报告名称；Android resource、iOS set 和 Web 文件名保持平台稳定值。

### 5.4 导出期间

- 点击 Download 后建立一个不可变 Delivery Compilation Attempt；准备期间锁定编辑，只允许 Cancel。
- 展示平台与阶段级进度，例如 render、encode、validate、package。
- Cancel 或任一阻断错误都销毁暂存产物，不提供部分 ZIP。
- Download Review 必须随 attempt 展示 intermediate Manifest revisions，包括真实的 pending、failed 与 ready 状态；只有 final all-ready Manifest 就绪后才允许用户确认并 finalize 同一个 attempt，不得重新渲染或生成第二份文件清单。

### 5.5 桌面与移动

- 桌面提供完整 Customize、Layers、A/B Compare 和高级目标覆盖。
- 移动端支持导入、共享编辑、预览、诊断、项目 Save/Open 和完整默认三目标导出。
- 高级覆盖、Layers 与 A/B Compare 仅桌面提供；移动端可读取并保留已有项目覆盖，但不保存临时比较基线。
- 固定回归视口：360×640、390×844、768×1024、1440×900；点击目标至少 44×44px，移动输入字号至少 16px。

### 5.6 UI shell 与视觉基线

- Workbench 的人类可见界面支持 English 与简体中文；machine ID、serialized contract、Artifact path、packaged file 和 copied diagnostics 保持 canonical English。
- Appearance Preference 支持 System、Light、Dark 并在本机持久化；System 持续跟随操作系统变化，同时支持 `prefers-reduced-motion`。Display Locale 与 Appearance 都不进入 Icon Project 或改变输出。
- 桌面采用两列工作台：左侧固定槽位编辑器，右侧预览与 Doctor；不设置阻挡首次任务的营销首页。
- 移动顺序为目标列表、预览、属性编辑；Download 始终是唯一高强调操作。
- 视觉使用自有、克制的工具型系统：实体面板、清晰边框、有限阴影与 150–200ms 短过渡；不使用参考产品品牌、设备图或成套视觉表达。
- 预览默认 Home Screen，可切换 Canvas；Layers 和 A/B Compare 仅完整桌面显示。系统外观模拟必须持续标记为 preview，不宣称覆盖所有 OEM 或真机像素。

## 6. 输入、安全与色彩合同

### 6.1 通用边界

- 单文件最大 20MB；宽或高不超过 8192px；总像素不超过 50MP。
- MIME、扩展名、文件签名和真实解码结果必须一致。
- 多帧 raster 一律拒绝，不固定抽取第一帧。
- 任何导入失败都保留当前有效素材和项目状态。

### 6.2 Raster

- 导入时应用方向修正，转换为 sRGB 工作副本并移除元数据。
- 广色域素材显示明确转换提示；MVP 不承诺 Display P3 输出。
- `.icon-project` 保存规范化工作副本，不保存原始 raster 字节。

### 6.3 SVG

安全导入白名单允许：`path`、基础几何、渐变、transform、`clipPath`、`mask` 及其必要的本地引用。

以下任一内容出现即拒绝整个文件：`text`、嵌入图片、`foreignObject`、filter、动画、脚本、事件属性、CSS、外部 URL、远程或不受支持引用。系统不得通过删除节点或属性来“修好”一个会改变视觉结果的 SVG；只允许语义不变的解析与规范化。

接受后的 SVG 保存为自包含、规范化副本，永不直接插入页面 DOM。

VectorDrawable 资格使用的 path-only 子集由锁定的 PathKit 1.0.0 先按 fill rule Simplify，再与根 `viewBox` 做 PathOps intersection；透明 paint、零面积 contour 和视口外填充不贡献 `filledBounds`。每 path 最多 256 个输入 geometry operations、整份 SVG 最多 512 个，Simplify 后每 path 最多 8192 个命令；loader、parse、Simplify、intersection、命令或 bounds 任一失败都原子拒绝导入，不转用 `viewBox` 或 safe-SVG fallback。`filledBounds` 在导入、Open 与 recovery 时重建，不进入 ProjectDocument schema。

### 6.4 VectorDrawable 资格

- VectorDrawable 使用比安全导入更窄且版本化的 path-only 白名单；eligibility 对每个 Android render job/artifact layer 判定为 `eligible` 或 `ineligible(reasonCode)`。
- 一旦分类为 `eligible`，serializer、结构校验、参考栅格化或 Android 构建任一步失败，当前原子导出立即 Error，并阻断发布；不得在失败后改判 raster。
- Text/Monogram 固定走 bitmap，不属于 vector 资格场景。
- 只有预先分类为 `ineligible(reasonCode)` 的 SVG、配方或 layer 才可透明回退 raster；`icon-doctor.json` 必须记录稳定的具体原因，不得只写“unsupported”。

### 6.5 许可证

- 依赖只接受 MIT、BSD、Apache-2.0、ISC 或明确兼容许可。
- 代码、字体、示例素材和预览素材全部进入 `THIRD_PARTY_NOTICES.md`。
- 设备/场景预览由本项目原创或使用明确可商用素材。

## 7. 渲染与配方模型

### 7.1 内部场景

从 MVP 起，渲染阶段使用有序 group/layer tree；用户界面与持久化文档仍保持 Source、Foreground、Background 等固定意图槽位，不开放通用图层编辑器。SceneTree 由这些意图和稀疏覆盖确定性派生，不作为第二份持久化事实源。

状态分为五个边界：

- `ProjectDocument`：`schemaVersion`、项目名、启用目标、source、foreground、background、目标/appearance/maskable/Play Store 稀疏覆盖、可选的 applied preset provenance，以及上次保存时的 spec baseline；不保存派生 SceneTree。
- `SessionState`：当前目标、PreviewContext、Display Locale、Appearance、UI 选择、Undo/Redo 栈，以及 A/B Compare 开启时的临时冻结基线。
- `Delivery Compilation Attempt`：不可变 ProjectDocument 与 dependency identity 快照、调度状态、实际 Artifact bytes、阶段进度，以及仅对当前快照和规则有效的警告确认。
- `Delivery Manifest revision`：一个 attempt 的唯一版本化文件清单，只记录已真实完成的 Artifact 与每个 target 的 pending/ready/failed 状态；最终 all-ready revision 是 Download 文件权威。
- `RecoverySnapshot`：IndexedDB 中对 ProjectDocument、素材 Blob 和恢复元数据的可丢弃快照。

Canvas、ImageBitmap、Object URL、preview data URL、Gallery 选择、compiler cache、Extras request 和 Extras output 不进入 ProjectDocument。警告确认绑定 immutable attempt identity 与 rule ID，只属于当前 Delivery Compilation Attempt；相关编辑、目标变化或规范变化后自动失效。

### 7.2 RenderPlan 与 PreviewContext

- `TargetRecipeResolver` 由平台 adapter 选择严格 scope，将 shared → target → appearance/subconfig 的稀疏覆盖归一化为完整 recipe；`SceneBuilder` 再为每个 job 生成唯一的 `RenderPlan/SceneTree`。RenderPlan 不识别平台 ID 或 sparse patch。
- `PreviewContext` 只描述 Launcher mask、Material You tint、Apple 背景/照明、系统通知 badge 等系统呈现模拟。
- PreviewContext 不得静默写回配方或改变导出像素。
- 预览与 raster 导出共享同一 Canvas backend，预览只改变分辨率和外部场景包装。
- Android VectorDrawable 由同一规范化 RenderPlan 的独立 backend 生成，并用参考 rasterization 与真实 Android 工具链验证语义等价；不得把 Canvas bitmap 包装成“向量输出”。
- path-only source 在 Canvas 与 VectorDrawable backend 都显式裁剪到根 SVG `viewBox`；Android path 坐标以可 round-trip 的 float32 精度序列化，允许科学计数法，不能把合法微小视口压成零面积。

#### 7.2.1 A/B Compare

- A/B Compare 只在有效、可编辑项目的完整桌面布局（`≥1180px`）提供。Preview 标题区的 `Compare` 是唯一入口；点击即把当前完整 ProjectDocument 冻结为 `A · Baseline`，`B · Current` 继续引用当前可编辑项目。
- A 与 B 等宽并排，并始终共享同一个 target、scope、Home Screen / Canvas scene 和 Calibration guides 选择。两侧各自渲染完整 scene 与各自的 fixture-backed guide overlay，共用一份图例、平台变化与非认证说明；不把 Home Screen / Canvas 重新解释为 A/B operands。
- A 是不可编辑的视觉参照，B 是唯一编辑权威。配方编辑、Undo/Redo 与 target / iOS appearance 交付开关只更新 B；两侧分别标明捕获时与当前的 `Delivered` 或 `Preview only` 状态。
- `Update baseline` 用当前完整 B 替换 A，不创建 history、dirty 或 recovery 变化；A 与 B 的 ProjectDocument 完全相同时禁用该动作并显示 `No project changes since baseline`。`Exit compare` 只丢弃 A；不提供 Apply、Restore、Promote、Swap、pixel diff、difference score 或 overlay-diff 算法。
- Choose / Drop / Paste、Text Apply、Sample、Open、Clear，或任何导致 source identity 改变的 Undo/Redo 都立即退出 A/B Compare。布局缩窄到 `1180px` 以下同样退出并丢弃基线；重新进入时重新捕获，不跨断点、刷新或重新挂载恢复。
- A/B Compare 不进入 ProjectDocument、Save/Open、Undo/Redo、dirty、RecoverySnapshot、Icon Doctor、Delivery Compilation Attempt、Delivery Manifest 或 ZIP。Save、Doctor 与 Download 始终只使用 B；Download 继续表示 B 中全部 enabled targets，而不是当前 pane 或 Preview Context。
- A/B Compare 不引入第三个永久侧栏，不持久化两个项目分支，也不构成平台/OEM/device 认证或 Public MVP Release Qualification 证据。

### 7.3 Android monochrome

- 默认从基础前景的 silhouette/geometry 自动派生，不包含 Drop Shadow、Cast Shadow、Score 等前景效果。
- 自动派生默认随导出包含；只有 Icon Doctor 发现细节、空洞或辨识风险时才要求用户确认。
- 用户可建立独立 monochrome 覆盖，且不污染彩色 foreground。

### 7.4 调度与性能

- 连续输入用 `requestAnimationFrame` 合并，每帧最多执行一次显示尺寸附近的低分辨率预览。
- IndexedDB 持久化、复杂 Doctor 检查和其他重任务使用独立 debounce，不以 150–250ms debounce 延迟视觉反馈。
- 完整分辨率仅在导出时生成；缓存按 recipe hash、尺寸和色彩空间精确失效。
- 先测量主线程阻塞，再决定是否把 raster backend 移入 Worker/OffscreenCanvas；不得为 Worker 复制第二套 raster 语义。此限制不影响独立的 Android Vector backend。
- 初始 JS gzip 目标小于 350KB，不计延迟加载字体和场景素材。

## 8. 平台输出合同

平台尺寸、alpha、XML/JSON 结构和 appearance 规则全部来自随代码发布的版本化 fixture，不散落在 UI 常量中。

### 8.1 Android

输出至少包含：

- Legacy `mipmap-mdpi` 到 `mipmap-xxxhdpi` PNG。
- `ic_launcher_round` 对应资源及 README 中的 Manifest `android:roundIcon` 示例。
- Adaptive foreground、background、monochrome 独立资源与按 API 版本限定的 XML。
- `play_store_512.png` 独立子配置。
- Android 集成 README；根级报告统一记录验证结果。

规则：

- Adaptive scene 使用 108×108dp 模型，中心 66×66dp 为默认安全区，外围 18dp 用于遮罩与系统动效。
- 前景允许超出 66dp；默认 fit 在安全区，超出时持续显示遮罩并发出强警告，不强制 clamp。
- monochrome 明确输出并被 XML 引用，不依赖 Android 16 QPR2 等系统的自动主题化兜底。
- foreground/background/monochrome 独立生成，不能从最终合成图反推。
- Launcher mask 与 Material You 调色只用于预览和诊断。
- Play Store icon 是与 APK launcher 分离的 512×512、sRGB、32-bit PNG 子配置，当前基线文件不超过 1024KB；不预制圆角和外部阴影，支持 scale/position/background 的稀疏覆盖。Play 商店动态 mask/shadow 只在 PreviewContext 中模拟，不写入 PNG。
- 所有 XML 引用必须存在，并通过解析器和最小 Android 工程构建。

### 8.2 iOS Asset Catalog（MVP）

输出至少包含 `AppIcon.appiconset/Contents.json`、对应 PNG、1024 master 和集成 README。

规则：

- 默认只生成 Any appearance；界面可以基于共享配方显示 Dark/Tinted 建议预览，但二者仅在用户显式启用或编辑后进入输出。
- Any、Dark、Tinted 都使用稀疏 appearance 覆盖，不复制整份配方。
- 不预切系统圆角；alpha 按每个 appearance 的当前官方规则分别校验，禁止使用一条全局“iOS 不得透明”规则。
- 当前 Xcode 能从单一 1024 图生成的内容不改变本产品的显式产物与验证合同。
- `Contents.json` 与全部文件在当前 Xcode 最小项目中构建通过，才能发布。

### 8.3 Apple modern handoff（MVP 后）

- 可编辑源模型为 Default、Dark、Mono；Clear/Tinted 与 Light/Dark 是 `PreviewContext`，不是额外 source appearance。
- 维持真实 background/group/layer 顺序，不能从 flattened 1024 PNG 反推。
- 只有公开、稳定且由当前 Xcode 验证的格式才能称原生 Icon Composer 文件。
- 没有稳定公开格式时，正式交付 `IconComposer-Handoff/`：有序 SVG/PNG 图层、appearance manifest、预览、hash 和导入说明；不逆向私有格式。
- 该里程碑只开放已验证的 iOS/iPadOS handoff；macOS Asset Catalog 由 #123 独立推进，不依赖该 handoff。watchOS 与 tvOS 仍延期。

### 8.4 Web

输出至少包含：

- `favicon.ico`（16×16、32×32）。
- `apple-touch-icon.png`（180×180）。
- `icon-192.png`、`icon-512.png`。
- `icon-192-maskable.png`、`icon-512-maskable.png`。
- 经过 schema 校验的 manifest `icons` JSON 片段和合并说明。

Maskable 使用独立的 scale/position/background 稀疏覆盖与 safe-zone 视图；当前 W3C 基线以图标中心、半径为尺寸 40% 的圆作为 safe zone，并写入 fixture。产品不编辑或生成用户的完整 PWA manifest。

### 8.5 macOS / Windows Win32 Supported Targets

- `macos`：按 ADR 0003 固定为完整多尺寸 AppIcon Asset Catalog。正式 fixture、正式 adapter、integration guidance 与验证 infrastructure 已形成 default-off Supported Target；历史 candidate compiler 与 fixture 仍仅供其明确候选边界使用。
- `windows-win32`：按 ADR 0002 固定为 closed multi-image ICO 与 Win32 resource integration。#125 的官方工具链验收（run 33624271678 PASS）后，正式 delivery fixture、正式 adapter、integration guidance 与验证 infrastructure 已形成 default-off Supported Target；历史 candidate compiler 与 fixture 仍仅供其明确候选边界使用。
- 两者默认关闭，旧项目迁移不得静默启用；一个平台的缺失工具链或失败不得弱化另一个平台的独立验收，也不得影响 Android/iOS/Web 的 Supported 状态。

## 9. Icon Doctor 与原子导出

### 9.1 诊断等级

- **Error**：由可重复规则证明的文件、结构、引用、尺寸、编码、缺字或平台合同错误；阻断导出。
- **Warning**：安全区、对比度、背景疑似未移除、monochrome 辨识度等启发式风险；用户确认后可导出。
- **Info**：集成和优化建议，不需要确认。

视觉警告不得自动修改配方。用户选择修复时先进入预览；继续导出时记录被确认的警告。

所有用户可见错误都必须说明：发生了什么、影响哪个目标或素材、下一步如何处理；不得只显示 `Unknown error` 或原始异常堆栈。

### 9.2 根级报告

ZIP 根目录只生成一份 `icon-doctor.json`，覆盖全部目标，至少记录：

- app version、project schema version、导出时间。
- fixture ID、规则版本、官方来源、核对日期和 fixture hash。
- 最终 Delivery Manifest identity，以及该 Manifest 产物清单与 hash 的只读兼容 projection。
- pass、warning、error、用户确认的 warning。
- VectorDrawable 资格与 raster fallback 的精确原因。

Delivery Manifest 是平台文件的唯一 inventory authority；`icon-doctor.json` 是固定的 package-envelope entry，不进入 Manifest 自身，也不得新增、删除或重命名平台文件。平台 README 只讲集成，不复制另一套诊断事实。

### 9.3 原子行为

- 导出先冻结 `ProjectDocument + enabledTargets + dependency identities` 为一个不可变 Delivery Compilation Attempt。active target 优先，其余 Enabled Targets 懒调度；每个完成结果只发布带真实 bytes/facts 的 immutable Manifest revision。
- Download Review 与 Artifact Gallery 只消费该 attempt 的 Manifest revision；Gallery selection 只改变检查，不能编辑、单文件下载或改变 Download。
- Intermediate Manifest revisions 可进入 Download Review，明确展示 pending、failed 与 ready；只有最终 all-ready Manifest 才能启用确认并进入 finalize。确认后同一 attempt 直接打包最终 Manifest entries 加一份 canonical Doctor envelope，不允许第二次 render 或重建文件清单。
- 任一启用目标失败时不生成 ZIP，并定位到平台、阶段、规则和修复入口。
- 取消或 stale attempt 会释放 Artifact buffers/Object URLs 并禁止晚到结果更新 Gallery、Doctor 或 Download，不留下可下载的中间文件。
- ZIP 生成后必须重新打开，逐项核对 entry closure、byte length、SHA-256、Manifest identity 与 Doctor report identity，再触发唯一一次下载。
- 用户可以修复错误后重新导出，也可显式禁用问题目标后重新导出；系统不得自行禁用，且禁用保留覆盖。
- 项目名只影响 ZIP 根名与报告显示；平台内部资源名不随项目名漂移。

### 9.4 检查表面与权威边界

- Download Review 展示当前 attempt 的真实 Manifest tree、target 状态、entry path/format/bytes/hash 和固定 Doctor envelope；它是 attempt 的只读状态与文件复核表面，不预测节点，且只在 final all-ready revision 上提供确认/finalize。
- Artifact Gallery 使用 Manifest 中的真实 compiled bytes，只读展示 appearance/path/status；不运行独立验证，不提供 per-file download，也不改变项目。Current `main` 已有同一 attempt 的 lazy Enabled Target coordinator，但 App 表面仍只完整交付 active target Gallery；#109 继续追踪该表面缺口。
- Scenario Gallery 使用 governed fixture-backed Preview Contexts，当前覆盖 Android Adaptive/Themed/Legacy/Play Store、iOS Any/Dark/Tinted 与 Web favicon/Apple Touch/regular PWA/maskable PWA。它是 contextual simulation，不是 Artifact、toolchain 或 device 证据。
- Live Preflight 已在 current `main` 交付并由已关闭的 #111 验收；它仍必须是 canonical Icon Doctor rules 的 declared partial subset，持续标为 partial/snapshot-bound，不替代完整 Icon Doctor 的 Download-readiness authority。

## 10. `.icon-project` 与本地恢复

### 10.1 文件格式

`.icon-project` 在 MVP 即提供，是 ZIP 容器，至少包含：

- `project.json`：schema、用户意图、目标与稀疏覆盖、素材引用，以及上次保存时使用的 fixture ID/version/hash。
- `assets/`：规范化 raster、自包含 SVG、已用内置素材副本。
- `notices/`：随项目需要保留的素材/字体许可信息。

MVP 内置字体项目只保存文本、内置 font ID、版本与 fingerprint，并持续提供匹配的已发布内置字体版本。未来启用自定义字体后，项目才条件性增加 `glyphs/`，保存已用 outline/position；不嵌入完整字体文件。

内置示例素材同时保存素材 ID、库版本和实际规范化 SVG。旧项目默认使用内嵌副本；升级素材必须由用户主动触发。

JSON 使用稳定键顺序，项目与产物 hash 使用 SHA-256。可复现合同是恢复用户意图、规范化素材和所用规范版本，不要求不同应用版本生成字节完全相同的 ZIP。

Project Share 只能调用 canonical Save 一次并把返回的同一组 `.icon-project` bytes 交给系统 file sharing。系统能力不可用时回退到 Save；拒绝、取消或失败不改变项目。它不产生 hosted project、share URL、recipe URL、loose JSON 或第二套项目 schema。#114 在 current `main` 已完成浏览器集成，但票据仍等待真实支持设备的 Share Sheet 成功、取消和接收文件重开证据。

### 10.2 版本兼容

- 所有正式公开的 schema 永久保留到当前版本的迁移链和 fixture。
- 老项目先在内存中迁移；原文件保持不变，用户明确 Save 后才写出新版本。
- 若无法无损迁移，进入只读恢复模式，可查看摘要并提取内嵌素材，不允许编辑、导出或覆盖保存。
- 旧应用打开更高 schema 版本时采用同一只读恢复策略，并提示更新应用。
- 不得忽略未知字段后继续保存。

### 10.3 规范升级

项目保留用户意图、素材与生成时使用的规范版本，但导出始终使用当前应用自带 fixture。若新规范改变产物，打开项目时展示结构化差异并要求用户确认；不提供“按过期规范继续导出”的隐式开关。

### 10.4 恢复边界

- IndexedDB 保存最近恢复快照、asset Blob 与 schema 信息，但不是长期事实源。
- localStorage 仅保存主题、分栏等 UI 偏好。
- IndexedDB 不可用时进入内存模式，并明确提示当前会话无法自动恢复。
- 存储不足时停止写入新资源，不删除旧恢复数据。
- 不实现 URL 配方序列化或远程分享；系统 Project Share 只传递 canonical `.icon-project` 文件 bytes。

## 11. 离线、更新与回滚

- 首次完整加载后，核心应用、当前工程、当前使用的字体/素材、Save/Open 和默认三目标导出必须离线可用。
- 不保证完整内置素材库已离线；未缓存资源必须可见标注且不可假装可用。
- 规范 fixture 随代码版本发布；运行时不远程拉取或拼接规则。
- 常规更新只显示 banner，不自动刷新。
- 更新前冻结编辑，写入并回读校验 IndexedDB 恢复快照；校验成功才激活新 Service Worker 并刷新。
- 快照校验失败时停止刷新，要求用户先下载 `.icon-project`。
- 新版本启动后迁移恢复快照；迁移失败进入只读恢复，不丢弃素材。
- 在线发现关键规范或安全更新后，当前 app version 的导出阻断标记持久保存；离线不能绕过，直到完成更新。阻断期间仍允许 Save/Open 和素材提取。此前从未获知更新的离线缓存仍可按其内置 fixture 导出，并在报告留痕。
- 远程更新元数据只声明版本和严重级别，不携带平台规则。

## 12. 隐私、诊断与未来 AI

### 12.1 MVP

- 图片、SVG、工程和配方不离开浏览器。
- 无账号、邮箱门槛、第三方分析或自动错误上报。
- 提供用户主动触发的 Copy diagnostics；内容只包含应用/浏览器版本、规则 ID、错误码和阶段，不包含配方、文件名、素材或工程内容。
- 清除项目同时删除对应恢复资源。
- 公开站点提供隐私说明、第三方 notices 和官方规范来源；源代码仓库保持私有。

### 12.2 未来 AI source generator

- 只在用户明确点击生成时运行，把结果作为新的可编辑 Image source 导入。
- 默认可使用完整当前项目上下文，以提高风格与构图匹配度。
- 每个项目会话第一次调用前，逐项展示将发送的文本、颜色、平台目标、配方参数、预览和已有素材，并取得确认。
- 同意只对当前项目会话有效，不跨项目持久化，也不允许后台自动调用。
- AI 不负责平台尺寸、Asset Catalog、Adaptive XML、maskable、Icon Doctor 或最终导出。

## 13. 技术架构

### 13.1 数据流

```text
React Workbench
  -> project actions / history / presentation preferences
Icon Project schema 10 + sparse overrides
  -> TargetRecipeResolver (adapter interprets fixtures)
  -> RenderPlan / deterministic render backends
  -> platform adapters and materializers
Delivery Compiler
  -> immutable Delivery Compilation Attempt
  -> real Artifact bytes + immutable Delivery Manifest revisions
  -> Download Review / Artifact Gallery
  -> one final Icon Doctor report
  -> finalize the same attempt -> atomic ZIP -> reopen and verify
Extras Compiler (separate)
  -> its own bounded request, inventory, provenance, and Bundle
```

核心几何、项目 schema、渲染后端、平台适配、Delivery Compiler、Manifest 和校验不依赖 React。Fixture 拥有声明式尺寸、appearance、目录与诊断规则；平台 adapter 只解释 fixture、构造 render jobs 和产物，不能成为第二份规则事实源。Delivery Manifest 是平台文件清单权威；Doctor projection、Review、Gallery 或 ZIP plan 都不得复制另一份 inventory。Extras Compiler 可以复用 RenderPlan 和低层 encoder，但不能返回或修改 Delivery Manifest。

### 13.2 技术选择

- React、TypeScript、Vite；CSS Modules + CSS Variables。
- Canvas 2D 为统一 raster 路径；安全 SVG 由解析后的内部几何渲染。
- Skia PathKit 1.0.0 / BSD-3-Clause 作为 path-only filled-region 与 PathOps 权威，以延迟 WASM 加载；生产构建验证其锁定字节、SHA-256、正确 MIME、Service Worker precache、CSP 与公开 notices。
- 固定版本 `fflate` 生成项目、交付与 Extras ZIP；每个正式包在交付前重新打开并校验闭包与 hash。
- Vitest 负责单元/结构测试，Playwright 负责 Chromium/Firefox/WebKit 引擎的交互回归；真实 Safari、iOS Safari 和各浏览器精确版本由发布矩阵另行留证。
- Vite Service Worker 生态提供基础离线与版本化更新。
- Cloudflare Pages 静态部署；无需运行时业务后端。

### 13.3 建议目录

```text
src/
  app/                 # React shell、路由、更新 UI
  editor/              # 固定槽位编辑器
  preview/             # PreviewContext 与场景包装
  core/
    model/             # schema、migration、undo
    scene/             # ordered group/layer tree
    render/            # RenderPlan、raster backend 与共享渲染语义
    geometry/
    effects/
    import/
    persistence/
  platforms/
    android/           # adapter 与 VectorDrawable backend
    ios/
    web/
  export/              # Delivery Compiler、Manifest、Extras、progress 与 atomic staging
  diagnostics/
  styles/
fixtures/
  platform-specs/
  artifact-contracts/
  recipes/
  sample-projects/
tests/
  unit/
  golden/
  artifacts/
  e2e/
  toolchains/
tasks/
  todo.md
  lessons.md
```

### 13.4 Fixture 边界

- **规范 fixture**：记录 `ruleId`、适用条件、确定性/启发式分类、severity、`sourceUrl`、原文定位、`checkedAt`、`platformVersion`、`fixtureVersion`、`supersedes` 和 hash。
- **产物 contract fixture**：记录目录、文件名、尺寸、色彩/alpha、引用关系以及 XML/JSON/manifest schema。
- UI、adapter 和 validator 只能通过 fixture API 读取平台常量，不各自复制数值。
- 根报告记录实际使用的 spec、renderer 和 artifact contract 版本。

## 14. 测试与发布证据

本节是 **Public MVP Release Qualification** 的证据合同，不是 Product MVP / Web Technical Preview 的路线前置条件。产品路线仍须对每次产品变更运行与风险相称的自动化、可访问性和 Web 交付验证；只有 Public MVP 声明才要求本节所有原生、浏览器、真人、用户任务和目标设备证据在同一冻结候选上闭合。

### 14.0 分层验证预算

- 普通产品 Issue 只做 focused RED/GREEN、affected tests、targeted lint/typecheck、一次 fresh Standards + Spec review，以及一次 PR CI。
- 普通 Issue 不运行 full E2E、golden、performance、native/device、deployment 或 release-evidence 门禁；只有对应 Issue 明确改变该合同，或 candidate/qualification 工作显式要求时才运行。
- 不为降低耗时而删除仍验证有效外部行为的回归测试。只有已经证明绑定旧文件结构、与当前产品合同无关的 stale contract 才随所属 Issue 删除或迁移。
- #126 可以聚合 #100 的代表性高成本跨能力验证；Public MVP Qualification 必须从 fresh candidate 运行第 14.2–14.5 节和第 17.1 节要求的完整证据，不能复用普通 PR 的窄绿灯。

具体命令分层以 `docs/agents/verification.md` 为执行准则。

### 14.1 自动合同覆盖范围（按变更影响选择）

以下是仓库应持续拥有的合同覆盖，不表示每个普通 Issue 都要重跑全部项目：

- 几何、安全区、contain/cover、scale/position、Trim。
- sRGB 转换、alpha、渐变、effects、monochrome 派生。
- schema 校验、全历史迁移、只读恢复、Undo 边界。
- Android XML/VectorDrawable、iOS Contents.json、ICO、PNG 和 ZIP 结构。
- 原子导出的不可变快照、两阶段提交、报告 hash、警告确认；分别注入后目标失败、编码失败、打包失败、报告 hash 不一致和各阶段取消。
- 恶意 SVG、多帧 raster、损坏与超限文件。

### 14.2 黄金图策略

- 像素黄金图只由 `npm run test:golden` 执行；`tests/golden/canonical-render.v1.json` 精确冻结 canonical OS/build、架构、Playwright/Chromium build、1280×720、DPR 1、Light、sRGB 与 source hash，任一漂移都失败而不是自动重写。
- 其他受支持浏览器只做结构、几何边界、关键像素采样和 smoke/E2E，不把字体抗锯齿差异误报为产品回归。
- Bitmap Preview backing RGBA 与 512px 导出由同一 RenderPlan/RasterBackend 产生；canonical gate 以 `maxChannelDelta = 0` 和同一 RGBA SHA-256 证明完全一致，并逐一验证 28 个确定性非报告产物。
- eligible VectorDrawable 参考栅格化必须由 Android 权威工具链与同一 RenderPlan 的 canonical raster 比较；浏览器 golden 不解释 XML，也不建立 JS oracle。
- Score、shadow、maskable、Android masks、Apple appearance 等均有固定 fixture。

### 14.3 浏览器与无障碍

- 支持桌面 Chrome、Safari、Firefox、Edge 的最新两个稳定版，以及当前 iOS Safari。
- 发布报告冻结并记录实际测试版本。
- 矩阵中的每个浏览器都必须完成默认三目标 Save/Open、离线与原子导出 E2E。
- Playwright WebKit 只能提供快速回归，不能替代真实 Safari 与真实 iOS Safari 的发布证据。
- accessible name、radio/segmented control 语义、对比度、键盘导航、focus ring、reduced motion 全部进入门禁。

候选冻结前必须先解析并持久化一份可审计的官方浏览器发布计划，候选身份绑定该计划的精确文件 bytes、hash 与 `planId`。当前 plan identity 使用 `icon-browser-release-plan/v3`：所有 authority 仍完整保存 raw URL、response bytes 与 SHA-256；Chrome 只将严格解析的完整 macOS Stable version catalog 投影进语义身份，Firefox product-details 只将严格验证且用于稳定选择的 `LATEST_FIREFOX_VERSION` 与 `LAST_RELEASE_DATE` 投影进语义身份，Edge、Firefox stability history 与 Safari 继续使用 whole raw SHA。任何 identity 公式变化必须升级顶层格式，不得按新公式重解释历史 plan ID；执行前、执行后与 evidence commit 前都必须重新解析官方来源并 fail closed。

### 14.4 真实工具链

真实工具链测试脚本化、可重复并保留证据，但不要求每个 PR 都启动 Emulator 或 Xcode。以下情况必须手动触发：平台 fixture 变化、对应适配器变化、候选发布。

- Android：最小工程构建，验证 adaptive/round/monochrome 引用、VectorDrawable 和 themed icon；保存 Emulator/Launcher 证据。
- iOS：当前 Xcode 最小工程构建并验证 Asset Catalog；modern handoff 阶段再验证 Icon Composer 工作流。
- Web：最小 PWA 合并 manifest fragment，验证 favicon、touch、regular 与 maskable icon。

Android runner 已包含 API 37.0 Gradle/AAPT2、候选 ZIP 绑定的 canonical RGBA sidecar、`Drawable.draw(Canvas)` 参考栅格、APK 安装与 `MAIN/LAUNCHER` Activity 证据链。只有全部阶段通过才可记为 `passed`；缺 JDK、SDK、AVD、sidecar 或真实运行结果必须记为 `unavailable`，Activity 内资源呈现也不得冒充 OEM Launcher 网格效果。

候选发布必须通过 `release:native:android` / `release:native:ios` 绑定 release-candidate ID。标准入口在调用者没有显式提供 CLI/env ID 时验证并绑定仓库当前 verified candidate；显式输入仍必须与当前 verified candidate 精确匹配。运行器在生成产品 ZIP 前、原生消费前和运行结束后重新校验仓库候选，并在每一种最终状态的 `run.json` 中记录 candidate ID 与输入 ZIP SHA-256；源码漂移必须覆盖原本的 pass/unavailable 结果并以完整性失败退出。普通 `toolchain:*` 命令只供开发回归，不能单独成为候选发布证据。

原生运行结束后必须通过 `release:evidence:native` 将 `.tmp` 事实提升为候选绑定、哈希持久记录。记录器交叉校验 run、materialization、结构预检、环境、命令、闭合集合、fixture/contract 与 ZIP 身份，并在候选和 manifest 均未变化时原子提交。`unavailable` 只能形成部分证据；单平台必须由对应权威 `passed` 关闭，三平台组合另需 Android、iOS 与当前 Web 证据齐全，shared rendering 另需 Android framework reference raster 与当前 bitmap/cross-browser 证据齐全。

任何平台规范变化必须在同一次变更中更新 fixture、适配器、Doctor、README、测试与真实工具链证据。

### 14.5 发布工作树独占所有权

每个发布工作树在一次候选写窗口内必须恰好有一个 active executor。窗口从首次持久化 browser release plan 或冻结 candidate 两者中先发生的动作开始，持续到 final evidence commit 完成，或 terminal failure cleanup 完成；只有终止动作已经完成、该 executor 拥有的全部命令均已停止且工作树确认 idle，所有权窗口才结束。等待 approval 的 task 仍是 active executor，其 pending 或 running command 仍是 live writer，不能被视为已经让出所有权。

如果 Commander 要代做 approval-gated mutation，或改由 successor executor 继续同一工作树，必须先 interrupt 或 archive 原 task，并确认它 idle 且没有 pending/running command；完成该确认后，Commander 或 successor 才能执行任何写操作。旧 owner 的 stale approval 或 command 不得与 successor executor 共存。

Read-only observer 可以检查文件、状态和日志，但不得运行会修改 candidate、browser release plan、manifest、runtime output、evidence、Git state 或 resource lifecycle 的命令。不同 Issue 必须继续使用不同 task 与 worktree，不得共享同一个候选发布工作树。

## 15. 实施切片与当前执行图

在第一个切片完成前不承诺 17–23 天或其他日历排期。范围与质量门槛固定；完成切片后根据实测吞吐重新估算。

#100 已经是 parent specification，#101–#126 已经是带依赖边的 tracer-bullet tickets；不得重新运行 `/to-spec` 或 `/to-tickets` 复制同一计划。当前执行规则如下：

1. 账本/文档对账与只读信息收集可在独立 task/worktree 中并行；#84 与 #157 的 Issue 工作必须先分别取得对应的 triage 结论或缺失信息 authority，方可派发。
2. #111 与 #115 已交付并关闭，不再属于 runnable frontier。只有标记为 `ready-for-agent` 的 Issue 才可自动派发；当前 #109 可继续执行。标记为 `needs-triage`、`needs-info` 或 `ready-for-human` 的 #116、#117、#118、#123/#125，必须先分别取得 triage 结论、缺失信息或人工 authority，不能仅凭依赖已满足进入执行。获得相应 authority 后，文件所有权不重叠的工作可以并行；任何触及 `App.tsx` 的实现仍须服从同一时刻单写者约束，Supported Target registry 与最终 Workbench 集成也保持单写者收口。
3. #118 仍为 `needs-info`；#119 与当前 `needs-triage` 的 #120 必须等待 #118 关闭，之后可以并行；当前 `needs-triage` 的 #121 必须再等待 #119/#120 完整关闭。#123 与 #125 可以独立获得各自 Supported Target 资格；当前 `needs-triage` 的 #100/#126 必须在所有要求的能力 Issue 真正完成后再收口。
4. canonical main 合并、部署、candidate freeze 与最终 release evidence 始终由一个 active executor 严格串行；Public MVP Qualification 独立排期，且不作为普通产品 Issue 的前置。

下面 Slice 0–4 描述已形成当前 Product MVP 核心的纵向演进合同；它们不是剩余 Issue 清单。Slice 5 仍是 Public MVP Release Qualification，必须在未来 fresh candidate 上重新证明。

### Slice 0：规范与骨架

1. 初始化 React/TypeScript/Vite、lint、Vitest、Playwright 和许可证台账  
   → verify：生产构建与空白 E2E 在全部开发环境通过。
2. 建立 Android、iOS、Web fixture 与来源记录  
   → verify：UI 和适配器不包含重复平台尺寸常量。
3. 建立 toolchain 最小工程和证据目录  
   → verify：空白或官方样例资产可由脚本构建。

### Slice 1：第一条真实交付链

路径：**安全 path-only SVG → shared recipe → 最小 Android/iOS/Web 产物 → validator → 原子 ZIP**。

1. 建立 TargetRecipeResolver、SceneBuilder、RenderPlan、三平台最小适配器和 staging export  
   → verify：一个 fixture 在三平台都有可解析产物。
2. 完成 eligible SVG → VectorDrawable 路径  
   → verify：最小 Android 工程成功构建，失败会阻断切片。
3. 输出根级 `icon-doctor.json`  
   → verify：fixture/hash/产物清单与 ZIP 实际内容一致。
4. 注入任一平台失败  
   → verify：不产生部分 ZIP，错误定位到平台和规则。

### Slice 2：安全输入与项目往返

1. 实现 raster/SVG 输入边界和 sRGB 工作副本  
   → verify：安全 fixture 接受，危险/多帧/超限 fixture 原子拒绝。
2. 实现 `.icon-project` Save/Open、asset embedding、迁移与只读恢复  
   → verify：最老公开 schema 到当前版本均有回归 fixture。
3. 实现 IndexedDB 恢复与 Undo/Redo  
   → verify：刷新和连续拖动历史边界正确，缓存损坏不覆盖正式项目。

### Slice 3：完整共享编辑体验

1. 实现 Image/Text/Examples、framing、三类背景和四种 effects  
   → verify：固定 recipes 在 canonical 环境通过黄金图。
2. 实现目标、appearance 与子配置的稀疏覆盖  
   → verify：共享更新传播，覆盖隔离，reset 可 Undo。
3. 实现 PreviewContext、Android masks/themed、Web safe zone、MVP Any/Dark/Tinted 建议预览  
   → verify：切换模拟上下文不会改变导出配方。

### Slice 4：三平台完整合同与 Icon Doctor

1. 补齐 Android Legacy/round/Adaptive/monochrome/Play Store  
   → verify：结构、VectorDrawable、XML 与真实工程闭环通过。
2. 补齐 iOS Any/Dark/Tinted Asset Catalog  
   → verify：当前 Xcode 构建无资产结构错误。
3. 补齐 Web regular/maskable/ICO/manifest fragment  
   → verify：最小 PWA 合并并识别全部文件。
4. 实现错误/警告分级、进度、取消和原子打包  
   → verify：错误、确认警告、取消路径均不生成部分交付物。

### Slice 5：Public MVP Release Qualification

1. 完成桌面/移动关键流程和 WCAG 2.2 AA  
   → verify：固定视口、键盘和 screen-reader smoke 通过。
2. 完成基础离线、安全更新交接和恢复  
   → verify：首次加载后断网完成三目标导出；更新失败不丢工程。
3. 完成全部浏览器矩阵、性能与 5–10 人标准任务测试  
   → verify：第 3 节所有指标有可审计证据。
4. 完成隐私、notices、集成帮助与 Cloudflare Pages 线上验证  
   → verify：生产站点无阻断错误，下载物在真实项目再次通过。

只有 Slice 0–5 全部通过，才能称公共 MVP。Slice 0–4 的产品能力可以作为 Product MVP / Web Technical Preview 持续交付和改善；Slice 5 的 Public MVP Release Qualification 未完成时不得使用 Public MVP 声明。

## 16. 主要风险与处理

| 风险 | 处理 |
|---|---|
| 平台规范变化 | fixture 版本化；候选发布前核对官方来源；冲突即阻断对应发布 |
| Canvas/字体跨浏览器差异 | 单一 canonical 黄金图环境；其他浏览器验证结构和几何 |
| SVG 攻击与视觉变更 | 严格白名单；发现不支持内容时整文件拒绝，不做剥离修复 |
| 大图和批量导出卡顿 | 输入上限、rAF 预览、实测后再引入 Worker |
| Service Worker 旧缓存 | 版本化 cache、恢复快照回读、关键更新持久阻断、回滚演练 |
| Apple 原生格式不稳定 | 只使用公开格式；否则交付经验证的 handoff bundle |
| 浏览器能力不一致 | 受支持浏览器必须有兼容路径；做不到就不进入支持矩阵 |
| 扩展平台范围膨胀 | 当前 Supported Targets 为 Android、iOS、Web 与 default-off macOS、Windows Win32；新平台仍须通过完整 Target Slice 独立晋级，其他平台保持 deferred |
| 项目长期不可读 | 永久迁移链、内嵌关键素材、未知 schema 只读恢复 |
| AI 破坏隐私边界 | MVP 不接入；未来逐项披露发送内容并按项目会话授权 |

## 17. Definition of Done

### 17.0 Product MVP / Web Technical Preview

- [x] 用户可以在浏览器工作台导入或创建 source、编辑共享配方、检查 Android/iOS/Web 预览与 Doctor，并原子下载全部已启用目标。
- [x] 当前交付明确标记为 **Web Technical Preview**，不暗示原生、真实浏览器、真人或设备资格已经通过。
- [x] Delivery Compiler、Delivery Manifest、Download Review 和 active-target Artifact Gallery 共用同一真实 Artifact/file authority；finalize 不重新渲染。
- [x] 已交付 governed Icons Source、Scenario Gallery、中英文界面、System/Light/Dark Appearance、命令/快捷键帮助与 exact-byte Project Share 浏览器路线。
- [x] 已交付完整桌面 A/B Compare：以同一 Preview Context 并排比较临时冻结的 Baseline 与当前可编辑项目，同时保持 ProjectDocument、Doctor 与 Download 权威不变。
- [x] 已交付 deterministic Icon Doctor Fix navigation：从 Doctor 返回获批的 Preview 目标、scope 与控件，由用户修正 B · Current 后重新发起 Download，且不改变 ProjectDocument、A · Baseline 或原子 ZIP 权威。
- [x] #78 Layers、#111 Live Preflight 与 #115 Pasted SVG 已完成 tracker/code 对账；三票均已关闭。
- [ ] 所有 #100 剩余票据均进入完成、明确暂停或明确延期之一。
- [ ] #109、#114、#116–#121、#123、#125、#126 及 triage 后保留的原始 backlog 已按各自验收闭合；部分核心模块不再被误当完整用户能力。
- [ ] canonical current `main` 的 Web Technical Preview 已部署且可由 source SHA、build/deployment identity 与线上验证追溯；现有线上状态仍是 stale / UNPROVEN，#157 为 `needs-info`。
- 后续 Product MVP 增量以 GitHub Issue tracker 中经批准的票据为事实源；普通 Issue 遵守第 14.0 节的比例验证预算。

### 17.1 公共 MVP

本节是 **Public MVP Release Qualification** 的机器可读硬合同；标题与 14 项顺序保持稳定，不能被 Product MVP / Web Technical Preview 的完成状态替代。

以下勾选记录最近一份持久候选中已经闭合的能力门禁，不代表当前 Git 可见源码已获得 candidate-bound 认证。当前候选身份已经失效；runtime cache、旧候选和线上可访问性均不能补足这一证明。只有 successor candidate 在同一冻结源码上重建全部证据，并让本节 14 项同时通过，才可把当前 Web technical preview / limited release 改称公共 MVP。

增量盘点：以 `main` `1d553652166262036439aa6902c48ea97ee392f8` 为基线的本次对账快照中，没有一份仍有效且同时关闭全部 14 项的 frozen candidate，因此该基线的 Public MVP Qualification 仍是 **NON_PASS / UNPROVEN**。这不会改写上面的历史证据语义；`scripts/verify-public-release.mjs` 将冻结 marker、14 项顺序与历史 10 项已闭合 / 4 项仍开放作为 build contract，future fresh candidate 必须在同一冻结源码上重新证明完整闭包。

- [ ] Android、iOS、Web 同时通过资产合同与真实项目验证。
- [x] Download 对全部启用目标保持原子性，取消和错误不留下部分 ZIP。
- [x] Android foreground/background/monochrome、round、XML、VectorDrawable 和 Play Store 子配置闭环通过。
- [ ] iOS Any 及显式启用的 Dark/Tinted 通过当前 Xcode。
- [x] Web regular/maskable/ICO 和 manifest fragment 通过最小 PWA。
- [x] Icon Doctor 的 Error/Warning/Info 分级、确认记录和根级报告正确。
- [x] `.icon-project` 完整往返、全历史迁移和未来 schema 只读恢复通过。
- [x] Bitmap 预览/导出共用 RenderPlan 与 RasterBackend；VectorDrawable 共享 RenderPlan 语义并通过参考栅格化；canonical 黄金图与跨浏览器结构测试通过。
- [ ] 支持矩阵中的全部浏览器可完整离线导出默认三目标。
- [ ] 桌面 3 分钟任务、性能、移动功能和 WCAG 2.2 AA 有证据。
- [x] 文件不离开浏览器，无生产分析和自动错误上报。
- [x] 危险 SVG、多帧/损坏/超限 raster 不会破坏当前项目。
- [x] notices、隐私说明、规范来源和集成帮助公开可查。
- [x] 不包含参考产品品牌、文案、代码或未授权素材。

### 17.2 明确延期范围

- Apple layered Icon Composer 只有在公开格式与当前 Xcode 真实验证闭合后，才可称原生文件；否则只能交付并诚实命名 handoff bundle。
- #99 中的任意旋转/翻转、额外渐变/纹理、任意 mask、badge、丰富文字布局、任意字体与通用图层编辑器保持 deferred，不是 #100 或 Public MVP 的隐性完成条件。
- watchOS、tvOS、Android TV、MSIX、WinUI 和 AI source generator 均等待独立 compiler-first 规格；macOS Asset Catalog 与 Windows Win32 已分别晋级，不再等待这些平台。
- Badge 始终只作系统预览模拟；Play Store Banner 与 visionOS 不进入当前承诺范围。

## 18. 官方规范基线

当前核对日期：2026-07-18。网页只用于人工核对；实际实现读取随代码发布的 fixture，不读取网页或运行时缓存。

- Android：[Adaptive icons](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive)
- Android：[AEP themed app icons](https://developer.android.com/distribute/aep/aep-req-theme-app-icons)
- Google Play：[App icon specifications](https://developer.android.com/google-play/resources/icon-design-specifications)
- Apple：[Configuring your app icon](https://developer.apple.com/documentation/Xcode/configuring-your-app-icon)
- Apple：[Creating your app icon using Icon Composer](https://developer.apple.com/documentation/Xcode/creating-your-app-icon-using-icon-composer)
- Apple：[App icons — Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/app-icons)
- Web App Manifest：[Icon masks and safe zone](https://www.w3.org/TR/appmanifest/#icon-masks)

更新规则：

1. Slice 0、每个扩展平台开工和每次候选发布前重新核对官方来源。
2. 规则变化必须同时修改 fixture、adapter、Doctor、README、黄金图和真实项目证据。
3. 官方说明与实现冲突时阻断发布；旧缓存、参考产品和 AI 输出均不能覆盖官方来源。
