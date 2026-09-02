# Icon 任务台账

## Commander 集成验证：Issue #75（2026-07-27）

- [x] 实时确认 fresh worktree clean、`origin/main=d0d93c3b7d0f9cc73e3d551a716fdc55d6d9da72`，并独立读取 #74/#75 规格与 label
- [x] 审计 `d0d93c3...63ff72a` ancestry、两提交顺序、完整 diff 与 Issue #75 范围边界
- [x] 在本 worktree 从 `d0d93c3` 精确集成 `1cbbc48`、`63ff72a`，禁止 force push 与其他 worktree 依赖
- [x] 独立验证 Source → exact recipe → Live Preview → Icon Doctor → Download 最高 seam，以及 history/recovery/equivalence/invalid/sparse/A-B/busy/a11y/responsive
- [x] 串行运行 lint、typecheck、full Vitest、production build/public verifier、build budget、production/dev audit 与 Chromium/Firefox/WebKit zero-retry Playwright
- [x] 对最终 fixed point 并行执行 Standards + Spec 两轴 review；任何实质 finding 使用最小 forward fix 并重跑最终门禁
- [x] 最终 fetch 确认 `origin/main` 未漂移，非 force 推送并实时验证远端 SHA/ancestry
- [x] 以精确 commit、门禁、边界证据回写 #75；仅在 #74 全部合同已由 #75 交付时关闭父票

### Commander 验证法

1. Candidate identity → verify：两提交 parent 链、merge-base、range commit count 和文件集精确；不使用旧缓存、旧截图或实施自报作 oracle。
2. Canonical authority → verify：数值控件只改现有 ProjectDocument recipe field；draft/focus/error 不进 recovery、Doctor、ExportAttempt 或 ZIP。
3. External equivalence → verify：fixed clock 下 slider 与 exact numeric entry 产生相同 formal project、recovery、Preview pixels、Doctor、artifact bytes/hash 与 raw ZIP bytes。
4. Interaction semantics → verify：七组 paired controls 的 valid/invalid/no-op/Escape/Enter/blur/Arrow/focus-session Undo，及 shared/sparse/A-B/context-switch/busy/export 契约。
5. Presentation → verify：1440×900、768×1024、390×844、360×640 与 200% reflow，Light/Dark/reduced-motion、visible focus、invalid association、16px/44px 与无水平溢出。
6. Integration safety → verify：推送前后双重读取 `origin/main`，只允许 fast-forward/non-force 精确 HEAD；不部署、不生成 release candidate/evidence。

### Commander Review

- Candidate：`d0d93c3 → 1cbbc48 → 63ff72a` 为两提交线性链，以两次 `--ff-only` 保留原 commit identity；完整 range 只改 UI/history helper、测试与台账，未触及 schema/resolver/RenderPlan/fixtures/Doctor rules/artifact paths/dependencies/release 资源。
- Independent gates：lint、typecheck、build/public verifier、build budget `240.93 KiB / 350 KiB`、Vitest `45 files / 454 tests`、canonical golden `1/1`、performance `1/1`、release tests `654/654` 全部 exit 0。production audit 为 0；dev audit 为既有 `vite-plugin-pwa → workbox-build` 链 8 high，修复要求 breaking `--force` 降级，本票未改 package/lock 且不越界处理。
- Browser matrix：Chromium `60/60`、Firefox `60/60`、WebKit `60/60`，共 `180/180`；每引擎单 worker、零 retry，完整覆盖 exact equivalence、sparse isolation、invalid/context settlement、A/B、recovery、Doctor、atomic ZIP、a11y 与 mobile order。
- Production browser：实际查看七组 conditional paired controls；验证 `151` inline error/error association、Escape 恢复、精确 `80%` 同步、390px 下 16px/44px 且无水平溢出；Icon Doctor `0 Error / 0 Warning / 2 Info`，Download 完成 `28 verified artifacts`。
- Final review：Standards `PASS / 0 findings`，无 hard violation 或成立的 baseline smell；Spec `PASS / 0 findings`，无缺失、错误实现或 scope creep。Spec 审查确认 #75 完整交付 #74 父合同，两票均可在精确 HEAD 推送验证后关闭。
- Remote/Issues：推送前 live `origin/main` 仍为 `d0d93c3`；普通 fast-forward push 后实时 SHA 为 `f01c319e581b0908b3ad17ec8957ff033da381b8`，且包含完整 `1cbbc48 → 63ff72a` ancestry。#75 已回写并确认 `CLOSED`；#74 仅在 Spec 证明父合同全交付后回写并关闭，实时为 `CLOSED`。

## 当前双路线决策（2026-07-26）

- [x] 将 Product MVP / Web Technical Preview 与 Public MVP Release Qualification 定义为独立、互不阻断的交付路线
- [x] 停止 #62/#65 旧 macOS 资格路线；保留 Public MVP 的完整原生、浏览器、真人、用户任务与设备证据合同
- [x] 对齐 PLAN.md、DESIGN.md、CONTEXT.md，并以 ADR 记录资格门禁只约束 Public MVP 声明的理由
- [x] 已用独立规格与实施 Issue 完成 calibration guides、等价 Image Source intake 与 Home Screen / Canvas scene modes
- [x] 将下一项 Product MVP 改进冻结为完整桌面 A/B Compare，并写入 CONTEXT / PLAN / DESIGN
- [x] 发布 A/B Compare 产品规格 Issue #72；未创建实施票
- [x] 以一张无 blockers 的纵向实施票 #73 完成 `/to-tickets`；该票是 #72 的 `ready-for-agent` 子 Issue

### 推荐的下一条 Product MVP tracer bullet

在 `≥1180px` 的 Preview 标题区提供 A/B Compare：进入时冻结 `A · Baseline`，让 `B · Current` 继续响应现有编辑，并在同一 target、scope、scene 与 Calibration guides 下等宽并排。比较状态必须纯 session-only；Doctor、Download、Save、recovery、history 与 artifact 继续只认 B。

### GitHub Issue 生命周期建议（仅供 Commander 合并后执行）

- **Superseded / stopped**：#62、#65 的旧物理 macOS 路线已经停止；#20 的旧单一 successor-candidate 链也被双路线决策取代。关闭时只能说明 superseded/stopped，不能写成资格通过。
- **Parked**：#39、#40、#41、#42、#52、#61 属于旧 Edge/Tart 资格基础设施链；除非以后为 Public MVP Release Qualification 重新选择该路线，否则不恢复、不重试，也不成为产品路线依赖。
- **Remain valid for qualification**：#3、#4、#5、#6、#7、#8 继续代表 Public MVP 的 Xcode、实体 iOS Safari、真人辅助技术、首次用户任务、目标设备与最终审计合同；它们对 Product MVP / Web Technical Preview 均为非阻断。资格路线重启时，应把 #3–#7 从旧 #2/#20 候选依赖改绑到当时 clean `main` 产生的全新候选；#8 继续等待 #3–#7 全部闭合。
- **Historical only**：已关闭的 #1、#2 保留为既有 Web Technical Preview 与历史候选记录，不作为当前产品或资格证据。
- 本任务不创建、关闭、改标或编辑任何 Issue；上述生命周期变更由 Commander 在文档合并后另行执行。

### Review

- 双路线共享同一产品合同，但不共享完成状态：产品增量可以使资格候选失效，资格缺口不能反向暂停产品增量。
- Public MVP 硬合同没有缩小；Web Technical Preview 的诚实标签也没有升级为资格声明。
- 下一执行序列固定为独立 `/to-spec` → 独立 `/to-tickets`，然后才产生第一张用户可感知的实现 Issue。
- 本节只记录决策、队列与生命周期建议，不恢复旧候选、旧证据、release worktree 或设备路线。

## PLAN v2 收口任务

- [x] 审计 PLAN v1.1 与已确认产品决策的冲突
- [x] 将产品定位、MVP 边界和后续承诺改写为单一事实源
- [x] 将 Android、iOS、Web 输出契约和 Icon Doctor 门禁写清
- [x] 固化项目文件、迁移、离线、更新和隐私合同
- [x] 将实施阶段改为可运行的纵向切片
- [x] 核对浏览器、性能、无障碍和真实工具链验收
- [x] 执行全文冲突搜索并记录审查结果

## DESIGN 方向收口

- [x] 从 PLAN v2.0 提取功能契约与设计边界
- [x] 固化设计拨杆：视觉冒险度 5、动效强度 4、信息密度 7
- [x] 用户明确指定 Apple 参考，终止多方向选择流程
- [x] 读取 DESIGN-apple.md，并将展示型 DNA 改写为工具型工作台规则
- [x] 生成根目录 DESIGN.md
- [x] 校验 DESIGN.md 与 PLAN.md 的产品合同一致

## Review

- PLAN 已升级为 v2.0，并明确旧访谈记录和运行时缓存不能覆盖本文。
- 三路独立审计已覆盖已确认的 1–88 项决策；已撤回的第 89 题未作为产品合同写入。
- 已移除或否定旧稿中的 URL 分享、Play Store Banner、字体静默回退、SVG 剥离修复、目标级浏览器降级和固定工期。
- 已核对 SceneTree/RenderPlan、VectorDrawable backend、原子 ExportAttempt、fixture 所有权和真实浏览器证据边界。
- PLAN / DESIGN 收口时目录尚未初始化 Git，且当时没有开始产品实现；工程边界已在后续 Slice 0 / Step 1 建立。

## DESIGN Review

- DESIGN.md 已按 9 个标准部分落地：视觉主题、色板、排版、组件、布局、层级、Do/Don't、响应式和 Motion。
- Apple DNA 被改写为项目自有的 Compiler Blue、暖中性色和校准展台；未复制 Apple 品牌素材或整套营销表达。
- 已核对 MVP English、系统明暗主题、桌面两列、移动顺序、三目标、Icon Doctor、原子 Download、离线恢复和未来 AI 边界。
- 主按钮白字对 Compiler Blue 为 5.18:1；暗色动作链接为 6.57:1；暗色 Warning、Success、Error 均不低于 7:1。
- 未保留中途生成的未选方向预览；项目根目录只新增正式 DESIGN.md。

## Slice 0 / Step 1：工程骨架

- [x] 初始化本地 Git 边界与 npm 工程
- [x] 建立 React、TypeScript、Vite、ESLint、Vitest 与 Playwright 基线
- [x] 从 DESIGN.md 落地基础 CSS Variables 与最小应用壳
- [x] 建立第三方依赖许可证台账
- [x] 通过 lint、单元测试、生产构建与空白 E2E

### Slice 0 / Step 1 Review

- 本地基线：Node 22.22.3、npm 10.9.8、React 19.2.7、TypeScript 6.0.3、Vite 8.1.5、Vitest 4.1.10、Playwright 1.61.1。
- `npm run lint` 通过；`npm run test` 为 1/1 通过；`npm run build` 生成生产 bundle。
- `npm run test:e2e` 在 Chromium、Firefox、WebKit 三个项目中为 3/3 通过。
- 1440 × 900、390 × 844 的 Light 真实渲染与 1440 × 900 Dark 真实渲染已检查；200% zoom 没有横向溢出。
- 已逐个核对直接依赖许可证；`npm audit --audit-level=moderate` 为 0 vulnerabilities。
- 骨架明确声明本切片不执行图标处理，没有用未实现的 Upload / Download 控件伪装后续能力。
- 下一工作项是 Slice 0 / Step 2：建立 Android、iOS、Web fixture 与来源记录。

## Slice 0 / Step 2：平台 fixture

- [x] 定义版本化平台规范与产物合同 schema
- [x] 建立统一 fixture interface，调用方不得复制平台常量
- [x] 固化 Android 官方来源、规范规则与最小产物合同
- [x] 固化 iOS 官方来源、规范规则与最小产物合同
- [x] 固化 Web 官方来源、规范规则与最小产物合同
- [x] 建立 fixture hash 完整性与结构测试
- [x] 验证 UI 与平台 adapter 没有重复尺寸常量

### Slice 0 / Step 2 Review

- 三个平台规范与产物合同均为 v1.0.0，官方来源核对日期为 2026-07-18。
- Android 规范 / 合同 hash：`43c63034…bd126` / `9b6d2a7b…ea099`。
- iOS 规范 / 合同 hash：`f51ddd3d…92aef` / `d48d63c8…fd3ac`。
- Web 规范 / 合同 hash：`a799fcb4…202ef` / `fa5d4bf9…a5ffb`。
- `fixtureCatalog` 是唯一生产读取 interface；schema 会阻断重复 rule ID、未知 source ID 与非法结构。
- iOS `Contents.json` 现代 appearance selector 保持 `candidate-needs-xcode`，未用静态文档冒充 Xcode 验证。
- `npm run test` 为 7/7 通过；hash 重新计算全部一致；生产源码中未发现 catalog 外的重复平台尺寸常量。

## Slice 0 / Step 3：最小工具链工程

- [x] 建立 Android 最小工程、构建脚本与证据目录
- [x] 建立 iOS 最小工程、构建脚本与证据目录
- [x] 建立 Web 最小 PWA、验证脚本与证据目录
- [ ] 用版本化 project-owned clean-room sample 运行三平台权威脚本

### Slice 0 / Step 3 Review

- Web 固定项目完成真实 merge、生产构建，并在 Chromium、Firefox、WebKit 中 3/3 加载和解码全部运行时文件。
- Android 固定项目覆盖 17 个 Legacy、round、Adaptive VectorDrawable、monochrome 与 Play 图标产物；结构预检会真实解码 PNG、解析 XML 并校验 Gradle/AGP pin。
- iOS 固定 SwiftUI 工程覆盖 Any、Dark、Tinted；结构预检会解码 PNG、检查 selector、Xcode 对象图与 shared scheme。
- 当前机器只有 Xcode Command Line Tools，没有完整 Xcode/`actool`；也没有 JDK 或 Android SDK。两个权威命令均以 exit 2 和 `status: unavailable` 留证，没有冒充原生构建成功。
- Android 权威路径已固定 JDK 17、AGP 9.3.0、Gradle 9.5.0、API 37.0、Build Tools 36.0.0，并在未来运行时执行 AAPT2 资源、合并 Manifest、framework raster 与 Launcher Activity 断言。
- iOS 权威路径固定 Xcode 26.6 (17F113) 与 iOS 26.5 SDK，并在未来运行时检查 Asset Catalog warning、`Assets.car` rendition、`CFBundleIconName` 和关键证据 hash。
- Step 3 的工程与结构边界已完成；三平台真实脚本闭环仍等待具备 JDK/Android SDK 与完整 Xcode 的执行环境。

## Slice 1：第一条真实交付链

- [x] 建立安全 path-only SVG 导入与规范化场景
- [x] 建立共享默认配方与三平台 adapter
- [x] 建立显式 TargetRecipeResolver / SceneBuilder / RenderPlan 权威语义（RenderPlan 在 Slice 3B 完成，TargetRecipeResolver 在 Slice 3G 关闭）
- [x] 生成 Android、iOS、Web 最小合同产物
- [x] 建立产物 validator、不可变 ExportAttempt 与原子 ZIP
- [x] 将导入、预览、Doctor 与 Download 接入工作台
- [x] 通过单元、失败注入、生产构建与三浏览器 E2E

### Slice 1 验证计划

1. SVG 安全边界 → verify：允许的 path-only fixture 可规范化，脚本、外链、CSS、text、image、动画和非法尺寸全部被拒绝且不覆盖当前有效素材。
2. 共享渲染链 → verify：同一不可变 snapshot 派生 Android、iOS、Web render jobs，平台尺寸只来自 `fixtureCatalog`。
3. 原子交付 → verify：全部产物逐一验证后才创建 ZIP；任一 render、encode、validate、package 失败或取消都不返回部分下载物。
4. 浏览器闭环 → verify：三浏览器真实导入固定 SVG、预览、生成并检查 ZIP，控制台与请求无阻断错误。

### Slice 1 Review

- path-only SVG importer 对脚本、事件、CSS、外链、嵌入图片、文本、分组、变换、描边、DTD、非法 path 参数和超限尺寸执行整文件拒绝；导入失败不会替换当前项目。
- 同一不可变 ProjectDocument snapshot 派生 Android、iOS、Web staging artifacts；Slice 1 profile 固定生成 14 个平台产物，根级 Doctor 报告后形成 15 个 ZIP 条目。
- 导出在 render、validate、report、package、最终解包验证任一阶段失败或取消时均不返回 ZIP；成功路径会复核路径集合、CRC、字节长度与 SHA-256。
- `npm run lint`、`npm run typecheck`、47/47 Vitest、生产构建全部通过；`npm run test:e2e` 在 Chromium、Firefox、WebKit 为 12/12 通过，覆盖下载解包、项目往返、IndexedDB 恢复与危险 SVG 原子拒绝。
- Web 固定工程的真实 merge/build/decode 仍为 3/3 通过；Android 17 个与 iOS 5 个固定产物结构预检通过。
- Slice 1 的浏览器实现与结构证据已完成；PLAN 要求的 Android 最小工程权威构建仍受本机缺少 JDK/Android SDK 阻断，因此不将整个 Slice 1 标记为公共 MVP 完成。
- Web 消费工程已改为读取生产构建在 Chromium 中真实下载的 ZIP：6 个 Slice 1 Web 产物来自产品导出，favicon/touch 仍明确标记为固定 full-contract fixture，合并后在三浏览器 3/3 通过。
- Android/iOS runner 已接入同一产品 ZIP materializer，并分别将 5/3 个 Doctor-verified 产物装入一次性原生工程；本机在输入留证后分别因缺 JDK 17/Android SDK、完整 Xcode 而 exit 2。
- 只读审查发现的 SVG namespace/processing-instruction 绕过、latest-wins 导入竞态、Android shared scale 漂移、fixture 自声明 hash、错误上下文与 Cancel UI 均已修复并加入回归守卫。

## Slice 2：安全输入与项目往返

- [x] 建立 PNG、JPEG、静态 WebP 与完整安全 SVG 输入边界
- [x] 生成方向修正、sRGB、去元数据的规范化 raster 工作副本
- [x] 定义 `.icon-project` v1 schema、稳定序列化与 asset embedding
- [x] 实现 Save/Open、首版 schema v1 与未来 schema 只读恢复
- [x] 实现 IndexedDB 恢复快照与内存降级
- [x] 实现会话内 Undo/Redo 与连续拖动历史合并
- [x] 通过恶意输入、损坏缓存、项目往返与三浏览器 E2E

### Slice 2 验证计划

1. Raster/SVG 安全边界 → verify：MIME、扩展名、签名、真实解码、帧数、尺寸、像素和 SVG 白名单同时满足才替换当前素材。
2. 正式项目往返 → verify：保存后重新打开恢复同一用户意图与规范化素材，稳定 JSON 与 asset hash 一致，未知高版本只读且不能覆盖保存。
3. 恢复边界 → verify：IndexedDB 仅保存可丢弃快照；损坏或不可用时保留内存项目并明确降级，不覆盖 `.icon-project` 事实源。
4. 历史边界 → verify：配方与稀疏覆盖可 Undo/Redo，连续拖动只形成一个历史项，UI 偏好不进入历史。

### Slice 2 Progress Review

- `.icon-project` 使用稳定键序 `project.json` + `assets/source.svg`，Save 返回前通过公开 Open 路径完整往返；asset、notice、ZIP entry set 与 fixture baseline 均校验。
- 当前首个公开 schema 为 v1；未知当前字段严格拒绝，更高 schema 只读显示摘要并允许提取安全 `assets/`，不能编辑或覆盖保存。
- IndexedDB 恢复保存正式容器字节及外层 SHA-256；损坏记录被丢弃，数据库不可用时显式降级为会话内内存，UI 持续声明项目文件才是长期事实源。
- Undo/Redo 核心保存不可变 ProjectDocument；连续手势从 begin 到 end 合并为一个历史项，返回起点不产生空历史。
- PNG/JPEG/WebP 现在执行扩展名、MIME、签名、容器尺寸、CRC/segment/chunk、APNG/WebP 动画与真实解码双层验证；方向修正后由 sRGB Canvas 重编码为无元数据 RGBA PNG。
- Raster source 已进入共享预览、`.icon-project` 与三平台导出；Android 明确记录 vector-ineligible，并输出 foreground/monochrome 各 5 个 density PNG，三浏览器均验证 22 个 Doctor 产物。
- 完整安全 SVG v1 使用元素、父子结构、属性值与 typed reference 四维白名单；禁用 CSS、外链、模板 href、隐式/objectBoundingBox clip/mask、luminance mask 与宽松颜色/变换值，任何不支持内容整文件拒绝。
- 安全 SVG 由 immutable typed scene 和内部 Canvas backend 渲染，不使用 SVG Image/createImageBitmap 或浏览器固有尺寸；规范化阶段物化确定性整数 viewport，三浏览器关键像素一致。
- `.icon-project` 对安全 SVG 同时保存 canonical `assets/source.svg` 与 canonical sRGB `assets/source.render.png`；正式 Save/Open 往返、未来 schema 只读和 recovery cache 边界已贯通。
- 前景 Scale 已接入真实 Session history；连续拖动合并成一个 Undo，Redo 恢复终值，新导入、Open 与 recovery 均重置历史边界。
- 内部 SVG renderer 的 clip child union、椭圆圆角、effect depth/count/offscreen pixel 总预算均有回归；共享 path parser 现在拒绝非法逗号、负 arc 半径和超量 token，v1 另行拒绝退化渐变、gradient/mask transform、clip fill-rule、小数 viewport 与超过 4MP 的基础工作副本。
- `npm run lint`、`npm run typecheck`、108/108 Vitest、生产构建全部通过；`npm run test:e2e` 在 Chromium、Firefox、WebKit 为 24/24，通过完整 SVG、raster、项目往返、损坏 IndexedDB、历史与原子导出。
- Web 真实产品 ZIP 消费工程维持 3/3；Android 17 个、iOS 5 个固定产物结构预检通过。产品 ZIP 已分别物化 5/3 个原生产物，权威构建仍因本机缺 JDK 17/Android SDK 与完整 Xcode 而明确 exit 2。

## Slice 3A：Shared Image Recipe v1

- [x] 将 Foreground Scale 从 Source 拆成独立共享配方面板
- [x] 建立 Solid Background 颜色、Hex 和固定 Alpha 100% 编辑
- [x] 将 Background 纳入 Undo/Redo，并贯通 Preview、recovery、Save/Open 与三平台导出
- [x] 按 DESIGN.md 修正移动端 DOM 与视觉顺序：Targets → Preview → Properties → Doctor
- [x] 通过 Light/Dark、390×844、768×1024、1440×900 和 200% zoom 真实视觉验收
- [x] 通过 lint、typecheck、全量单测、生产构建、三浏览器 E2E 和产物门禁

### Slice 3A 验证计划

1. 共享配方编辑 → verify：颜色与 Scale 立即改变共享预览，Undo/Redo 边界正确。
2. 持久化与交付 → verify：recovery 与 `.icon-project` 恢复相同用户意图，Android 背景 XML 和 Web PNG 使用相同颜色。
3. 响应式布局 → verify：移动端 DOM/键盘顺序与可见顺序一致，桌面仍为 Inspector + Preview/Doctor 两列。
4. 回归门禁 → verify：三浏览器全链路通过，fixture hash 和已有平台合同不变。

### Slice 3A Review

- Foreground 与 Background 已成为独立 Shared Recipe 面板；Solid Background 使用可见 swatch、可键盘编辑 Hex 和明确 Alpha 100% 边界。
- Background 单次编辑进入会话历史，与 Scale 一样贯通预览、IndexedDB 恢复、正式 `.icon-project` 和平台导出；E2E 直接核对 Android XML 与 Web PNG 像素。
- 小于 900px 时使用真实响应式 DOM 顺序，不依赖 CSS `order`；Targets 与 Preview 先于 Source/Foreground/Background，Download 是包含 safe-area padding 的独立固定 rail。
- 360×640、390×844、768×1024、1440×900、Light/Dark 与 200% 等效 CSS 视口均无水平溢出；360px 视口图标预览保持至少 180px。
- `npm run lint`、`npm run typecheck`、109/109 Vitest 和生产构建通过；JS gzip 122.04KB。全量 Playwright 为 30/30，新增 360px 断言后的响应式用例再在三浏览器 3/3 通过。
- `npm audit --audit-level=moderate` 为 0 vulnerabilities；六个 fixture hash 未变；Web 真实产品 ZIP 消费工程为 3/3，Android 17 个与 iOS 5 个固定产物结构预检通过。
- 本切片没有改动 adapter、fixture 或原生工程合同；Android/iOS 权威构建仍受本机缺 JDK 17/Android SDK 与完整 Xcode 阻断，不声称原生构建通过。

## Slice 3B：RenderPlan authority 与 recipe schema v2

- [x] 定义不持久化的有序 RenderPlan/SceneTree，由 ProjectDocument 与 target job 唯一派生
- [x] 让 Canvas raster backend 只消费 RenderPlan，不再直接解释 recipe 几何
- [x] 让 Android VectorDrawable backend 消费同一 foreground transform 与 background layer
- [x] 用纯函数测试和 adapter 回归证明默认产物像素/结构不变
- [x] 定义 `.icon-project` schema v2 及 v1→v2 迁移，不将 RenderPlan 写入项目文件
- [x] 在 v2 共享 recipe 上实现 Position X/Y 与 Padding 语义
- [x] 基于 canonical RGBA alpha bounds 为 raster / safe SVG 开放显式 Trim
- [x] 为 path-only SVG 建立 canonical filled-region bounds 后开放 Trim

### Slice 3B 验证计划

1. 单一几何权威 → verify：固定 recipe 只生成一份 scale/translate，Canvas 与 VectorDrawable 不再各自计算。
2. 零行为回归 → verify：Slice 3A 默认项目的预览关键像素、Android XML 几何和三平台产物合同不变。
3. 迁移边界 → verify：v1 文件打开后确定性迁移为 v2，v2 稳定往返，更高 schema 仍只读。
4. 新几何语义 → verify：Position/Padding/Trim 在 Preview、raster 产物和 eligible VectorDrawable 中一致，并可 Undo/Redo、Save/Open 与 recovery。

### Slice 3B.1 Progress Review

- `createRenderPlan` 是纯派生 SceneBuilder，输出有序 solid/source layers、viewport、clip、monochrome role 与唯一 affine transform；不进入 ProjectDocument。
- Canvas 的底层 `renderPlanPixels` 只消费 RenderPlan；原有 Preview、foreground PNG 和完整 PNG API 仅作为解析 target job 的薄封装。
- Android VectorDrawable 不再自行解释 `foregroundScale` 或重算居中，group scale/translate 与 background color 直接来自 RenderPlan layer。
- 重构前后的生产导出中，除带时间的 `icon-doctor.json` 外 14 个产物的 SHA-256 全部一致；fixture hash 与 artifact contract 未改。
- `npm run lint`、`npm run typecheck`、14/14 test files 与 114/114 Vitest 通过；生产 JS gzip 122.47KB；三浏览器全量 E2E 为 30/30，Web 产品 ZIP 消费工程为 3/3。
- 下一子步仍是 schema v2 + v1 migration + framing contract；当前 Preview 仍是共享 Home Screen 上下文，还没有 active target job，不声称 Android Adaptive 像素等价预览。

### Slice 3B.2 / 3B.3 Progress Review

- 内部 ProjectDocument 与新保存文件已统一为 schema v2；Foreground 意图槽位固定保存 `scale/positionX/positionY/padding/trim`，RenderPlan 仍不持久化。
- v1 打开时确定性迁移为 `positionX=0`、`positionY=0`、`padding=0`、`trim=false`；往返后只写 v2，schema 3 及以上继续只读资产提取。
- Position 以 target content box 半宽/半高的归一化位移表达，Padding 以 content box 双边 inset 比例表达；Canvas 与 VectorDrawable 消费同一最终 transform。
- 工作台已开放 Scale、Position X/Y 和 Padding，连续手势合并历史，并贯通 Undo/Redo、recovery、Save/Open、Preview 和三平台导出。
- 当时 Trim 字段在 v2 中已显式为 `false`，但 schema 尚不接受 `true`；raster alpha bounds 后续已完成，path-only canonical geometry 门禁由 Slice 5G 关闭，没有使用浏览器抗锯齿扫描冒充权威 Trim。
- 新 framing E2E 在三浏览器核对 v2 项目字段、Android group scale/translate 和 Web PNG 白色几何边界；全量为 33/33。
- `npm run lint`、`npm run typecheck`、14/14 test files 与 117/117 Vitest 通过；生产 JS gzip 122.95KB，`npm audit` 为 0，六个 fixture hash 未变。
- Web 产品 ZIP 消费工程为 3/3；默认导出的 14 个非报告产物相对 3B 前 hash 全部不变。Android/iOS 当前产品 ZIP 分别物化 5/3 个 Doctor-verified 产物后，仍因缺 JDK 17/Android SDK 与完整 Xcode 26.6 明确 exit 2。

### Slice 3B.4a Progress Review

- raster 与 safe SVG 在规范化 RGBA work copy 建立时只扫描一次 `alpha > 0`，保存不持久化的 half-open `alphaBounds`；Preview/导出期间 RenderPlan 只读取该派生边界。
- Foreground 已为 eligible raster/safe SVG 开放 Trim，并贯通 Undo/Redo、recovery、schema v2 Save/Open、Preview 与 raster 平台产物；全透明来源在 backend 分配画布前明确失败。
- 该阶段 path-only SVG 的 Trim 保持禁用并显示原因；Slice 5G 后已由锁定 PathKit 建立曲线/圆弧 extrema 与填充规则可见区域权威，仍不使用浏览器抗锯齿像素冒充几何真相。
- `npm run lint`、`npm run typecheck`、15/15 test files 与 122/122 Vitest 通过；生产 JS gzip 123.40KB，三浏览器全量 E2E 为 36/36。
- `npm audit` 为 0，六个 fixture hash 未变，Web 产品 ZIP 消费工程为 3/3；默认导出的 14 个非报告产物相对 3B 前 hash 仍全部不变。
- 本子步未改变 native adapter 或默认 path-only 产品产物；最近一次 Android/iOS 产品 ZIP 已分别物化 5/3 个 Doctor-verified 产物，原生权威构建仍受缺 JDK 17/Android SDK 与完整 Xcode 26.6 阻断。

## Slice 3C：Background recipes

- [x] 将 Solid / Linear Gradient 建模为共享背景意图，并建立 schema v3 与 v1/v2→v3 迁移
- [x] 由 RenderPlan 唯一派生线性渐变端点，让 Canvas 与 Android XML backend 消费同一语义
- [x] 在 Background 面板实现 Solid / Linear 切换、双端颜色与角度编辑，并接入历史与恢复
- [x] 贯通 Preview、Save/Open、三平台导出、Doctor 与默认产物零回归
- [x] 建立 Background Image 的规范化资产、cover/contain、position 与项目 embedding

### Slice 3C.2 验证计划

1. 资产与 schema 边界 → verify：Background Image 复用安全 raster importer，只保存 canonical sRGB PNG；schema v4 稳定往返且 v1/v2/v3 确定迁移，随后由 schema v5/v6 确定迁移，schema 7 及以上只读。
2. 单一布局语义 → verify：cover/contain 与归一化 position 只生成一组 RenderPlan image transform，Preview、Web/iOS 合成与 Android background PNG 不再各自计算。
3. 用户意图链 → verify：本地图片、fit 与 position 可 Undo/Redo，并通过 recovery 与正式 Save/Open 恢复；失败或竞态导入不覆盖当前有效背景。
4. 平台交付 → verify：图片背景使 Android background 明确 vector-ineligible 并输出五密度 PNG，Adaptive XML 自动引用 `@mipmap`；Doctor、validator 与 README 一致。
5. 质量门禁 → verify：lint、typecheck、unit、build、三浏览器全量 E2E、视觉尺寸、audit、fixture hash、默认 14 个非报告产物 hash 与 Web 产品消费工程全部通过。

### Slice 3C.2 Progress Review

- schema v4 将 Background Image 建模为 canonical raster asset + `cover | contain` + 归一化 X/Y position；v1/v2/v3 确定迁移，v4 稳定往返并由当前 schema v5/v6 继续确定迁移，schema 7 及以上只读提取。
- Background Image 复用安全 raster importer，只持久化规范化 sRGB PNG。历史快照共享不可变 source/background 资产；正式 Save 保留完整 Open 回读，recovery 写缓存时避免重复解码，读取仍走同一严格校验。
- RenderPlan 唯一计算 object-position transform；Canvas 使用目标尺寸、预乘 alpha 的确定性双线性重采样，不再为每个 Preview/variant 建立原图尺寸 canvas。Preview、Web/iOS raster 与 Android background PNG 因而消费同一语义。
- UI 的 Image、Replace、Cover/Contain 与 X/Y position 已贯通手势历史、Undo/Redo、失败/竞态保护、recovery、正式 Save/Open 和三平台导出；390px 控件保持 44px 触控目标且页面无水平溢出。
- 图片背景使 Android background 独立标记为 `ineligible:background-image`，输出五密度 PNG，Adaptive XML 引用 `@mipmap`；adapter、Doctor、validator、README 和原生消费 runner 全部由同一 eligibility 推导。
- Icon Doctor 在当前项目未验证时保持中性，只有同一不可变快照的完整导出通过后显示 Passed；失败显示 Error，取消或配方变化不沿用旧结果。
- `npm run lint`、`npm run typecheck`、16/16 test files 与 134/134 Vitest 通过；生产 JS gzip 127.68KB，三浏览器全量 E2E 为 42/42，Web 产品消费工程为 3/3，`npm audit` 为 0。
- Android artifact contract 按条件 background raster 升至 v1.1.0，另外五个 fixture 保持既有合同；默认 14 个非报告产物相对修前基线 `changed=[]`。
- 默认 Android、图片背景 Android、iOS 产品 ZIP 分别物化 5/9/3 个 Doctor-verified 产物；Android 17 项、iOS 5 项固定结构预检通过。权威原生构建仍只受本机缺 JDK 17/Android SDK 与完整 Xcode 26.6 阻断。

## Slice 3D：Foreground effects

- [x] 将 None / Drop Shadow / Cast Shadow / Score 建模为共享、无自由参数的确定性效果意图，并建立 schema v5 与 v1–v4 迁移
- [x] 建立版本化 effect rendering fixture，由 RenderPlan 唯一携带效果语义，RasterBackend 不读取 ProjectDocument
- [x] 保证彩色 foreground 应用效果，而 Android monochrome 明确忽略效果并在 Doctor 中可追溯
- [x] 将 Effect 控件接入历史、recovery、Save/Open、Preview 与三平台原子导出
- [x] 以关键像素、默认产物零回归、三浏览器 E2E 和真实消费工具链关闭门禁

### Slice 3D 验证计划

1. 模型与迁移 → verify：schema v5 只保存四值 effect intent；v1–v4 确定迁移为 None，v5 稳定往返并由 schema v6 确定迁移，schema 7 及以上只读。
2. 单一渲染权威 → verify：固定 effect fixture 产生一组 RenderPlan 参数；Preview、Web/iOS、Android 彩色 foreground raster 不各自重算，None 字节保持不变。
3. 效果边界 → verify：Drop Shadow、Cast Shadow 与 Score 都由 foreground alpha/可见范围派生；不裁掉已有非透明像素，Score 无虚构 UI 参数，monochrome 排除全部效果。
4. 用户意图链 → verify：四态 Effect 切换为一个可 Undo/Redo 的共享编辑，并通过 recovery 与正式 Save/Open 恢复；失败不产生 partial ZIP。
5. 质量门禁 → verify：lint、typecheck、unit、build、三浏览器全量 E2E、audit、fixture hash、默认 14 个非报告产物 hash 与 Web/原生消费关口通过。

### Slice 3D Progress Review

- schema v5 只保存四值 effect intent；v1–v4 确定迁移为 None，v5 稳定往返并由 schema v6 确定迁移，schema 7 及以上只读。项目 baseline 与 Doctor 同时记录 effect fixture 版本和 hash。
- 版本化 `foreground-effects` fixture 唯一解析 Drop Shadow、Cast Shadow 与 Score 的比例、颜色、混合和工作区上限；RenderPlan 携带目标像素参数，RasterBackend 不读取 ProjectDocument。
- Drop Shadow 使用零填充可分离 box blur，Cast Shadow 使用有界对角滑动最大值，Score 仅在 foreground alpha 内修改 RGB 并保持 alpha；None 保留原直接渲染路径。
- effect 工作区在任何主 canvas 分配前预检；彩色 foreground 应用效果，monochrome 总是 effect-free。Android 可输出 foreground 五密度 PNG + monochrome VectorDrawable 的 mixed 资源组合。
- Android validator 对 foreground/monochrome raster 精确重渲染，并分别将 foreground/monochrome VectorDrawable 与对应 RenderPlan 的规范序列化结果逐字节核对；mixed monochrome XML 篡改会阻断导出。
- 四态原生 radio 控件已贯通单步 Undo/Redo、recovery、正式 Save/Open、Preview、三平台原子导出和 Doctor intent；移动端为 2×2 且每项至少 44px。
- `npm run lint`、`npm run typecheck`、18/18 test files 与 151/151 Vitest 通过；生产 JS gzip 130.78KB，独占 preview server 的三浏览器全量 E2E 为 45/45，`npm audit` 为 0。
- 七个 fixture hash 一致；Chromium canonical 环境把默认 None 的 14 个非报告产物 hash 固化为持续门禁，当前全部匹配；Web 产品消费工程为 3/3。
- foreground-effect Android 产品 ZIP 已物化 9 个 Doctor-verified 产物；原生构建仍仅受本机缺 JDK 17 与 `ANDROID_HOME` 阻断，不作为本切片代码失败。

## Slice 3E：Source Examples

- [x] 建立小型、原创、版本化的内置矢量 Sample registry，明确身份与授权边界
- [x] 让 Sample 复用安全 path-only SVG importer 与既有 ProjectDocument source，不引入第二套 Scene/RenderPlan
- [x] 在 Source 区建立 Image / Examples 模式与可访问选择流程，并接入历史、recovery、Save/Open
- [x] 贯通 Preview、三平台导出、Doctor 与默认项目零回归
- [x] 以 registry 完整性、关键交互、三浏览器 E2E 与产品消费工具链关闭门禁

### Slice 3E 验证计划

1. 素材边界 → verify：每个 Sample 都有稳定 id、显示名、原创来源声明与规范 SVG；registry 拒绝重复 id、危险语义和声明 hash 漂移。
2. 单一输入权威 → verify：选择 Sample 必须经过现有安全 importer 并生成普通 path-only source；Preview、项目文件和各平台 adapter 不按 Sample 建立特例。
3. 用户意图链 → verify：Image / Examples 切换和 Sample 选择可通过单步 Undo/Redo、recovery 与正式 Save/Open 恢复，项目仍保留 Sample 身份。
4. 交互边界 → verify：键盘可完成模式与 Sample 选择，移动端无水平溢出，Sample 标识不与用户上传资产混淆。
5. 质量门禁 → verify：lint、typecheck、unit、build、三浏览器全量 E2E、audit、fixture hash、默认 14 产物 hash 与 Web/原生消费证据通过。

### Slice 3E Progress Review

- ProjectDocument 已升至 schema v6，以 `upload | sample` 来源联合保存 source 身份；v1–v5 确定迁移为 upload，v6 稳定往返，schema v7 及以上只读提取。替换 source 保留配方和目标设置，并统一进入历史。
- 三个原创 Sample 以 CC0-1.0 发布，registry 固定 id、显示名、原始/规范化 SHA-256、license、asset importer 与 NOTICE 完整性；当前 registry hash 为 `sha256-4dc44422533880368f97b7832fca2a18661b306ce02fff3ddf7db48afc7ec9a9`。
- Sample 选择只通过既有安全 path-only SVG importer 产生普通 canonical source；Preview、RenderPlan 与 Android/iOS/Web adapter 不读取 Sample registry。项目文件嵌入规范化资产，即使历史 registry 漂移仍可编辑，并由 drift 报告追溯。
- Source 区已建立 Image / Examples 可访问 tabs、方向键/Home/End roving focus、Sample radio cards 和明确来源 badge；选择、上传替换、Undo/Redo、recovery 与正式 Save/Open 的身份均保持一致。
- Doctor report 已升至 schema v3 并记录 source provenance；当前 registry 身份会在导出前严格核验，历史 registry 则使用项目内嵌资产且不阻断。Sample 与上传同一 SVG 的 14 个非报告产物 hash 在 Chromium、Firefox、WebKit 中完全一致。
- `npm run lint`、`npm run typecheck`、19/19 test files 与 169/169 Vitest 通过；生产 CSS/JS gzip 分别为 4.95KB/135.83KB，独占 preview server 的三浏览器全量 E2E 为 48/48，`npm audit` 为 0。
- 八份 JSON fixture 文档全部通过 hash 校验；Web Source Example 产品消费工程为 3/3，并核验 8 个 Web 产物。Android/iOS Source Example 产品 ZIP 分别物化 5/3 个 Doctor-verified 产物；权威原生构建仍仅受本机缺 JDK 17/Android SDK 与完整 Xcode 26.6 阻断。

## Slice 3F：Source Text

- [x] 冻结 12 款内置字体的版本化 registry、许可证、文件 hash 与精确字形覆盖 fixture，禁止系统字体回退
- [x] 建立 Text source 意图、schema v7 与 v1–v6 确定迁移，同时让项目嵌入可长期还原的确定性渲染资产
- [x] 建立唯一的文本 cmap / metrics / outline 编译边界并生成 canonical bitmap，使 Preview 与三平台输出消费同一 source asset
- [x] 在 Source 区实现 Text tab、短文本与字体选择、缺字/字体加载错误，并接入历史、recovery、Save/Open
- [x] 贯通 Doctor、原子导出、默认产物零回归、三浏览器 E2E 与产品消费工具链

### Slice 3F 验证计划

1. 字体与许可证边界 → verify：每款字体固定 family/style/version/license/source URL/file SHA-256；构建时验证 NOTICE、registry 与字体字节；每会话每款字体最多发起一次同源静态资产读取，不请求第三方/跨域字体，干净 Text 项目不重新读取字体。当前字体的 Service Worker 预缓存与未缓存状态提示归入 Slice 5 离线门禁。
2. 字符覆盖 → verify：长度、Unicode 范围、组合字符和不支持字符由版本化 fixture 判定；所选字体缺字、字体未加载或 shaping 失败时不显示回退假预览并阻断导出。
3. 单一编译权威 → verify：同一 Text intent 只生成一份 canonical source；Preview、Web/iOS raster 与 Android bitmap 不各自调用系统文本渲染，Text/Monogram 永不进入 VectorDrawable 资格。
4. 用户意图链 → verify：Text tab、内容与字体选择可按语义 Undo/Redo，并通过 recovery 与正式 Save/Open 恢复；切换 Image/Examples/Text 不丢失共享配方或目标覆盖。
5. 质量门禁 → verify：lint、typecheck、unit、build、三浏览器全量 E2E、audit、fixture hash、默认 14 个非报告产物 hash 与 Web/原生消费证据全部通过。

### Slice 3F Architecture Review

- 模型采用 Text intent + 内嵌 canonical bitmap：字体、cmap、advance、kerning 与 outline 只在 `source-text` compiler 中解释；RenderPlan 先解析为普通 raster source，RasterBackend 与三平台 adapter 不感知字体。
- ProjectDocument 计划升至 schema v7；v1–v6 确定迁移，v7 稳定往返，schema v8 及以上只读。Text 打开只校验内嵌 PNG，不重新编译；当前 registry 漂移不破坏长期还原，再次编辑时才要求原始 font fingerprint 匹配。
- Text v1 限定 NFC 后 1–12 个 U+0020–U+007E 标量，拒绝首尾空格与复杂脚本。12 款静态字体来自固定 Google Fonts repository commit，全部逐文件锁定 OFL-1.1、byteLength、SHA-256、内部名称与 style。
- 编译器禁用 `FontFace`、CSS/system font、Canvas `fillText` / `measureText`；OpenType.js 只逐 code point 使用 cmap、advance、kerning 与 glyph outline，避开不在 v1 合同内的复杂脚本 shaping。
- UI 使用 Image / Text / Examples 三个真 tabs。Text 输入与字体选择先停留在草稿，显式 Apply 成功后一次性替换 Source 并形成一条 Undo；失败、竞态或缺字不修改项目、history 或 recovery。
- Android foreground 与 monochrome 对 Text 固定报告 `ineligible:text-source` 并输出 bitmap；即使 compiler 内部产生 outline，也不得升级为 VectorDrawable。

### Slice 3F Progress Review

- 12 款静态 TTF 与原始 OFL-1.1 文本已固定到 Google Fonts commit `389b770410cc0b7c21c85673bfa2077420fe7f65`；registry、coverage、renderer、NOTICE、字体与许可证的 byteLength/SHA-256 均由 `fixtures:hash` 验证，`opentype.js` 固定为 2.0.0。
- Text v1 只接受 NFC 后 1–12 个 U+0020–U+007E 标量且拒绝首尾空格；compiler 逐 code point 使用 cmap、advance、kerning 与 glyph outline，生成唯一 1024×1024 sRGB canonical PNG。每会话同一字体 load 会复用，失败会清除缓存以允许重试，无系统、CSS、Canvas text 或远程 fallback。
- ProjectDocument 已升至 schema v7，Doctor report 升至 v4；v1–v6 确定迁移、v8+ 只读。Text 项目只嵌入 `assets/source.png` 与 intent/provenance，打开、恢复、Undo/Redo 和导出干净项目均不重新读取字体。
- 项目 create/replace 与异步 Save/Export ownership boundary 会复制 TypedArray；高频 history snapshot 继续共享只读 payload，避免手势每帧复制。Text 项目打开会在 trust boundary 拒绝完全透明 canonical raster。
- Source 已形成 Image / Text / Examples 三个可访问 tabs；Text 草稿、字体、明确 Apply、dirty Save/Download gate、失败原子性与 Text→Text Undo/Redo 已在真实浏览器覆盖。Firefox compositionend/final input 不再重复编译；WebKit 原生字体 select 在移动端保持 44px 点击高度与 16px 字号。
- Text 与上传同一 canonical PNG 的全部非报告、非 README 平台产物 hash 相同；Text 输出为 22 个 Doctor-verified artifacts / 23 个 ZIP entries，Android foreground/monochrome 固定 bitmap 且不生成对应 VectorDrawable。
- `lint`、`typecheck`、23 files / 221 Vitest、生产构建、51/51 Chromium/Firefox/WebKit E2E、全部 fixture hash 与 `npm audit --audit-level=moderate` 均通过；生产 CSS/JS gzip 分别为 5.24KB/217.56KB，仍低于 350KB 初始 JS 目标。
- Web 产品消费工程验证 8 个产物并在三浏览器 3/3 通过；Android/iOS 产品 ZIP 分别物化 13/3 个 Doctor-verified 产物。Android 权威构建仅受缺 JDK 17/Android SDK 阻断，iOS 仅受当前未选择完整 Xcode 26.6 阻断。

## Slice 3G：Target Overrides

- [x] 建立 schema v8、严格 sparse override 联合与 v1–v7 → 空 overrides 的确定迁移；v9+ 保持只读提取
- [x] 建立唯一 TargetRecipeResolver，固定 shared → target → appearance/subconfig 解析顺序，并让 RenderPlan 只消费完整 resolved recipe
- [x] 接通当前真实产物：Android base/monochrome、iOS Any、Web regular/maskable；Legacy、Play Store、Dark/Tinted 在 Slice 4 前保持 dormant / Preview only
- [x] 贯通 override Background Image 的固定 project asset path、hash/PNG trust boundary、snapshot/isolate ownership、Save/Open 与 recovery
- [x] 将 Target rail 升级为独立 active/enabled/diagnostic/override 状态，并实现桌面 Customize、Reset to shared/target、Undo/Redo 与 <900px 只读保留摘要
- [x] 将 override provenance 与 resolved scope 纳入 Doctor、三浏览器差分 E2E 和 Web/Android/iOS 产品消费 runner

### Slice 3G Review

- ProjectDocument 已升至 schema v8；平台严格联合限制 monochrome、maskable/Play Store、Legacy shape 与 iOS appearance 节点。v1–v7 打开后确定迁移为 `overrides: {}`，v9+ 只读提取。
- 唯一 TargetRecipeResolver 固定执行 shared → target → appearance/subconfig；RenderPlan 的输入面已收窄为 source + 完整 SharedRecipe，不接触 platform ID 或 sparse override。
- Android Adaptive/monochrome、iOS Any、Web regular/maskable 已消费 resolver；差分测试证明 monochrome 只改自身 VectorDrawable、maskable 只改两张 maskable PNG、iOS target override 只改 Any PNG，Legacy/Play Store/Dark/Tinted 保持 Slice 1 字节不变。
- 8 个允许 Background Image 的 override scope 使用固定 ZIP 路径；schema、entry set、canonical PNG/hash/dimension trust boundary、snapshot/isolate、Save/Open 与 recovery 非别名回归均已通过。Monochrome 不允许 background，因此没有对应 asset path。
- Doctor report 已升至 v5，记录 target resolved scopes、字段级 override provenance、Slice 1 / Preview-only delivery 状态与 Android resolved effect/vector eligibility。
- Target rail 将 active、enabled、diagnostic 与 override 状态分离；选择或打开 Customize 不创建覆盖，首次字段编辑才写入 sparse patch。Reset scope/target、enable/disable 与 Undo/Redo 均保持项目/会话边界，至少一个 target 必须启用。
- Preview、adapter、validator 与 Doctor 都先显式调用 TargetRecipeResolver。完整 ProjectDocument 不再能凭 TypeScript 结构兼容直接进入 renderer；只有 `createRenderProject` 创建的 branded resolved input 才能渲染。
- 桌面 1440/1000 可完整编辑；768/390/360 显示只读保留摘要。额外覆盖 600/599/480 响应式断点后，根页面无横向溢出、目标卡片无重叠，最小点击区不低于 44px。
- `target-overrides` 产品场景从生产 UI 分别编辑 Android Adaptive/monochrome、iOS Any、Web maskable，Doctor v5 精确验证 5 个 delivered scopes、字段 provenance 与 5/3/6 平台产物分布。Web 消费工程三浏览器 3/3 通过；Android/iOS 分别物化 5/3 个 Doctor-verified 产物后，仅因本机缺 JDK 17/Android SDK、完整 Xcode 26.6 而明确 exit 2。
- `lint`、`typecheck`、26 files / 244 Vitest、生产构建、54/54 Chromium/Firefox/WebKit E2E、fixture hash 与 `npm audit --audit-level=moderate` 全部通过；生产 CSS/JS gzip 为 5.70KB/223.30KB，默认 14 个非报告产物 hash 零回归。

### Slice 3G 验证计划

1. schema 与 ownership → verify：v1–v7 迁移为 `overrides: {}`，v8 稳定往返；每个 override image 使用固定安全路径并验证 canonical PNG/hash，异步 Save/Export 隔离其 TypedArray，history 手势不重复复制。
2. 单一解析权威 → verify：无覆盖严格等于 shared；target patch 传播到其当前产物，appearance/subconfig 只改变自身；Foreground 按字段合并，Background 整体替换；adapter、Preview 与 validator 消费同一个 resolved recipe。
3. 平台隔离 → verify：Android monochrome patch 只改变 monochrome 且保持 effect-free，Web maskable patch 只改变两张 maskable PNG，iOS base patch 只改变 Any；dormant Legacy/Play/Dark/Tinted 不得意外增加 Slice 1 文件。
4. 用户意图链 → verify：选择 target 不创建覆盖；显式 Customize 才创建 sparse 字段；Reset to shared/target 与 enable/disable 都是单步 Undo，Disable 保留覆盖，至少一个 target enabled。
5. 响应式与可访问性 → verify：1440/1000 视口可完整编辑，768/390/360 只读保留 summary 且无横向溢出；键盘、焦点、读屏能区分 active/enabled/diagnostic/override/preview-only。
6. 质量门禁 → verify：lint、typecheck、unit、build、三浏览器全量 E2E、audit、fixture hash、默认产物零回归和 target-overrides 三平台产品消费证据全部通过。

### Slice 3G Architecture Review

- `ProjectDocument.overrides` 按 Android/iOS/Web 严格分组。每个 target 有 base `recipe` patch；Android subconfigs 为 monochrome/legacy/playStore，iOS appearances 为 dark/tinted，Web subconfig 为 maskable。Target enablement 继续只由 `enabledTargets` 管理，不在 override 中复制第二份状态。
- 通用 `RecipeOverride` 只包含可选 Foreground 字段与可选完整 Background 联合。Monochrome 使用不含 effect/background 的专用 foreground patch；maskable/Play Store 使用 scale、position、background 专用 patch；Dark/Tinted 的 alpha/grayscale 是 fixture output policy，不作为用户 recipe 字段。
- Optional appearance node 保存 `enabled` 与 recipe patch，以便关闭 appearance 时保留定制。Reset scope 删除当前 node/patch；Reset target 删除整个 target override；两者都不修改 shared recipe 或其他 target。
- 新 `TargetRecipeResolver` 接受严格 scope union，输出完整 `SharedRecipe`。RenderPlan、Canvas、VectorDrawable 与 validator 不分支读取 sparse patch；平台 safe-zone ratio、mask、尺寸与 output policy 仍由 adapter 解释 fixture。
- v8 保存 override background images 到 scope 对应的固定 `assets/overrides/.../background.png`，禁止动态路径。`snapshotProject` 复制 override 容器但共享只读 asset payload；`isolateProject` 深复制所有 override raster。
- 当前 adapter 仍使用 Slice 1 profile：3G 只让已有 Android Adaptive/monochrome、iOS Any、Web regular/maskable 消费覆盖。Slice 4 切换 `mvp` profile 后才让 Legacy/round/Play Store 与 Dark/Tinted 成为正式产物，并以真实 AAPT2/Xcode 证据关闭门禁。

## Slice 4A：Web 完整产物合同

- [x] 建立单一的逐平台当前 delivery profile 映射，让 adapter、validator 与 Doctor 不再各自硬编码 `slice1`
- [x] 将 Web 切换到 `mvp` profile，生成 16/32 双帧 `favicon.ico` 与 180px `apple-touch-icon.png`
- [x] 让 validator 对 ICO 帧目录、PNG payload 与 resolved Web recipe 做字节级验证，并保持 regular/maskable scope 隔离
- [x] 将 Doctor 升级为新 schema，准确报告 Android/iOS Slice 1、Web MVP 与 preview-only scopes
- [x] 更新生产 E2E、默认产物基线与 Web 产品消费工程，使 favicon/touch 不再来自固定补丁 fixture
- [x] 通过 lint、typecheck、unit、build、54 项三浏览器 E2E、audit、fixture hash 与 Web 三浏览器消费门禁

### Slice 4A 验证计划

1. profile 单一事实源 → verify：每个 adapter node、validator 期望集合与 Doctor fixture profile 都读取同一 target profile；混合推进期不得用 Web MVP 冒充 Android/iOS 已完成。
2. ICO/Touch 语义 → verify：ICO 恰含 16/32 两个 PNG frame，目录尺寸与 payload 一致且每帧等于 Web regular resolved RenderPlan；touch icon 为 180×180 同一 regular recipe。
3. 覆盖隔离 → verify：Web base patch 改变 favicon、touch 与全部继承 base 的 regular/maskable raster；maskable patch 仍只改变两张 maskable PNG。
4. 产品消费 → verify：生产 ZIP 的 8 个 Web 产物全部经 Doctor hash 验证后进入最小 PWA，三浏览器加载 favicon、touch 与 manifest 四图，不再混入固定完整合同资产。
5. 零回归 → verify：Android/iOS 当前 artifact set 与 deterministic bytes 不变，原生 runner 继续先物化产品产物再明确报告环境阻断。

### Slice 4A Review

- `deliveryProfileFor(target)` 是 adapter、validator 与 Doctor 的单一当前 profile 来源；混合推进状态明确为 Android/iOS `slice1`、Web `mvp`，Doctor report 升至 schema v6。
- Web adapter 从 regular resolved recipe 生成 16/32 两个 canonical PNG frame 并封装确定性 ICO，同时生成 180×180 touch PNG；maskable 仍只使用独立 maskable resolved recipe。
- Validator 解码 ICO 目录与每个完整 PNG payload，再与同一 regular RenderPlan 重新编码的期望字节比较；有效但像素错误的 ICO 会以 `web.favicon-render` 阻断。
- 默认生产 ZIP 现在是 16 个 artifacts / 17 entries；Android 5 与 iOS 3 个既有 deterministic artifacts hash 不变，既有 Web regular/maskable/manifest hash 也不变。新增 favicon/touch 分别为 `0e787055…07d12` / `99c166d2…70fcc`。
- `target-overrides` 场景精确验证 Android/iOS/Web 的 5/3/8 产物分布与 Web `mvp` scope provenance。Web 消费工程的 8 个文件全部标记为 `product-export`，Chromium/Firefox/WebKit 3/3 通过，不再混入固定 favicon/touch。
- `lint`、`typecheck`、27 files / 247 Vitest、生产构建与 54/54 主应用三浏览器 E2E 通过；CSS/JS gzip 为 5.70KB/224.04KB，仍低于 350KB JS 目标。`npm audit` 为 0，fixture hash 未变。
- Android/iOS runner 使用当前混合 profile ZIP 后仍分别物化 5/3 个 Doctor-verified 产物，再因缺 JDK 17/Android SDK 与完整 Xcode 26.6 明确 exit 2；没有把环境阻断写成成功。

## Slice 4B.0：Android MVP 证据准备

- [x] 让产品 ZIP materializer 显式核对预期 delivery profile、fixture 身份与闭合 artifact set
- [x] 让 Android runner 分别处理 Slice 1 / MVP 的 Manifest、round resources 与 Play Store PNG
- [x] 将 Android 结构预检改为可复用输入验证器，并支持 adaptive layer 的 VectorDrawable / raster 混合引用
- [x] 为 Android MVP 的 all-vector、mixed 与 all-raster 条件解析建立精确产物数量回归
- [x] 通过 unit、lint、typecheck、结构预检与正反向产品 ZIP 验证

### Slice 4B.0 验证计划

1. profile 真实性 → verify：materializer 必须收到调用方声明的 profile，并逐项核对 Doctor fixture profile、spec/contract ID、version、hash 与目标 artifact 闭合集；错误 profile、缺项、增项或元数据漂移均拒绝。
2. 双 profile runner → verify：Slice 1 产品输入移除 `roundIcon` 且不要求 round/Play；MVP 输入保留并检查 `roundIcon`、五密度 round resources、round adaptive XML 与 512px Play PNG。
3. 混合 layer 结构 → verify：结构预检从实际输入判断 background/foreground/monochrome 各自使用 `drawable` VectorDrawable 还是 `mipmap` raster，并要求 adaptive XML 引用相同资源类型。
4. 条件数量 → verify：Android MVP all-vector 为 17 个文件节点，单层 raster 为 21 个，三层 raster 为 29 个；Slice 1 仍保持现有闭合集。
5. 边界不扩张 → verify：本子步不切换 Android 生产 delivery profile，不生成 Legacy squircle，也不把缺失的 JDK/SDK 权威构建写成通过。

### Slice 4B.0 Review

- materializer 现在要求调用方独立声明预期 profile，并用提交内 fixture 重新解析条件产物；Doctor schema/profile、spec/contract ID/version/hash、resolved scope、metadata、ZIP entry set 与逐文件 byteLength/SHA-256 任一不一致都会在清空输出目录前拒绝。
- ZIP 解包复用生产 `unpackZip` 的大小、重复路径、路径安全、CRC 与解压边界；输出只允许写入 `.tmp/toolchains/` 的非根真实后代，避免把内部消费脚本变成任意目录递归删除入口。
- Android 结构预检可接受固定 fixture 或物化产品目录与显式 profile；它从实际文件确定三层各自的 `drawable` / `mipmap` 表示，要求闭合文件集合，并从 parsed XML tree 验证真实 namespace、VectorDrawable path、Adaptive children 与 Manifest application 属性，不接受注释中的伪引用。
- Android runner 先把资源装入一次性工程并完成 profile-specific Manifest：Slice 1 必须移除且验证不存在 `roundIcon`；MVP 必须保留并验证 round legacy、round adaptive、Manifest 引用与 Play 512 PNG。固定 all-vector MVP 17 文件和自洽未来 Doctor ZIP 已通过；当前 mixed foreground raster 产品输入 9 文件也通过结构预检。
- Android MVP 条件解析精确守卫 all-vector 17、单层 raster 21、全 raster 29 个文件节点；materializer/structure CLI 的 11 项回归覆盖正确 Slice 1、未来 MVP、错误 profile、fixture drift、缺项、增项、iOS delivery 矛盾、输出 containment、symlink anchor、XML 注释绕过与错误 round Manifest。
- iOS 当前产品 runner 继续只接受 `slice1`，并将 materialization 证据命名为 `materialized-input.json`，不再冒充结构预检；Android/iOS 都先清除旧 evidence 并写入 running，再拒绝错误 profile，避免保留陈旧 passed。Dark/Tinted 的可复用结构 verifier 已在 Slice 4C.0 补齐，但生产 profile 仍须等待真实交付与 Xcode 证据后才能切换。
- `lint`、`typecheck`、28 files / 259 Vitest 与生产 build 通过；fixture hash 未变。Android 默认与 foreground-effect runner 都在产品物化和结构预检通过后，因本机缺 JDK 17 / Android SDK 明确 exit 2；iOS 默认在 3 文件物化后因只有 Command Line Tools 明确 exit 2；Web 产品消费仍为三浏览器 3/3。
- 本子步没有切换 Android/iOS 生产 profile，也没有新增下载文件。下一真实 Android 交付切片必须先冻结默认 Legacy shape 与 squircle 确定性几何；切 profile 时还必须让 Doctor 在无 override 时也报告 delivered Legacy / Play Store scope。

## Slice 4C.0：iOS AppIconset 结构证据准备

- [x] 从固定 Xcode fixture 中提取可复用 AppIconset 结构验证器
- [x] 让固定完整 fixture 与产品 Slice 1 输入共享精确文件集、selector 与 PNG 语义验证
- [x] 在 iOS 产品 runner 的 Xcode 环境探测前生成独立 structural preflight 证据
- [x] 增加额外文件、selector 漂移、PNG 损坏与 appearance 语义的反向回归
- [x] 通过 lint、typecheck、unit、fixture preflight 与产品 iOS runner 验证

### Slice 4C.0 验证计划

1. 单一结构语义 → verify：固定 MVP fixture 与产品 Slice 1 输入由同一验证核心按声明 profile/appearance 解析合同，不维护两套文件和 PNG 规则。
2. 文件闭包 → verify：实际 AppIconset 与根 README 必须精确等于解析后的 artifact set；缺项、增项、symlink、空文件或目录冒充均拒绝。
3. selector 闭包 → verify：`Contents.json` 的 version、filename、idiom、platform、size 与 luminosity appearance 必须逐项精确对应已交付 PNG，不能引用未交付 Dark/Tinted 或留下孤立图片。
4. PNG 语义 → verify：共享 PNG inspector 验证 CRC/chunk/decode、1024×1024、sRGB 与可见像素；Dark 要有透明像素，Tinted 要为 grayscale；产品 Any 不擅自增加 opaque 限制。
5. 证据边界 → verify：产品输入在 Xcode probe 前写出 structural preflight；本子步仍只接受 `slice1`，且不得把结构预检或 Command Line Tools 阻断写成 Xcode/actool 通过。

### Slice 4C.0 Review

- `verifyIosAppIconDelivery` 现在按提交内 iOS fixture、声明 profile 与 enabled appearances 解析唯一 artifact set；固定 MVP fixture 与产品 Slice 1 输入共享同一文件、selector 和 PNG 验证核心。
- 验证器遍历真实输入树并精确核对文件与目录闭包；缺项、增项、空文件、特殊文件或任意层 symlink 均拒绝。固定 Xcode 工程只通过显式四文件 allowlist 进入闭包，README 仍是合同产物。
- `Contents.json` 只接受闭合的 `images` / `info` 结构、非空 author、version 1，以及与已交付 PNG 一一对应的 filename、idiom、platform、size 和 luminosity selector；未知、重复或 preview-only 引用不能绕过。
- iOS PNG 改为复用共享 inspector 的 CRC、chunk 顺序、IDAT、解压与 scanline 检查，同时保留合同要求的显式 sRGB chunk、1024×1024 和可见像素。Dark 必须含透明像素、Tinted 必须 grayscale；产品 Any 只记录 alpha 并继续交给 Xcode 判定，固定样例的不透明要求没有泄漏到产品合同。
- 产品 runner 顺序已固定为 Doctor materialize → structural preflight → 替换一次性 AppIconset → Xcode probe；`materialized-input.json` 与 `structural-preflight.json` 保持独立，失败前会删除旧结构成功证据。单文件证据删写也先经过 canonical、非 symlink 的 `.tmp/toolchains` 路径守卫。
- 新增 8 项正反向回归，覆盖 Slice 1 正常输入、透明 Any、额外 Dark、selector 漂移、PNG CRC 损坏、opaque Dark、colored Tinted 与 symlink evidence redirect。全量为 29 files / 267 Vitest，lint、typecheck、fixture hash 与生产 build 通过。
- 真实默认产品 ZIP 已物化并结构验证 3 个 iOS Slice 1 产物，随后因本机仅有 Command Line Tools 明确以 `unavailable / probe / exit 2` 停止；没有切换 iOS 生产 profile，也没有把结构证据写成 actool/Xcode 通过。

## Slice 4D：Native Delivery 深 Module 与 Android MVP

- [x] 建立单一 `TargetDeliveryPlan` Module，集中 profile、fixture context、artifact definitions、scope 与 resolved recipe
- [x] 让 exporter、三个平台 Adapter、validator 与 Doctor 消费同一 plan，删除各自重算的交付语义
- [x] 用当前 Android/iOS Slice 1 与 Web MVP 回归证明等价迁移，默认非报告产物 hash 不变
- [x] 在版本化 Android fixture 中冻结 Legacy 默认 Square 及 Squircle 确定性几何
- [x] 实现 Android Legacy/round/Play Store 渲染、语义验证与集成 README
- [x] 开放 Android Legacy shape 与 Play Store 高级 Customize scope，保持 Undo/Redo 与项目往返
- [x] 切换 Android 生产 profile 为 MVP，Doctor 无 override 时仍报告四个 delivered scopes
- [x] 通过 lint、typecheck、unit、build、fixture hash、Android 结构 runner 与产品物化验证

### Slice 4D 验证计划

1. 单一交付事实源 → verify：一个 target plan 唯一决定 profile、fixture、resolution context、artifact 闭包与 scope delivery；Adapter、validator、Doctor 不再单独调用 `deliveryProfileFor()` 或重建 conditions。
2. 等价迁移 → verify：切换 Android profile 前，默认项目的 Android/iOS/Web 非报告产物路径、字节与 SHA-256 不变；只允许 Doctor 的 renderer/provenance 版本按计划变化。
3. Android shape 语义 → verify：Legacy 默认 Square，显式 Squircle 消费 fixture 几何，round 五密度固定 Circle；Play Store 512px 保持完整方形，不预裁 mask，不增加外阴影。
4. Android 产物闭包 → verify：all-vector 17、单层 raster 21、三层 raster 29 个文件节点；Legacy/round 变体顺序与 density fixture 一致，adaptive round XML 与 Manifest 引用闭合。
5. UI 意图与发布边界 → verify：Advanced Customize 能创建/编辑/重置 Legacy 与 Play Store；当前机器若缺 JDK/SDK，runner 必须在产品物化与结构通过后以 `unavailable` 停止，不写成真实 AAPT2/Launcher 通过。

### Slice 4D Review

- `TargetDeliveryPlan` 已成为 profile、fixture context、artifact definitions、scope delivery、resolved recipe 与 override provenance 的单一纯函数边界；Exporter、Adapter、validator 和 Icon Doctor 消费同一 plan。切换 Android profile 前的等价回归证明当时 16 个非报告产物路径与 SHA-256 均未改变。
- Android spec 为 v1.1.0，artifact contract 为 v1.1.1；Legacy/round artifact provenance 显式关联正式 shape geometry 规则。Legacy 默认 Square；显式 Squircle 使用 fixture exponent 4 与固定 4×4 coverage；round 五密度固定 Circle；Play Store 生成完整 512×512 方形 PNG。默认 all-vector Android MVP 闭包为 17 个产物，条件回归继续守卫单层 raster 21 与三层 raster 29。
- Android Advanced Customize 已交付 Adaptive、Monochrome、Legacy、Play Store 四个 scope。切换 scope 不创建意图；Legacy shape/recipe 与 Play Store background/scale/position 保持稀疏覆盖，Reset、Undo/Redo、recovery 与正式项目往返沿用既有 ProjectDocument/history 边界。
- 当前全量门禁为 32 files / 287 Vitest、Chromium/Firefox/WebKit 54/54 E2E；lint、typecheck、production build、fixture hash、`npm audit` 均通过。新建 Chromium 生产 ZIP 包含 28 个 Doctor-verified 产物，其中 Android 17、iOS 3、Web 8；target override 生产场景也通过。
- Android 产品 ZIP 已物化 17 个 MVP 产物并通过结构预检。权威 runner 随后仅因本机缺 JDK 17 与 `ANDROID_HOME` 明确以 exit 2 / `unavailable` 停止，没有将结构证据冒充 AAPT2、Gradle 或 Launcher 通过。
- 下一交付子步是 iOS Any/Dark/Tinted：只在用户显式启用 appearance 时增加 Dark/Tinted PNG 与 selector，并继续把完整 Xcode/`actool` 结果作为独立发布门禁。

## Slice 4E：iOS Any / Dark / Tinted MVP

- [x] 冻结版本化 iOS appearance rendering 语义：Dark validate-only transparency；Tinted final-composite grayscale 与 alpha preserve
- [x] 建立 Preview、iOS Adapter 与 validator 共用的 appearance renderer 和动态 Contents serializer
- [x] 实现 Any-only、Dark-only、Tinted-only 与双 appearance 的条件 artifact 闭包及精确反向验证
- [x] 开放 iOS Any / Dark / Tinted Advanced Customize、显式 Enable/Disable 与 Dark 透明背景动作
- [x] 保持选择 scope 不创建意图；编辑自动启用，Disable 保留 recipe，Reset 删除 node，全部接入 Undo/Redo 与项目往返
- [x] 切换 iOS 生产 profile 为 MVP，并更新 Doctor、生产 E2E、materializer 与生成型 Xcode runner
- [x] 通过 lint、typecheck、unit、build、fixture hash、三浏览器 E2E、iOS 产品物化与结构预检

### Slice 4E 验证计划

1. 像素单一语义 → verify：Any/Dark 原样消费 resolved recipe；Tinted 在最终 composite 上按 fixture 的 54/183/19 整数 sRGB luma 灰度化并保留 alpha；Preview、Adapter、validator 不各自实现变换。
2. Dark 显式意图 → verify：Enable 不静默改像素；全不透明 Dark 被 `ios.appicon.dark-has-transparency` 阻断；“Use transparent background”形成可 Undo 的 appearance background override。
3. 条件闭包 → verify：无节点或 disabled 节点为 3 个 iOS 产物；Dark-only / Tinted-only 各 4 个；二者 enabled 为 5 个，Contents selector 与 PNG 一一闭合。
4. 覆盖与生命周期 → verify：选择 scope 不建 node；编辑自动 enabled；Disable 保留 recipe 但不输出；Reset 删除 scope；Dark/Tinted patch 只改变自身，iOS base patch 传播到所有继承 appearance。
5. 证据边界 → verify：产品 ZIP 先经 Doctor materialize 与共享 structural preflight；本机只有 Command Line Tools 时随后 exit 2 / unavailable，不声称 Xcode 26.6、actool、Assets.car 或 device/simulator build 通过。

### Slice 4E Review

- iOS spec 已冻结为 v1.1.1 / `sha256-093a8af5c60cd92a837c083b8a3e2f56efe90800e814820680d89a0012c916a4`，artifact contract 为 v1.0.1 / `sha256-4b76c42e7b2be8e2e4bc1ae4db6a440a7460cfb32c9b0e1a04d072c14d64bf63`。Preview、Adapter 与 validator 共用同一 appearance renderer；Tinted 使用 54/183/19、除数 256 的 nearest integer luma 并保留 alpha。
- Any / Dark / Tinted Advanced Customize 已贯通显式 Enable/Disable、编辑自动启用、Dark transparent background、Reset、Undo/Redo、recovery 与正式项目往返；选择 scope 不创建意图，Disable 保留 recipe 但不交付。
- 当前 iOS MVP 闭包为 Any-only 3、Dark-only 4、Tinted-only 4、双 appearance 5 个产物。四个生产生成场景均通过 Doctor、materializer 与共享 structural preflight，Contents selector、像素语义与报告 scope 一一闭合。
- 审计补齐了精确 `sourceRuleIds` / fixture provenance、独立 visible-pixels 规则、单 appearance 生产闭包、失败生成证据清理，以及 `Assets.car` 对 Any 与每个 enabled appearance 的逐项 rendition 验证；未知 appearance metadata 不能冒充 Any。
- 当前全量门禁为 35 files / 318 Vitest、Chromium/Firefox/WebKit 57/57 E2E；lint、typecheck、production build、fixture hash 与 `npm audit` 通过。正式 Save/Open E2E 使用全新浏览器上下文，明确隔离非权威 IndexedDB recovery。
- 真实双 appearance 产品 ZIP 已物化并结构验证 5 个 iOS MVP 产物；权威 runner 随后因本机只有 Command Line Tools 明确以 exit 2 / unavailable 停止。没有将 structural preflight 写成 Xcode 26.6、`actool`、`Assets.car` 或 device/simulator build 通过。

## Slice 4F：Icon Doctor 分级、确认与原子 ExportAttempt

- [x] 冻结版本化 `DoctorIssue`、severity 与 warning confirmation key；确认只绑定当前 `recipe hash + target + fixture hash + rule ID` 的 ExportAttempt
- [x] 从当前 fixture 的 `enforcement: doctor | integration-doc` 派生 Error / Warning / Info，并只评估不可变项目快照与同次 staging artifact graph
- [x] 在同一 ExportAttempt 中加入 warning review seam：Error 阻断、Warning 未确认暂停、显式确认后继续、Info 不要求确认；任何项目、目标或 fixture 变化都不复用确认
- [x] 将 Doctor UI 改为真实 Summary / target-rule Group / Item / Fix-or-Review action，并让 Copy diagnostics 排除素材、配方和其他项目数据
- [x] 保留现有真实 render / validate / report / package / verify 进度、AbortSignal 与原子 staging；为后目标失败、warning 拒绝、各阶段取消和 cleanup 失败补充注入式反向测试
- [x] 通过 lint、typecheck、unit、build、fixture hash、三浏览器 E2E、audit 与生成型产品消费验证

### Slice 4F 验证计划

1. 诊断事实源 → verify：issue 的 severity、target、rule ID、source details、影响对象与 next action 都从当前版本 fixture 和实际 artifact graph 派生，报告不接受 runtime cache 或 UI 重算。
2. 确认生命周期 → verify：未确认 Warning 在同一不可变 ExportAttempt 内暂停；确认键只对该 snapshot/target/fixture/rule 有效，编辑、目标变化、取消、失败或新尝试后失效；Info 永不要求确认。
3. 原子状态机 → verify：现有阶段、Cancel 与 staging ownership 保持单一；Error、拒绝 Warning、后目标失败、encode/package/verify/cleanup 失败和每阶段取消均不产生 ZIP 或 Passed 证据。
4. UI 与隐私 → verify：Doctor 持久显示三类计数、按 target/rule 分组与明确动作；未验证、失败、取消、过期 Passed 可区分；复制诊断只包含版本、规则、状态和 artifact metadata。
5. 回归边界 → verify：默认三目标输出只有报告在新增诊断字段后发生合同内变化；所有平台 artifact 路径、字节、SHA-256 与当前 Slice 4E 基线保持不变。

### Slice 4F Review

- `DoctorIssue` schema v1 与 Doctor report v7 已成为导出诊断事实源。Warning confirmation 会重新计算当前 target resolved scopes 的 recipe hash，并绑定 target、当前 fixture hash 与 rule ID；report validator 同时强制 canonical `issueId = target:ruleId`、逻辑身份唯一和同次 key，别名重复或伪造 key 均拒绝。
- Error / Warning / Info 从当前 fixture rule、实际 staging graph 与 immutable `TargetDeliveryPlan` 派生。Web maskable safe-zone 读取 resolved foreground 的真实 alpha 并逐像素核对 fixture 圆形安全区，不再用轴向配方近似；validator Error 会携带规则来源、appliesTo、fixture 身份和闭包内 affected artifact。
- UI 已区分 validating、reviewing、passed、passed-with-warnings、failed 与 cancelled；按 target 分组显示规则与来源，失败保留真实 phase，只把对应 target 标为 Error。卸载会取消 warning resolver、abort 当前 attempt，并阻止迟到下载；Doctor 操作按钮均不小于 44px。
- Copy diagnostics 只输出诊断 schema、状态、计数、规则、公开来源与 artifact metadata；通用异常文本、素材、配方、source hash、recipe hash 和 confirmation key 不进入剪贴板。
- 全量门禁为 37 files / 338 Vitest、Chromium/Firefox/WebKit 60/60 E2E；lint、typecheck、production build、fixture hash 与 `npm audit` 通过。两轮独立终审均无剩余 P1/P2。
- default、background-image、target-overrides 与 iOS appearance 生产 ZIP 均经共享 report validator 验证。Web 三个产品输入各为 3/3；Android 物化/结构验证 17/21/17 个产物后仅因缺 JDK 17/Android SDK 停在 unavailable；iOS 六个输入物化/结构验证 3/3/3/4/4/5 个产物后仅因未选完整 Xcode 26.6 停在 unavailable。
- Android spec 随 outer-shadow 修复升至 v1.1.2，hash 为 `sha256-3dbcce3d755c2740ede6269a23d28ed26fa8b8ef19dfaffacd17ef7d4e3ce809`；其修复动作指向真实继承 Effect 的 Android / Adaptive scope。

## Slice 5A：基础离线与安全更新交接

- [x] 接入 prompt-style Service Worker；只在用户明确同意且恢复检查点回读成功后激活新版本，不使用可能丢失编辑状态的自动更新
- [x] 预缓存 app shell，使用独立同源字体 runtime cache；不把约 1.4 MiB 字体全部塞进初始 precache
- [x] 建立 Online / Offline / Offline ready / Update available 状态，离线时标注尚未缓存的候选字体
- [x] 更新交接期间冻结编辑；当前项目先写入并回读验证 recovery checkpoint，失败时保留旧版本并要求保存 `.icon-project`
- [x] 在 Chromium、Firefox、WebKit 验证首次在线加载后断网重载、默认三目标导出、已缓存 Text 字体编辑与恢复
- [x] 通过 lint、typecheck、unit、build、Service Worker/manifest 检查、全量 E2E、audit 与现有产品消费回归

### Slice 5A 验证计划

1. App shell → verify：生产构建生成 manifest 与 Service Worker；首次在线 ready 后三浏览器断网重载仍能打开完整工作台。
2. 字体边界 → verify：构建 precache 不含 TTF；在线成功使用的字体进入同源 runtime cache，离线候选列表明确区分 cached / unavailable。
3. 更新安全 → verify：`onNeedRefresh` 只显示提示；Apply update 先冻结编辑、保存并回读 recovery，成功才调用 SW activation，任一步失败都不 reload 且要求正式项目保存。
4. 离线能力 → verify：缓存 app shell 与当前字体后，离线重载能编辑 Text 并完成默认 Android/iOS/Web 原子 ZIP。
5. 回归边界 → verify：现有 60 项三浏览器流程、Doctor 报告、平台产物字节、fixture hash 与产品消费工程不因 Service Worker 接入改变。

### Slice 5A Review

- 生产构建使用 prompt-style Service Worker；发现新版本只提示，用户明确执行后才进入更新交接。可编辑项目必须先完成 IndexedDB 持久写入、事务完成、精确记录回读、容器 hash 与可编辑项目深度一致验证，memory fallback 不得批准 reload。
- app shell precache 固定为 5 项、892.91 KiB，不含任何 TTF；12 款同源字体只有在完整 SHA-256、metadata 与 cmap 校验通过后才进入独立 `icon-font-assets-v1` runtime cache。离线字体列表准确标注 Cached / Unavailable，未缓存字体不可误选。
- UI 已覆盖 Online、Offline、Offline ready、Update available、Reload required 与 registration failure。更新期间包括 reset 在内的编辑动作全部冻结；checkpoint、激活或接管失败会保留当前版本和 Undo/Redo 历史，并要求先保存 `.icon-project`。
- Chromium、Firefox、WebKit 都在生产构建首次在线受控后关闭测试自有源站，再从 Service Worker 重载；默认 Android/iOS/Web ZIP、恢复项目、已缓存 Text 字体编辑与离线 ZIP 均通过。完整 E2E 以 1 worker、0 retry 通过 66/66；三个曾受异步导入边界影响的 WebKit 场景额外连续通过 18/18。
- 全量门禁为 39 files / 363 Vitest；lint、typecheck、production build、manifest/SW 结构、fixture hash 与 `npm audit` 通过。生产主 JS gzip 237.84 KiB；仍保留 Vite 的单 chunk 大于 500 KiB 非阻断警告，后续性能切片用实测决定是否拆分。
- Web 生成型最小 PWA 为 3/3；Android 产品 ZIP 物化并结构验证 17 个 MVP 产物后因缺 JDK 17/Android SDK 明确 exit 2；iOS 产品 ZIP 物化并结构验证 3 个 MVP 产物后因仅有 Command Line Tools、缺完整 Xcode 26.6 明确 exit 2。未把结构预检冒充权威原生构建。

## Slice 5B：桌面/移动可访问性与性能证据

- [x] 冻结桌面与移动自动化验收矩阵、性能预算、键盘路径和 screen-reader smoke 断言，不把观察式 3 分钟用户任务混入自动化结论
- [x] 为关键工作流补齐可重复的 WCAG 2.2 AA 自动检查、语义名称、焦点可见性、错误关联与键盘操作证据
- [x] 在 1440×900、768×1024、390×844 与 360×640 验证 DOM 顺序、固定导出 rail、44px 触控目标、无水平溢出和更新/离线状态可达
- [x] 对 production build 记录冷启动、导入、预览编辑与默认三目标导出的可复现实测，并按冻结预算给出本机 Passed；目标年份主流笔记本仍需外部实测
- [x] 通过 lint、typecheck、unit、build、三浏览器 E2E、audit 与产品消费回归；单列需要真实用户或原生工具链的外部证据

### Slice 5B 验证计划

1. 可访问性边界 → verify：自动扫描不出现 serious/critical 问题；所有关键动作有可访问名称、键盘路径、可见焦点、状态/错误关系与合理 DOM 顺序，自动检查不冒充完整人工审计。
2. 响应式边界 → verify：四个冻结视口均保持 44px hit area、无横向滚动、预览和固定 rail 可用；移动端 DOM 顺序与视觉顺序一致。
3. 性能事实源 → verify：只测 production build 和真实浏览器，区分初始 shell、延迟字体与导出成本；记录设备、浏览器、样例、运行次数与分位数，不从开发模式或 runtime cache 推断。
4. 用户任务边界 → verify：自动化只证明功能与性能预算；桌面 3 分钟任务必须另由 5–10 人观察式测试记录，不以脚本耗时替代。
5. 回归边界 → verify：可访问性标记、性能测量 seam 与必要拆包不得改变 ProjectDocument、RenderPlan、Doctor 或平台 artifact 合同。

### Slice 5B Review

- `tasks/slice5b-acceptance-matrix.md` 冻结四档视口、键盘/辅助技术 smoke、响应式断言与性能预算；自动化明确不冒充真人读屏、5–10 人观察式三分钟任务或原生工具链证据。
- axe 按 WCAG 2.0/2.1 A/AA 与 WCAG 2.2 AA 标签覆盖空白、导入、深色、错误和离线状态；Chromium、Firefox、WebKit 各 11 项，共 33/33 零违规。Canvas、Doctor heading、target 状态描述、错误关联、live region、断点焦点恢复与导出完成/取消焦点均有回归。
- 1440×900、768×1024、390×844 与 360×640 均验证 44px 关键触控面、移动端至少 16px 表单文字、页面无横向溢出、内部 target rail 滚动、固定 Download rail 与至少 180px 的紧凑预览。
- Light success token 已从不足 4.5:1 的 `#248a3d` 调整为 `#23833a`，选中态 soft action 背景降至 8%；自动扫描与关键 computed-style 断言共同守卫正常文本和交互状态。
- 性能只读取 app-owned native event/render/export measure，不用 Playwright 协议或轮询耗时冒充产品时间；production source digest 在整轮运行前后必须一致，每个默认 ZIP 均解包验证三目标、Doctor Passed、28 个产物与 29 个 ZIP entry。
- 最终代码门禁为 lint、typecheck、39 files / 363 Vitest、production build、三浏览器 99/99 E2E（1 worker、0 retry）、`npm audit` 0 vulnerabilities、六个平台/产物 fixture hash 不变；Web 生成型最小 PWA 为 3/3。
- Android 产品 ZIP 已物化并结构验证 17 个 MVP 产物，随后只因缺 JDK 17/Android SDK exit 2；iOS 产品 ZIP 已物化并结构验证 3 个 MVP 产物，随后只因未选择完整 Xcode 26.6 exit 2。真人 VoiceOver/NVDA/JAWS、5–10 人任务观察与目标年份主流笔记本性能仍是公共发布外部门禁。

### Slice 3C.1 验证计划

1. schema 演进 → verify：v1/v2 背景迁移为 solid，v3 Solid/Linear 稳定往返并由 v4–v6 确定迁移，schema 7 及以上只读。
2. 单一渲染语义 → verify：固定角度只产生一组 RenderPlan gradient endpoints，Canvas 与 Android XML 不重算角度。
3. 用户意图链 → verify：类型、两端颜色和角度可 Undo/Redo，并通过 recovery 与正式 Save/Open 恢复。
4. 平台交付 → verify：三浏览器核对 Web/iOS 渐变像素和 Android 渐变 XML；默认 Solid 的 14 个非报告产物 hash 不变。
5. 质量门禁 → verify：lint、typecheck、unit、build、全量 E2E、audit、fixture hash 与 Web 产品消费工程全部通过。

### Slice 3C.1 Progress Review

- `SharedRecipe.background` 已成为 `solid | linear-gradient` 意图联合；schema v3 保存模式、两端 sRGB 颜色和 0–359° 角度，v1/v2 都确定迁移为 solid，v4–v6 继续确定迁移，schema 7 及以上只读提取。
- RenderPlan 以 0° 左→右、90° 上→下的约定唯一派生覆盖 viewport 的 gradient endpoints；Canvas 与 Android serializer 直接消费该坐标，不各自重算角度。
- Android 背景保持既有 VectorDrawable artifact 与 `@drawable` 引用，gradient 使用 API 24+ inline complex color；Adaptive Icon 仅在 API 26+ 引用，默认 Solid XML 字节不变。
- Background 面板的 Solid/Linear、Start/End 和 Angle 已贯通 Preview、手势历史、Undo/Redo、IndexedDB recovery、正式 Save/Open、Doctor 与三平台原子导出；1440px 与 390px 真实渲染无水平溢出。
- `npm run lint`、`npm run typecheck`、16/16 test files 与 127/127 Vitest 通过；生产 JS gzip 124.98KB，三浏览器全量 E2E 为 39/39，Web 产品消费工程为 3/3。
- `npm audit` 为 0，六个 fixture hash 未变，默认 Solid 的 14 个非报告产物相对 3B 前 hash 仍全部不变。
- Android/iOS 产品 runner 已重新串行执行并分别物化 5/3 个 Doctor-verified 默认产物；原生权威构建仍受缺 JDK 17/Android SDK 与完整 Xcode 26.6 阻断。Linear Gradient 的真实 AAPT2/Xcode 候选证据仍待具备对应工具链的环境补齐。

## Slice 5C：公开说明面与部署门禁

- [x] 从工作台提供隐私、第三方 notices、规范来源和集成帮助的稳定公开入口
- [x] 由锁文件、已安装许可证和版本化素材 registry 确定性生成完整第三方 notice 文本
- [x] 在构建时验证公开页面、内部链接、官方来源、许可证版本和 Cloudflare Pages 安全 headers
- [x] 补齐 footer 与公开页面的桌面/移动、键盘和自动可访问性回归
- [x] 记录 Cloudflare Pages 当前项目事实；未确定公开品牌和项目名时不创建外部项目

### Slice 5C 验证计划

1. 公开入口 → verify：`/privacy.html`、`/notices.html`、`/sources.html`、`/integration.html` 均进入 production build，工作台 footer 可用键盘访问且链接名称清楚。
2. notice 事实源 → verify：公开清单覆盖实际 runtime、生成型 Workbox 模块、12 款内置字体和 3 个原创示例；版本或许可证文件漂移会使验证失败。
3. 规范与集成 → verify：公开规范 URL 与三个版本化 platform fixture 一致；Android、iOS、Web 指引与下载 ZIP 内 README 合同一致。
4. 部署边界 → verify：`_headers` 进入 production build 并提供 CSP、禁止 framing、MIME sniffing 和不必要浏览器能力；本机预览只能证明产物，不能冒充 Cloudflare 线上生效。
5. 外部写入 → verify：Cloudflare 账号已只读核对现有 Pages 项目；新建项目、命名和正式发布必须在公开品牌/项目名明确后执行。

### Slice 5C Review

- 工作台 footer 与四个公开静态页已进入 production build；构建会先确定性生成 `third-party-notices.txt`，再验证页面、内部链接、15 个包、12 款字体、3 个示例、fixture 来源、集成文案、Service Worker precache 与 `_headers`。
- `npm run build` 当前通过，生产 JS gzip 239.82 KiB；公开信息页桌面/移动与 axe 回归已在 Chromium、Firefox、WebKit 通过 36/36。
- Cloudflare 账号内现有 Pages 项目没有本项目；`Icon` 仍是内部代号，公开品牌/项目名未定，因此没有创建项目或把本地产物冒充线上安全 header 证据。

## Slice 5D：正式保存边界与恢复清理

- [x] 以正式 Open/Save 为 clean baseline；新建、恢复和后续编辑均准确派生 unsaved 状态
- [x] 未保存项目、Text 草稿或未提交颜色草稿离页时触发 `beforeunload`，clean 项目不触发
- [x] Clear Project 先删除 IndexedDB/内存 recovery，再原子清空当前项目与只读状态；失败时保留项目
- [x] 用户已选择 Source tab 或编辑 Text 草稿时，迟到 recovery 只恢复项目，不覆盖用户会话状态
- [x] 通过 lint、typecheck、App unit 与浏览器 smoke，不改变 Save/Open/Undo/导出合同

### Slice 5D 验证计划

1. Dirty baseline → verify：Open 后 clean，首次修改后 dirty，Save 成功后 clean；recovery restore 明确仍需正式 Save。
2. 离页边界 → verify：dirty 项目和未应用草稿取消 `beforeunload`；空白或正式保存后不取消。
3. Clear 原子性 → verify：用户取消不动作；recovery delete 成功才清 UI；delete 失败时项目、Download 与错误说明仍在。
4. 初始化竞态 → verify：延迟 recovery 返回前切换 Examples，项目照常恢复且 Examples 保持选中。

### Slice 5D Review

- 正式 Open/Save 建立 clean baseline；编辑、Redo、recovery restore 与自动恢复写入保持 dirty，Undo 回基线恢复 clean。项目、Text 草稿和未提交颜色草稿都纳入 `beforeunload`。
- Clear 在等待删除前同步抑制并使旧 autosave epoch 失效；recovery 先删持久主库、后删内存回退。取消、删除失败保留项目，成功后 UI 与重载状态均为空。
- recovery 初始化分别保护 Source tab 与 Text draft generation；健康但为空的 IndexedDB 不再被误报为持久恢复不可用。
- `npm run lint`、`npm run typecheck`、App/recovery 61/61 定向单测和 Chromium/Firefox/WebKit Save/Open + Clear 6/6 生产 smoke 通过；一次 WebKit synthetic click 未进入 handler，独立 2/2 与同组零重试复验 6/6 均未复现，未做猜测性产品补丁。

## Slice 5E：关键更新持久导出阻断

- [x] 将 package semver 注入生产代码，并让 PWA policy 与 Doctor report 共用同一 `APP_VERSION`
- [x] 严格读取仅含 `version` / `severity` 的 `/update.json`，使用 `no-store` 且不进入 Service Worker cache
- [x] 用独立 IndexedDB 持久保存 critical 记录；离线重载、多标签页和常规 metadata 均不能清除旧阻断
- [x] `hydrating` 与 `blocked` 双门控 Download；发现 critical 时中止进行中的 ExportAttempt，最终下载前再次核 gate
- [x] critical Error banner 不提供 Later；Save、Open、Clear 与只读素材提取保持可用
- [x] `Offline ready` 使用稳定的 app-bar phase，避免异步成功 banner 在 WebKit 点击期间推动工作区
- [x] 通过 policy/provider/App unit、production build、三浏览器离线持久阻断和既有离线导出回归

### Slice 5E 验证计划

1. 版本事实源 → verify：package 为稳定 semver；构建常量与 `icon-doctor.json.appVersion` 完全一致，既有 fixture 身份继续留痕。
2. metadata 边界 → verify：只接受两个精确字段；fetch 使用 `cache: no-store`；`update.json` 不出现在 SW precache，normal 或网络失败不清旧 critical。
3. 持久状态 → verify：known critical 先成功写入再公布；写入/读取损坏时本会话 fail-closed；只有 `currentVersion >= targetVersion` 的新 runtime 才解除。
4. UI 与原子导出 → verify：按钮和 handler 都拒绝；进行中的 exporter 收到 abort，warning review 取消，最终 `triggerDownload` 前仍检查最新 policy。
5. 离线与多标签 → verify：BroadcastChannel 使已打开标签同步阻断；关闭服务器后的三浏览器重载仍显示 persistent Error banner 且不能 Download。

### Slice 5E Review

- `package.json` 的 `0.1.0` 由 Vite 注入为唯一 `APP_VERSION`，Doctor report 与 strict `/update.json` policy 共用该值；公开构建同时验证 exact metadata、`no-store` 与 SW precache 排除。
- critical 记录独立持久化到 `icon-update-policy` IndexedDB，并在读取损坏、写入失败、离线重载、常规 metadata 和跨标签同步下维持 fail-closed；只有满足目标版本的新 runtime 才解除。
- Download 在 hydration、按钮、handler、进行中 ExportAttempt 和最终下载交接五处共用当前 policy gate；critical banner 无 Later，Save/Open/Clear/只读提取仍可用。
- WebKit 失败 trace 证明迟到的 `Offline ready` banner 在坐标计算与 pointer dispatch 之间推动 Save 按钮；成功提示已移入固定 app-bar phase，定向路径连续 24/24 通过。
- `npm test` 41 files / 402 tests、lint、typecheck、production build/public release verify、三浏览器 E2E 108/108（单 worker、零重试）、233.33 KiB gzip budget 与 `npm audit` 0 vulnerabilities 全部通过。

## Slice 5F：Canonical golden render gate

- [x] 冻结 canonical macOS/Chromium/Playwright/viewport/DPR/light/sRGB 环境与 path-only source hash
- [x] 将默认三平台非报告 artifact SHA 从普通浏览器 smoke 收口到独立 golden manifest
- [x] 以零通道容差证明 512px Preview RGBA 与 `web/icon-512.png` 完全一致
- [x] 普通三浏览器 E2E 只保留结构、几何、关键像素与工作流断言；不得在非 canonical 环境重写 golden
- [x] 明确 VectorDrawable 参考栅格仍等待真实 Android 工具链，不用浏览器/JS oracle 代替

### Slice 5F 验证计划

1. 环境事实 → verify：OS release/build、架构、Playwright 与 bundled Chromium exact version、1280×720、DPR 1、Light、sRGB 任一漂移都使 dedicated gate 失败。
2. 像素同一性 → verify：等待两次 compositing frame 后读取 Preview backing RGBA；与 512px 导出分别计算 SHA-256，并在 `maxChannelDelta = 0` 下完全相等。
3. 产物稳定性 → verify：排除带时间字段的 `icon-doctor.json`，其余 28 个默认产物逐一匹配 versioned manifest。
4. 权威边界 → verify：Chromium golden 不解释 VectorDrawable；XML reference raster 和 Launcher 结果只由 Android runner 关闭。

### Slice 5F Review

- `canonical-render.v1.json` 固定 macOS 26.5.2 / build 25F84、arm64、Playwright 1.61.1、Chromium 149.0.7827.55、1280×720、DPR 1、Light、sRGB 与 raw source SHA；dedicated test 会在任何环境漂移时先失败。
- Golden test 等待两次 animation frame 后读取 Preview backing pixels；Slice 5G 加入根 `viewBox` 显式裁剪后，Preview 与 `web/icon-512.png` 的 RGBA SHA-256 均为 `b41c1cf42f8aafbb00a044cf9f4c00e255b9f07c758decec6e092a46193c6cea`，零通道容差闭合。
- 默认三平台 28 个确定性非报告产物 hash 已移入 versioned manifest；带时间字段的 Doctor report 只验证 Passed 与 project schema，不进入字节 golden。普通 E2E 继续覆盖跨浏览器结构、几何、关键像素和工作流。
- `npm run test:golden` 完整执行 production build/public release verify 与 canonical Playwright 1/1；lint、typecheck、233.33 KiB gzip budget 和 `npm audit` 0 vulnerabilities 通过。VectorDrawable reference raster 仍明确等待 Android framework/Skia runner。

## Slice 5G：path-only SVG canonical filled-region Trim

- [x] 精确锁定 Skia PathKit，并为 path-only importer 增加受预算保护的 canonical filled-region bounds
- [x] 先按 fill rule Simplify，再用 float32 dyadic exact predicate 排除零面积 contour，逐 contour 求 tight bounds 后 union
- [x] 将派生 `filledBounds` 贯通 RenderPlan、Trim UI、Undo/Redo、Save/Open 与 recovery，不写入 project schema
- [x] 将 lazy WASM 纳入 PWA precache、CSP、发布校验与 BSD-3-Clause notices
- [x] 通过 PathOps、RenderPlan、App、三浏览器在线/离线、golden、budget、audit 回归，并保持 Android reference raster 为外部门禁

### Slice 5G 验证计划

1. 几何事实 → verify：曲线/圆弧 extrema、隐式闭合、evenodd/nonzero、自交、重合取消、透明 path、多 path union 均由真实 PathKit 计算。
2. 零面积边界 → verify：斜向 open line、折返 spike 与远处空 contour 不贡献 bounds；open triangle 与锁定 Skia scalar/PathOps 可表达的薄非共线 contour 保留，不承诺超出该 kernel 精度的任意实数几何。
3. 复杂度与失败原子性 → verify：输入 geometry operation 总数受限；loader、parse、Simplify、命令或非有限 bounds 失败时整次导入失败且不回退 viewBox。
4. 单一渲染语义 → verify：Trim 后 Preview、raster 产物与 eligible VectorDrawable 共用同一 RenderPlan transform；Canvas 与 VectorDrawable 都显式应用根 `viewBox` clip，相关 canonical golden 只在同次生产 ZIP 核准后更新。
5. 持久与离线 → verify：`filledBounds` 不落盘，Open/recovery 从 canonical SVG 重建；关闭服务器后 lazy JS/WASM 仍可恢复、Trim 与导出。
6. 公开交付 → verify：WASM 使用正确 MIME、被 SW precache，CSP 只增加 `wasm-unsafe-eval`，生成 notices 复现锁定包的完整 BSD-3-Clause 文本。

### Slice 5G Review

- `pathkit-wasm` 精确锁定为 1.0.0 / BSD-3-Clause。path-only importer 先按各 path 的 fill rule Simplify，再与 canonical 根 `viewBox` 做 PathOps intersection；透明 paint 和 exact float32 零面积 contour 不进入逐 contour tight-bounds union。输入预算为每 path 256、整份 SVG 512 个 geometry operations，Simplify 后每 path 8192 个命令。
- 根 `viewBox` 的 left/top/right/bottom 与非 Trim bounds 由同一 float32 运算顺序派生；退化视口在 importer 原子拒绝。PathKit clip、Canvas framing/clip 与 VectorDrawable clip 共用该事实，微小 `1e-10` 视口、大 fractional origin、Trim no-op 和科学计数法 Android pathData 均有回归。刚好 256 operations 的高交叉星形在本机定向实测 143.54ms，并作为无硬件耗时阈值的长期正确性用例保留。
- `filledBounds` 只在 import/Open/recovery 重建，不进入 schema。Replace/Open 遇到空 filled region 且任一共享或隐藏 target 仍有 Trim intent 时原子失败并保留旧项目；PathKit loader 失败可重试，几何失败不会伪装成 safe-SVG fallback。
- PathKit WASM 为 324,290 bytes，SHA-256 `1356ccfa6551147c57624184445923393933beec4a85eff4440bb7381a78cd34`；生产校验确认唯一 hashed WASM、正确 URL、Service Worker precache、`wasm-unsafe-eval` CSP 与 16 包 notices。
- 最终门禁：43 files / 427 Vitest、lint、typecheck、production build/public verify、Chromium/Firefox/WebKit 114/114（单 worker、零重试）、canonical golden 1/1、performance 1/1、初始 JS 235.92 KiB / 350 KiB、`npm audit --audit-level=low` 0 vulnerabilities。性能实测 path-only import P95 59.5ms、preview P95 13.3ms、默认三目标导出 P95 371.6ms。
- 产品 ZIP 的 Web 消费工程 3/3 通过；Android 17 个 MVP 产物与 iOS 3 个 MVP 产物均 materialize 并通过 structural preflight。Android runner 随后因缺 JDK 17 / Android SDK、iOS runner 因仅有 Command Line Tools 而明确 exit 2；VectorDrawable reference raster、AAPT2/Launcher 与 Xcode/actool 仍是外部门禁，没有被浏览器证据冒充关闭。

## Slice 5H：公共 MVP 发布证据闭环

- [x] 补齐 Android framework/Skia reference raster、Emulator 启动与 Launcher 证据 harness
- [x] 建立不依赖 Git commit 的不可变 release-candidate 内容身份，并让各门禁证据绑定同一 candidate
- [x] 建立机器可校验的公共 MVP evidence manifest，区分 passed、blocked、pending 与 unsupported
- [x] 固化真实浏览器、人工无障碍、5–10 人任务观察和目标硬件性能的执行协议与证据字段
- [x] 补齐 Cloudflare Pages 部署后 HTTP headers、WASM MIME、Service Worker 离线与真实 ZIP 下载回读脚本
- [x] 更新当前源码对应的性能基线，修正文档中把 Android runner 写成已有 raster/Launcher gate 的陈旧表述
- [x] 运行 lint、typecheck、unit、production build、三浏览器、golden、performance、audit 与可用工具链回归

### Slice 5H 验证计划

1. Candidate identity → verify：候选 manifest 逐文件记录路径、字节数与 SHA-256；重新计算完全一致，证据文档自身不会改变候选身份。
2. Android authority → verify：同一产品候选的 canonical layer RGBA 与 Android framework 输出记录尺寸、hash、最大通道差和差异像素；APK、Emulator、Activity/Launcher 分阶段留证，任一缺失都不能得到总 `passed`。
3. Evidence semantics → verify：每个 §17.1 未完成项映射到精确命令、环境和持久证据；自动化结果不冒充真人、真实 Safari/iOS Safari、Xcode 或目标硬件结果。
4. Deployment readback → verify：只接受正式 HTTPS origin；线上逐页核对安全 headers、更新 metadata、WASM MIME/bytes、Service Worker 控制后的断网重载与默认三目标 ZIP。
5. Release regression → verify：候选生成前后源码身份稳定；完整自动门禁零重试通过，所有仍未关闭的门槛继续显式保持未完成。

### Slice 5H Review

- release candidate 以 Git 可见、非忽略文件的路径、字节数和 SHA-256 建立内容身份；evidence manifest 严格映射 PLAN §17.1 的 14 项，运行时缓存与候选后报告不能成为证据事实源。
- 自动证据 runner 串行执行 lint、typecheck、427 项 Vitest、production build/public verify、三引擎零重试、Web 生成型消费工程、canonical golden 与低等级 dependency audit；它最多关闭 7 项，Android、Xcode、真实浏览器、真人与线上门槛不会被自动化越权关闭。
- Android runner 已锁定 JDK 17、AGP 9.3.0、Gradle 9.5.0、API 37.0 与 Build Tools 36.0.0；默认产品 ZIP 生成 candidate-bound 三层 RGBA sidecar，未来在 API 37.0 AVD 内经 `Drawable.draw(Canvas)` 做逐像素比较，再安装并启动真实 `MAIN/LAUNCHER` Activity。本机仍因缺 JDK 17、Android SDK/AVD 明确 exit 2；Activity 证据不声称 OEM Launcher 网格效果。
- 部署 readback 只接受精确公共 HTTPS origin，校验四个公开页、安全 headers、`update.json`、fingerprinted entry、PathKit WASM MIME/bytes 与 Service Worker precache；独立浏览器 gate 再验证 controller、断网重载和线上默认三目标 ZIP。当前没有获准的公开品牌、Pages 项目或 production origin，因此没有外部写入。
- 真实浏览器、VoiceOver/NVDA/JAWS、5–10 人观察式任务与目标硬件协议均已固定。安装的 Chrome 150.0.7871.128 真实执行先暴露了固定 preview port 与跨版本抗锯齿边界 RGB 两处测试假设；改为同页 origin 与“稳定内部/背景像素 + 边界颜色主导”后，相关路径连续 6/6、全量 38/38 零重试通过。该单版本记录仍不能关闭 Safari/iOS Safari、另一稳定版或真人门槛。
- 候选前回归为 lint、typecheck、43 files / 427 Vitest、production build/public verify、Chromium/Firefox/WebKit 114/114（1 worker、0 retry）、Web 生成型工程 3/3、golden 1/1、performance 1/1、初始 JS 235.92 KiB / 350 KiB 与 audit 0 vulnerabilities。首次 WebKit 离线恢复失败的根因是 controller-acquiring reload 尚未完成依赖缓存 WASM 的 recovery 就关闭源站；等待真实恢复状态后相关路径连续 6/6、随后全量 114/114。
- Android/iOS 产品 ZIP 分别物化并结构验证 17/3 个 Doctor-verified 产物；Android 因缺 JDK/SDK、iOS 因仅选择 Command Line Tools 均保持 `unavailable`。公共 MVP 状态以 candidate-bound evidence manifest 为准，不以本 Review 或 `.tmp` 输出推断。

## Slice 5I：原生发布证据候选绑定

- [x] 为 Android/iOS 发布运行器增加显式 release-candidate ID，并拒绝缺失、非法或不匹配的候选
- [x] 在产品 ZIP 生成前、原生运行前和运行结束后重复校验仓库候选，任何漂移均使命令失败
- [x] 在 Android/iOS `run.json` 中记录 release candidate 与精确输入 ZIP SHA-256，包括 `unavailable` 结果
- [x] 增加候选绑定单元测试、发布命令与证据文档，并重跑可用原生路径及候选完整性检查

### Slice 5I 验证计划

1. 候选入口 → verify：普通开发工具链仍可运行；`release:native:*` 必须收到合法 SHA-256 candidate ID，且与当前候选完全一致。
2. 运行边界 → verify：生成产品 ZIP 前、生成后/原生运行前、原生运行结束后均重新计算候选；源码在任一阶段漂移时 exit 1。
3. 证据身份 → verify：Android/iOS 每一种最终状态都带 `candidateId`、输入类型、profile、ZIP 相对路径与 ZIP SHA-256；运行时缓存仍不作为发布事实源。
4. 回归 → verify：候选绑定测试、release tests、lint、typecheck 通过；本机 Android/iOS 缺失环境继续诚实返回 exit 2，而不是误报 pass。

### Slice 5I Review

- 新的 `release:native:android` / `release:native:ios` 要求显式 SHA-256 candidate ID；缺少 ID 或传入另一个格式正确但不匹配的 ID 均在产品构建前 exit 1。普通 `toolchain:*:generated` 保持开发入口，证据明确记录 `candidateId: null`。
- 包装器在产品 ZIP 生成前、生成后/原生消费前、子运行结束后校验候选；Android/iOS 子运行器又独立执行 preflight 与写最终结果前的 postflight。候选漂移优先覆盖原本的 pass/unavailable，记录 `candidate-integrity` 并 exit 1。
- Android 与 iOS 开发、发布入口都完成真实产品物化；`run.json` 在 exit 2 的结果中分别记录 17/3 个 Doctor-verified 产物所来自的精确 ZIP SHA-256。Android 仍明确缺 JDK 17/`ANDROID_HOME`，iOS 仍明确只有 Command Line Tools；没有越权安装 SDK 或声称原生 pass。
- 候选绑定单测 2/2、完整 release Node tests 28/28、lint 与 typecheck 通过；正确候选在两次原生 unavailable 后继续通过完整性复核，错误候选在 preflight 被拒绝。`.tmp` 结果仅用于核查，尚未被提升为持久发布证据。
- 首次为新候选重建自动证据时，旧 Chrome 部分记录暴露出 manifest 初始化只清理自动门禁的跨候选缺口；根因已收口到 `prepareManifestForRun()`，现在统一移除全部旧候选引用、降级失去证据的 passed 状态并刷新 command candidate ID。新增回归在修复前稳定报旧候选绑定错误，修复后通过。

## Slice 5J：原生运行持久证据提升

- [x] 将 candidate-bound Android/iOS `run.json`、materialization、structural preflight 与 environment 交叉校验为持久 release record
- [x] unavailable 运行只附加部分 passed record 并保持门禁 blocked；failed、跨候选或证据互相矛盾时拒绝写 manifest
- [x] Android/iOS 权威 passed 时分别关闭平台门禁；两者与当前 Web 证据齐全时才关闭三平台组合门禁
- [x] Android reference raster passed 与当前 bitmap/cross-browser 证据齐全时才关闭 shared-rendering
- [x] 增加原子写入、候选复核、错误归属与状态提升回归，并提供最终候选证据重建入口

### Slice 5J 验证计划

1. 输入事实 → verify：run、materialized、structural、environment 的 candidate ID、target、MVP profile、ZIP SHA、fixture/contract 与闭合集合互相一致。
2. 部分证据 → verify：本机 Android/iOS unavailable 可生成哈希持久记录，但 4 个原生相关 requirement 不得变成 passed。
3. 权威提升 → verify：只有 target run 总状态 passed 才关闭对应平台；combined 另需另一个原生 target 与当前 Web passed；shared rendering 另需当前自动 golden/cross-browser record。
4. 失败原子性 → verify：failed/incompatible、旧候选、错 target、错 hash、manifest 并发变化均不能写入新的 requirement 状态。
5. 发布复核 → verify：严格 evidence verifier 校验 record bytes、owner、candidate 和附件；候选源码在记录前后保持不变。

### Slice 5J Review

- `release:evidence:native` 只接受当前候选的 Android/iOS `passed` 或 `unavailable` 结果，并把 run、materialization、structural preflight、environment 与 commands 的候选、target、MVP profile、ZIP、fixture/contract 和逐文件身份闭合后，写入 `records/native/<candidate>/<run>/`；manifest 提交前后均重验候选。
- 四份持久记录分别归属 Android artifact contract、iOS/Xcode、三平台组合与 shared rendering。`unavailable` 记录自身的窄断言为 passed，但 requirement 保持 blocked；单平台、组合与 shared gate 均只按各自完整权威集合提升，不用部分事实冒充发布通过。
- failed/incompatible、旧候选、错 target、错 ZIP/hash、文件集合冲突与 manifest 并发变化在提交前失败；记录目录使用 run 内容 hash，manifest 使用原始字节比较与原子替换，最终 verifier 失败会回滚 manifest。
- 定向回归 3/3、完整 release Node tests 32/32、lint 与 typecheck 通过。最终候选上的真实 unavailable/passed 结果及公共 MVP 状态仍只以候选绑定 evidence manifest 为准。

## Slice 5K：原生权威附件持久化

- [x] unavailable 记录持久保存 run、materialization、structural preflight、environment 与 commands 五份已交叉校验控制事实
- [x] Android authoritative passed 必须验证并保存 APK、build/AAPT2 日志、runtime manifest、Launcher 截图与三层 framework raster 证据
- [x] iOS authoritative passed 必须验证并保存 device/simulator build 日志、`Assets.car`、`Info.plist`、assetutil 与 product inspection
- [x] 缺失、错 hash、重复路径或不完整的权威附件必须在 manifest 提升前失败
- [x] 提供最终候选、移交包与全部候选绑定证据的重建入口及严格完成审计规则

### Slice 5K 验证计划

1. 部分证据 → verify：本机 unavailable 仍可记录，但每个平台 record 必须有 5 个可由 verifier 重新哈希的控制附件。
2. Android 权威附件 → verify：passed fixture 缺少 APK、runtime manifest、Launcher screenshot 或 raster 任一项时拒绝；完整集合被复制到候选专属持久目录。
3. iOS 权威附件 → verify：passed fixture 的编译产物和日志逐项匹配 `evidenceHashes`；缺失或替换字节时拒绝。
4. 失败原子性 → verify：附件验证失败不得改变 manifest；候选与 manifest 并发保护保持生效。
5. 发布复核 → verify：release tests、lint、typecheck、候选冷解包验证、宽松与严格 evidence verifier 全部符合预期。

### Slice 5K Review

- 根因是 native target record 固定写入空 `artifacts`，而 authoritative 测试只伪造 passed 摘要；因此旧实现可以在 APK、Launcher/raster、Xcode logs 与 compiled assets 全部缺失时提升门禁。新增回归在旧实现上稳定以 `0 !== 5` 和缺少 APK 失败。
- unavailable 现在为每个平台持久保存 run、materialization、structural、environment 与 commands 五份原始控制记录；record 与 verifier 都重新校验这些持久字节，不再只保留派生摘要。
- Android passed 逐项验证 build manifest、APK hash、AAPT2/build logs、runtime manifest 的闭合集合、字节数与 SHA-256，并复制全部 runtime 附件；iOS passed 逐项对照 `evidenceHashes` 保存 build logs、`Assets.car`、`Info.plist`、assetutil 与 product inspection。
- 篡改 Launcher screenshot 会在 manifest 提升前失败且 manifest 原字节不变。定向回归 3/3、完整 release Node tests 32/32、lint 与 typecheck 通过；生产 sibling sweep 未发现第二个空附件记录器。

## Slice 5L：最终候选证据重建与移交

- [x] 对三小时跨引擎随机超时做运行时根因审计，并用电源日志证明合盖睡眠边界
- [x] 在防睡眠、单 worker、零重试条件下复验 Firefox/WebKit 与完整自动证据
- [x] 为当前候选重建 Android/iOS unavailable 记录及每端五份持久控制附件
- [x] 为当前候选记录已安装 Chrome 矩阵与开发机性能的可重哈希部分证据
- [x] 生成当前候选的闭合集合移交 ZIP，并在全新目录冷解包复核
- [x] 运行 release、candidate、宽松/严格 evidence 与 owner 完整性终审

### Slice 5L 验证计划

1. 睡眠根因 → verify：自动运行时间窗口与 `pmset` 的 Clamshell Sleep/DarkWake 精确重合；受影响 Firefox/WebKit 76/76 独立复跑通过。
2. 自动证据 → verify：lint、typecheck、427 Vitest、114 E2E、Web 3/3、golden 1/1 与 audit 均由同一候选运行记录覆盖。
3. 部分证据 → verify：Android/iOS 各 5 个附件、Chrome 38/38 与性能原始样本均在持久目录中，manifest owner 保持诚实的 blocked/unsupported。
4. 移交闭包 → verify：ZIP 只含候选 manifest 声明的文件和 manifest 自身；全新解包后候选 ID、文件集合、逐文件字节与 ZIP hash 全部一致。
5. 完成语义 → verify：宽松 verifier 应为 7/6/0/1；严格 verifier 应因真实外部门槛 exit 2，而不是把 incomplete 误报为完成。

### Slice 5L Review

- 首次正式自动证据运行在 06:22 合盖后进入深度睡眠，09:24 DarkWake 恰与 3 小时运行结束及 12 个随机跨引擎 timeout 重合；未修改产品超时或添加重试。防睡眠条件下 Firefox/WebKit 76/76 在 2.8 分钟通过，完整三引擎 114/114 在 3.7 分钟通过。
- 当前候选自动证据恢复为 7 passed / 6 blocked / 0 pending / 1 unsupported；Android/iOS 结构预检通过后分别因缺 JDK 17/Android SDK 与完整 Xcode 26.6 返回 exit 2，并各持久附加 5 份控制记录。
- 真实 Chrome 150.0.7871.128 为 38/38；开发机性能为 preview P95 13.5 ms、default export P95 358.3 ms、初始 JS 235.92 KiB。两项均只作为当前候选部分证据，不关闭剩余浏览器、真人或目标硬件门槛。
- `tasks/todo.md` 与 `tasks/lessons.md` 属于候选闭包；本轮必要更新使旧候选按设计失效。最终移交必须在这些文档冻结后生成继任候选并重建全部候选绑定证据。
- 手工装配继任候选时发现 command 刷新只覆盖 `--candidate-id`，遗漏性能入口的 `ICON_RELEASE_CANDIDATE_ID=`；新增回归在旧实现稳定保留旧 SHA，扩展精确 matcher 后定向 4/4、lint、typecheck 通过。

## Slice 5M：Android API 37.0 权威运行闭环

- [x] 在项目忽略目录安装并验签 JDK 17、Android Command-line Tools、Platform 37.0、Build Tools 36.0.0、platform-tools、稳定 Emulator 与 ARM64 API 37.0 system image
- [x] 创建并启动唯一 `icon-api37` AVD，核对 `sdk_full=37.0`、ARM64、boot complete 与真实 Emulator 身份
- [x] 修复 Android 17 AVD 名称属性迁移，并保留旧镜像兼容回退与单元回归
- [x] 用真实 140MB Gradle 下载基线修正过短 bootstrap timeout，保留固定 URL 与 SHA-256 校验
- [x] 完成开发入口的 Gradle/AGP、AAPT2、APK、三层 framework raster 零差异与 MAIN/LAUNCHER Activity 验证
- [x] 生成继任候选并执行 candidate-bound Android release、iOS unavailable 与 native evidence promotion
- [x] 重建自动/真实浏览器/性能证据、移交 ZIP 与最终 owner 审计

### Slice 5M 验证计划

1. 环境来源 → verify：所有下载字节匹配 Adoptium 或 Android 官方仓库摘要，SDK Manager 识别精确 API 37.0 闭包。
2. 属性兼容 → verify：API 37 使用 `ro.boot.qemu.avd_name`，旧环境可回退 `ro.kernel.qemu.avd_name`；空值仍拒绝。
3. 原生权威 → verify：同一产品 ZIP 经 Gradle/AAPT2 构建，三层 Android framework RGBA 与 canonical sidecar 均为零通道差异，再安装并启动真实 Launcher Activity。
4. 候选证据 → verify：最终 Android `passed` 及 iOS `unavailable` 均绑定继任候选，持久附件由 evidence verifier 重新哈希后再提升 owner 状态。

### Slice 5M Progress Review

- Adoptium JDK 17.0.19 与 Android 官方组件全部在 `.tmp/local-toolchains` 验签使用，没有修改系统 Java、Homebrew 所有权或候选闭包。API 37.0 AVD 以 `emulator-5554` 完成启动，Android 17 build fingerprint、ARM64 ABI、`sdk_full=37.0` 与两个 boot-complete 属性均已实测。
- 首次运行证明 Android 17 把 AVD 身份写入 `ro.boot.qemu.avd_name=icon-api37`，旧 `ro.kernel.qemu.avd_name` 为空。runner 现集中解析新键并回退旧键；定向回归 8/8、lint、typecheck 通过，生产 sibling sweep 的判断与最终证据均消费同一解析结果。
- 固定 Gradle 9.5.0 ZIP 实测为 140,319,124 bytes、17.66 秒且 SHA-256 与 pin 一致；原 10 秒预算必然中止健康下载，现提升为有限的 120 秒并由结构回归冻结，URL 与哈希门禁未改变。
- 开发入口已真实通过 AGP 9.3.0 / Gradle 9.5.0 / JDK 17 / Platform 37.0 / Build Tools 36.0.0；APK SHA-256 为 `3979f0bd84e77459ed99782dcd0ca717ae99a8532140883ad50b03a8bf74b14c`。background、foreground、monochrome 的 Android `Drawable.draw(Canvas)` RGBA 均与 canonical sidecar 精确一致，`maxChannelDelta=0`、`differingPixels=0`，Launcher Activity 的 normal/round/themed monochrome 资源、截图、进程与标记全部通过。
- 探针候选 `sha256-955eb07e…c35bb6` 的 candidate-bound Android 权威运行通过，iOS 因只有 Command Line Tools 诚实返回 `unavailable`；持久 native recorder 重新哈希控制记录、APK、构建日志、Launcher 截图与三层 raster 后，把 owner 状态从 7/6/0/1 提升为 9 passed / 4 blocked / 0 pending / 1 unsupported。
- 自动证据必须先于原生运行：release 回归会合法复用 `.tmp/toolchains/android/structural-preflight.json`，因此最终顺序固定为 automatic → Android/iOS → native recorder，避免把可覆盖运行缓存误当发布事实源。
- 同一探针候选的 Chrome 150.0.7871.128 为 38/38；开发机性能为 preview P95 16.1 ms、default export P95 360.8 ms、初始 JS 235.92 KiB。移交 ZIP 含 288 个闭合条目，SHA-256 为 `2eae475a1e4ab60daa840d78bca29f29d0dc0d7a3605393a9bf891efeafc4472`，在全新 Git 目录冷解包后仍验证为同一 287 文件候选。
- 宽松 evidence verifier 为 9/4/0/1；严格 verifier 按预期 exit 2。剩余四个 blocked owner 分别受完整 Xcode、三平台组合、真人/目标硬件无障碍性能和公共品牌/HTTPS 授权约束，offline browser matrix 仍因缺真实 Safari/iOS Safari 等完整环境为 unsupported；这些外部门槛没有被局部证据冒充通过。
- 从 Android 已通过的探针候选旋转到文档冻结候选时，自动 finalizer 首次覆盖了 `shared-rendering: passed → pending → blocked` 的真实状态转换，并暴露 blocked 状态遗漏显式 blocker。修复后 partial automated record 同时重建 Android authority blocker；跨候选回归现在直接从旧 passed shared record 起步，防止该发布路径再次失效。

## Slice 5N：Cloudflare Pages 正式域名发布

- [x] 核对当前 Cloudflare 账号、`namooca.com` zone、`icon` Pages 项目与 `icon.namooca.com` DNS 冲突
- [x] 从冻结候选确定性构建 `dist`，并在上传前后复核候选 ID 不变
- [x] 创建 `icon` Pages 项目，将 `main` 生产部署上传并绑定 `icon.namooca.com`
- [x] 等待 Pages 自定义域、DNS 与 TLS 进入 active 状态
- [x] 运行候选绑定的 HTTP/headers/bytes 与真实 Chrome Service Worker 离线导出回读
- [x] 持久化 deployment records，更新 public-information owner 并复跑 evidence verifier

### Slice 5N 验证计划

1. 变更前事实 → verify：Cloudflare 权威 API 返回当前账号中的 active zone，目标 Pages 项目和目标 DNS 均无冲突。
2. 上传身份 → verify：上传前后 `release:candidate:verify` 均为同一候选，Pages production deployment 对应实际 `dist`。
3. 域名闭环 → verify：Pages domain API、DNS record 与公共 HTTPS readback 均指向 `icon.namooca.com`，TLS 可用且无跨 origin/path 重定向。
4. 线上行为 → verify：公开页、安全 headers、update metadata、fingerprinted assets、PathKit WASM 和 Service Worker precache 全部通过；真实 Chrome 在线及断网恢复后均可导出默认三目标 ZIP。
5. 发布证据 → verify：持久 deployment record 的 candidate、origin、浏览器版本和 hash 可由严格 verifier 重算，运行时缓存不作为事实源。

### Slice 5N Review

- Cloudflare 账号中的 `namooca.com` zone 为 active；创建的 Pages project 为 `icon`（project ID `fb53b94a-a02e-41a9-ad85-eb0054f77242`，平台子域 `icon-ai0.pages.dev`），生产分支为 `main`。自定义域 `icon.namooca.com` 的 verification、HTTP validation 与 Google certificate 均为 active。
- 目标 DNS 原先不存在；Pages domain 绑定后补齐唯一 proxied CNAME `icon.namooca.com → icon-ai0.pages.dev`（record ID `1e02eb225bf884954f9dbbb14c013155`，TTL auto）。公开 HTTPS 返回 200、HSTS、CSP、Permissions-Policy、Referrer-Policy 与 nosniff。
- 首次 HTTP readback 揭示 verifier 在 raw React shell 中查找运行时 heading；线上与本地 `index.html` 的 SHA-256 和 743 bytes 完全一致，heading 只在 fingerprinted entry bundle。修复后门禁沿 shell → entry bundle 验证产品身份，并加入 entry 缺标记的负例。
- 第二次 readback 证明 Pages 按官方规则把 `page.html` 308 到 canonical `/page`；四个页面一致。门禁改为直接请求无扩展名 canonical 路径，仍拒绝跨 origin/path drift。定向 deployment tests 3/3、完整 release tests 33/33、lint 与 production build 通过。
- 候选绑定的 HTTP readback 覆盖首页、四个公开页、`update.json`、fingerprinted JS、唯一 PathKit WASM 的 MIME/bytes/hash 与 Service Worker precache；真实 Chrome 150.0.7871.128 在正式 origin 上由 Service Worker 控制，在线和断网恢复后分别生成 29-entry、28-artifact 默认三目标 ZIP。
- 最终 automatic evidence 在两次连续 `.icon-project` 保存跨过 ZIP DOS 两秒时间边界时稳定暴露 4 处 mtime 字节差异；唯一生产 `zipSync` 封装原先沿用当前时间。共享 `packageZip` 现固定 entry mtime，主动跨 4 秒的回归与完整 project round-trip 定向验证为 24/24，生产 sibling sweep 未发现第二个直接打包入口。
- `.tmp` 浏览器结果已提升到 `records/deployment/<candidate>/`，与 HTTP record 一起由 `public-information` owner 引用。候选可见文档在本 review 后冻结；最终候选只重建同一已验证部署/证据序列，旧候选记录不跨 ID 复用。

## Slice 5O：剩余公共 MVP 环境门禁

- [x] 完成真实 Safari 当前稳定版的 Save/Open、离线与原子导出行
- [x] 建立并试跑 Chrome、Edge、Firefox 最新两个稳定版的真实浏览器行；最终候选仍须重建候选绑定记录
- [x] 将完整 Xcode 26.6 明确移出 Web technical preview / limited release 的线上可用门禁；iOS Any/Dark/Tinted 公共 MVP 权威门禁继续保持 blocked
- [ ] 重新冻结候选并重建自动、原生、部署与浏览器持久证据
- [x] 保持真人读屏、5–10 人观察和目标硬件项目为独立人工门禁

### Slice 5O 验证计划

1. 浏览器身份 → verify：每行记录官方稳定通道、四段版本、真实可执行文件与零重试结果，不以 Playwright bundled engine 冒充公开浏览器。
2. 浏览器工作流 → verify：每行覆盖默认三目标 Save/Open、Service Worker 控制、源站不可达后的恢复与原子 ZIP 闭合集合。
3. Safari 边界 → verify：系统 Safari 由原生 WebDriver 或可审计的真实 GUI 路径执行；仅开启设置或 WebKit 回归不能记为 passed。
4. iOS 权威 → verify：完整 Xcode 的 `xcodebuild`、`actool`、`assetutil`、device/simulator build 与编译产物附件全部闭合。
5. 候选与证据 → verify：所有源码/文档冻结后生成新 candidate；任何旧 candidate 记录不得跨 ID 复用。

### Slice 5O Progress

- 系统 Safari 26.5.2 与 `/usr/bin/safaridriver` 存在；Remote Automation 现已由系统状态启用，原生 WebDriver 成功创建 Safari 26.5.2/macOS 26.5.2 会话，不再受登录鉴权阻断。
- Safari 设置探针最初把零窗口和动态页签标题当成稳定窗口身份，分别触发 `-1719` 与 `-10000`；现已用窗口存在性、实际标题与 AX 容器逐层定位根因，未修改产品代码或伪造浏览器证据。
- Safari 首个真实产品 ZIP 已完整写入默认 Downloads；两次 60 秒假失败来自运行器边界而非产品。独立原生探针证明 75,961-byte ZIP 在 WebDriver 会话存活时先进入 `.download` 包，并于 81,461 ms 正常最终化。运行器现仅把 Safari 边界提高到 120 秒，Firefox 仍为 60 秒，并有定向回归锁定该不对称合同。
- Safari 的 `.icon-project` 首次下载与同会话第二次 ZIP 下载均已由独立探针完成；确定性根因是每次下载后 WebDriver 文档会从 `visible` 留在 `hidden`。重新选择当前 window handle 可立即恢复 `visible` 并让下一次真实下载成功，正式运行器现于三个下载边界统一恢复窗口，并以单测锁定 Safari/Firefox 的不对称行为。
- 真实 Safari 26.5.2 已在预验证候选 `sha256-a91eb364…426af3` 完整通过：schema v8 Save/Open、取消导出不产生文件、Service Worker 接管、关闭源站后的离线恢复均成立；在线 ZIP 为 75,961 bytes、离线 ZIP 为 89,904 bytes，二者各含 29 entries / 28 artifacts，候选运行前后身份一致。该记录证明正式修复，但最终候选仍须按相同流程重跑并提升为持久证据。
- Firefox 152.0.6 与 151.0.4 的真实 W3C WebDriver 探针均完成默认三目标导出、schema v8 Save/Open、取消无文件、Service Worker 接管、关闭源站后的离线恢复与再次导出。最初的 controller 缺失不是注册、scope 或 precache 失败，而是 Firefox WebDriver `refresh()` 导航语义；改为同 URL 普通导航后闭环通过，并已加入禁止回归到 refresh 的定向测试。
- Chrome for Testing 151.0.7922.34、Chrome 150.0.7871.128、Edge 150.0.4078.83 与 Edge 149.0.4022.98 的真实浏览器探针各为 38/38、单 worker、零重试；Firefox 152.0.6/151.0.4 的 W3C 行也已闭环。Edge 单行约 8.2 分钟但所有场景仍低于既有 120 秒边界，未放宽产品或通用测试超时。
- 最终候选重建时 Edge 149 在完整顺序中两次于同一恢复状态断言超过默认 5 秒，单项隔离 1/1 通过，失败 trace 又证明约 10 秒后 `Recovery snapshot saved` 与持久化数据均到达。该步骤没有定义 5 秒性能 SLO，测试现仅为这一异步完成点使用 30 秒有界等待；700ms 产品 debounce、120 秒用例上限与其他浏览器边界均未改变，继任候选必须重新执行完整 38 项零重试行。
- 浏览器运行目录现绑定 family 与四段版本；Playwright 路径会重新解析 reporter stats 并绑定浏览器可执行文件 hash，W3C 路径会绑定 browser/driver hash 与在线、离线、Save/Open、取消断言。`.tmp` 结果只作为待验证输入，正式 recorder 会在当前候选复核后复制到候选专属持久目录。
- Xcode 只负责关闭 iOS 原生 Asset Catalog 与三平台组合门禁，不是 Web technical preview / limited release 运行、导出或 Cloudflare 部署的依赖。当前不恢复 Xcode 下载；successor candidate 仍须运行 iOS unavailable 路径并持久记录公共 MVP 的 blocked 原因。
- Safari 完整候选行仍须在新边界下重跑；iOS Xcode authority、真人读屏、5–10 人观察与目标硬件性能不会被桌面浏览器或 Web 部署证据冒充关闭。

### Slice 5O Review

- 本 Slice 的线上范围只支持称为 Web technical preview / limited release：自动门禁、Android API 37.0 authority、桌面真实浏览器与 `icon.namooca.com` 生产回读曾在候选绑定流程中通过，但不能绕过 PLAN 的三平台共同公共 MVP 合同。
- Safari Remote Automation 已可用，下载最终化与连续下载窗口恢复边界均已用真实会话测量并修复；桌面 Safari 曾在候选流程中通过。实体 iOS Safari、iOS Xcode authority、人工与目标硬件门禁仍未关闭。
- 当时计划冻结候选可见文档后再重建最终证据；随后新增的 Git 可见治理文件使 stored candidate 失效。旧候选与其持久记录只保留为历史审计材料，不能证明当前源码，successor candidate 仍未创建。

## GitHub Issue #1：协调发布状态并冻结候选可见源码

- [x] 保持 PLAN 为唯一公共 MVP 发布合同，并协调 §17.1 已完成与仍阻断状态
- [x] 将当前线上 Web 统一表述为 Web technical preview / limited release，不暗示 public MVP 已认证
- [x] 让 public-release 构建门禁自动拒绝弱化 PLAN 或误写公开发布状态
- [x] 通过定向检查、完整回归与双轴 code review
- [x] 在不创建 successor candidate、不生成或复用发布证据、不部署的前提下提交并冻结 Git 可见源码

### Issue #1 验证计划

1. PLAN 合同与 DoD 状态 → verify：三平台共同通过才可称公共 MVP 的硬合同保持原文；已完成能力只按持久记录协调，旧候选与 runtime cache 都不作为当前源码证明。
2. 公开 wording → verify：工作台与四个 public info 页面明确显示 Web technical preview / limited release，并列出 Xcode、实体 iOS Safari、真人任务与目标硬件仍属于 public MVP 开放门禁。
3. 自动保护 seam → verify：先让 production public-release verifier 对现有误导性 wording 失败，再用最小文案修改恢复通过。
4. 源码冻结 → verify：不运行 candidate/evidence/deployment 写入命令；以任务 commit 和 clean `git status` 交接给后续 successor candidate 流程。

### Issue #1 Progress Review

- 开工 fixed point 为 `origin/main` / `c9d5c0217771b95e8357949cf4444a8c53db1113`；实时 GitHub Issue #1 正文是唯一 ticket 范围。
- 旧 `sha256-8de50013…0cfb54` manifest 的 16 个持久引用经只读复核，历史状态为 10 passed / 3 blocked / 1 unsupported；stored candidate 在本任务前已因新增 `AGENTS.md` 与 `docs/agents/*` 漂移，因此这些记录不构成当前源码证明。
- PLAN 的三平台共同公共 MVP 硬合同保持原文；§17.1 补记历史已闭合的 Android、shared rendering 与 public information，仍开放三平台组合、iOS/Xcode、实体 iOS Safari、真人任务/无障碍和目标硬件门禁。
- TDD red：加入 wording/status verifier 后，`npm run build` 在 `privacy.html is missing Web technical preview` 处按预期失败。Green：同一命令随后通过 public pages、PLAN/DoD、workbench bundle、notice、WASM 与 Service Worker 检查。
- 定向验证：App 52/52、deployment readback 3/3、移动 public-info Chromium 1/1；首次 E2E locator 因诚实文案多匹配而失败，收窄到唯一页头语义 owner 后 1/1 通过，未修改产品行为。
- 完整验证：lint、typecheck、44 files / 428 Vitest、45 release Node tests、production build/public-release、Chromium/Firefox/WebKit 114/114（1 worker、0 retry）与 `npm audit --audit-level=low` 0 vulnerabilities 全部通过。
- 本 Issue 未运行 `release:candidate`、`release:evidence:*`、native release 或 deployment 写入命令；successor candidate、候选绑定证据重建与部署均留给后续流程。

### Issue #1 Final Review

- `/code-review` 以开工 fixed point `origin/main` / `c9d5c0217771b95e8357949cf4444a8c53db1113` 为基准完成双轴审查：Standards 轴 0 findings，Spec 轴 0 findings。
- 最终 diff 只协调 PLAN、candidate-visible Web/public wording、发布合同 verifier、对应测试与任务账本；历史 `tasks/release-evidence/` 无改动，也没有创建 successor candidate、复用证据或部署。
- 当前 Git 可见源码已由任务提交冻结；它只支持 Web technical preview / limited release，公共 MVP 仍须由后续同一 successor candidate 关闭全部开放门禁后才能宣称完成。

## GitHub Issue #12：首位用户研究 page-open 计时合同

- [x] 以 focused release contract test 证明现有协议错误地从首次产品交互开始计时，并保留 red 输出
- [x] 将 canonical manual protocol 的起点收口为 production page open，终点收口为有效默认 Android/iOS/Web 原子 ZIP 保存完成
- [x] 固化空白起始态、统一标准素材、任务开始后不 coaching、abandonment、intervention 与 unassisted success 口径
- [x] 固化可匿名复算的原始记录字段、5–10 人样本与仅使用 unassisted successful attempts 的 `median <= 180s`
- [x] 运行 targeted green、lint、typecheck、relevant/full release tests、`npm run test:release` 与 build
- [x] 以 `b7c71b36657962587086e215bcef373bbed90bdb` 为 fixed point 完成 Standards / Spec 双轴 review，修复 findings 后提交并确认 clean worktree

### Issue #12 验证计划

1. 计时边界 → verify：focused Node contract test 在旧协议的 `first product interaction` 口径上先失败，修订后只接受 page open 到有效默认三目标原子 ZIP 保存完成。
2. 研究执行口径 → verify：协议明确生产桌面空白 workbench、`tests/e2e/fixtures/path-only.svg`、任务开始后零 coaching，以及 abandonment / intervention / unassisted success 的互斥计算规则。
3. 可复算与隐私 → verify：每条匿名记录保存 UTC start/end、raw seconds、complete/abandon、interventions、wrong turns、blocking defects 与 final ZIP SHA-256/validity；明确禁止身份、联系方式和设备标识。
4. 范围边界 → verify：不运行 participant session，不改产品行为、PLAN、durable #2 evidence、candidate manifest 或 deployment；协议/测试变化使旧 candidate stale 属预期。
5. 回归与复核 → verify：定向与全量 release 门禁、lint、typecheck、build 通过；双轴 review 分别为 Standards 与 Issue #12 Spec 查漏。

### Issue #12 Progress Review

- fixed point 与分支分别为 `b7c71b36657962587086e215bcef373bbed90bdb`、`codex/issue-12-page-open-protocol`；开工时 `HEAD = origin/main` 且 worktree clean。
- focused TDD red 已保留如下；失败明确显示 canonical protocol 仍从首次产品交互计时，而不是 page open：

  ```text
  not ok 1 - the first-user study contract runs from page open through a valid default atomic ZIP
  error: The input did not match /Start the timer when the observer opens the production page/i.
  actual: Record start at the first product interaction and stop when a valid ZIP is saved.
  ```

- 同一 focused test 修订后为 1/1；协议现明确 production page open 起计、不得等待 load/render/first interaction，只有操作系统完成保存且事后验证为 Doctor passed、28 artifacts / 29 entries 的默认 Android/iOS/Web 原子 ZIP 才承认终点。
- 协议固定 clean desktop empty workbench、`tests/e2e/fixtures/path-only.svg`、任务前逐字 script、timed page open 后零 coaching，以及 abandonment / intervention / unassisted success 定义。原始 attempt schema 可由 UTC start/end 重算 raw seconds，并保存 outcome、interventions、wrong turns、blocking defects 与 final ZIP hash/validity；禁止参与者身份、联系方式和设备标识。
- targeted relevant release tests 6/6、完整 `tests/release/*.test.mjs` 31/31、lint、typecheck、44 files / 428 Vitest、`npm run test:release` 46/46 与 production build/public-release verify 全部通过。全新 worktree 首次 full release 因缺 `node_modules` 报 `ERR_MODULE_NOT_FOUND: fflate`；按 lockfile `npm ci` 后原命令干净重跑通过。
- `release:candidate:verify` 按预期 exit 1，并准确报告新增 contract test 与 protocol/ledger/lesson 变化；没有运行 candidate create、没有修改 manifest 或 durable evidence。没有运行 participant session、改产品行为、改 PLAN、部署或关闭 Issue。

### Issue #12 Final Review

- `/code-review` 以 fixed point `b7c71b36657962587086e215bcef373bbed90bdb` 的三点 diff 与任务 commit list 为共同输入完成双轴审查。
- Standards 轴为 0 findings：hard violations 0，judgement-call smells 0；协议、focused oracle、任务台账与纠错 lesson 的同步均可追溯到 Issue #12 / TDD / 仓库执行协议。
- Spec 轴为 0 findings：缺失或部分实现 0、scope creep 0、表面实现但实际错误 0；Issue #12、Issue #6 与 PLAN §3.2 的 page-open、有效默认原子 ZIP、匿名可复算记录与禁止范围全部闭合。
- 最终 diff 只包含 canonical manual protocol、focused release contract test、本 Issue 任务账本与执行中两条纠错 lesson；PLAN、产品代码、candidate manifest、durable #2 evidence 与 participant records 均未改动。

## GitHub Issue #9：将完整 iOS appearance 闭包接入原生发布记录器

- [x] 固定 `b7c71b36657962587086e215bcef373bbed90bdb` 为审查起点，并保持 Issue #9 独立分支与 clean scope
- [x] 先增加 release recorder 失败回归，保存五文件 promotion 与 malformed 3/4/extra/duplicate/unsafe/hash/context mismatch 的 red 证据
- [x] 让 `release:native:ios` 明确运行 `ios-appearances` public-MVP 场景
- [x] 让 recorder 从严格 materialized iOS appearance context 推导 exact closed file set，同时保持 Android 与 Any-only 开发场景不变
- [x] 更新必要的 release/toolchain fixture、测试与文档合同，不创建候选或修改 `tasks/release-evidence/` 持久证据
- [x] 运行 targeted green、lint、typecheck、相关 toolchain/release tests、`npm run test:release` 与 `npm run build`
- [x] 证明旧候选 verifier 按设计因 candidate-visible 源码变化失败，不修改旧 manifest
- [x] rebase 到 `origin/main` / `0a7fbf9c69694d996aa284d8bf295ca27d5f7065` 后完成 Standards / Spec 双轴审查，修复 findings 并确认 clean status

### Issue #9 验证计划

1. Release 场景 → verify：`release:native:ios` 的唯一命令明确选择 `ios-appearances`，普通 `toolchain:ios:generated` 仍保留 Any-only 默认场景。
2. Exact closure → verify：recorder 只接受 materialization context 声明的 enabled appearances 与同次 structural evidence 推导出的精确路径、字节数和 SHA-256 集合；缺失、额外、重复、危险路径、错误 hash 或 context/file-set 矛盾均在 manifest promotion 前失败。
3. 平台隔离 → verify：Android 固定 17 文件证据行为不变；iOS Any-only 开发 materializer/runtime 仍可运行，但不能冒充本票指定的双 appearance release provenance。
4. 发布身份 → verify：不运行 candidate create、native release promotion 或 evidence writer；旧 stored candidate 只读 verifier 因 Git 可见改动报告 stale。
5. 质量门禁 → verify：定向 Node/toolchain 测试、lint、typecheck、完整 release tests 与 production build 全部通过，最终三点 diff 无 Standards / Spec findings。

### Issue #9 Progress Review

- TDD red 在旧实现上稳定为 1 pass / 3 fail：完整五文件的 unavailable 与 authoritative promotion 都被 `expectedFiles: 3` 拒绝，release command 仍错误指向 `ios default`。扩展反例还证明自洽三文件 context 可被旧 recorder promotion。
- `release:native:ios` 现在唯一选择 `ios-appearances`；`toolchain:ios:generated` 仍保留默认 Any-only 开发路径。
- Recorder 严格要求 materialized context 为 `targetEnabled + [dark, tinted]`，structural input 与其一致，再由已验证的 committed iOS fixture catalog 解析精确五文件闭包；两份 evidence 分别拒绝 fixture 身份漂移、缺失、额外、同数量路径替换、重复、危险路径与 hash 矛盾。
- Authoritative passed 另要求 run 的 expected/verified appearances 精确等于 Any/Dark/Tinted，并把 product inspection 的 materialized/structural file references 原样交叉绑定到本次 receipts。Android 17 文件闭包与 native authority 逻辑未改。
- Targeted release test 为 16/16；iOS materializer/preflight/adapter/appearance/contents 为 33/33；完整 Vitest 为 44 files / 428 tests；完整 release Node tests 为 49 个顶层测试、含子测试 58 项。lint、typecheck、diff check 与 production build/public verifier 均通过。
- 使用显式 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 串行重跑后，`toolchain:ios:appearances` 生成、materialize 并结构验证 5 个产物，`toolchain:ios:generated` 继续生成并验证 3 个 Any-only 产物；Xcode 26.6、actool 26.6、assetutil 975.00 与 SDK 探针均通过，但两者都在 `show-build-settings` 因 CoreSimulator 1051.50.0 低于 1051.55.0、generic iOS destination 报 iOS 26.5 未安装而 fail-closed。未改全局 Xcode selection、未运行 first-launch，也未调用 durable recorder。
- Standards 首轮指出 recorder 不应复制 fixture 所拥有的 appearance/path 常量；现已改为从 fixture API 推导 exact closure，并新增 fixture identity fail-closed 校验。Spec 首轮 0 findings；最终双轴 review 将在 rebase 到最新 `origin/main` 后刷新。
- 旧 candidate verifier 在最终 main + Issue #9 源码上按设计 exit 1，报告 #12 的 manual protocol/test 与本票 package/recorder/test/ledger drift；前后 candidate manifest 和 MVP manifest SHA-256 完全一致，没有修改旧 manifest。
- 本票没有更新 iOS fixture、产品 renderer/UI 或 `tasks/release-evidence/` durable evidence；最终双轴 review 已在 rebased 三点 diff 上完成。

### Issue #9 Final Review

- `/code-review` 以 `origin/main` / `0a7fbf9c69694d996aa284d8bf295ca27d5f7065` 为 fixed point 复核最终 rebased 三点 diff：Standards 轴 0 findings（hard violations 0、judgement-call smells 0），Spec 轴 0 findings（missing/partial、scope creep、语义错误均为 0）。
- Standards 确认首轮第二事实源 finding 已关闭：recorder 经完整性校验的 fixture catalog 读取 appearance spec、用 `resolveArtifacts('ios', 'mvp', context)` 推导路径并核对 fixture/contract ID、version、hash；测试中的路径字面量保留为独立 oracle。
- Spec 确认 exact five-file closure、Android/Any-only 隔离、candidate/manifest 禁止范围与非持久 Xcode fail-closed 行为均符合 Issue #9；rebase 只在 main 的完整 #12 账本后追加本节，没有改写 #12。

## GitHub Issue #11：实体 iOS Safari 一等发布证据

- [x] 以回归测试留存当前 `ios-safari` 被错误路由到桌面 WebDriver loader 的 TDD red
- [x] 为实体 iPhone/iPad Safari 定义独立、严格、脱敏的 runtime/evidence schema
- [x] 验证候选、canonical production origin、时间、设备/系统/Safari 身份与完整在线/离线/取消工作流
- [x] 验证所有保留 artifact 的安全 runtime path、字节数、SHA-256 与闭合集合
- [x] 拒绝 missing/extra/duplicate/unsafe/wrong-hash/wrong-origin/wrong-candidate/incomplete workflow 与桌面 WebDriver 冒充
- [x] 保持 Chrome、Edge、Firefox、desktop Safari recorder/runner 行为不变，并明确 W3C runner 不接受 `ios-safari`
- [x] 更新实体 iOS Safari 手工执行协议，不记录 UDID、序列号、账户、个人数据、源素材或源文件名
- [x] 通过定向 red/green、lint、typecheck、相关 release tests、`npm run test:release` 与 build
- [x] 以最终 `origin/main` 固定点完成 Standards / Spec 双轴审查并提交

### Issue #11 验证计划

1. 错误路由 red → verify：物理 iOS fixture 在旧实现中因缺桌面 executable/driver hash 被拒绝，或加入这些字段后被错误当作 WebDriver 行接受。
2. 独立 schema → verify：`ios-safari` 只接受 `runtime.kind = physical-ios-safari`，设备字段只含脱敏类别/型号，且拒绝桌面 WebDriver 字段和个人标识字段。
3. 工作流闭包 → verify：精确绑定当前 candidate、`https://icon.namooca.com`、checked-at、OS build、Safari version、Service Worker、Save/Open、online/offline 29-entry/28-artifact ZIP、真实断源恢复及 cancel 无残留。
4. Artifact 边界 → verify：只接受 candidate-excluded `.tmp/browser-matrix/` 普通文件；精确闭合集、唯一路径、声明 bytes/hash 与重新读取字节完全一致。
5. Promotion 原子性 → verify：任何输入或 manifest 并发错误都发生在 durable manifest 变更前；成功路径只持久化脱敏 run 及 ZIP/Doctor/artifact 派生身份，不复制任何原始 payload。
6. 回归边界 → verify：现有 Chromium 与 desktop WebDriver fixture 保持通过，runner 支持集合仍严格为 Firefox/desktop Safari；不创建实体设备结果、不旋转候选、不修改已有 release evidence。

### Issue #11 Progress Review

- TDD red 已留存：旧 recorder 把 `ios-safari` 送入 desktop WebDriver loader，物理设备 fixture 因而在 `ios-safari 26.0 run lacks the closed WebDriver artifact contract.` 处失败。
- Green 将实体 iOS Safari 分离为 `physical-ios-safari` 手工真机 runtime；严格拒绝未知字段、桌面 WebDriver 冒充、身份/时间/origin/candidate/workflow 漂移，以及 artifact 路径、闭合集、字节或 hash 不一致。
- 成功提升只保留脱敏 run；source alias、Save/Open 项目、online/offline ZIP、Doctor free text 与全部产品 payload 都仅作重新读取并验 hash 的暂存输入，统一标记 `retained:false`。
- 实体设备只导入 byte-exact `icon-validation.svg` 通用别名；recorder 从 committed clean-room fixture 实时读取权威 bytes/hash，并要求暂存项目及两个 transient Doctor report 的 name、schema、source origin 与 normalized source SHA 同时闭合，拒绝任意替换素材。
- 两个 transient `icon-doctor.json` 在 promotion 时逐层验证完整 production `DoctorReport` 闭合 shape，而非只信 `project` 子树；durable summary 只保留各自 Doctor SHA-256，不保留任何 free text。
- Review P1 已关闭：Doctor 颜色使用真实 0–255 通道；暂存项目复用 production strict v8 schema 并精确匹配从 committed fixture 派生的 canonical normalized SVG bytes/hash；两个 transient ZIP 还必须 byte-exact 匹配 repository canonical wire encoding，拒绝 comments、extra fields、trailing bytes 与替代压缩载荷。
- Retained-payload P1 以更小的架构关闭：不再试图用黑名单证明 product bytes 无任意 PII；online/offline ZIP 只在 promotion 时完整验证，durable 目录仅含 sanitized run，其中保存原 ZIP bytes/hash/counts、Doctor hash 和 28 项 path/bytes/hash manifest，原始 ZIP/Doctor/artifact payload 一律不复制。
- 定向 release tests 14/14、最终 rebase 后完整 release tests 54 个顶层 / 63 tests、lint、typecheck、44 files / 428 Vitest 与 production build/public-release 全部通过。
- 本 Issue 未创建实体设备 run，未运行 candidate/evidence/deployment 写入流程，未旋转候选，也未修改既有 `tasks/release-evidence/`。

### Issue #11 Final Review

- `/code-review` 以最终 `origin/main` / `b487c8adb519ba37c4647e98c7ac619b85a1cb01` 为 fixed point 复核完整三点 diff。
- Standards 轴为 0 findings：hard violations 0、judgement-call smells 0；首轮发现的 stale transient `sourceBytes` 返回值已删除，定向 14/14 与 lint 复验通过。
- Spec 轴为 0 findings：missing/partial 0、scope creep 0、语义错误 0；实体 Safari 独立 schema、完整 fail-closed promotion、transient payload 验证与 sanitized derived identity 持久化边界全部闭合。
- 最终 diff 仅含 Issue #11 的 7 个文件；#9/#12 内容保留，PLAN、native recorder、产品 UI、candidate manifest 与既有 durable evidence 均未修改。

## Issue #13: Safari WebDriver resolved driver identity

- [x] Resolve the desktop Safari system driver to an absolute regular file before the run.
- [x] Bind the Safari WebDriver service and run identity to that exact resolved path and SHA-256.
- [x] Keep browser evidence promotion fail-closed for symlinks, non-files, broken links, and changed bytes.
- [x] Prove a fresh Safari run promotes without manual `run.json` edits while Firefox, Chromium-family, and physical iOS paths remain unchanged.
- [x] Run targeted RED/GREEN, lint, typecheck, release tests, `npm run test:release`, and build.
- [x] Complete Standards/Spec review with zero findings, then commit without candidate/evidence mutation.

### Issue #13 verification plan

1. System symlink resolution → verify: a symlinked Safari entry records the resolved absolute regular-file path and exact SHA-256.
2. Fail-closed identity → verify: broken links, non-file targets, symlink identities, and changed target bytes are rejected.
3. Runtime binding → verify: the Safari service receives the same resolved path stored in the run identity and the identity is rechecked after the browser workflow.
4. Promotion and isolation → verify: an unedited fresh Safari run promotes; Firefox, Chrome/Edge, and physical iOS evidence contracts retain their existing behavior.

### Issue #13 Review

- TDD RED first proved the missing resolved-file identity seam, then separately proved stale-result ordering and Firefox failure-boundary preservation before each fix.
- The live system entry resolves to `/System/Volumes/Preboot/Cryptexes/App/usr/bin/safaridriver`, a 101552-byte regular file with SHA-256 `e2e7835d38b24955760d0810730523cc72a57b03887c4da8fbd9556d8b4ddbc4`.
- Safari now writes the versioned running state first, resolves and hashes the regular driver, starts `safari.ServiceBuilder` from that exact path, and rechecks the identity before recording passed.
- The recorder remains unchanged and fail-closed; regressions cover symlink, broken/non-file targets, changed bytes, exact path/hash binding, and fresh Safari promotion without editing `run.json`.
- `npm run lint`, `npm run typecheck`, 22/22 targeted runner/recorder tests, 428/428 Vitest, 71/71 `npm run test:release`, and `npm run build` passed.
- Final Standards review: 0 hard violations and 0 baseline smells. Final Spec review: 0 missing/partial, 0 scope creep, and 0 incorrect implementations.
- Final diff is limited to the runner, two release-test files, and the required task/lesson ledgers; PLAN, product UI, candidate manifests, durable evidence, recorder production code, deployment, and Issue state are unchanged.

## GitHub Issue #14：严格分类外部 Xcode capability unavailable

- [x] 以 runner 定向测试留存 first-launch incomplete、CoreSimulator 版本过旧、required destination 缺失仍被 generic failed 的 red
- [x] 只在 candidate-bound materialization 与 structural preflight 已通过后分类三种外部 Xcode incapability
- [x] 保持未知错误及 build、asset compilation、inspection、schema、bytes/hash、product failure 为 failed
- [x] 让 native recorder 严格复核 eligible iOS unavailable，并在 Android passed 时只提升 Android authority
- [x] 拒绝 generic failed、stale candidate、altered artifacts 与 malformed unavailable 声明
- [x] 运行 targeted green、lint、typecheck、相关 release tests、`npm run test:release` 与 build
- [x] 以最新 `origin/main` / `be1ecb499650563a0c13379cee050c92b5337398` 为 fixed point 完成 Standards / Spec 双轴 review，0 findings 后提交

### Issue #14 验证计划

1. Runner 分类边界 → verify：三种已验证外部 incapability 产生 candidate-bound `unavailable`，并保存精确 phase、tool、Xcode/CoreSimulator/SDK version、destination 与原始 message；缺 candidate 或前置 pass 时不分类。
2. Fail-closed 边界 → verify：未知 `xcodebuild` 错误与真实 compile/actool/asset-catalog/build/inspection 失败继续为 `failed`，不能因模糊关键词降级。
3. Recorder promotion → verify：Android API 37.0 `passed` + eligible iOS `unavailable` 时 Android requirement 为 `passed`，iOS 与 native composite 保持 `blocked` 且 blocker 等于持久化外部原因。
4. 输入完整性 → verify：failed、malformed external classification、旧 candidate identity、materialized/structural/hash 变化均在 manifest promotion 前拒绝。
5. 禁止范围 → verify：不安装/初始化 Xcode，不创建/旋转 candidate，不运行 native evidence writer，不修改真实 durable evidence、产品 UI 或 PLAN，不部署。

### Issue #14 Progress Review

- fixed point 为 `origin/main` / `2410484c242217e00ba1c581e2523867a8c408b7`；开工前 fetch 后 `HEAD = origin/main` 且 worktree clean，分支为 `codex/issue-14-xcode-unavailable`。
- TDD red 在依赖安装后稳定表现为 classifier module 缺失、recorder 未持久化外部能力证据，并继续接受缺失/篡改 unavailable 声明；实现后当前 targeted runner/recorder 为 30/30。
- 新纯分类器只接受 candidate + materialization passed + structural preflight passed，并严格绑定 phase 对应的固定 destination、非零退出、Xcode/SDK 版本与三种诊断；CoreSimulator 还要求 installed version 数值小于 required version。
- iOS runner 在 `actool` / asset-catalog product failure 之后才考虑 external unavailable；未知 `xcodebuild`、Swift compile、inspection、schema、bytes/hash 与 product failure 的既有 failed 路径保持不变。
- Recorder 对新 iOS unavailable 重新运行同一分类并要求完整结构、phase、message 一致，还把 Xcode/SDK 版本与 committed fixture baseline、同次成功 probe、失败命令的 sdk/destination/operation 交叉绑定；Android passed + iOS eligible unavailable 时 Android owner 提升，iOS 与三平台 composite 保持 blocked，精确 native message 成为 blocker。
- Standards 首轮唯一 P3 重复状态封装已收敛为单一 unavailable helper；Spec 首轮唯一 P1 已以混合 Swift/link/unknown failure 的 red 证明整段日志模糊扫描会误降级，现改为三类完整行级 fatal diagnostic，任何真实或未知 failure/error 混入均保持 failed。
- Spec 第二轮唯一 P1 已以“把 simulator unavailable 篡改为先前成功的 device phase”留存 red；runner 现为每条命令保存 exitCode，recorder 只接受唯一且 operation/sdk/destination/nonzero exitCode 全部一致的失败命令，不能借用同次 run 的成功 phase。
- Commander 通知 #13 合入后，已 fetch 并确认 `origin/main = be1ecb499650563a0c13379cee050c92b5337398`；#14 单提交完成 rebase，冲突仅发生在 append-only ledger 尾部，完整保留 #13 todo/lessons 后再追加本 Issue 内容。
- rebase 后验证通过：targeted runner/recorder 30/30，iOS materializer/preflight/adapter/appearance/contents 33/33，Vitest 44 files / 428 tests，`npm run test:release` 67 个顶层 / 85 tests，lint、typecheck 与 production build/public-release verifier。
- 本 Issue 未运行 Xcode 初始化/安装、candidate create、native release/evidence writer 或 deployment；PLAN、产品 UI、fixture、`tasks/release-evidence/` 与所有 durable candidate/evidence bytes 未修改。

### Issue #14 Final Review

- `/code-review` 以最新 `origin/main` / `be1ecb499650563a0c13379cee050c92b5337398` 为 fixed point 复核 post-rebase 唯一 task commit，且确认 `HEAD^` 精确等于该 base、#13 append-only ledger 完整保留。
- Standards 轴为 0 findings：hard violations 0、judgement-call smells 0；runner command result schema、唯一失败命令绑定、测试与任务 lessons 均无可操作问题。
- Spec 轴为 0 findings：missing/partial 0、scope creep 0、incorrect implementation 0；三类外部 unavailable、真实/未知 failure fail-closed、Android 独立提升、iOS/native blocked 及 malformed/stale/altered 拒绝全部闭合。
- 最终 diff 严格为 9 个 #14 文件；PLAN、产品 UI/源码、fixtures、candidate manifest、durable evidence 与 deployment 均未改动。

## GitHub Issue #16：刷新 Cloudflare 部署命令中的 candidate ID

- [x] 以临时仓库回归留存 canonical Cloudflare Pages `--commit-message` 残留旧 candidate 的 TDD red
- [x] 只刷新 current manifest 中现有 CLI/env transport 与 canonical Wrangler Pages commit message 的精确 candidate token
- [x] 保持 unrelated prose、非 canonical/ambiguous Cloudflare 命令、历史 records 与真实 durable evidence 不变
- [x] 运行 targeted green、相关 release tests、lint、typecheck、`npm test`、`npm run test:release` 与 build
- [x] 以 `dd411d9c29abec44b2e3d262f91fdccb5c8440e9` 为 fixed point 完成 Standards / Spec 双轴审查，0 findings 后提交

### Issue #16 验证计划

1. Candidate command closure → verify：fresh prepare 后 `--candidate-id`、`ICON_RELEASE_CANDIDATE_ID=` 与 canonical `wrangler pages deploy dist --project-name icon --branch main --commit-dirty=true --commit-message "Release candidate sha256-..."` 都只引用新 candidate。
2. Narrow replacement → verify：普通 prose 中的 SHA-256、非 canonical Cloudflare 命令与包含多个 candidate token 的 ambiguous 命令逐字节不变。
3. Evidence isolation → verify：回归只使用临时 Git repository/fixture；未引用的 historical record bytes 不变，真实 `tasks/release-evidence/` 不被测试或实现写入。
4. Fail-closed scope → verify：不创建 candidate、不运行 recorder/deployment/native/Xcode，不修改 PLAN、产品 UI、历史 records 或 durable evidence。
5. Quality gate → verify：targeted/relevant/full release、lint、typecheck、unit 与 build 全部通过；最终三点 diff 只包含 #16 同步逻辑、回归与任务账本。

### Issue #16 Progress Review

- 开工时 detached `HEAD`、fetch 后 `origin/main` 与用户指定 fixed point 均为 `dd411d9c29abec44b2e3d262f91fdccb5c8440e9`；专属分支为 `codex/issue-16-refresh-cloudflare-candidate-id`。
- TDD red 为 4 pass / 1 fail；唯一失败逐字显示 canonical Cloudflare Pages `--commit-message` 仍引用 previous candidate。实现后 targeted 为 5/5。
- `refreshCommandCandidate()` 保留原有 `--candidate-id` / `ICON_RELEASE_CANDIDATE_ID=` 同步，再只接受当前 canonical Wrangler Pages 命令的精确前缀、单一 64-hex candidate 与精确结尾；prose、非 canonical 与 multiple-token ambiguous command 原样保留。
- 回归全部使用 `mkdtemp()` 临时 Git repository；未引用 historical deployment record 以原始 bytes 比较不变。真实 `tasks/release-evidence` 树与两个 manifest 的 SHA-256 前后保持一致。
- 定向 targeted 5/5、相关 release 16/16、lint、typecheck、44 files / 428 Vitest、完整 `npm run test:release` 68 个顶层 / 86 tests，以及 production build/public-release verifier 全部通过。
- 本 Issue 未运行 candidate create、automated/native/browser/deployment recorder、Xcode 或部署命令；PLAN、产品 UI 与 durable evidence 未修改。

### Issue #16 Final Review

- `/code-review` 以 `dd411d9c29abec44b2e3d262f91fdccb5c8440e9` 为 fixed point 审查 pre-commit working-tree diff。Standards 首轮唯一 hard finding 是 correction lesson 未覆盖第三种 transport；补充 `tasks/lessons.md` 后复审为 0 hard / 0 judgement-call findings。
- Spec 轴为 0 findings：canonical Cloudflare candidate、现有 CLI/env transport、current-manifest closure、prose/noncanonical/ambiguous/history 隔离、临时 fixture 与禁止范围全部闭合。
- 最终 diff 只包含同步逻辑、自动证据回归、#16 任务账本与 review 要求的单条 correction lesson；PLAN、产品 UI、candidate manifests、durable evidence、历史 records 与 deployment 均未修改。

## GitHub Issue #15：识别真实 Xcode DVT failure envelope

- [x] 以 sanitized real-envelope fixture 留存 classifier、runner outcome 与 recorder 的 targeted red
- [x] 仅在完整且精确的 DVT external-incapability envelope 内豁免对应 `Failure Reason:` metadata
- [x] 保持 Swift/Clang/link/actool/asset/product failure、mixed failure 与 unknown/malformed envelope 为 failed
- [x] 保留 raw message、phase、tool、versions、destination、nonzero exit，并维持 recorder tamper revalidation
- [x] 覆盖 wrong version/destination/exit/prerequisite 与 Failure Reason alone 的 regressions
- [x] 运行相关 iOS/release tests、lint、typecheck、`npm test`、`npm run test:release` 与 build
- [x] 以最终 fixed point 完成 Standards / Spec 双轴审查，0 findings 后提交

### Issue #15 验证计划

1. TDD red → verify：完整的 sanitized Xcode 26.6 DVT envelope 在 candidate、materialization、structural 均通过时仍因 `Failure Reason:` 被旧 broad product-failure scan 拒绝；runner outcome 与 recorder promotion 同步失败。
2. 精确 envelope → verify：只有同时包含受支持的 destination-unavailable 诊断、CoreSimulator installed/required 版本关系及精确 DVT `Failure Reason:` metadata 时才产生 eligible unavailable。
3. Fail-closed 产品边界 → verify：孤立/畸形 metadata、wrong version/destination/exit/prerequisite，以及混入 SwiftCompile、Clang、link、actool、asset 或其他 product failure 的日志仍返回 failed/null。
4. Runner/recorder 绑定 → verify：runner 保存 exact raw message、phase/tool/version/destination/nonzero exit；recorder 重跑分类并拒绝 message、command、version、destination、phase 或 exit tamper。
5. 禁止范围 → verify：不运行/创建 candidate，不生成/修改 durable evidence，不部署、不初始化/安装 Xcode，不修改 PLAN、产品 UI 或 #16 candidate synchronization。

### Issue #15 Progress Review

- 原独立实现 Session 在完成补丁与定向验证后发生 executor system error；Commander 将其 8 文件精确保存为单一 WIP commit，再 rebase 到最新 `origin/main` / `22f3f0187717ceb4f336b7946128eeb59081cf40`。唯一冲突是 append-only `tasks/todo.md`，完整保留 #16 记录后追加本 Issue。
- 分类器先确认完整 destination-unavailable envelope，再只对白名单中的唯一 CoreSimulator `Failure Reason:` 行按行号豁免 broad product-failure scan；孤立 metadata、版本关系错误、SDK/destination/exit/prerequisite 不符、未知错误及混入 Swift/Clang/link/actool/asset failure 均保持 fail-closed。
- runner 的纯结果封装复用同一个严格分类器，保留 exact raw message、phase、fixture hashes、tool/version/destination/nonzero exit；native recorder 继续重跑分类并交叉验证 command、probe、candidate 和持久化字段。
- Commander 独立复核后，targeted classifier/runner/recorder 为 50/50；lint、typecheck、44 files / 428 Vitest、完整 `npm run test:release` 73 个顶层 / 106 tests，以及 production build/public-release verifier 全部通过。
- 本 Issue 未运行 Xcode、candidate create、native/browser/deployment recorder 或部署；candidate manifest SHA-256 仍为 `8e7dc6dc6a29855bb4e93b144633878ec05e3c29117b819e8f021b14a6f9a6d6`，MVP evidence manifest SHA-256 仍为 `d97131ebcbcaf43e0a0088598718297011099c32e9cfcc2014028beed7bc3630`。

### Issue #15 Final Review

- Standards 轴以最新 `origin/main` 为 fixed point：0 hard violations、0 judgement-call smells；实现只增加精确 envelope 解析、runner seam、recorder regressions 与必要账本，没有重复状态路径或宽泛关键词降级。
- Spec 轴为 0 findings：missing/partial 0、scope creep 0、incorrect implementation 0；真实 DVT envelope、全部前置绑定、raw diagnostic/command tamper、mixed product failure 与禁止范围均闭合。
- 最终 diff 只包含 #15 的分类器/runner、三个测试文件、fixture、测试入口与任务/lesson 账本；PLAN、产品 UI/源码、fixtures、candidate manifests、durable evidence、deployment 与 #16 同步逻辑均未修改。

## GitHub Issue #21：更新存在漏洞的 fast-uri 传递锁定

- [x] 在精确基线 `28a77eb98c1186dbc0b4b0f16bbdcd1594a359d2` 重现 GHSA-v2hh-gcrm-f6hx HIGH audit failure
- [x] 只把 `package-lock.json` 的 `fast-uri` version/resolved/integrity 更新到兼容的 3.1.4，保持 `package.json` 不变
- [x] 以 clean `npm ci`、依赖链与 audit 证明修复，并完成 lint、typecheck、Vitest、release suite 与 build
- [x] 完成独立 `/code-review`、单一 focused commit 与 clean-worktree 检查

### Issue #21 验证计划与 Review

1. 最小锁文件边界 → verify：三行依赖解析变化，`package.json`、candidate 与 durable evidence 零改动。
2. 安装与安全闭合 → verify：clean `npm ci` 后依赖链解析为 `vite-plugin-pwa -> workbox-build -> ajv -> fast-uri@3.1.4`，audit 为 0。
3. 回归边界 → verify：lint、typecheck、44-file Vitest、完整 release suite 与 production build 全部通过。
4. Review/提交边界 → verify：独立 review 为 0 findings，分支只有一个 focused commit 且 worktree clean。

### Issue #21 Progress Review

- 精确旧基线 audit 以唯一 HIGH GHSA-v2hh-gcrm-f6hx 失败；补丁后 clean `npm ci` 安装 541 / audit 542，`npm ls` 证明 `vite-plugin-pwa@1.3.0 -> workbox-build@7.4.1 -> ajv@8.20.0 -> fast-uri@3.1.4`，独立 `npm audit --audit-level=low` 为 0 vulnerabilities，lockfile 无安装 churn。
- lint、typecheck、44 files / 428 Vitest、完整 release suite 222/222 与 production build/public-release verifier 全部通过。
- 当前 diff 只包含 `package-lock.json` 三个解析字段与要求的 todo/lesson 账本；`package.json`、PLAN、产品源码、candidate、runtime cache 与 durable release evidence 均未修改。

### Issue #21 Final Review

- Standards 轴：0 hard violations、0 judgement-call smells；最小三字段锁文件更新内部一致，3.1.4 满足 AJV 的 `^3.0.1`，任务与 lesson 账本符合仓库执行规则。
- Spec 轴：0 missing/partial、0 scope creep、0 incorrect implementation；未增加 direct dependency、未升级无关 package，全部安全、安装、回归与禁止范围验收闭合。
- 最终范围仍为 `package-lock.json`、`tasks/todo.md`、`tasks/lessons.md` 三个文件；提交后以 branch 单提交与 clean worktree 作为原子完成证据。

## GitHub Issue #22：保持 source validation error 的显示优先级

- [x] 以不依赖 PathKit 冷启动的确定顺序回归测试，证明晚到的 preview failure 会覆盖已显示的 invalid UTF-8 source error
- [x] 只为 preview error 增加最小优先级保护，同时保留没有 source error 时的真实 preview failure
- [x] 重复运行 focused App test，并通过 lint、typecheck、完整 Vitest、release suite 与 production build
- [x] 完成 Standards / Spec 双轴审查；单一 focused commit 与 clean-worktree 由提交后外部状态证明

### Issue #22 验证计划

1. 确定性 RED → verify：从预构建 Text recovery 恢复有效项目，先提交 invalid UTF-8 并确认 source alert，再让 canvas 渲染失败并切换 preview target；旧实现最终错误地显示 preview alert。
2. 最小优先级边界 → verify：晚到的 preview failure 不能覆盖当前 source error；没有 source error 时同一 preview failure 仍显示其真实 alert。
3. 原子输入边界 → verify：失败导入后先前有效项目保持不变，UTF-8 断言不放宽，未改其他 error surface 或候选证据。
4. 回归与审查 → verify：focused test 重复通过，lint、typecheck、44-file Vitest、完整 release suite、production build 与 Standards/Spec review 全部通过。

### Issue #22 Progress Review

- 确定性 RED 使用预构建 Text recovery 避开 PathKit 冷启动：先显示受控 preview error，再提交 invalid UTF-8 并确认 source error，最后切换 Web target 触发更晚的 preview failure；旧实现稳定收到错误的 `Preview could not be rendered in this browser.`。
- preview effect 的 catch 现在只在当前 error 不是 source surface 时写 preview error；没有 source error 时的受控 preview failure 仍显示，invalid UTF-8 断言与先前有效 Text 项目保持不变。
- focused regression 连续 10/10；clean `npm ci` 后 source-example catalog 8/8、App 52/52、完整 Vitest 44 files / 428 tests、release suite 92 个顶层 / 222 tests、lint、typecheck 与 production build/public verifier 全部通过。
- 一次并发启动两个 Vitest 进程且 worktree 尚缺 `pathkit-wasm`，产生 39 项 timeout/integrity 环境假失败；两个进程退出并执行 clean `npm ci` 后，所有相同基线与全量门禁严格串行通过。该失败未计入验收证据，并已记录禁止同 worktree 并行 Vitest 的 lesson。
- 全仓 sibling sweep 只找到这一处 preview-error writer；没有其他同形低优先级 preview 写点。未创建、提升、部署或复用 candidate/evidence。

### Issue #22 Final Review

- Standards 轴：0 hard violations、0 judgement-call smells；最小 guard 复用现有 error surface 联合，没有新增抽象、重复逻辑或跨域改动。
- Spec 轴：0 missing/partial、0 scope creep、0 incorrect implementation；晚到 preview failure、真实 preview failure、UTF-8 校验、项目原子性与 candidate 禁止范围均闭合。
- 最终范围为 `src/App.tsx`、`src/App.test.tsx` 与必要的 todo/lesson 账本；提交后以单一 commit 和 clean worktree 作为完成证据。

## Desktop workbench layout optimization

- [x] Compare the current 1440×900 geometry with Icon Kitchen's independent-scroll workbench.
- [x] Confirm the desktop scroll model, first-screen information hierarchy, and Doctor presentation with the user.
- [x] Move Save/Open/Clear into File, keep compact Undo/Redo actions, and remove the workbench hero.
- [x] Make the desktop Inspector independently scroll while Live Preview remains inside the first viewport.
- [x] Keep Doctor summary and Download persistent; expand Error/Warning details in an internal scroll area.
- [x] Widen the workbench with a bounded fluid grid and preserve the <900px single-column workflow.
- [x] Add layout regressions and verify lint, typecheck, unit, build, accessibility, and fixed viewport behavior.

### Verification plan

1. Desktop scroll isolation → verify: at 1440×900 the document does not scroll, the Inspector does, and Preview geometry remains stable after scrolling to the last configuration section.
2. First-screen hierarchy → verify: no marketing hero precedes Source; File exposes Save/Open/Clear and Undo/Redo remain keyboard-operable in the App bar.
3. Doctor continuity → verify: summary and Download remain visible, warning/error details expand, and overflow stays inside Doctor without displacing Preview out of view.
4. Responsive boundary → verify: 768×1024, 390×844, and 360×640 retain ordered single-column content, fixed mobile Download, reachable public information, and no horizontal overflow.

### Review

- At 1440×900 the document stays at `scrollY = 0`; the Inspector reaches `scrollTop = 1020` while Preview remains at the same `y = 72` and `height = 604` before and after scrolling.
- The first viewport now starts with the compact App bar and workbench. File owns Save/Open/Clear, Undo/Redo remain visible, and the former marketing hero no longer displaces the controls or Preview.
- Preview is the stable right-side primary surface. Doctor keeps status and Download visible, collapses successful details, and automatically exposes warning/error detail states in a bounded internal scroller.
- Mobile returns to normal document flow below 900px, keeps the fixed Download rail, preserves workflow order, and retains reachable release information without horizontal overflow.
- Verification passed: lint, typecheck, 44 files / 428 Vitest tests, production build/public-release verifier, 12/12 focused accessibility tests, 26/26 Chromium delivery tests, and 114/114 three-browser Playwright tests.
- Production handoff exposed one stale Hero marker in the HTTP/deployment, W3C-browser, and performance gates. Those consumers now bind the stable `Icon workbench` heading before the successor candidate is refrozen; the failed first readback remains separate from production acceptance.

## GitHub Issue #23：给 iOS artifact integration test 增加有界超时

- [x] 以候选 `466468…` 的持久失败记录确认 RED，不制造额外负载或修改失败证据
- [x] 只给精确 iOS Any / Dark / Tinted acceptance case 增加 10 秒 per-test timeout
- [x] 保持全部 appearance、selector、byte-equality 与 artifact validation 断言不变
- [x] 严格串行重复 focused test，并完成 lint、typecheck、44-file Vitest、release suite 与 production build/public verifier
- [x] 完成 Standards / Spec 双轴审查
- [x] 完成单一 focused commit 与 clean-worktree 检查

### Issue #23 验证计划

1. 持久 RED → verify：`466468…/03-unit.log` 证明 44-file run 中唯一失败为该 case 在 5,385ms 超过继承的 5,000ms；427/428 断言通过，失败记录只读不变。
2. 最小超时边界 → verify：只在 `src/diagnostics/validate-artifacts.test.ts` 的目标 `it()` 末尾指定 `10_000`；不修改 Vitest 全局配置、其他测试或 assertion body。
3. 时序稳定性 → verify：目标 focused test 严格串行重复通过，然后只运行一次完整 `npm test`，得到 44 files / 428 tests。
4. 质量门禁 → verify：lint、typecheck、完整 release suite、production build/public verifier 与 Standards/Spec review 全部通过。
5. 禁止范围 → verify：不创建、修改、提升或部署任何 candidate/evidence，不触碰 Issue #20 的失败 worktree。

### Issue #23 Progress Review

- 持久 RED 来自 Issue #20 失败 worktree：`03-unit.log` 精确记录目标 test 在 5,385ms 超过 inherited 5,000ms，完整结果为 43/44 files、427/428 tests；其 SHA-256 仍为记录内绑定的 `3eaf2652…c97b04`，本 Issue 未写入该目录。
- 目标 `it()` 的 assertion body 字节不变，只增加 `10_000` per-test timeout；其值相对已观测 focused worst 2,163ms 约 4.6 倍、相对 contended failure 约 1.86 倍，没有放宽全局 Vitest 或其他 case。
- 精确 focused case 严格串行 5/5，通过的 test-body durations 为 1.09s、1.22s、1.13s、1.07s、0.995s；随后唯一一次完整 `npm test` 为 44 files / 428 tests，25.07s wall time。
- `npm ci` 为 541 packages / 0 vulnerabilities；lint、typecheck、`npm run test:release` 92 top-level / 222 total、production build 与 public-release verifier 全部通过。
- sibling sweep 证明其余 iOS validator cases 每次只启用单 appearance；唯一既有 20 秒 timeout 属于独立 product-export CLI integration case，均安全保留不动。
- Standards review：0 hard findings、0 judgement-call smells。Spec review：0 missing/partial、0 scope creep、0 incorrect implementation。

### Issue #23 Final Review

- 最终实现 diff 仅为目标 test call 的一个 timeout 参数；没有产品实现、fixture、assertion、Vitest global config 或 candidate/evidence 改动。
- 10 秒是基于 focused/full-suite 实测的单用例有界预算；失败记录继续作为不可变审计输入，Issue #20 后续仍必须冻结全新 candidate 并从头重建证据。

## GitHub Issue #24：Android Gradle 显式代理合同

- [x] 以 focused Node contract test 留存 runner 缺少显式 Gradle proxy mapping 的 RED
- [x] 增加 credential-free、显式 opt-in 的 HTTP proxy 输入，并同时映射 HTTP/HTTPS JVM properties
- [x] 在 materialization/build 前拒绝 credentials、非 HTTP scheme、非法 host/port 与额外 URL 成分
- [x] 保持 no-proxy 环境、fresh evidence-local `GRADLE_USER_HOME`、commands/run/environment/log/evidence 脱敏边界不变
- [x] 通过本机代理完成 Google Maven 与 Maven Central 只读 network readiness probe，不创建或提升候选证据
- [x] 运行 lint、typecheck、完整 Vitest、release suite 与 production build/public verifier
- [x] 完成独立 Standards / Spec review、恰好一个 focused commit 与 clean-worktree 检查

### Issue #24 验证计划

1. Proxy mapping RED/GREEN → verify：`ICON_ANDROID_GRADLE_PROXY=http://host:port` 只在显式设置时生成 `-Dhttp.proxyHost/-Dhttp.proxyPort/-Dhttps.proxyHost/-Dhttps.proxyPort`，并覆盖可能继承的 `GRADLE_OPTS`。
2. Fail-closed 输入边界 → verify：username/password、HTTPS/SOCKS、缺 host/port、非法 DNS/IPv4/IPv6、0/65536 port、path/query/fragment 在 materialization/build 前失败，错误不回显输入。
3. 非持久化边界 → verify：runner 的 command、environment、run、manifest 与 Gradle log 持久化路径不保存 proxy URL、host、port、输入环境或 credentials；Gradle stdout/stderr 在落盘前清除代理 token。
4. No-proxy 与 hermetic Gradle → verify：未设置输入时 build environment 与既有行为一致，继续使用 `.tmp/toolchains/android/gradle-user-home`，不改 distribution URL/hash、JDK 17、API 37.0、AAPT2、APK、Emulator 或 promotion 合同。
5. 网络与范围 → verify：经本机 opt-in proxy 对 `dl.google.com` 与 `repo.maven.apache.org` 做只读 HTTPS readiness probe；不重跑/修改 `c702…`，不创建 candidate、不运行 Android authority、不部署或提升 evidence。

### Issue #24 Progress Review

- Root cause：Android runner 的 fresh evidence-local Gradle 进程只继承普通环境，没有把 macOS system proxy 转换为 JVM HTTP/HTTPS properties；JDK/Gradle 因而在 clean cache 下对 Google Maven 与 Maven Central 同时 TLS 握手失败。
- Focused RED 为 `ERR_MODULE_NOT_FOUND`，证明 runner 没有独立 proxy contract seam；新增纯模块并接线后 focused GREEN 为 5/5，覆盖有效 HTTP/HTTPS mapping、继承 `GRADLE_OPTS` 覆盖、no-proxy identity、严格 URL 拒绝、materialization 前校验及落盘清除。
- Opt-in 输入只进入 Gradle `--version` 与 build 两个进程；materializer、structural preflight 与 Android runtime 使用剥离该输入的环境。`GRADLE_USER_HOME` 继续固定在 `.tmp/toolchains/android/gradle-user-home`，distribution URL/hash、timeout、JDK/API/AAPT2/APK/Emulator contracts 未改。
- 本机只读 readiness probe 经 `127.0.0.1:1082` 访问 Google Maven 与 Maven Central 均为 HTTP 200；未运行 Android authority、未触碰 `c702…`、未创建/提升 candidate/evidence、未部署。
- Clean `npm ci` 安装 541 packages、audit 0 vulnerabilities。lint、typecheck、44 files / 428 Vitest、release suite 97 top-level / 227 tests、production build/public-release verifier 全部通过。

### Issue #24 Final Review

- Standards 独立审查：0 hard violations、0 judgement-call smells；Spec 独立审查：0 missing/partial、0 scope creep、0 semantic errors。
- 最终 diff 仅包含显式 Android Gradle proxy contract、runner 接线、focused/release 回归、Android README 与必要 todo/lesson 账本；candidate manifest、durable evidence、历史 `c702…`、部署与产品 UI 均未改动。
- 分支相对 `origin/main` 恰好一个 focused commit；不 push、不 merge、不关闭 Issue #24。

### Issue #24 Commander post-review correction

- [x] 以 `http://gradle:17` 留存裸 host/port 碰撞破坏 Gradle/JDK 权威证据的 focused RED
- [x] 将日志清除收窄到完整 proxy URL/authority、显式 HTTP/HTTPS proxy property 与真实 proxy diagnostic
- [x] 保持 credential/scheme/host/port rejection、no-proxy identity 与所有既有 proxy non-persistence 回归
- [x] 重跑 focused、lint、typecheck、完整 Vitest、release suite 与 production build/public verifier
- [x] 重复独立 Standards / Spec review，amend 现有单提交并确认 clean worktree

### Issue #24 Commander post-review correction Progress Review

- Focused RED：代理 `http://gradle:17` 会把 `Launcher JVM: 17` 错误改写为 `Launcher JVM: [redacted]`，证明裸 port 全局替换会损坏权威 Gradle/JDK 输出。
- Focused GREEN：脱敏只匹配完整 proxy URL、`host:port` authority 与显式 `http/https.proxyHost/proxyPort` 赋值；`Gradle 9.5.0\nLauncher JVM: 17\n` 保持逐字节不变，而代理配置表示仍全部变为 `[redacted]`，focused 6/6 通过。
- 首轮 Standards 复审发现 `{http.proxyPort=17}` / `(https.proxyPort=17)` 的容器终止符未被识别；新增 focused RED 后将属性值边界改为非 host/port 延续字符，结构化花括号/圆括号 diagnostics 均脱敏。
- 第二轮 Standards 复审发现无边界 URL/authority 与大小写敏感 property 后缀仍会前缀改写 `http://gradle:170`、`gradle:170`、`gradleX` 与 `17X`；focused RED 精确复现后，所有结构化 token 改为大小写不敏感的双侧精确边界，longer values 逐字保留。
- Spec 复审随后发现 property key 左侧仍可能把 `myhttp.proxyHost` / `xhttps.proxyPort` 当作目标后缀；focused RED 精确复现后，属性名也增加行首或非属性名字符左边界，只接受完整目标 property token。
- 原有 fail-closed URL 校验、HTTP/HTTPS JVM mapping、no-proxy identity、fresh evidence-local `GRADLE_USER_HOME` 与非持久化回归均保持不变。
- property key 左边界修复后重新通过 focused 6/6、lint、typecheck、44 files / 428 Vitest tests、release suite 98 top-level / 228 total tests、production build/public-release verifier。

### Issue #24 Commander post-review correction Final Review

- Standards：0 hard violations、0 judgement-call smells；URL、authority、property key/value 双侧边界均闭合，配置表示仍脱敏，所有 collision/longer-token 反例逐字保留。
- Spec：0 missing/partial、0 scope creep、0 incorrect implementation；Commander 碰撞合同、严格输入拒绝、HTTP/HTTPS mapping、no-proxy 与 fresh `GRADLE_USER_HOME` 均成立。
- 最终范围仍为显式 Android Gradle proxy runner contract、focused/release 回归、Android runner 文档与必要 todo/lesson 账本；没有 retry、global cache、candidate、evidence、authority、deploy 或 promotion 改动。

## GitHub Issue #25：识别 Xcode 26.6 no-DVT missing-platform envelope

- [x] 以 b614 原始 17 行 device-build 日志固化 focused RED fixture/test
- [x] 只在 Xcode 26.6 / 17F113、iOS SDK 26.5、exit 70、`generic/platform=iOS` 与五文件 materialized closure 精确闭合时分类为 `unavailable`
- [x] 保持 compile/link/asset-catalog/code-signing、mixed/unknown error、SDK/path/command/closure mismatch 与 incomplete envelope 为 `failed`
- [x] 保持 full-DVT 分类与 raw log preservation 不变，并完成同形 blast sweep
- [x] 严格串行运行 focused GREEN、lint、typecheck、完整 Vitest、release suite 与 production build/public verifier
- [x] 完成独立 Standards / Spec review、恰好一个 focused commit 与 clean-worktree 检查

### Issue #25 验证计划

1. 精确 RED → verify：新增 sanitized fixture 逐行复现 b614 的 invocation、SDKROOT、result bundle 与 no-DVT destination closure；当前 classifier 返回 `null`。
2. 安全 envelope → verify：只有 expected Xcode/build/SDK、device phase/destination/exit、五文件 materialization 与 candidate/fixture prerequisites 全部一致时返回 eligible `required-destination-unavailable`。
3. 产品失败边界 → verify：Swift/Clang/compile/link/actool/asset catalog/code signing、mixed failure、unknown/extra error 任一混入均保持 `failed`。
4. 身份闭合 → verify：runner 保留 raw log；recorder 重跑分类并精确绑定唯一失败 command、project/derived/result paths、probe versions 与 materialized/structural closure。
5. 禁止范围 → verify：不创建/旋转/提升 b614 或其他 candidate，不运行 #20 authority/deploy/browser，不 push/merge/关闭 Issue。

### Issue #25 Progress Review

- Root cause：旧 classifier 只接受固定 29 行 full-DVT prelude；b614 的精确 17 行 invocation/settings/result-bundle/destination closure 因缺少 DVT block 返回 `null`，runner 因而保持 generic `failed`。
- 初始 focused RED 为 exact fixture actual `null`；最小扩展复用既有 invocation 与 destination closure parser，新增固定 no-DVT baseline，只接受 Xcode 26.6 / 17F113、SDK 26.5、device-build exit 70、五文件 materialization 与完整身份闭合。
- 首轮负向矩阵发现 malformed structured envelope 会回落 generic matcher；补上 terminal-family fail-closed 后 classifier 139/139、runner/recorder 72/72。独立双轴审查随后以 6 个 RED 复现 missing invocation/settings、closure-only 及 Xcode/SDK 双侧一致漂移，修复后 focused 43/43、classifier/runner/recorder 217/217。
- Blast sweep 仅发现 runner 与 durable recorder 两个生产消费点，均复用同一严格 classifier；其余命中为 fixture/test 或既有持久 full-DVT 证据，未改写历史记录。raw message 逐字保留，既有 full-DVT 正负路径在同套回归中保持通过。
- 修正后 lint、typecheck、44 files / 428 Vitest、release suite 104 top-level / 284 total tests、production build/public-release verifier 全部通过。

### Issue #25 Final Review

- Standards 复审：0 hard violations、0 judgement-call smells；structured-device terminal family 覆盖残缺 invocation/settings/closure，函数名与职责一致。
- Spec 复审：0 missing/partial、0 scope creep、0 implemented-but-wrong；精确 no-DVT envelope、固定版本身份、raw/full-DVT preservation、负向 fail-closed 与禁止范围全部闭合。
- 最终范围仅包含严格 iOS external-capability classifier、fixture/tests、iOS runner 文档与必要 todo/lesson 账本；未创建/旋转/提升 candidate，未运行 #20 authority/deploy/browser，未 push/merge/关闭 Issue。

## GitHub Issue #26：识别 Xcode 26.6 show-build-settings no-DVT envelope

- [x] 以只读 38b 原始日志构造 sanitized、确定性的 focused RED，精确覆盖 exit 64 与临时 result bundle
- [x] 最小扩展同一 strict classifier，仅接受完整 show-build-settings envelope 与五文件/candidate/command/path 身份闭包
- [x] 证明 malformed/reordered/extended、版本/SDK/destination/exit/command/path/closure/candidate 篡改及 mixed product failures 全部 fail closed
- [x] 保持 Issue #25 device-build no-DVT 与既有 full-DVT 输入输出逐字节不变
- [x] 让 runner 与 durable recorder 复用同一 classifier，并在 manifest mutation 前拒绝 malformed/cross-phase claims
- [x] 完成 focused RED/GREEN、lint、typecheck、完整 Vitest/release、production build/public verifier 与 Standards/Spec 双轴审查
- [x] 完成单一 focused commit、clean worktree；不创建/旋转/rerun/promote/deploy/reuse #20 candidate，不 push/merge/关闭 Issue

### Issue #26 验证计划

1. 精确 RED → verify：sanitized fixture 逐行保留真实 38b 的临时 result-bundle、`Could not configure request to show build settings` destination closure；旧 classifier 在正确 Xcode/SDK/五文件/exit 64 前置下返回 `null`。
2. 严格完整 envelope → verify：只有 Xcode 26.6 / 17F113、iphoneos 与 iphonesimulator SDK 26.5、`show-build-settings`、`generic/platform=iOS`、唯一精确命令结果、临时 bundle path、五文件 materialized/structural 与 candidate identity 全部闭合时产生 `required-destination-unavailable`。
3. Terminal fail closed → verify：structured show-build-settings family 的缺行、乱序、额外行、双侧一致漂移、path/command/closure/candidate 篡改，以及 compile/link/actool/asset/catalog/signing/mixed/unknown failure 都保持 `failed`，绝不回落 generic matcher。
4. 消费者一致性 → verify：runner 保存 raw log 与严格 outcome；recorder 重跑同一 classifier 并交叉验证 probe、两种 SDK、唯一 command、phase/path/exit，在任何 manifest mutation 前拒绝 malformed 或 cross-phase claim。
5. 回归与范围 → verify：对 Issue #25 no-DVT 与 full-DVT 固定输入做 byte-for-byte 输出快照，同形 blast sweep 后执行全部质量门禁与独立双轴 review；不运行任何 #20 candidate/evidence/authority/deployment 写入命令。

### Issue #26 Progress Review

- Root cause：classifier 只有 17/29 行 device-build 严格家族；38b 六行 show-build-settings 日志以临时 result bundle 开头，`Could not configure request to show build settings` 也不符合 generic destination matcher，因此即使前置身份全部正确仍返回 `null`。
- Focused RED 为新增精确 fixture 预期 `required-destination-unavailable`、实际 `null`，其余 145 项通过；GREEN 后 classifier/runner/recorder 合计 289/289。
- 新家族只接受 Xcode 26.6 / 17F113、两种 SDK 26.5、show-build-settings、`generic/platform=iOS`、exit 64、五文件 materialized/structural、候选身份、规范 project path 与唯一 12 参数命令全部一致；raw message 不改写。
- 负向矩阵覆盖 classifier 50 个 malformed/missing/reordered/extra/mixed/版本/SDK/phase/destination/exit/command/path/closure/candidate 变体，以及 recorder 17 个 cross-phase、probe、command、closure、candidate、version 篡改；recorder 每次拒绝均验证 manifest bytes 未变化。
- 同形 blast sweep 只发现 iOS runner 与 native durable recorder 两个生产消费者，均复用同一 classifier；Issue #25 device-build no-DVT、full-DVT 与 generic first-launch 固定回归保持原输出。
- 最终通过 lint、typecheck、44 files / 428 Vitest tests、release suite 109 top-level / 356 total tests、production build/public-release verifier；clean `npm ci` 为 541 packages、0 vulnerabilities。

### Issue #26 Final Review

- Standards 首轮唯一 smell 为精确 12 参数命令在 classifier/runner/recorder 重复；共享 `xcodeShowBuildSettingsCommandArgs()` 并让 recorder 复用唯一 exact-command 集合后复审为 0 hard violations、0 judgement-call smells。
- Spec 复审为 0 missing/partial、0 scope creep、0 incorrect implementation；严格 terminal family、双 SDK、五文件/candidate/command/path identity、raw preservation 与 #25/full-DVT 边界全部闭合。
- 最终范围仅含严格 classifier、runner/recorder 接线、sanitized fixture/tests、iOS README 与必要 todo/lesson 账本；未创建、旋转、重跑、提升、部署或复用 #20 candidate/evidence，未 push、merge 或关闭 Issue。

## GitHub Issue #27：修复 Firefox Save Project WebDriver 定位

- [x] 以 focused runner test 留存关闭 File disclosure、隐藏/aria-hidden/不可交互同文本按钮抢占全局 locator 的 RED
- [x] 只在 W3C runner 的 Save Project 路径打开 File，并精确点击唯一可见、启用且不在 aria-hidden/inert 子树中的 project action
- [x] 保持 Firefox 与桌面 Safari 流程、one-worker、zero-retry、candidate identity、下载/window recovery 与 60s/120s 边界不变
- [x] 证明真实 interaction failure 继续抛出并由既有 durable failed-run 边界记录
- [x] 严格串行运行 focused GREEN、lint、typecheck、完整 Vitest、release suite 与 production build/public verifier
- [x] 完成 Standards / Spec 双轴审查、恰好一个 focused commit 与 clean-worktree 检查

### Issue #27 验证计划

1. 确定性 RED → verify：关闭的 File disclosure 与多个同文本按钮中，旧全局 `findElement(button('Save Project'))` 命中不可交互元素；新增回归在未修复实现上失败。
2. 窄交互边界 → verify：runner 先打开唯一 File disclosure，再只从其 Project actions 内选择唯一可见、启用且不在 `hidden` / `aria-hidden` / `inert` 子树中的精确文本按钮；不建立通用 locator framework，不改产品 UI。
3. Fail-closed → verify：无 action、多个合格 action、disclosure 无法打开或最终 click 失败均抛出原始失败，既有 `catch` 继续持久化 candidate-bound `status: failed`。
4. 跨浏览器回归 → verify：Firefox 与 Safari 共用同一窄 helper；Safari 下载后的 window/visibility recovery、Firefox 60 秒与 Safari 120 秒下载边界逐字保持。
5. 禁止范围 → verify：不重试、晋升、旋转或 handoff `2a718829…`，不修改 candidate/evidence、产品行为、PLAN、deployment 或 Issue #20 状态。

### Issue #27 Progress Review

- Root cause：W3C runner 用全页面 exact-text XPath 直接点击 `Save Project`，但产品动作属于默认关闭的 File disclosure；Firefox 152.0.6 返回不可交互按钮并抛出 `ElementNotInteractableError`。Playwright 的正确参照一直是先打开 File，再点击 owner 内 action。
- Clean `npm ci` 安装 541 packages、audit 0；focused RED 在依赖就绪后为 runner 尚无 `clickProjectAction` seam，随后 review corrections 又分别用 `driver.findElement is not a function` 留存 owner-uniqueness RED，并用缺失 durable writer export 留存 failed-run behavior RED。
- runner 现在要求唯一 File 与唯一 Project actions owner，打开 disclosure 后只接受精确文本、displayed、enabled 且祖先链不含 `hidden` / `aria-hidden=true` / `inert` 的唯一 action；零个、多个、无法打开或 click 本身失败都 fail closed。
- JSDOM-backed fixture 真正执行祖先遍历，并独立覆盖 hidden、aria-hidden、inert、non-displayed、disabled 与正确 visible action；版本化 failed-run test 回读 `run.json`，验证 `status: failed`、candidate ID、原始 interaction message、browser identity 与 screenshot path。
- 独立非候选 Firefox 152.0.6 smoke 在首次 ZIP 后确认 File 仍关闭，随后成功保存并解析 schema v8 / 2-entry `.icon-project`；输出只写 `.tmp/issue27-smoke`，未写 browser-matrix 或 durable evidence。
- 同形 sweep 只有这一处 Save Project 全局 locator；Download/Cancel 是常驻可见动作。Firefox 60 秒、Safari 120 秒、Safari window recovery、candidate verification 与 recorder contract 均未改。
- 最终验证通过：focused W3C 26/26、相关 browser/recorder 36/36、lint、typecheck、44 files / 428 Vitest、release suite 116 top-level / 363 total tests、production build/public-release verifier。

### Issue #27 Final Review

- Standards 最终复审：0 hard violations、0 judgement-call smells。
- Spec 最终复审：0 missing/partial、0 scope creep、0 incorrect implementation；首次审查的 owner 唯一性、DOM-backed visibility 与 durable failed-run 三项均由 focused RED/GREEN 关闭，第二次复审的独立 non-displayed 覆盖也已关闭。
- 最终范围仅含 W3C runner 的窄 Save Project action/writer seam、focused tests 与必要 todo/lesson 账本；产品 UI、PLAN、candidate、evidence、deployment 与 Issue #20 失败记录均未修改。

## GitHub Issue #28：候选执行前锁定官方浏览器发布矩阵

- [x] 用 focused RED 证明官方 catalog 已前进时，旧计划在任何 candidate browser invocation 前失败
- [x] 从 credential-free 官方 Chrome、Edge、Firefox 与 Apple system Safari authority 严格解析 exact release snapshot
- [x] 以无循环双阶段协议先持久化 plan，再让 release candidate identity 绑定 plan ID
- [x] 让 Chromium、Firefox/Safari runner 与 durable recorder 只接受同一 candidate-bound plan 中的精确行
- [x] 让执行前 preflight 与执行后 freshness 复用同一 resolver，并对未知、缺失、额外或网络失败 fail closed
- [x] 证明当前 Firefox 矩阵为 153 + 152，且不创建/冻结/执行 #20 candidate，不复用 403ed6 或历史 evidence
- [x] 严格串行运行 focused GREEN、lint、typecheck、完整 Vitest、release suite 与 production build/public verifier
- [x] 完成 Standards / Spec 双轴审查、恰好一个 focused commit 与 clean-worktree 检查

### Issue #28 验证计划

1. Stale-plan RED → verify：fixture plan 为 Firefox 152/151、fresh official snapshot 为 153/152；preflight 抛错且 runner source 中该检查位于 build/WebDriver/browser invocation 之前。
2. Snapshot authority → verify：四个 credential-free primary sources 只生成 canonical exact rows 与 body hashes；未知 family、重复/缺失 rank、额外 planned row、无效版本、响应或网络失败均拒绝。
3. 双阶段身份 → verify：`resolve` 原子写入 excluded durable plan，`release:candidate create` 将 plan ID 吸收进 candidate identity；plan bytes 或 ID 漂移使 candidate verify 失败，不形成自引用。
4. 执行/记录绑定 → verify：每个 desktop runner 只运行 plan 中 family/version，recorder 在任何 durable manifest mutation 前拒绝 candidate/plan/row 漂移；one-worker、zero-retry 与原有 browser/Safari 边界保持。
5. Freshness → verify：执行后重新读取官方源，只能为同一 candidate + plan 写入 fresh record；catalog advancement 和 source failure 保持失败，不能拼接旧 candidate evidence。
6. 禁止范围 → verify：不运行 release candidate create、automated/native/deploy/browser/handoff，不修改 PLAN 产品合同，不 push/merge/close #28/#20。

### Issue #28 Progress Review

- Root cause：Issue #20 的 403ed6 浏览器序列只在全部桌面行完成后拉取官方 catalog；Mozilla 在序列期间将 Stable 从 152 推进到 153，因此每行本身通过但整组在 freshness 阶段必然过期。旧流程缺少候选创建前的 candidate-bound official plan。
- 新 `browser-release-plan` resolver 严格解析 Chrome VersionHistory macOS Stable、Edge Enterprise macOS Stable、Mozilla versions + stability history 与 Apple Security Releases 唯一三列表，按四个桌面 family 的 distinct-major 语义固定 canonical 8 行、可离线重放的 exact base64 source bodies、bytes/hashes 与无 `retrievedAt` 自引用的 `planId`；unknown、duplicate、missing、extra、beta/RC、malformed、redirect、非 200 与网络失败均 fail closed。
- Live primary-source sanity 解析为 Chrome 151.0.7922.34 / 150.0.7871.182、Edge 150.0.4078.83 / 149.0.4022.98、Firefox 153.0 / 152.0.6、Safari 26.5.2 / 18.6；plan ID 为 `sha256-ef905675…28a8ff`。本次只输出派生矩阵与五个 source hash，没有写 plan、candidate 或 evidence。
- Candidate schema v2 将 excluded plan 的 canonical path、byte count、SHA-256 与 `planId` 纳入 identity；plan 由单一 `O_NOFOLLOW` opened-file snapshot 同时产生 validated object 与 bytes/hash，避免并发替换形成 split identity。writer 使用唯一 temp，并在并发首次目录创建时重新验证真实非 symlink 目录。
- Chromium 与 W3C runner 先用 browser-owned version 定位精确 run path 并覆盖 `running`，再在 durable failure state 内验证 candidate、官方 freshness 与 exact family/version/rank；这些检查严格早于 build、Playwright/WebDriver。执行后再次拉取同一 resolver，只有 plan 未漂移才写 passed + post-run freshness。
- Recorder 在读取 runtime runs 前做 preflight，并在 `beforeManifestCommit` 并发窗口完成后重新验证 candidate、official plan 与原 manifest bytes；artifact/gate bytes 只写 `.tmp` staging，候选与 freshness 再通过后才原子提升 durable directory，manifest 提交前再复核并在失败时回滚本次 promotion。新增 commit-window RED 在旧顺序为 10/11（Missing expected rejection），GREEN 为 11/11，且断言 authority advance 不创建 durable records。
- Focused 首轮在新增并发 writer case 暴露 `mkdir tasks` 的 EEXIST 竞态（57/58），目录闭合后继续加入真实 Firefox 152/151 → 153/152 行为回归，并证明 runner 状态为 `running` → `failed` 且 browser execution 未开始。最终安全收口加入 Apple 8-row authority、Chromium/W3C 零 probe stale behavior、parent-symlink、exact-child symlink、同 run/不同 run 并发、rollback、release obstruction、stale empty-lock 与 stale-owner quarantine 回归；最终跨 writer focused 为 121/121，expanded Issue #28 为 104 top-level / 171 total。
- Candidate synchronization、automated reset/finalization、native recorder 与 browser recorder 四个生产 manifest writer 现在统一使用仓库级 transaction：owner lock、`O_NOFOLLOW` exact-byte snapshot、CAS、唯一原子临时文件、post-write exact-byte verification 与 own-byte rollback。动态 rendezvous 覆盖 browser↔candidate、browser↔automated reset/finalization、native↔candidate，并以四 writer 并发 transaction 证明无 lost update；browser artifact 仍从唯一 `.tmp` staging 原子提升，失败仅在 live manifest 未引用时清理本次封闭集合。锁释放不会掩盖事务结果，超过 10 分钟的 dead-owner/empty crash orphan 可有界回收；默认 curl 以 `--disable` 禁用用户 curlrc 注入。
- 最终门禁为 lint、typecheck、44 files / 428 Vitest、release suite 149 top-level / 396 total、production build/public verifier 与 audit 0 vulnerabilities 全部通过；`git diff --check` 通过。
- 范围内没有对当前仓库运行 `release:browser:plan` 写入、candidate create/verify、automated/native/browser evidence、deployment 或 handoff；没有复用 403ed6 或任何旧 candidate 记录，也没有修改 PLAN 产品合同。

### Issue #28 Final Review

- Standards 第五次最终复审：0 hard violations、0 judgement-call smells。复审发现并关闭 candidate/manifest split rollback 风险；candidate writer 现在只在 live candidate 仍等于本次写入字节时恢复原 candidate，并由确定性 source-drift/lock-wait 回归证明 candidate 与 manifest 同时恢复。仓库级锁目录同步更名为 `.tmp/mvp-evidence-locks`，不再带 browser-only 误导。
- Spec 第五次最终复审：0 missing、0 partial、0 incorrect、0 scope creep；官方 8-row authority、Firefox 153/152、probe 前 stale failure、candidate v2 plan binding、postflight freshness、禁止旧证据复用与禁止创建/部署候选均闭合。
- 最终 diff 不含 `PLAN.md`、产品代码、browser plan、candidate、MVP evidence、deployment 或 handoff artifact 变更；只包含 Issue #28 release preflight/transaction 实现、focused tests、协议与任务账本。

## GitHub Issue #29：稳定 Chrome opaque pagination token 下的浏览器计划身份

- [x] 用两份 exact raw Chrome authority payload 留存 token-only churn 的 focused RED，并证明旧 `planId` / freshness 错误旋转
- [x] 保留每次 authority 的 exact raw body、bytes、SHA-256 与 Base64 snapshot，读取时继续结构与字节重验
- [x] 只把 Chrome 稳定版本目录投影为 canonical semantic source identity，使 token-only churn 不旋转 `planId`
- [x] 证明真实版本目录或派生 current/previous matrix 变化仍旋转身份并让 freshness fail closed
- [x] 保持 malformed、incomplete、duplicate、extra unsupported 与 ambiguous Chrome authority 全部拒绝
- [x] 保持 candidate stored-plan bytes/hash/planId、runner pre-authorization、postflight freshness、recorder 与 MVP verifier 绑定不变
- [x] 严格串行运行 focused GREEN、lint、typecheck、完整 Vitest、release suite、production build/public verifier 与 audit
- [x] 完成 Standards / Spec 双轴审查、恰好一个 focused commit 与 clean-worktree 检查

### Issue #29 验证计划

1. Token-churn RED → verify：两份真实形状、versions 完全相同且 `nextPageToken` 分别不同的原始 Chrome 响应，在旧实现上得到不同 `planId`，stored-plan freshness 因 snapshot change 失败。
2. Raw / semantic 双边界 → verify：计划仍逐份保存并重验 raw `bodyBase64`、bytes 与 SHA-256；`planId` 只读取严格 parser 产出的 canonical Chrome version entries，不读取 opaque token。
3. Real advancement → verify：增加、删除、替换或重排权威 version entries 会改变 semantic identity；current/previous advancement 继续由 matrix comparison fail closed。
4. Tampering / ambiguity → verify：raw Base64、bytes、hash、semantic identity 或版本 entry 被篡改时读取失败；重复、额外字段、缺失字段与无两代稳定版本继续拒绝。
5. Integration closure → verify：candidate、runner、postflight、recorder 与 MVP verifier 的既有计划文件 byte/hash/planId 负例全部保持通过，不放宽任何授权或证据边界。
6. 禁止范围 → verify：不创建、冻结或旋转 candidate，不运行 #20 evidence，不部署，不修改历史 candidate/evidence，不 push、merge 或关闭 #29/#20。

### Issue #29 Progress Review

- Root cause：`planIdentityBytes()` 将 Chrome exact raw SHA-256 直接吸收进 v1 `planId`；同一 200-entry `versions` catalog 的两份 authority response 仅 token 不同，就分别生成 `566698…944e` 与 `860358…f387`，stored-plan freshness 同步误判 snapshot changed。
- Exact RED fixture 分别为 24,929 / 24,930 bytes，raw SHA-256 `788f0a88…bc075` / `2db2bbda…6c400`，token `468482685` / `1106669117`；完整 200-entry versions projection 精确相同。旧公式 focused 为 0/2，v2 公式为 2/2。
- Identity format 升级为 `icon-browser-release-plan/v2`：Chrome source tuple 使用 `icon-chrome-release-catalog/v1` domain-separated、完整有序 `[name, version]` tuples 的 canonical SHA-256；其他 authority 继续使用 `raw-sha256/v1`，完整 8-row matrix tuples 继续进入 `planId`。
- `sources[]` 持久结构不变，仍保存并重验 exact `bodyBase64`、bytes 与 raw SHA-256；candidate 继续绑定 stored plan 的 exact path/bytes/hash/planId。token-only fresh fetch 可共享语义 ID，但 stored plan 任一字节或 raw/semantic 身份篡改仍 fail closed。
- 新回归覆盖非派生 Chrome catalog entry 变化、派生 current/previous 推进、validly rehashed stale-plan tamper，以及 missing/non-array/too-short/duplicate/extra/unsupported/single-major/invalid-token authority；focused 17/17、下游 candidate/runner/recorder/MVP 81/81。
- 最终串行门禁通过：lint、typecheck、44 files / 428 Vitest、release suite 154 top-level / 401 total、production build、独立 public verifier、audit 0 vulnerabilities 与 `git diff --check`。
- 范围仅包含 browser plan semantic identity、exact raw fixtures/tests 与必要 todo/lesson 账本；未写 browser plan，未创建/冻结/旋转 candidate，未运行 #20 evidence，未部署，未修改历史 records。

### Issue #29 Final Review

- Standards：0 hard violations、0 judgement-call smells；完整 raw fixtures 被确认是必要 audit artifact，不构成可消除的 duplicated-code smell。
- Spec：0 missing、0 partial、0 incorrect、0 scope creep；raw/semantic 双身份、完整 catalog 轮转、matrix advancement、candidate/runner/recorder/MVP fail-closed 与禁止范围全部闭合。
- 最终只保留一个相对 `af1ee3304588bc27d8cb953f92729db098f444e3` 的 focused commit；worktree clean，不 push、merge 或关闭 #29/#20。

## GitHub Issue #35：原生发布入口自动绑定当前 verified candidate

- [x] 用真实 CLI seam 的 focused RED 证明 `--require-candidate` 在无显式 ID 时尚未自动绑定当前 verified candidate
- [x] 让 candidate-required 入口在任何 export/build/device/evidence mutation 前验证并绑定仓库当前候选
- [x] 保持显式 `--candidate-id`、`ICON_RELEASE_CANDIDATE_ID`、精确 mismatch 拒绝与开发入口可选语义不变
- [x] 覆盖 missing、invalid、stale、unverifiable candidate 的 fail-closed 与无副作用边界
- [x] 更新 Android/iOS generated-native README 的标准发布入口说明
- [x] 串行运行 focused tests、lint、typecheck、完整 Vitest、release suite 与 production build
- [x] 以 `origin/main` 为固定点完成 Standards / Spec 独立双轴 code review 并关闭 blocker
- [x] 只提交 #35 必需变更；不创建/旋转/冻结 candidate，不运行 native release，不写 evidence，不部署，不修改/关闭 #20/#35

### Issue #35 验证计划

1. CLI automatic binding → verify：临时 Git 仓库中的有效 candidate 被 `--require-candidate` 自动解析，export stub 与 native stub 收到同一精确 `candidateId`。
2. Explicit compatibility → verify：CLI/env 显式 ID 仍通过既有格式与 current-candidate 验证，错误 ID 精确 mismatch fail closed。
3. Failure boundary → verify：missing、invalid、stale、unverifiable repository candidate 均在 generator/native stub 被调用前非零退出，且不产生 export/build/device/evidence marker。
4. Development boundary → verify：无 `--require-candidate` 且无显式 ID 时继续返回 candidate-optional，不读取仓库 candidate。
5. Documentation → verify：Android/iOS README 都把无参数标准 release 命令说明为自动验证/绑定，并把显式 CLI/env 说明为可选 override。
6. 禁止范围 → verify：diff 与命令历史不含 candidate create/rotate、native release、evidence recorder、deployment、Issue close 或 #20 mutation。

### Issue #35 Progress Review

- Root cause RED：真实 `--require-candidate` CLI 在 generator stub 之前以 `A release candidate ID is required.` 退出；缺少的不是 repository candidate，而是 wrapper 没有解析它。
- `resolveReleaseCandidateId()` 只在 candidate-required 且 CLI/env 均未提供 ID 时调用完整 repository verifier；显式 ID 继续由原 preflight 做 exact-match 验证，开发入口无 ID 时保持 `null` 且不读取 candidate。
- 真实 CLI fixture 在 candidate 冻结前纳入 generator/native stubs，执行只在 Git-ignored `.tmp` 写 marker。自动、CLI、env、两种 mismatch、missing、invalid、stale、unverifiable 与无 candidate 开发入口共 7 个 focused tests 全部通过。
- 四类 repository candidate 失败与两种显式 mismatch 都在 ZIP、generator marker 和 native `run.json` marker 前退出，证明 export/build/device/evidence mutation boundary 未越过。
- Android/iOS README 现以无参数 `npm run release:native:*` 为标准入口，并保留 CLI/env 显式绑定和 exact-match 失败语义。
- 最终串行门禁通过：lint、typecheck、44 files / 428 Vitest、release suite 159 top-level / 406 total、production build/public verifier 与 `git diff --check`。
- 本轮未创建、旋转或冻结 candidate，未执行 native release、evidence recorder 或 deployment，未修改/关闭 #20/#35；`tasks/lessons.md` 已在 `origin/main` 含要求的 `gh --body-file` shell-safe Markdown 规则，无需重复追加。

### Issue #35 Final Review

- Standards 首轮发现 PLAN §14.4 仍要求显式 ID，与 #35 自动绑定语义冲突；同步权威合同并重跑受影响门禁后，最终复审为 0 hard violations、0 judgement-call smells。
- Spec 最终复审为 0 missing/partial、0 scope creep、0 incorrect；自动/显式/失败/无副作用、开发可选、Android/iOS 文档与禁止范围全部闭合。
- 最终 diff 只包含候选绑定 wrapper/helper、真实 CLI tests、PLAN/Android/iOS 文档以及必要 todo/lesson 账本；不含 candidate、release evidence、native output、deployment 或 Issue #20 变更。

## GitHub Issue #36：稳定 Firefox prerelease-only browser-plan identity

- [x] 以 product-details prerelease-only raw churn 留存 plan ID / freshness TDD RED
- [x] 将顶层 browser plan identity 升级为新格式，并仅为 Firefox product-details 投影已验证的稳定选择字段
- [x] 保持 raw bytes/hash/URL、Chrome semantic identity 与 Edge/Firefox-history/Safari raw identity 不变
- [x] 覆盖稳定字段变化 identity rotate、Firefox matrix advancement fail closed 与历史 v2 不重解释
- [x] 仅按格式升级需要更新 candidate/runner/recorder/MVP compatibility tests 与 PLAN 合同
- [x] 严格串行运行 focused、lint、typecheck、Vitest、release suite、build/public verifier 与 audit
- [x] 完成独立 Standards / Spec review、一个 focused commit 与 clean-worktree 检查

### Issue #36 验证计划

1. Prerelease-only churn → verify：两份 raw product-details 仅 `LATEST_FIREFOX_DEVEL_VERSION` / `LATEST_FIREFOX_RELEASED_DEVEL_VERSION` 不同，保存的 raw bytes/hash 不同，但新格式 plan ID 相同且 stored-plan freshness 通过。
2. Stable semantic projection → verify：identity 只含 parser 已验证并用于稳定选择的 `LATEST_FIREFOX_VERSION` 与 `LAST_RELEASE_DATE`；任一字段变化都旋转 plan ID。
3. Fail-closed matrix → verify：`LATEST_FIREFOX_VERSION` 推进并改变 current/previous 行时，freshness 继续先以 matrix advancement 失败；Firefox history 仍以 whole raw SHA 参与 identity。
4. Format boundary → verify：顶层格式从 v2 升级，不改变 v2 公式或重写历史 plan/candidate/evidence；stored plan 仍严格拒绝 raw bytes/hash、semantic projection 或 plan ID tamper。
5. Integration closure → verify：candidate exact plan bytes/hash/ID、runner pre/post authorization、recorder commit-window revalidation 与 MVP verifier 合同仅适配新格式，不放宽身份绑定。
6. 禁止范围 → verify：不创建/旋转/提升 candidate，不运行 native/browser evidence，不部署，不修改 #20 evidence，不 push/merge/close #20/#36。

### Issue #36 Progress Review

- TDD RED 在旧 v2 实现上精确失败两项：prerelease-only product-details raw churn 旋转 `planId`，stored-plan freshness 以 snapshot changed fail closed；其余 18 项通过。GREEN 后 focused browser-plan 为 21/21。
- 顶层 identity 升级为 `icon-browser-release-plan/v3`。`parseFirefoxProductDetails()` 成为 parser 与 identity 共用的唯一验证 seam，只返回 `LATEST_FIREFOX_VERSION` 与 `LAST_RELEASE_DATE`；`sources[]` 的 URL、raw bytes、Base64、byte count 与 raw SHA-256 结构未变。
- Chrome 继续使用完整有序 Stable catalog 的 `icon-chrome-release-catalog/v1` semantic hash；Edge、Firefox stability history 与 Safari 继续使用 `raw-sha256/v1`。既有 history raw churn、Chrome catalog advancement 与 Firefox matrix advancement 回归保持 fail closed。
- 冻结的 v2 测试 oracle 重建真实历史 source tuples、matrix 与 digest，并锁定已知 `sha256-79004ad383d75d89cba84d71b886d365415b63d8260352839fb49fd5d22e71cf`；当前 v3 reader 明确拒绝该自洽 v2 文档，不按新公式重解释。
- 最终串行门禁通过：lint、typecheck、44 files / 428 Vitest、release suite 163 top-level / 410 total、production build、public-release verifier、audit 0 vulnerabilities 与 `git diff --check`。
- 本 Issue 未写 browser plan，未创建/旋转/提升 candidate，未运行 native/real-browser evidence，未部署，未修改 #20 evidence 或关闭 #20/#36。

### Issue #36 Final Review

- Standards 首轮唯一 hard finding 是历史 v2 测试使用了 v3 digest + v2 label 的 malformed hybrid；改为冻结 v2 公式与已知 planId，并新增对应 lesson 后，最终复审为 0 hard / 0 judgement-call findings。
- Spec 最终复审为 0 missing/partial、0 scope creep、0 incorrect；Firefox stable semantic projection、raw audit、v3 format boundary、freshness、matrix fail-closed、下游 candidate/runner/recorder/MVP 绑定与禁止范围全部闭合。
- 最终范围严格为 browser-plan 实现与 focused tests、PLAN 合同及必要 todo/lesson 账本；没有 candidate、durable evidence、runner/recorder production、deployment 或产品 UI 改动。

## GitHub Issue #37：发布工作树独占 executor 所有权

- [x] 在 `AGENTS.md` 定义从发布计划持久化/候选冻结到 final evidence commit 或 terminal cleanup 的唯一 active executor
- [x] 在 `PLAN.md` 同步同一权威 ownership window、审批交接与 stale command 禁止规则
- [x] 明确 read-only observer 的检查权限与 candidate/plan/manifest/runtime/evidence/Git/resource lifecycle 禁写边界
- [x] 明确不同 Issue 必须留在不同 task/worktree
- [x] 在 `tasks/lessons.md` 只追加一次本次 stale approval 覆盖候选的可复用防范规则
- [x] 运行内部一致性搜索、相关 lint/typecheck/public verifier、完整 Vitest 与 `git diff --check`
- [x] 以 `origin/main` 为固定点完成 Standards / Spec 独立双轴审查并形成一个 focused commit
- [x] 保持禁止范围：不创建/旋转/提升 candidate，不运行 native/browser evidence，不部署，不修改 #20 evidence，不 push/close #20/#37

### Issue #37 验证计划

1. Ownership window → verify：AGENTS 与 PLAN 都把窗口起点定义为首次持久化 browser release plan 或 candidate freeze（以先发生者为准），终点只允许 final evidence commit 或 terminal failure cleanup 完成且命令停止。
2. Approval handoff → verify：等待 approval 的 task 仍是 active owner；Commander 代做 mutation 或指定 successor 前必须 interrupt/archive 原 task，并确认 idle 且无 pending/running command。
3. Observer / issue isolation → verify：read-only observer 只能检查，不能改变 candidate、plan、manifest、runtime output、evidence、Git state 或 resource lifecycle；不同 Issue 使用不同 task/worktree。
4. Internal consistency → verify：关键术语搜索在 AGENTS、PLAN、lesson 与本任务记录中语义一致，相关自动检查和完整 Vitest 通过。
5. Scope → verify：相对 `68534e63566aa0ec6e51a724c12ee33060f0d355` 的 diff 只含 `AGENTS.md`、`PLAN.md`、`tasks/todo.md`、`tasks/lessons.md`，且不包含任何 release artifact 或产品代码。

### Issue #37 Progress Review

- 从 fresh detached worktree 的 exact clean `68534e63566aa0ec6e51a724c12ee33060f0d355` 建立 `codex/issue-37-exclusive-executor`；未再次 fetch，也未使用 sibling worktree。
- `AGENTS.md` 与 PLAN §14.5 现以同一窗口定义唯一 executor：首次 plan persistence/candidate freeze 中先发生者开始，final evidence commit 或 terminal cleanup 完成且全部 owner command 停止、worktree idle 后结束。
- Approval-waiting task 仍是 active owner；Commander 代写或切换 successor 前必须 interrupt/archive 原 task，并确认 idle、无 pending/running command，旧 approval/command 不得与 successor 共存。
- Read-only observer 仅可检查，不能修改 candidate、plan、manifest、runtime output、evidence、Git state 或 resource lifecycle；不同 Issue 必须使用不同 task/worktree。
- `tasks/lessons.md` 对 stale approval 覆盖 successor candidate 的失败模式恰好新增一条规则；仓库级术语搜索未发现权威合同冲突。
- 验证通过：`npm run lint`、`npm run typecheck`、`npm run build`（含 public-release verifier）、44 files / 428 Vitest 与 `git diff --check`。Standalone public verifier 首次仅因 fresh worktree 尚无 `dist/privacy.html` 失败，标准 build 生成产物后同一 verifier passed。
- 当前 diff 仅含 `AGENTS.md`、`PLAN.md`、`tasks/todo.md`、`tasks/lessons.md`；未创建/旋转/提升 candidate，未运行 native/browser evidence，未部署，未修改 #20 evidence 或 Issue 状态。

### Issue #37 Final Review

- Standards 独立审查：0 hard violations、0 judgement-call smells；AGENTS/PLAN 的同义同步是要求的双权威合同更新，不构成 duplication 或 shotgun surgery。
- Spec 独立审查：0 missing/partial requirements、0 scope creep、0 incorrect implementation；ownership window、approval handoff、stale command、observer 权限、issue/worktree 隔离、单条 lesson 与禁止范围全部闭合。
- 最终保持一个相对 `origin/main` 的 focused docs/process commit；Commander 负责 merge/push/close，本 task 未 push 或关闭 #20/#37。

## GitHub Issue #38：为发布矩阵供应系统策略可执行的 Edge 库存

- [x] 从 Microsoft Enterprise Update authority 精确解析 macOS universal Edge `150.0.4078.83` 与 `149.0.4022.98` 的官方 pkg URL、bytes、SHA-256 与发布时间
- [x] 用 `pkgutil --expand-full` 保留两个官方 app 的 nested bundle、framework 与相对 symlink 布局，并冻结到项目外的内容寻址只读 `uchg` 路径
- [x] 对两套完整 app 与 Edge Framework 执行 deep/strict code-signature、designated requirement、Team ID、版本、架构与 hash 验证
- [x] 用三次隔离冷 `--version` 探针证明精确版本、稳定 executable hash 与零残留进程
- [x] 复现并定位真实 Playwright 首跑的 nested helper / OneAuth 系统策略拒绝，再仅补齐 Microsoft 官方 pkg `postinstall` 明确要求的 LaunchServices 注册步骤
- [x] 让两个精确 executable 各完成一个 Playwright 1.61.1 隔离真实会话、本地页面断言、截图 artifact 与 clean exit，并确认对应窗口没有系统策略拒绝
- [x] 保持 #20 的 terminal candidate、browser plan、manifest、runtime 与 evidence 全程只读；不创建候选、不推广证据、不部署

### Issue #38 验证计划

1. Official identity → verify：live Microsoft authority 中每个版本恰好有一条 Stable / MacOS / universal 记录；本地 pkg bytes/hash 与 authority 精确一致，Installer certificate 为 Microsoft `UBF8T346G9` 且 Apple notarization trusted。
2. Bundle integrity → verify：app/framework `codesign --verify --deep --strict --verbose=4` 通过，DR、Team、bundle/build version、`Versions/Current`、universal architecture、9 个相对 symlink 与 executable/framework hashes 全部闭合。
3. Runtime authorization → verify：冻结后每版本三次 fresh HOME/TMP `--version` 均 exact、hash 不变、零 residual；真实 Playwright 会话还必须启动 nested helpers、报告 exact version、加载 local page、保存截图并 clean exit。
4. Root cause boundary → verify：`codesign` / `spctl` 通过但首个真实会话仍有 AppleSystemPolicy denial 时，读取官方 package scripts；只复现其中明确的 `lsregister -f` 注册，不 ad-hoc/local resign、patch、thin、version substitute 或删除 quarantine。
5. Release isolation → verify：本 Issue 只写项目外 browser inventory、LaunchServices registration 与任务账本；#20 candidate/plan/evidence 状态逐项保持不变。

### Issue #38 Progress Review

- Microsoft authority snapshot 为 219,947 bytes / `893fa162d47d5d9e9dfacc2ed1b6717659578a6b399c644bd5d7a7a29ff07eb5`。Edge 150 pkg 为 418,604,041 bytes / `846f6322d16b23ee8da31bf61651b768aafa29ea7889f9586221e1bfc3a9bb6c`；Edge 149 pkg 为 412,487,785 bytes / `0165f110a529d2ed8ce98ed82ef4b19c39ae6b0485b88ccd5797e710f6b9b9d5`。两包均由 Microsoft Developer ID Installer `UBF8T346G9` 签名并获 Apple notarization trust。
- 两套 app/framework 均通过 deep/strict verification，Team ID 都是 `UBF8T346G9`，DR 绑定 Microsoft leaf OU。150 app/framework full CDHash 为 `c35f0544…e10f1e` / `149ef5d9…e49637`；149 为 `54b26246…099af` / `b4de8956…31ee3`。每套 9 个 symlink 均相对且闭合，`Current` 精确指向版本目录。
- 150 executable 为 170,384 bytes / `263ff0ca8c48b06e70574e4923e16760e21d2a8347b0af97736d093fedc0c808`，framework executable 为 538,370,176 bytes / `fa516cec3dc598e2542ac6f7d93b58be08bd8883b19330511540cc0201919be1`；149 executable 为 170,384 bytes / `e7da6f1bf1824324bcdd44ad75f87fc40d02bd848a10b5020bd52518133648af`，framework 为 533,534,672 bytes / `9812976cd53e6337bee2d4fcdb2b1a89f8978b419086358554e6c5e99608499b`。四个 Mach-O 都是 `x86_64 arm64` universal。
- 两版本冻结后各 3/3 cold exact `--version` 通过，首次 Gatekeeper 授权分别为 12 秒与 10 秒，后两次均立即返回；每次 executable hash 不变且零残留。
- 真实首跑揭示 `--version` 不足以证明 nested runtime：150 main process 启动后，AppleSystemPolicy 拒绝 GPU/renderer/network helpers 与 OneAuth load。顶层 app/helper 的 `spctl`、notarization、DR 与 signatures 同时保持有效；Microsoft 官方 `postinstall` 明确执行 `lsregister -f`。补齐这一官方注册后，同一不可变 app 真实 session 通过且对应日志窗口 denial 为 0。
- Playwright 1.61.1 对两个 executable 都报告 exact browser version，加载 `file:///private/tmp/icon-issue38-proof.html` 并断言 title/DOM；每个 8,226-byte screenshot SHA-256 均为 `b962a1cddd41b8781d0b1e3473573eb5227cb81a30ac1448c2f5480b28a6a20f`，close 后零库存路径进程。postflight signature、pkg/app/framework hashes 和 `uchg` 状态全部未变。
- Repo verification 全部通过：`npm run lint`、`npm run typecheck`、Vitest 44 files / 428 tests、release tests 163 top-level / 410 tests、`npm run build`、`npm audit --audit-level=low`（0 vulnerabilities）与 `git diff --check`。
- #20 根 worktree 仍只包含接管时已有的 terminal `37ac…f45d7b` candidate/plan/evidence 修改与目录；本 task 没有运行 candidate、release evidence、deployment、browser release runner 或 Issue lifecycle 命令。

### Issue #38 Final Review

- Standards：0 hard documented-standard violations，0 judgement-call baseline smells；任务账本与 lesson 直接对应 #38，并符合仓库 plan / track / verify / learn 流程。
- Spec：0 missing/partial requirements，0 scope creep，0 incorrect implementations；两条精确 Edge 库存、官方身份、签名与布局、系统策略授权、冷启动、真实会话和 #20 隔离均闭合。

## GitHub Issue #43：分离 Edge Tart transport 的控制通道与 binary stdin

- [x] 独立复现 #42 的 `/bin/zsh -s` 与 archive stdin 冲突及未处理 `EPIPE` RED
- [x] 用固定 `zsh -c` argv 控制程序和 guest `/bin/cat` 独占 stdin 的最小 adapter 让 focused tests GREEN
- [x] 严格拒绝 VM/run/version/path/metadata 注入、遍历、换行、NUL 与任意 shell fragment
- [x] 将 EPIPE、spawn/SSH、signal、stderr 与 archive failure 收敛为单一结构化非零结果
- [x] 失败和成功均按 primary → guest cleanup → host cleanup 的确定顺序完成有界清理
- [x] 运行 focused、lint、typecheck、完整比例测试与 Standards/Spec 双轴独立审查
- [x] 用精确 OCI digest 创建唯一 disposable Tart VM，证明 injected failure cleanup 与一次 hidden upload/extract 完整性
- [x] 重验 #38 host inventory postflight 不变，记录 stdin/EPIPE 与 Commander prompt delimiter lessons
- [x] 提交并推送 focused branch；不合并、不关闭 #43

### Issue #43 验证计划

1. RED/GREEN transport seam → verify：旧形态在 regression 中明确暴露 `/bin/zsh -s`/binary stdin 冲突；新命令仅以 argv 传固定控制程序，child stdin 只到 guest `/bin/cat`。
2. Fail-closed lifecycle → verify：listeners 在首个 pipe/write 前就绪；EPIPE、spawn、SSH exit、signal、stderr、source/archive error 全部返回结构化 nonzero，且 primary error 不被 cleanup 覆盖。
3. Boundary validation → verify：仅允许两条 Edge version、固定 guest hidden root、精确 archive metadata 与安全 VM/run name；拒绝 option、traversal、newline/NUL、repo/candidate/evidence 和 caller-supplied shell。
4. Cleanup transaction → verify：无论 primary/guest cleanup/host cleanup 如何组合都按确定顺序尝试并聚合；成功路径也清除 guest staging 与 host archive。
5. Real VM → verify：fresh exact-digest guest 中 injected failure 后 staging/final/actual Edge LS 均空；随后唯一 hidden upload/extract 逐字节 SHA、1169 members、zero stderr、no `.app` final、Edge LS empty。
6. Isolation → verify：#38 两套 host sources 的 hash/flags/signatures前后不变；不触碰 #39/#41/#42、host LS、candidate/evidence/deployment/production。

### Issue #43 Progress Review

- #42 的 600-byte terminal stack 与 incomplete adapter 共同证明根因：远端 `zsh -s` 和 gzip 共用 stdin，且首个 pipe 前没有 `child.stdin` error owner。focused RED 从 missing seam 开始，最终 10/10 GREEN 覆盖固定 `zsh -c`、严格 request/SSH/path 绑定、host symlink/O_NOFOLLOW、EPIPE/SSH exit/signal/stderr/archive read、异常 phase、确定清理聚合与成功清理；同一 suite 从仓库外 cwd 也为 10/10。
- 最终 authority VM `icon-issue43-edge-authority-sequoia-20260722T233936Z` 来自精确 `cc94d6e…9408e`，guest 为 admin/arm64/macOS 15.6；唯一 accepted archive 来自 #38 canonical `uchg` Edge 150 authority path。任务结束后 VM 已 stop/delete，未改其他 VM。
- 注入失败返回 structured `SSH_EXIT` / exit 97，primary 唯一且 guest/host cleanup 均 passed；独立 postcheck 为 staging/final absent、actual Edge LS 0。另在 guest 预置 run-root symlink 时 adapter structured nonzero fail-closed，escape target 保持 empty，随后有界移除。
- 最终 hidden transaction 上传 416,929,462 bytes / SHA-256 `54164f8e44b78cf37707d949607e8c25f743a6a87065958ec850016028963f49`，archive/extracted 都为 1169 entries，stderr 空，双清理 passed；未 finalize/register/launch/version/install browser tooling。
- 两套 #38 host inventories postflight 仍为 1169 entries、9 relative symlinks、0 non-`uchg`，四个 executable/framework SHA 与 preflight 相同，deep/strict、CDHash、Microsoft Team `UBF8T346G9` 不变；host LS、candidate/evidence/deploy/production 未触碰。
- Standards 首轮复审指出 hardcoded checkout、host lexical-only path 与 guest symlink-ancestor 三个 P1；现已改为 module-bound repository root、host `lstat`/`realpath`/owner/mode closure、archive `O_NOFOLLOW`，以及 guest 固定祖先逐级 real-directory/non-symlink 与 run/staging exclusive `mkdir`。对应 focused 和 fresh authority VM negatives 均 GREEN。
- 最终串行门禁通过：focused 10/10（仓库 cwd 与仓库外 cwd 各一次）、lint、typecheck、Vitest 44 files / 428 tests、release 173 top-level / 420 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check`。

### Issue #43 Final Review

- Spec final-diff 复审：0 actionable findings；全部 acceptance、runtime/cleanup、canonical #38 authority/postflight 与禁止范围闭合，无 scope creep 或 incorrect behavior。
- Standards 独立复审：首轮 3 个 P1 已全部修复；final-diff 复审为 0 actionable findings，并确认 negatives 与 portable checkout handling 闭合。
- 最终范围仅含 Edge Tart transport adapter、focused regression tests 与必要 todo/lesson 账本；没有创建或修改 candidate/evidence/deployment，没有改 host LaunchServices，也没有合并或关闭 #43。

## GitHub Issue #44：保留 fail-closed CLI 错误的嵌套原因

- [x] 用真实 Node CLI 子进程建立 focused RED，证明当前没有可复用的嵌套错误 JSON seam
- [x] 实现单一、可复用、确定且有界的 CLI 错误 serializer
- [x] 保留 `name`、`message`、可选 `stack`、有序 `AggregateError.errors` 与 `cause` 图
- [x] 对 cycle、depth、总节点和 AggregateError child count 给出显式有界 truncation
- [x] 覆盖 non-Error thrown values，并证明不读取任意 enumerable props 或 secret-bearing payload
- [x] 用 checked-in harness 证明单一 JSON stderr、空 stdout 与 nonzero exit
- [x] 运行 focused、lint、typecheck、完整比例测试、build、audit、diff-check 与 Standards/Spec 双轴独立审查
- [x] 提交并推送 focused `codex/` 分支；不合并/关闭 #44，不触碰 #42 或任何 release/runtime 资源

### Issue #44 验证计划

1. Real CLI RED/GREEN → verify：每个 acceptance 场景都经 `spawnSync(process.execPath, ...)` 启动 checked-in harness；失败只产生一个可解析 JSON stderr envelope、stdout 精确为空、exit 非零。
2. Ordered graph → verify：outer AggregateError 同时保留有序 `errors` 与 `cause`；primary → guest cleanup → host cleanup 不排序、不去重、不扁平化，嵌套 AggregateError 与 ordinary Error cause chain 均保持结构。
3. Bounded traversal → verify：cycle、最大深度、全局节点上限和单 AggregateError child 上限分别产生固定 truncation metadata；遍历不会递归溢出或静默省略。
4. Safe whitelist → verify：只读取错误协议字段；任意 enumerable props、credential/env/archive/browser/candidate/evidence payload 不进入输出，non-Error object 不反射其属性。
5. Repository gates → verify：focused 与完整 release tests 串行通过，随后 lint、typecheck、Vitest、build/public verifier、audit 和 `git diff --check` 全部通过；最终 diff 仅含 serializer、harness、tests 与必要账本。
6. Isolation → verify：不执行任何 Tart/Edge/LaunchServices/candidate/evidence/deployment/production 命令，不读取或修改 #42 terminal worktree。

### Issue #44 Progress Review

- focused RED 由 checked-in harness 对不存在的 `scripts/cli-error.mjs` 发起真实 Node child process，4/4 均因没有机器可读 JSON seam 而失败；实现与安全复审补强后同一 suite 5/5 GREEN。
- serializer 固定使用 depth 8、total nodes 64、每个 AggregateError 16 children 与每个字符串 8,192 code units 的预算；cycle/depth/node-count/child-count/string-length 都有显式 metadata，ancestor-chain cycle 检测不会把合法共享引用误判为环。
- error protocol 只读取 `name`、`message`、own non-enumerable data `stack`、own data `cause` 与 native AggregateError `errors`；stack accessor 不执行，Proxy/revoked array 元操作不能逃逸且以 `unavailable` 显式截断，non-Error object/function/symbol 不反射属性，credential/env/archive/browser/candidate/evidence secrets 均未进入输出。
- 真实 CLI tests 精确证明 primary → guest cleanup → host cleanup、嵌套 aggregate/cause、non-Error、cycle/depth/count，以及 compact 单 JSON stderr、空 stdout、exit 1；重复运行的完整 stderr bytes 精确一致，每个同步 child 有 5 秒 stop trigger。
- 最终串行门禁通过：focused 5/5、release 178 top-level / 425 total、Vitest 44 files / 428 tests、lint、typecheck、production build/public verifier、audit 0 vulnerabilities 与 staged `git diff --check`。audit 首次只因 sandbox DNS 被拒，允许 registry 网络后通过。
- 最终范围只含 reusable serializer、checked-in harness、focused tests 与必要 todo/lesson 账本；未读取或修改 #42 terminal worktree，也未执行 Tart、Edge、LaunchServices、repository candidate/evidence、deployment 或 production mutation。

### Issue #44 Final Review

- Standards 审查先后发现 CLI cold-start 缺少进程级 timeout，以及 stack accessor/Proxy-backed AggregateError metadata 两个安全边界；分别补充 5 秒 timeout、`result.error` 断言、data-descriptor-only stack、全 Proxy array 拒绝与透明/抛错/revoked 真实 CLI regression。
- 最终 Standards 复审为 0 actionable findings / 0 baseline smells；最终 Spec 复审为 0 findings，确认全部 acceptance 与禁止范围闭合且无 scope creep。
- Spec 首轮与 final re-review 均为 0 findings：serializer 协议、顺序、边界、安全白名单、真实 CLI I/O、TDD harness、验证与禁止范围全部闭合，无 scope creep。

## GitHub Issue #45：绑定并拥有 Tart SSH control-channel 完整生命周期

- [x] 用 focused RED 锁定唯一 authenticated ControlMaster 的创建、稳定复用与显式关闭
- [x] 对每个 post-connect remote command 实施独立硬超时，精确负责 wrapper/process-group TERM 及有界 KILL
- [x] 区分 authentication、host-key、channel loss、remote nonzero/stderr、signal、timeout 与 caller cancellation
- [x] 证明 success/failure/timeout/signal/cancel 后无 timer、pipe、socket、sshpass/ssh wrapper 或 descendant 孤儿
- [x] 让 Edge adapter 仅消费可复用 channel，精确删除 owned archive/staging 并仅以 `rmdir` 移除空 outer `guestRunRoot`
- [x] 按 primary → channel → guest → host 保留 cleanup 失败，并通过 `scripts/cli-error.mjs` 输出确定 JSON stderr
- [x] 用 fake child 与真实 child harness 覆盖 reuse/auth loss/hang/TERM-ignore/KILL/descendant/signal/stderr/nonzero/orphan scan/determinism
- [x] 严格串行运行 focused、lint、typecheck、完整 Vitest/release、build/public verifier、audit 与 diff-check
- [x] 完成 Standards / Spec 双轴独立审查、单一 focused commit 与 push；不 merge/close Issue

### Issue #45 验证计划

1. Channel ownership → verify：transaction 仅创建一个 password-authenticated master，后续命令只通过同一 exact control socket，close 必须终止 master 并移除 socket。
2. Command deadline → verify：timer 仅在 channel ready 后起算；超时对独立 process group 先 TERM，grace 内不退才 KILL，并记录 timeout/signal/exit/cleanup。
3. Failure vocabulary → verify：auth、host-key、channel loss、remote exit/stderr、signal、cancel 各有稳定 code；无 retry、fallback auth、prompt、host-key bypass 或 secret 持久化。
4. Exact cleanup → verify：只移除请求派生的 archive/inner staging，outer run root 仅在空时 `rmdir`；意外 child、symlink、sibling run 或 shared ancestor 均 fail closed 且不被删除。
5. Ordered errors → verify：原始 primary 之后依次保留 channel/guest/host cleanup error；真实 CLI harness 重复运行产生逐字节相同的 schema-v1 stderr、空 stdout 和 nonzero exit。
6. Forbidden scope → verify：不执行 Tart/Edge/LaunchServices，不读写 terminal #42 worktree，不触碰 candidate/evidence/deployment/production 或根工作区。

### Issue #45 Progress Review

- 新的 reusable control-channel helper 只在 master 创建时通过 `sshpass` 注入 password；master 显式 `ProxyCommand=none` 且移除 ambient `SSH_ASKPASS*`，post-connect session/control command 仅复用同一 socket，并以 `BatchMode`、禁用全部 auth 与 `ProxyCommand=/usr/bin/false` 阻止 prompt、重新认证和直连 fallback。
- helper exclusive 创建并冻结 control root dev/ino，只有 control check 零退出且零 stderr 后才冻结 socket dev/ino；每次 run/exit/cleanup 都重验双 identity。真实 Unix socket replacement regression 证明 replacement 不被移动或删除；create-failure 的 unproven same-uid socket 也明确拒绝删除。master/session/control 三类 ssh 全部通过 `-F /dev/null` 排除 ambient user/system config。
- 每个 remote command 在 channel ready 后启动独立 hard timeout；真实 child harness 证明 session、control operation、master 三种 wrapper 即使先 success exit 也不能留下 TERM-ignoring descendant。pipeline setup 同步异常与拒绝 `_destroy` settle 的 input 都有界；后者同时记录 pipe timeout/reap timeout、显式 detach pipeline-owned listeners，并证明 input/stdin 的 close/error/end/finish listener 与 child stdin FD owner 归零。readiness/close timeout、control stderr/nonzero、master terminal failure 不会跳过 cleanup；close 也保留 fulfilled active termination failures。
- Edge transaction 只消费 request-bound channel；真实执行的 cleanup program 证明仅删除 exact staging/archive、非空 outer root 用 `rmdir` 拒绝且保留 unexpected child。flat phase 状态固定 primary → channel → guest → host，同时 channel-open `AggregateError` 及 command termination/lifecycle cleanup graph 都不被压扁并进入 schema-v1 serializer。
- review-fix 最终串行门禁通过：focused 37/37、lint、typecheck、Vitest 44 files / 428 tests、release 200 top-level / 447 total、production build/public verifier、audit 0 vulnerabilities、`git diff --check` 与真实 child orphan scan。未执行 Tart、Edge、LaunchServices、candidate/evidence/deploy/production 或 terminal #42 worktree 操作。

### Issue #45 Final Review

- Standards 最终复审 ACCEPT / 0 findings：master/session/control ambient config 与 auth fallback 封闭；socket namespace/identity、control/master/session process-group、active close aggregation及 nested lifecycle error graph 均闭合。
- Spec 最终复审 ACCEPT / 0 findings：原 pipe-owner blocker 已由第二次 bounded wait、显式 abort-reap failure、按 listener identity 精确 detach 与 stubborn `_destroy` regression 闭合；独立 focused 37/37。
- 最终范围仅含 Tart SSH control-channel helper、Edge adapter integration、fake/real child regressions 与必要任务账本；不 merge/close #45，不触碰真实 Tart/Edge/LaunchServices、terminal #42、candidate/evidence/deploy/production。

## GitHub Issue #42：定义签名 Edge app 进入 Tart guest 的 fail-closed transport

- [x] 用 public plan/transaction seam 建立首个 RED：仅接受精确 Edge 150 → 149 两行与一个 transaction-owned control channel
- [x] 实现 inventory-local metadata 分类、hidden staging、完整 vendor manifest/签名 gate、显式 finalization 与事后 guest immutability
- [x] 严格记录 pre-final Edge LaunchServices 为零及 post-final/pre-registration 状态，禁止任何显式注册/launch/version/reset/unregister/gc
- [x] 对 warning/nonzero/identity/metadata/LS/finalization/cleanup 任一失败 fail closed，并保留 primary → channel → guest → host cause 顺序
- [x] 串行运行 focused、lint、typecheck、完整 Vitest/release、build/public verifier、audit 与 diff-check
- [x] 在唯一 exact-digest fresh VM 执行一次 authority transaction；成功或失败均保留终态证据并重验 #38 host inventories
- [x] 完成独立 Standards/Spec review，提交并推送 focused branch，评论 #42；不 merge/close Issue

### Issue #42 验证计划

1. Fresh authority → verify：source/live main 固定 `5273ce3fde825c42d708ca663d756b372c9c5cbe`；run `issue42-20260723t040300z` 与 VM `icon-issue42-edge-transport-sequoia-20260723T040300Z` 在首次 mutation 前均不存在；VM 只从 exact OCI digest `cc94d6e13e4b2a730b5fd35384212cba7ec9f6b5e4e4973472676858b319408e` clone。
2. Host inventory → verify：两套 #38 sources pre/post 都保持 1169 entries、9 relative symlinks、10 signed units、1169 `uchg`、0 writable、1169 provenance、universal arch、Microsoft Team 与 executable/framework hashes；不得修改 host LaunchServices。
3. One-channel transport → verify：同一 bounded #45 control channel 严格完成 150 后 149；binary stdin 只属于 archive sink，任何 stderr/nonzero/timeout/channel loss 都是一次 terminal failure，无 retry/rotation/workaround。
4. Staging/finalization → verify：archive 不携带 host-local `uchg`/provenance，hidden payload 不是 `.app`；完整 vendor manifest、hash、relative symlink、arch、all-slice signature/Team 与 unexpected metadata policy 全过后，才原子暴露 exact final `.app`。
5. LaunchServices/immutability → verify：首次 transfer 前与每行 finalization 前 actual Edge LS registrations精确为零；post-final/pre-registration 单独记录；guest `uchg` 只在 identity verification 后应用并回读，不执行 `lsregister -f` 或任何 launch/version。
6. Cleanup/error → verify：success/failure 都清除 exact final/staging/archive/host temp，拒绝 sibling/symlink/shared-root 删除；错误 JSON 保留 primary → channel → guest → host nested causes，stdout/stderr 分离且所有 owned process/socket/timer 终止。

### Issue #42 Progress Review

- public plan 只接受冻结的 Edge 150 → 149 两行、固定 #38 source paths、run/VM identity 与 repository root；transport/vendor canonical manifest、主 executable/framework hash 均绑定冻结值，不允许运行时自授权。
- host archive 在前后两次完整 inventory gate 之间生成无 xattr/mac metadata 的 exclusive archive；同时绑定 source 每级祖先 realpath/dev/ino，archive temporary/final dev/ino，并由 owned process group 的 TERM/KILL/reap 硬边界阻止 wrapper 遗留 descendant。
- guest 只有 clean LS oracle 通过后才建立 transaction ownership marker；两行 hidden payload 的 manifest、hash、relative symlink、arch、10 signed units、all-slice codesign、Team、xattr/flags/writable policy 全过后才建立 transaction-owned final base，并用 dev/ino ledger 约束 finalization 与 cleanup。初始 collision 未取得 ownership 时绝不清理。
- #45 remote warning/nonzero/signal/timeout 与 termination/lifecycle cleanup 结构保留在 nested cause graph；transaction 仍按 primary → channel → guest → host 聚合，不把底层完整 result 扁平化。
- 首轮 P1 gate 后继续发现 guest marker 名漂移、host collision cleanup、baseline response-loss nonce、EPERM lifecycle、spawn error listener 时序、host marker post-open rollback、final-path closure、experiment postflight、final ownership write-ahead 与 LS evidence retention 边界；所有旧 full gate 结果均已明确作废。当前 focused 22/22 与 9 个生成 shell program `zsh -n` 通过，完整串行门禁等待当前稳定 bytes 重跑；冻结 source 的四个 canonical manifest digest 由独立 Node 与生成 shell 复算一致。
- guest 同一完整 closure 在 hidden extraction 后与 final paths 上各验证一次，final manifest/hash/9 relative links/arch/10 signed units/all-slice signatures/Team/xattr/flags/writability 全过后才施加并回读 `uchg`；本地 parser 会行为性拒绝缺失或漂移的 final closure 字段。
- final base 与两套 app 都先以 hidden inode + intended final path 写入 ownership ledger，再 no-replace 暴露；真实本机 zsh cleanup fixture 证明 wrong nonce collision 保留、pre-ledger hidden base 清除、write-ahead partial final 按 dev/ino 精确清除。
- host 在 archive 前后和整个 guest experiment 后均执行同一完整 inventory；postflight 重新绑定 source ancestry、manifests/hashes、relative links、arch、10 signed units/all-slice signatures/Team、1169 immutable/provenance 与 0 writable，late drift behavior seam 会失败但仍进入 bounded host cleanup。
- real CLI success envelope 不再丢弃审计值：分别保留 pre-final LS=0、两行 post-final/pre-registration counts、完整 final closure 与 host postflight records；lossy guest 或 host evidence 都以确定错误拒绝 success。
- production operations adapter 现在显式返回 host cleanup/postflight records；经真实 adapter → transaction result 的 regression 会阻止中间层 `await` 后丢弃证据，使默认 CLI 能收到同一 postflight closure。
- 尚未 clone/start reserved VM，也未执行 guest、Edge、LaunchServices 或 authority mutation；等待 Standards/Spec 独立复审 ACCEPT 与 Commander 明确放行。
- successor 13 从完全干净的 exact `e0047a6ae538a0b61b537801ceb7a9db7053f2d5` 启动；run `issue42-20260723t114436z` 与 VM `icon-issue42-edge-transport-sequoia-20260723T114436Z` 均为全新，且 VM 只从固定 OCI digest `cc94d6e13e4b2a730b5fd35384212cba7ec9f6b5e4e4973472676858b319408e` clone 一次、start 一次。
- 全部 preflight 通过：`npm ci` 541 packages / audit 0，focused 28/28 + 10/10 + 25/25，lint/typecheck，Vitest 44 files / 428 tests，release 243 top-level / 490 total，production build/public verifier，audit 0，diff-check 与 clean exact-main gate。冻结 Node target SHA-256 为 `5d9d3872911e2340a43b707962e68143de8a4e8d54628845c0c4f2de1fb7cd5c`，production script 为 `74c82c6ebb2ee5af2dacd2eabfa29fb0c6a11e9534c025f76d34cf5642c2dde1`，wrapper 为 `2bb8f1bd088aa4286c7752e8b6b298a03e881f44ec48d5b1ded245a05d03fa80`。
- 唯一 production CLI 自然 exit 1；stdout 为 0 bytes / `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`，stderr 为 1,194 bytes / `db57138157b957501a19fc307b0cfdffea96e27038f289d7d56c94fcfcdb277d`。primary 是 `guest-baseline` 的 `REMOTE_EXIT`/exit 1/empty stdout+stderr；cleanup 另保留 `control-exit` 将 OpenSSH 标准 `Exit request sent.` 视为 `REMOTE_STDERR`，以及随后 `control-master-close` exit 255 的 `SSH_CHANNEL_LOST`。因 baseline shell 的多个不透明 `test` 共用 exit 1 且不输出 checkpoint，本次证据无法在不重跑 guest 的前提下唯一判定是哪个环境断言失败；这是独立 runner observability/classification 缺陷，不得把它冒充为已确认的产品或环境事实。
- terminal 后仅 stop 一次且 Tart-run 已 reap；新 VM 与全部历史 VM 均 stopped，新 VM 保留且永不删除/重启/复用。相关 runner/Tart-run/sshpass/control 进程为零，host/control roots 不存在，logs 无 open owner；未 launch Edge、未运行 `--version`/#41/任何 LaunchServices mutation，也未触碰 candidate/evidence/deployment/production。
- #38 postflight 两行仍精确为 1169 entries、9 relative symlinks、10 signed units、1169 `uchg`、1169 provenance、0 writable、arm64+x86_64、all-slice signatures 与 Team `UBF8T346G9`；transport/vendor/executable/framework hashes 逐项与 preflight 相同。worktree 在写入本终态账本前仍是 clean exact `origin/main`。

### Issue #42 Final Review

- Standards/process 独立复审 ACCEPT / 0 findings；最终 diff 仅包含 terminal authority 的 `tasks/todo.md` 与两条 `tasks/lessons.md`，且 `git diff --check` 通过。
- Ledger/spec 独立复审 ACCEPT / 0 diff findings；证据与 1,194-byte error graph 逐字节一致，且没有越界推断具体 baseline 环境事实。Issue #42 整体仍 NOT ACCEPTED：唯一 CLI exit 1 不满足 transport exit 0，因此本 task 只提交/推送/评论 fail-closed 终态，不 merge/close #42。
- 复审确认两个 blocker 在代码与验收上独立，可于不同 task/worktree 并行：A 仅负责 guest-baseline 每个前置条件的 stable/bounded/allowlisted checkpoint；B 仅在 explicit control-exit phase 接受 canonical LF/CRLF acknowledgement，并在精确 ownership/lifecycle 闭合下把预期 master 消失收敛为成功 close。两者都不得全局放宽 stderr、exit 255、channel loss 或 security/lifecycle gates；#42 下一次 authority 必须同时等待 A+B merged。
- 终态证据已发布并 live round-trip 验证：`https://github.com/nardinmarcus/icon/issues/42#issuecomment-5058239399`。本 task 没有 merge/close #42，也没有创建/执行 successor authority。

### Issue #42 Successor 14 Terminal Review

- successor 14 从完全干净的 exact live main `475ea22ac899f4947aad883f10a45b4e44f3d044` 开始；run `issue42-20260723t132456z` 与 VM `icon-issue42-edge-transport-sequoia-20260723T132456Z` 在冻结前均不存在。原始 OCI manifest 用无凭据取回并重算为 exact `cc94d6e13e4b2a730b5fd35384212cba7ec9f6b5e4e4973472676858b319408e`，全程只 clone 一次、start 一次、production CLI 一次、stop 一次，无 retry/rotation/workaround。
- preflight 与代码门禁全部闭合：`npm ci` 541 packages / audit 0，focused Edge transport 34/34 + Tart SSH real-child 12/12 + control 33/33，lint/typecheck，Vitest 44 files / 428 tests，release 259 top-level / 506 total，production build/public verifier，audit 0 与 diff-check。Node target/script/wrapper SHA-256 分别为 `5d9d3872911e2340a43b707962e68143de8a4e8d54628845c0c4f2de1fb7cd5c` / `74c82c6ebb2ee5af2dacd2eabfa29fb0c6a11e9534c025f76d34cf5642c2dde1` / `ba5296a8e3fb56d0bea66775591555ca46965540248ee7d4099b6fe94e321490`。
- 两轮 pre-clone 与一轮 postflight 的 #38 完整 host inventory 都通过：Edge 150/149 均为 1169 entries、9 relative symlinks、10 signed units、1169 provenance、0 writable、arm64+x86_64、all-slice signatures 与 Team `UBF8T346G9`；transport/vendor/executable/framework hashes 在全过程精确不变。
- 唯一 production CLI 自然 exit 1；stdout 为 0 bytes / `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`，stderr 为 512 bytes / `8a17d1e08c5388c6e855e0536a1ad73d79d170aed92335aaf24fb562f3b25e28`。exact bounded graph 只有一个 primary：`guest-baseline` exit 86 的 stable checkpoint `GUEST_BASELINE_EDGE_LS_ZERO`，无次生 guest/channel/host cleanup failure。这只证明 fresh immutable base 未满足 actual Edge LaunchServices registration count = 0 的硬前置；本轮不推断 registrations 来源，也不得用 unregister/reset/gc 消除证据。
- terminal 后 target VM 与全部 14 个 Tart entries 均 stopped，新 VM 保留且不再启动/复用；相关 Tart/QEMU/sshpass/runner/control 进程为零，exact host root 与所有 control roots 不存在，audit logs 无 owner。未 launch Edge、未运行 `--version`/#41/任何 LaunchServices mutation，也未触碰 candidate/evidence/deployment/production。
- Standards/process 独立复审对冻结 diff `3bde966a4706c3aa6009c9c9da391a3594ecb0fd0d4c8502cd0e20233a75f622` 返回 ACCEPT / 0 findings；确认 one-shot 边界、error graph/log bytes、cleanup/postflight、VM preservation、禁止操作与 no-authority/no-close 声明均与 live 证据一致。
- Spec/ledger 独立复审对同一冻结 diff 返回 ACCEPT / 0 findings；确认 stable checkpoint 只证明 LS=0 前置不满足，账本没有越界推断 registrations 来源、冒充 Issue #42 完成或扩大执行范围；最终 docs-only delta 只追加两条 review 记录。
- 终态证据已发布：`https://github.com/nardinmarcus/icon/issues/42#issuecomment-5059214557`。Issue #42 整体仍 NOT ACCEPTED：唯一 CLI exit 1 不满足 authority exit 0；本 task 只提交/推送 fail-closed 终态账本，不 merge/close #42，不自行建票或实施新 blocker。

## GitHub Issue #46：保持 Edge transport 的 public/internal plan shape 边界

- [x] RED：module-derived internal plan 首次重入 public validator 时精确失败于 derived `hostWorkingRoot`；真实 production child 在无 external-effects seam 时安全失败
- [x] GREEN：用 module-private identity 区分 public options 与 immutable internal authority plan，default `prepareHost` 可消费已派生 shape 而不放宽 caller input
- [x] 保持 unknown public options、精确 source/path、run identity、candidate/evidence、guest/finalization 与 cleanup fail-closed 边界
- [x] 串行通过 focused、lint、typecheck、完整 Vitest、release、production build/public verifier、audit 与 diff-check
- [x] 完成独立 Standards/Spec review，记录 review；commit 并 push focused branch，不 merge/close #46

### Issue #46 验证计划

1. Public/internal shape → verify：public validator 继续拒绝 caller 提供的 `hostWorkingRoot` 与任何未知 option；只有同模块派生且 frozen 的 exact object identity 可作为 internal authority plan 重入，spread/伪造同形对象仍拒绝。
2. Real child → verify：独立 Node process 严格执行 `createEdgeTartAuthorityPlan → createDefaultEdgeTartTransportOperations → executeEdgeTartTransportCli`，只替换 `prepareEdgeTartAuthorityHost` 首个 mutation `establishHostOwnership`；受控 sentinel 证明 default `prepareHost` 已进入且尚未产生外部效果。
3. Existing safety closure → verify：两行 source/order、hidden/final path、LaunchServices 禁止范围、schema-v1 stdout/stderr、primary → channel → guest → host cleanup/error 顺序的既有回归保持通过。
4. Forbidden scope → verify：全程不运行、修改、删除或复用 Tart VM，不读取 terminal #42 worktree，不触碰 Edge inventories、LaunchServices、candidate/evidence/deployment 或 production。

### Issue #46 Final Review

- Standards 独立复审 ACCEPT / 0 findings：module-private authority-plan identity、frozen derived shape、first-effect injection seam 与既有 cleanup/error ordering 均符合仓库约束，无 hard violation 或 judgement-call smell。
- Spec 独立复审 ACCEPT / 0 findings：真实 Node child 覆盖 production assembly，default `prepareHost` 在首个外部效果前被受控 sentinel 证明已进入；unknown public options、path/source/run/candidate/evidence/cleanup 边界保持 fail closed。
- Review 对应核心 bytes：module `d9a6b2c9817003b9f0daf497985ed86175c57e6bee1a9e1e95f839a76776cf2d`；runner `74c82c6ebb2ee5af2dacd2eabfa29fb0c6a11e9534c025f76d34cf5642c2dde1`；tests `c0cf0043969af1b493fed836d97bf58d02143fed980a0ed8107bc02a57c809b9`；CLI harness `35ecd9cffb74aca357ac9092d1db3dc6a24f08c1e2b8ae29f207faf4213dc70f`。
- 最终串行门禁：focused 25/25、lint、typecheck、Vitest 44 files / 428 tests、release 225 top-level / 472 total、production build/public verifier、audit 0 vulnerabilities、`git diff --check` 全部通过。
- 全程未运行、修改、删除或复用 Tart VM；未触碰 Edge inventories、LaunchServices、candidate/evidence/deployment/production 或 terminal #42 worktree；不 merge/close #46。

## GitHub Issue #47：保留 Edge SSH phase 与 command-result terminal evidence

- [x] RED：control-master exit、readiness check `REMOTE_STDERR`、guest command stderr、lifecycle cleanup、primary + cleanup ordering 均证明现有 schema-v1 丢失 phase/result evidence
- [x] GREEN：为每个失败 SSH 边界绑定稳定 phase，并将完整有界 command result 安全保留到 CLI error graph
- [x] 保持 serializer 深度/节点/字符串/反射边界，以及 one-channel、timeout、cleanup/error-order、plan-shape/public-option fail-closed 合同
- [x] 用真实 Node child 通过 actual default production assembly 与既有 external-effect seam 双跑证明单行 schema-v1 stderr、空 stdout 和字节一致
- [x] 串行通过 focused、lint、typecheck、Vitest、release、build/public verifier、audit 与 diff-check
- [x] 完成独立 Standards/Spec review，修复 findings 后复跑；commit/push focused branch，不 merge/close #47

### Issue #47 验证计划

1. Phase identity → verify：control master、control readiness check、guest baseline/upload/finalization/cleanup 与 control exit/master close 都使用闭集 phase，不从命令文本或任意对象属性推断。
2. Bounded result → verify：schema-v1 保留 status、exit/signal、stdout/stderr、primary code/message、termination 与 lifecycle-cleanup；字符串继续受 8,192 code-unit 预算，图深/节点/children 上限不变。
3. Ordering → verify：transport primary 仍先于 channel、guest、host cleanup；底层 result/cause 不被 phase wrapper 压平，cleanup 不冒充 primary。
4. Security → verify：throwing getter、Proxy、credential、shell command、未批准 host path 不被反射或泄露；仅显式构造并冻结的 SSH evidence 可扩展 serializer record。
5. Real child → verify：actual default operations 只注入既有 `establishHostOwnership` seam，双跑均 exit 1、stdout empty、单行 schema-v1 stderr 且 bytes identical。
6. Forbidden scope → verify：不运行、修改、删除或复用 Tart VM；不读取 terminal #42 worktree，不触碰 Edge/LaunchServices inventories、candidate/evidence/deployment/production。

### Issue #47 Final Review

- 每个 failure-capable SSH boundary 现在使用闭集 `sshPhase`，并以 WeakMap 品牌只公开 allowlisted status、exit/signal、stdout/stderr、error、termination 与 lifecycle-cleanup；命令、argv、配置、凭据和未批准路径不进入反射面。
- SSH evidence 与外层 error/cause/aggregate 共用 depth 8、64 nodes、16 children 与 8,192 code-unit 预算。压力回归证明组合图保持 `records <= 64` 并显式输出 `node-count` truncation；getter、Proxy 与超长/秘密字段 regression 全部通过。
- readiness 与 master-close timeout 在 TERM/KILL/reap 后保留完整 termination；真实 child 在 SIGTERM 后才写 stdout/stderr 并以 `SIGTERM` 关闭，最终 phase 精确保留 late output、signal 与 primary-before-cleanup 顺序。
- actual default production assembly 只在既有 `establishHostOwnership` external-effect seam 注入 sentinel；双跑均为单行、字节一致的 schema-v1 stderr、空 stdout、exit 1，未产生外部效果。
- 最终门禁通过：focused 56/56、lint、typecheck、Vitest 44 files / 428 tests、release 229 top-level / 476 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check`。release 首轮唯一并发时序用例在更早的 `candidate-reverify` 观察到同一漂移；该用例隔离 1/1 和随后完整 release 476/476 均通过，未修改无关代码。
- Spec 最终复审 ACCEPT / 0 findings；Standards 最终复审 ACCEPT / 0 findings。全程未运行、修改、删除或复用 Tart VM，未触碰 Edge/LaunchServices inventories、candidate/evidence/deployment/production 或 terminal #42 worktree；不 merge/close #47。

## GitHub Issue #48：只接受 canonical OpenSSH control-check readiness diagnostic

- [x] RED：canonical LF/CRLF readiness、PID/socket binding 与 rejected diagnostic/lifecycle variants 精确失败
- [x] GREEN：加入仅供 control `check` 使用的 strict readiness normalizer，不放宽 shared command/control-exit contracts
- [x] 真实 Node child 覆盖 actual default control-operation assembly 与 owned master fixture
- [x] actual default Edge production assembly 仅经既有 external-effect seam 证明 readiness 前进，不触碰 VM
- [x] 串行通过 focused、lint、typecheck、Vitest、release、build/public verifier、audit 与 diff-check
- [x] 完成独立 Standards/Spec review，修复 findings 后复审；commit/push focused branch，不 merge/close #48

### Issue #48 验证计划

1. Canonical check result → verify：只在 raw exit 0、signal null、stdout empty、无 lifecycle failure且 stderr 为唯一有界 `Master running (pid=<decimal>)` LF/CRLF 行时返回 distinct passed readiness classification，并保留 raw diagnostic。
2. Identity binding → verify：diagnostic PID 必须与 exact owned master PID 一致，ControlPath socket identity 在 check 前后都必须与冻结的同一 dev/ino 相等；PID mismatch/reuse 或 socket lost/replaced 全部 fail closed。
3. Negative closure → verify：empty、prefix/suffix/extra/duplicate、warning-mixed、ANSI/control char、overflow、non-decimal、nonzero/signal/lifecycle failure 全部失败；ordinary `channel.run`、archive、control `exit` 仍要求 zero stderr。
4. Production seams → verify：真实 Node child 用 actual default control operation + owned master fixture 通过 readiness；actual Edge default assembly 只在既有首个 external effect seam 停止，证明已越过 readiness且未触发 VM/Edge/LaunchServices。
5. Existing invariants → verify：#47 sshPhase/global graph budgets/late termination、primary-before-cleanup、one-channel/timeouts/plan-shape 行为保持不变。
6. Forbidden scope → verify：不启动、修改、删除或复用 Tart VM；不访问 terminal #42 脏 worktree，不触碰 inventory/candidate/evidence/deployment/production。

### Issue #48 Progress Review

- control `check` 现在拥有独立 strict normalizer：仅接受 raw exit 0、signal null、stdout empty、无 termination/lifecycle failure且 stderr 为唯一有界 canonical LF/CRLF `Master running (pid=<decimal>)` 行；raw diagnostic 保留在 distinct frozen readiness evidence，shared guest command、archive 与 control `exit` 的 zero-stderr 合同未放宽。
- readiness 将 diagnostic PID 精确绑定到 captured master PID，并在 check 前、check 后及 socket post-validation 后重验 master process identity；ControlPath socket 的 frozen dev/ino 在 readiness 前后必须一致，lost/replaced/mismatch/reuse 全部 fail closed。
- 真实 Node child 已覆盖 actual default control operation 与 owned master。首轮 Spec finding 指出 Edge regression 绕过 production factory 后，已改为通过 `createEdgeTartAuthorityChannel` → `createEdgeTartSshControlChannel` → `createTartSshControlChannel` 的 actual default Edge channel assembly，以既有 lifecycle dependency seam 启动真实 fixture master/check/exit；readiness 完整通过并正常关闭，未进入 session/guest/VM 路径。
- 当前稳定代码门禁通过：focused 56/56、lint、typecheck、Vitest 44 files / 428 tests、release 236 top-level / 483 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check`。全程未运行 Tart、Edge 或 LaunchServices，未访问 terminal #42 worktree，未触碰 inventory/candidate/evidence/deployment/production。

### Issue #48 Final Review

- Spec 最终复审 ACCEPT / 0 findings：先前 actual Edge assembly finding 已闭合；真实调用链为 `createEdgeTartAuthorityChannel` → `createEdgeTartSshControlChannel` → `createTartSshControlChannel`，只注入既有 `spawnProcess` lifecycle dependency，真实 master/check/exit 后在 session、guest、VM 前停止。
- Standards 最终复审 ACCEPT / 0 findings：300,000ms authority command timeout、host-path/config 校验、fail-closed lifecycle/cleanup 与普通 command/control-exit zero-stderr 合同均保持；未发现 API scope 扩张或 forbidden-scope 触达。
- 最终实现仅扩展 control-check readiness boundary、Edge factory dependency forwarding、fake/real child regressions 与必要任务账本；不 merge/close #48，不启动或修改 VM，不触碰 Edge/LaunchServices inventory、terminal #42、candidate/evidence/deployment/production。

## GitHub Issue #49：将实际 OpenSSH master child 绑定到 owned sshpass process group

- [x] 用 focused RED 证明 canonical diagnostic PID 与 sshpass launcher/group leader 不同时仍需安全通过
- [x] 冻结 launcher 与实际 OpenSSH master 的独立 process identity，并验证 exact direct-child ancestry 与闭集 PGID
- [x] 在 readiness 前后重验 launcher/master birth identity、executable、PGID、ancestry 与 ControlPath dev/ino
- [x] 对 PID reuse、wrong PGID、broken ancestry、unexpected executable、birth drift、wrapper replacement/exit、process/socket loss 与 malformed probe 全部 fail closed
- [x] 保持 exact adopted groups TERM/KILL/reap、#47 evidence budget、#48 canonical diagnostic 与普通 command/control-exit zero-stderr 合同不变
- [x] 用真实 sshpass forkpty topology、detached Node launcher 与 actual default Edge channel factory 回归证明，并在任何 guest/VM effect 前停止
- [x] 串行运行 focused、lint、typecheck、Vitest、release、build/public、audit 与 diff-check
- [x] 完成独立 Standards/Spec review，记录结果，commit/push focused branch；不 merge/close #49

### Issue #49 验证计划

1. Distinct identities → verify：launcher PID 仅作为 owned detached PGID/cleanup authority；actual master PID 只来自严格 canonical check diagnostic，二者不被混称。
2. Bounded identity proof → verify：有界白名单 probe 只接受固定 pid/ppid/pgid/start/executable 字段；master 必须是 frozen launcher 的 exact direct child，PGID 只允许 launcher-led 或 master-led 闭集。
3. Before/after stability → verify：readiness check 两侧 launcher/master identity、ancestry 与 frozen socket dev/ino 完全一致；PID reuse、drift、disappearance 或 probe warning/error都拒绝。
4. Cleanup authority → verify：只有 launcher PGID 与完整 identity proof 后采用的 master-led PGID 可进入 owned group list；失败清理只向这些 exact groups 发送 TERM/KILL并全部等待，不直接 signal caller-controlled PID。
5. Real assembly → verify：真实 sshpass forkpty 与 detached Node launcher 都产生独立 master child/group；actual default control operation 与 Edge channel factory 成功 readiness/close，且不执行任何 guest/VM外部工作。
6. Isolation → verify：不运行 Tart、Edge、LaunchServices、candidate/evidence/deployment/production，不读取或修改 terminal #42 worktree。

### Issue #49 Progress Review

- canonical diagnostic 继续是 actual master PID 的唯一来源；launcher 与 master 的 pid/ppid/pgid/lstart/executable 都经固定 `/bin/ps`、1 秒 timeout、4 KiB buffer 与固定环境读取，只保留五个白名单字段，不序列化 argv、环境或 process table。
- 真实 `sshpass -e` regression 证明 forkpty master 是 launcher 的 exact direct child、但拥有 master-led distinct PGID；完整 proof 后才采用该 exact group，TERM/KILL/reap 同时覆盖 master 与 launcher groups。中断 harness regression 证明外层 cleanup owner 收到 TERM 后先关闭 active run/master/socket 再退出，零 orphan。
- 首轮独立 review 发现 final identity probe 后缺最后 launcher liveness check，以及 fake Node fixture 隐藏了真实 sshpass distinct-PGID；均先加 RED 再修复。
- 当前串行门禁通过：focused 25/25、10/10、28/28，lint、typecheck、Vitest 44 files / 428 tests、release 243 top-level / 490 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check`。全程未运行或修改 Tart VM、Edge/LaunchServices inventories、candidate/evidence/deployment/production 或 terminal #42 worktree。

### Issue #49 Final Review

- Spec 最终复审 ACCEPT / 0 findings：确认 final socket validation 后立即同步重验 launcher liveness，canonical diagnostic、五字段有界 identity、before/after socket 与 process proof、negative matrix、真实 topology 和 forbidden scope 全部闭合。
- Standards 最终复审 ACCEPT / 0 findings：确认真实 sshpass direct-child/distinct-PGID 边界、proof 后 exact group adoption、master → launcher 双组 TERM/KILL/reap、interruption cleanup 与无泄露 evidence 合同均符合仓库约束。

## GitHub Issue #51：把 canonical OpenSSH control exit 建模为唯一 owned close transition

- [x] 以 focused RED 锁定 LF/CRLF `Exit request sent.` acknowledgement 与全部拒绝变体
- [x] 仅在 `control-exit` phase 实现严格、定界、phase-specific result normalization
- [x] 用 frozen launcher/master ancestry、process groups 与 ControlPath identity 证明 expected master disappearance/empty exit 255
- [x] 保持 ordinary command、#48 readiness、#49 identity 与 #47 evidence/ordering fail-closed 合同不变
- [x] 添加真实 Node child 与 actual default Edge channel-factory close regressions，证明无 process/socket/timer/child survivor
- [x] 串行运行 focused、lint、typecheck、Vitest/release、build/public、audit 与 diff-check
- [x] 完成独立 Standards/Spec 双轴 review，提交并推送；不 merge/close #51

### Issue #51 验证计划

1. Control-exit RED/GREEN → verify：只接受 exit 0、signal null、stdout empty、无 lifecycle/termination failure且 stderr 精确为单行 LF/CRLF acknowledgement；空值、前后缀、多行、控制字节、溢出、nonzero、signal、timeout 一律失败。
2. Owned close transition → verify：ack 前重验 frozen launcher/master identity、direct ancestry、两个 exact process group 与 socket inode；ack 后只把 exact owned master 的零输出正常消失或 exit 255 收敛为 `control-master-close` 成功，所有 survivor/probe/socket/cleanup 异常失败。
3. Regression isolation → verify：ordinary remote/control-check 的 stderr/255/channel-loss分类不变，#47 phase evidence 与 primary-before-cleanup 顺序不变，不扩大 serializer 或公开 result shape。
4. Real assembly → verify：真实 Node child 的 distinct sshpass-style launcher/master topology 及 actual default Edge factory 都完成 canonical close，并留下零 process group、socket、timer 或 child。
5. Repository gates → verify：focused、lint/typecheck、44-file Vitest、完整 release、build/public、audit、diff-check 与双轴 independent review 全部通过。
6. Forbidden scope → verify：不运行/查看/修改任何 Tart VM，不触碰 Edge/LaunchServices inventory、candidate/evidence/deployment/production，也不修改 #50 guest baseline 语义。

### Issue #51 Progress Review

- control `exit` 现在只接受 exit 0、signal null、stdout empty、无 timeout/cancellation/termination/lifecycle record，且 stderr 为唯一有界 LF/CRLF `Exit request sent.` 行；empty、warning、prefix/suffix、duplicate、ANSI/control、overflow、nonzero、signal 及所有 lifecycle variants 均 fail closed。
- close 在 acknowledgement 前重验 frozen launcher/master identity、direct ancestry、exact process groups、control root 与 socket inode，并在最后 identity probe 后立即再次验证 launcher liveness、root 与 socket；ack 后仅把 exact owned master 的 empty exit 0/255 加上无 survivor 的完整 lifecycle closure 归一为成功。
- 真实 Node child 覆盖 empty exit 255 与 distinct sshpass-style launcher/master topology；actual default Edge factory 沿 production channel assembly 完成 canonical close，未进入 guest/VM 外部路径。
- 独立 review 两轮 finding 均以 RED→GREEN 闭合：最终 pre-exit probe race，以及 timeout/cancelled/non-null lifecycle record 的误接受。

### Issue #51 Final Review

- Standards 最终复审 ACCEPT / 0 findings；Spec 最终复审 ACCEPT / 0 findings，均绑定 review diff `5a38cd18ba1e0404aab57dd1b2ecf0c8e1b5a29792291d706a95709640932c58`。
- 最终验证通过：focused 33/33、real child 12/12、actual Edge/default transport 28/28、lint、typecheck、Vitest 44 files / 428 tests、release 253 top-level / 500 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check`。
- 全程未运行、查看、修改、删除或复用 Tart VM，未触碰 Edge/LaunchServices inventory、candidate/evidence/deployment/production 或 #50 guest baseline；本任务只 commit/push focused branch，不 merge/close #51。

## GitHub Issue #50：为 Edge Tart guest-baseline 前置条件提供有界稳定 checkpoint

- [x] 为每个现有 baseline 前置条件分配唯一、稳定、固定 allowlist 的 checkpoint，并保持成功 JSON bytes 不变
- [x] 在 production result mapping 中只接受 exact 单行 checkpoint failure；unknown/duplicate/reordered/malformed/oversized/warning-mixed/contradictory 一律去内容化后 fail closed
- [x] 用 RED/GREEN 覆盖全部 prerequisite/checkpoint、成功兼容及默认 production CLI schema-v1 传播
- [x] 串行通过 focused、lint、typecheck、完整 Vitest/release、build/public、audit 与 diff-check
- [x] 完成独立 Standards / Spec 双轴复审，commit/push focused branch；不 merge/close #50

### Issue #50 验证计划

1. Fixed guest transaction -> verify：继续只生成一个固定 `guest-baseline` command、一个 SSH channel；每个断言失败只输出一条固定 schema-v1 checkpoint line，成功 stdout 仍为既有 exact JSON line且 stderr 为空。
2. Closed result mapping -> verify：仅接受固定 nonzero/exit/checkpoint 组合；任何未知 bytes、额外行、重复或重排字段、stderr warning、oversize、signal、passed/failure 矛盾均映射为无 guest 内容的 stable invalid-output failure。
3. Prerequisite coverage -> verify：admin username/UID、arm64、exact macOS/build、run/final path absence、run-root containment、ownership binding、LS=0、每个 ancestor setup、run-root mkdir 与 ownership marker write 均有唯一 checkpoint 与 focused regression。
4. Production propagation -> verify：真实 Node child 通过既有 external-effect seam 将一个 distinct checkpoint failure 送入默认 production assembly，schema-v1 error graph 保留 `guest-baseline`/stable code，且不会到达 upload、Edge、LaunchServices mutation、VM、candidate/evidence/deployment/production。
5. Isolation -> verify：本 Issue 不触碰 `tart-ssh-control.mjs` close semantics，不运行或读取任何 Tart VM/terminal guest，不改变 Edge/LaunchServices inventory及 release evidence。

### Issue #50 Progress Review

- 37 个 existing prerequisite 现在各有唯一固定 checkpoint；guest 失败线只允许 exact `schemaVersion:1` 单行与 exit 86，成功 stdout 继续逐字节保持既有 admin/501/arm64/macOS 15.6/24G84/LS=0 JSON。
- production classifier 同时绑定 status、exit、signal、stderr 与底层 `REMOTE_EXIT`；known failure 只保留 stable code，unknown/duplicate/reordered/malformed/oversized/warning-mixed/contradictory 去除 guest stdout/stderr后以 `GUEST_BASELINE_OUTPUT_INVALID` fail closed，既有 bounded lifecycle/cleanup graph 继续保留。
- 首轮 Standards review 发现 probe、mkdir 或 marker redirection 自带 stderr 时会把 distinct checkpoint 降级为 generic invalid。新增 actual generated-zsh RED 后，将每个 guarded diagnostic 定向 `/dev/null`，marker 在可失败 stdout redirection 之前绑定 stderr；probe/create/marker 三类均 GREEN。
- Standards final review 的第二轮 P1/P2 指出旧 CLI harness 在 `establishHostOwnership` 内直接调用 classifier，且成功 byte test 只回喂常量。现已让 default operations 对象保留真实 `assertInitialGuest → channel.run → classifyGuestBaselineResult`，只替换既有 operation seams，并用一次 baseline/一次 cleanup 计数阻止 upload/Edge/VM；无故障 generated-zsh 也真实 exit 0、stderr empty、stdout 与旧成功行逐字节一致。
- P1/P2 修复后的最终串行门禁为 focused Edge+CLI 41/41、lint、typecheck、Vitest 44 files / 428 tests、release 249 top-level / 496 total、build/public verifier、audit 0 与 diff-check；无故障与三类失败 generated-zsh child 均使用基于实测耗时的 10 秒独立 stop bound。

### Issue #50 Final Review

- Final Standards 对 frozen diff `259d511a24e5b4fbdd8a0ab1ca84ec7010daaa178076bb32beb282cf23571d04` 返回 ACCEPT / 0 findings；确认 P1 production wiring、P2 generated-zsh success bytes、fail-closed protocol、ownership/cleanup 与 scope 均闭合。
- Final Spec 对同一 frozen diff 返回 ACCEPT / 0 findings；逐项确认 37 个 checkpoint、closed classifier、invalid matrix、schema-v1 production propagation、#47 bounded graph/order与全部 forbidden scope。
- 最终范围只含 guest-baseline script/result mapping、Edge focused/CLI regressions与必要任务账本；不 merge/close #50，不触碰 `tart-ssh-control.mjs` close semantics，不运行或修改 Tart/Edge/LaunchServices/inventory/candidate/evidence/deployment/production。

## GitHub Issue #52：诊断固定 Sequoia Tart base 的预存 Edge LaunchServices registrations

- [x] 先以 focused RED 锁定固定、只读、一次性 schema-v1 LaunchServices diagnostic transaction 与全部 fail-closed 拒绝面
- [x] GREEN 实现唯一 production CLI：闭集 plan、exact one guest command、bounded raw hash/bytes、allowlisted registration/path/plist/signature identity 与 planning-only conclusion
- [x] 证明 SSH/control/host root 生命周期有界，成功与失败均关闭 channel、清理 owned host state，不序列化命令、环境、凭据、任意进程表或无关路径
- [x] 串行运行 focused、lint、typecheck、完整 Vitest/release、build/public、audit 与 diff-check
- [x] 完成独立 Standards / Spec 双轴 review，修复 findings 后复审
- [x] 首次 clone 前冻结 clean exact main、raw OCI digest、Tart/Node/script/wrapper、全新 run/VM/log、历史 VM stopped、锁/进程/端口/生产只读 preflight
- [x] 严格一次 clone、一次 start、一次 production CLI attempt、一次 stop；transport 失败前未进入 guest diagnostic transaction，terminal 后永久保留新 VM，reap owned resources 并发布 Issue evidence
- [x] 只给 base-attributable / stale-nonexistent / ambiguous-unknown planning conclusion；不修改 #42、PLAN、candidate/evidence/deployment/production
- [x] commit/push focused branch；不 merge/close #52

### Issue #52 验证计划

1. Closed transaction -> verify：生成命令固定且无 caller shell/code seam；query 前后只记录 allowlisted Edge/lsregister process counts，恰好一次 `lsregister -dump`，无 open/launch/register/unregister/reset/gc/install/copy/move/delete/filesystem mutation。
2. Bounded result -> verify：仅接受单行 schema-v1 JSON、固定 keys/order、有限 rows/bytes；raw response 只保留 SHA-256 与 byte count，unknown/duplicate/conflict/malformed/symlink/overflow/warning-mixed/control-byte 一律 `ambiguous-unknown` 或 protocol failure，不泄露 raw query。
3. Registration identity -> verify：每项只保留 canonical allowlisted bundle path、bundle identifier、exact version/build、domain/source available/unavailable、bundle/parent devino、Info.plist 与 exact Microsoft Team/signature status；existent base-owned rows与 stale targets可区分，mixed/unsupported结果保持 unknown。
4. Lifecycle -> verify：host root exclusive identity、Tart guest resolution、SSH control root/socket与 exact channel close均有界；primary failure先于 channel/host cleanup，成功/失败都无 owned process/socket/timer/root survivor。
5. Repository gates -> verify：focused、lint/typecheck、44-file Vitest、完整 release、build/public、audit、diff-check与独立 Standards/Spec review全部通过。
6. Authority isolation -> verify：全新 exact-digest VM在 clone前不存在；只 clone/start/CLI/stop各一次；不访问任何 #41/#42 terminal VM，不触碰 host Edge inventory、candidate/evidence/deployment/production；terminal VM stopped并永久保留。

### Issue #52 代码闭包与最终审查

- 固定 guest transaction 只运行一次 `lsregister -dump`，独立拒绝 query stderr、重复/冲突字段、control bytes、warning/error 混入、unknown keys、非 canonical/symlink path 与 overflow；raw response 仅保留 byte count / SHA-256。existent row 绑定 canonical ancestor、bundle/parent dev/ino、Info.plist、Microsoft Team/signature、domain 与 pre-existing baseline source；stale row 保持 source unavailable；mixed/unsupported 闭合为空 rows / `ambiguous-unknown`。
- host preparation 以 exclusive root/marker、frozen known_hosts descriptor/inode/hash 与 Tart IP 绑定；channel 使用既有 owned control-master，成功/失败均 canonical close，再 quarantine/revalidate exact known_hosts inode 后删除，拒绝 replacement/unexpected child 时保留 marker而不删除无主路径。
- Standards / Spec 对 authority 前冻结 diff `c54025180539decba742fd34f78f9b7cc1038c8fcc41a5ceb3696e6374adecc9` 均最终 ACCEPT / 0 findings。复审前 findings 已以 RED/GREEN 关闭：Plist 单尾换行、codesign bounded framing、known_hosts cleanup pathname race，以及 exact 8192-byte signature detail transport boundary。
- 最终代码门禁为 lint、typecheck、focused 57/57、真实 child 12/12、Vitest 44 files / 428 tests、release 276 top-level / 523 total、production build/public verifier、audit 0 vulnerabilities 与 `git diff --check` 全通过。

### Issue #52 一次性 authority 终态

- clone 前 run `issue52-20260723t150045z`、VM `icon-issue52-edge-ls-sequoia-20260723T150045Z`、全部日志、host/control roots 均不存在；14 个历史 VM 全 stopped，相关进程为 0、Tart tmp 为空。HEAD / live `origin/main` 精确为 `5bff8d859b8d91e340118254fb49fd4619189a77`；匿名 raw OCI manifest 为 33,442 bytes / exact `cc94d6e13e4b2a730b5fd35384212cba7ec9f6b5e4e4973472676858b319408e`；Tart 2.32.1、Node/module/wrapper SHA-256 分别为 `5d9d3872911e2340a43b707962e68143de8a4e8d54628845c0c4f2de1fb7cd5c` / `6f80dff62b510d68b899aa5211844f932551678a5ce6a398160d3574f97d054b` / `31ad2fd06e03127ed91bd5c7b3472331e0092d019ed0477591e2aa90fc1cee7b`。
- authority 只执行一次 exact-digest clone、一次 no-graphics start、一次 production CLI、一次 stop，无 retry/rotation/workaround/第二 guest command。clone/run/stop 均 exit 0，唯一 CLI exit 1；stdout 0 bytes / `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`，stderr 490 bytes / `f2268f7d6191e89748b253f5645096f61befe038062f5d5bbf3fed113d1e38a3`。
- bounded error graph 只有 `control-master` 的 `SSH_CHANNEL_LOST`：exit 255、signal null、stdout/stderr 均为空。没有生成 schema-v1 diagnostic result，因此本轮没有观测 registration count/path/identity/provenance，也不能判定固定 base 是否违反 #42 的 zero-registration prerequisite。唯一诚实 planning conclusion 为 `ambiguous-unknown`（transport/lifecycle failure）；Issue #52 整体 NOT ACCEPTED。
- terminal 后新 VM 与全部 15 个 Tart entries 均 stopped；新 VM 永久保留且不得重启、检查、修改、删除或复用。相关 Tart/QEMU/sshpass/diagnostic 进程为 0，exact host/control roots 不存在，日志无 open owner；未访问或修改任何 #41/#42 terminal VM，未触碰 host Edge inventory、candidate/evidence/deployment/production、PLAN、#42 或公共 MVP 合同。
- 终态证据已发布并 live round-trip 验证：`https://github.com/nardinmarcus/icon/issues/52#issuecomment-5060006907`。任何 successor 必须另开 task、重新 review 并使用 brand-new VM；不得用本 terminal VM 调查 transport failure。

### Issue #52 Final Review

- Final Standards 对 authority 终态 frozen diff `3c5481b399d3742e8f41f4b02de28f35981037b074783379c3a928fe9c53f691` 返回 ACCEPT / 0 findings；确认账本精确区分唯一 production CLI attempt 与从未进入的 guest diagnostic transaction，全部 terminal hash、14→15 stopped entries、process/root closure、VM preservation 与 `ambiguous-unknown` 结论一致。
- Final Spec/ledger 对同一 frozen diff 返回 ACCEPT / 0 findings；确认 terminal ledger 与 live comment `5060006907` 一致，没有把 `control-master` exit 255 / empty output 冒充 readiness 根因或 base/guest 环境事实，没有声称 Issue #52 完成/可关闭，也没有修改 #42、PLAN 或公共 MVP 合同。

## GitHub Issue #54：移除 automated/browser finalization 测试的时序竞态

- [x] 在 browser + Edge diagnostic 默认并发下复现现有 `candidate-reverify` RED
- [x] 以候选 automated `run.json` 的 exact `status: "passed"` 替换任意 30 ms pending 断言
- [x] 对 missing、malformed、wrong-candidate、unexpected-status 与 timeout 提供有界、可诊断失败
- [x] 重复运行默认并发 focused tests，证明稳定 `evidence-finalize` GREEN
- [x] 运行 lint、typecheck、Vitest、完整 release、build/public、audit 与 diff-check
- [x] 完成独立 Standards / Spec 双轴 fixed-point review

### Issue #54 验证计划

1. RED reproduction → verify：未修改测试在 browser + Edge diagnostic 默认多文件并发下至少一次得到预期外的 `candidate-reverify`。
2. Deterministic milestone → verify：释放最后 automated step 后，仅当当前 candidate 的 `tasks/release-evidence/records/automated/<candidate-hash>/run.json` 是合法 JSON、exact candidateId 且 `status: "passed"` 时才释放 browser postflight。
3. Bounded failure → verify：等待设固定 deadline，missing 只在 deadline 前重试；malformed、wrong candidate 与非 running/passed 状态立即给出不含任意文件内容的明确错误，timeout 报最后安全状态。
4. Parallel GREEN → verify：browser 与 Edge diagnostic 两个 test files 以 Node 默认文件并发重复运行，无 `candidate-reverify` 漂移且目标断言稳定为 `evidence-finalize`。
5. Scope → verify：只修改 test seam 与直接任务/经验账本；不改 production runner/classification，不运行或访问 Tart/VM/candidate/evidence/deployment/production。

### Issue #54 Progress Review

- 独立基线诊断已捕获精确 RED：browser + Edge diagnostic 默认文件并发为 37/38，目标测试漂移到 `candidate-reverify`；同一组合串行为 38/38。本 worktree 的未修改基线额外施压 20 次均为 38/38，说明缺陷负载敏感；没有把依赖缺失或无关 fixture failure 计作 RED。
- 新 test-only milestone 解析 exact candidate hash 对应的 automated `run.json`；missing/running 只在 5 秒 deadline 内轮询，只有 schema v1、exact candidateId、`status: "passed"` 才继续。malformed JSON/schema、candidate mismatch、failed/其他 terminal 状态立即给出不反射原始或 status bytes 的固定诊断。
- 目标测试在释放最后 automated step 后等待 persisted passed milestone，再释放 browser postflight，因此确定性进入 `evidence-finalize`。新增合同先以 `waitForAutomatedRunPassed is not defined` 得到 10/10 RED，随后 focused 10/10 GREEN；首轮 browser + Edge diagnostic 默认并发重复 12 次，每次 47/47、0 fail。
- Standards 首轮 review 的 P1 指出 milestone 拒绝会在 `hold.release()` 前退出并悬挂 browser writer；P2 指出未知 status 被任意插值、可泄露超长/多行持久化内容。两项均先加 RED，再以一个 test-only coordinator 在 `finally` 恰好释放一次 hold、`allSettled` 等待两个 writer，并将 status 收敛为 running/passed/failed/unsupported 固定诊断；review-fix focused 为 12/12，默认并发再重复 8 次，每次 49/49、0 fail。
- review-fix 全量门禁通过：lint、typecheck、Vitest 44 files / 428 tests、release 单文件并发安全模式最终 280 top-level / 534 total、build/public verifier、audit 0 与 diff-check。一次 full default-parallel release 的目标 browser test 仍通过，但三个既有 real process-group fixtures 因相互干扰失败；按仓库既有 lesson 以 `--test-concurrency=1` 重跑完整 release。review-fix serial release 首次有一项瞬态 failure，立即用同一零变更命令重跑为 534/534；未把无关或瞬态失败隐藏为 #54 成果。
- 最终范围只有 `tests/release/browser-release-evidence.test.mjs` 与直接 todo/lesson 账本；production runner/classification、Tart/VM、candidate/evidence、deployment/production 均未访问或修改。

### Issue #54 Final Review

- Spec 对冻结 diff `d9af62dbd63fdc07fe9c502e8fee87ffd131e67ae911d7b0dc69b7998148c945` 返回 ACCEPT / 0 findings；确认 deterministic candidate-bound passed milestone、有界固定诊断、default-parallel proof 与 forbidden scope 全部满足 Issue #54。
- Standards 对同一冻结 diff 返回 ACCEPT / 0 findings；确认 P1 failure path 在 `finally` 释放 hold 并 `allSettled` 两个 writer，P2 未反射任意 persisted status，且三文件全部 hunk 无 documented-standard violation 或 Fowler smell finding。
## GitHub Issue #53：在单一 OpenSSH control-master 内留存有界 readiness milestone

- [x] RED：锁定五个闭合 milestone、empty exit 255、overflow、unknown/warning-mixed、duplicate/order 与 privacy 拒绝面
- [x] GREEN：在原 production master 的有界 stderr stream 内解析，不启动第二 SSH/guest command
- [x] 在 control socket 前绑定 sshpass launcher 与 actual `/usr/bin/ssh` direct child 的 executable/ancestry/PID/PGID/lifecycle
- [x] 仅保留 milestone identity、bounded byte count 与 SHA-256；raw debug/argv/credential/env/path/inventory 全部不持久化
- [x] 保持现有 phase/error graph、host-key/timeout/cleanup 与 terminal VM 合同，未证明 milestone 不推断 exit 255 根因
- [x] 串行运行 focused unit/real-child、lint/typecheck、Vitest、完整 release、build/public、audit 与 diff-check
- [ ] 以初始 exact base `a3eac483dbb25693c4991bf4e550cc7210201b3a` 开发并重放到最终 exact base `b8fb2ff062e31115202cb79d2fa005f4c293b35b`，完成独立 Standards / Spec fixed-point review
- [ ] 单一 focused commit 并只 push `codex/issue-53-control-master-milestones`；不 merge/close Issue

### Issue #53 验证计划

1. Streaming protocol → verify：分块/CRLF 输入只产生闭合 milestone + byteCount/hash；unknown、warning、duplicate、conflict、overflow 均 fail closed 为 unknown，且不返回 raw line。
2. Pre-socket ownership → verify：先冻结 launcher 和 actual SSH child 的 exact identity/direct ancestry/PGID，再允许 socket/control-check；child replacement 或 socket-before-auth 均失败。
3. Terminal evidence → verify：empty exit 255 只记录 unknown + empty SHA，不推断连接/认证根因；已证明 milestone 精确区分 environment/auth 边界与 launcher/control lifecycle。
4. Privacy → verify：schema-v1 与 JSON 深搜均不包含 raw diagnostics、host/path/argv/password/env 或无关 process 数据。
5. Production seam → verify：#52 的 default control-master 仅增加本地 diagnostic stream，仍是单一 master/control socket/guest command；本 Issue 不运行 Tart/VM/authority/candidate/evidence/deploy/production。

### Issue #53 Progress Review

- TDD 先锁定闭合的五项 milestone、分块/CRLF、每个 pre-readiness 边界、empty exit 255、overflow、unknown/warning、duplicate/order、socket-before-auth、child replacement、serializer 交叉字段约束与 privacy；production seam 仍只在既有 control-master 的 stderr stream 上工作，没有新增 SSH、guest command、retry、fallback 或 transport。
- control-master 先冻结 sshpass launcher，再以 direct-child executable/ancestry/PID/PGID/lifecycle 证明 actual `/usr/bin/ssh`；只有 exact child 与认证 milestone 均持续成立才接受 socket。replacement、missing/ambiguous child、socket-before-auth、unknown line、warning、重复/乱序与 overflow 均收敛为 unknown，exit 255 不被解释为具体根因。
- durable serializer 只允许 schema、classification、闭合 milestone identity、bounded byte count 与 SHA-256，并验证 classification/cardinality 及 empty digest 关系；raw OpenSSH debug、argv、credential、environment、path、inventory 与无关 process 数据不进入结果。exact host OpenSSH 10.2p1 的脱敏 transcript 已作为成功合同测试，production master 同时禁用可选 IdentityAgent/IdentityFile 发现。
- review 前 focused 全绿：milestone 12/12、real-child 13/13、control 33/33、Edge diagnostic 18/18；lint、typecheck、Vitest 44 files / 428 tests、build/public verifier、audit 0、diff-check 与 orphan scan 通过。完整 serial release 首轮为 546/548；精简 reporter 零 failure，随后同一零代码变更命令得到 548/548，未把首轮失败隐藏为通过。首次 audit 请求遇到 registry TLS transport failure，独立重跑同一命令得到 0 vulnerabilities。
- 实现从初始 exact base `a3eac483dbb25693c4991bf4e550cc7210201b3a` 无损 rebase 到包含 #54 的 exact `origin/main` `b8fb2ff062e31115202cb79d2fa005f4c293b35b`；冲突仅为 todo/lesson 账本并保留两项内容。未运行或访问 Tart/VM/authority、未创建 candidate/evidence、未 deploy 或修改 production。
- 首轮 Final Spec 与 Standards 对 frozen diff `56c7c0129d23af6098833bbaf9f417db84cb4295168a8cecef6c44adb498f63a` 各返回同一 P1：identity/ancestry/PGID drift 与首次 socket-before-auth 没有始终降级为 unknown，且 post-socket/control-check/PID/identity 失败可能丢失 diagnostic。新增 replacement、parent/PGID/executable drift、socket-then-exit、missing child、control-check PID/adapter/diagnostic 与 post-socket replacement RED，初始为 11/15、4 fail。
- 修复为 parser 单一 `failClosed()`：在 finish 前后都可原子降级 unknown，撤销未被最终 provenance 支持的 socket milestone，并让全部 provenance/control-check/post-socket terminal path 带同一 bounded diagnostic；control adapter 的任意错误文字不反射。真实子进程 fixture 明确先发布 diagnostic 再创建 socket。review-fix focused 为 milestone 16/16（另重复 10 次稳定）、real-child 13/13、control 33/33、Edge diagnostic 18/18。
- review-fix 全量门禁通过：lint、typecheck、Vitest 44 files / 428 tests、serial release 最终 552/552、build/public verifier、audit 0、diff-check 与 orphan scan。最后一次 serial release 首轮只有既有 real master close-timeout fixture 为 551/552，同一零代码变更命令重跑为 552/552；该瞬态失败没有被隐藏。
- 第二轮 Spec/Standards 复审对 frozen diff `1956814c316cb5fba338aba9a979e8d8d8b7d672a3d52ce75d96fac2b76f589b` 指出 parser 在 socket 后、control check 前过早 finish，因此 late warning/unknown/overflow 会被忽略；Spec 另指出 socket read 与首次 launcher assertion 间退出会绕过 diagnostic。新增 control-check 期间 late warning/unknown/overflow（含 exact bounded byte count/hash）与首个 post-socket assertion exit RED，初始为 16/18、2 fail。
- 第二轮修复让 parser 在 control-check、PID/identity 与最终 socket proof 全部完成前保持 live，只在 readiness 返回前最终封口；任何 late invalid/overflow 都降级 unknown、撤销 socket milestone并保留更新后的 bounded byte count/hash。全部 socket reads 与首次 post-socket assertion 均进入 fail-closed phase result。最终 focused 为 milestone 18/18、real-child 13/13、control 33/33、Edge diagnostic 18/18；lint/typecheck、Vitest 428/428、serial release 554/554、build/public verifier、audit 0 通过。
- 第三轮 Spec 对 frozen diff `e603c07bb9cf18adc75a9394a739cfde2367ca25dcca32ef154846a3816dbc20` 返回 ACCEPT / 0 findings；Standards 发现唯一 P1：readiness seal 后 master stderr 仍被 parser 消费但完全忽略，可能让 post-readiness warning/noncanonical close 假通过。新增 diagnostic-enabled post-readiness master stderr RED，初始 close `passed` 而预期 `failed`。
- close 修复保留 readiness complete 快照，同时让 seal 后任何新 master stderr 继续进入原 bounded hash、自动降级 unknown 并撤销 socket milestone；close 只持久化更新后的 byteCount/hash 和 milestone，无 raw line/path，并以固定 `SSH_CONTROL_MASTER_DIAGNOSTIC_INVALID` 失败。最终 milestone 19/19、real-child 13/13、control 33/33、Edge diagnostic 18/18、lint/typecheck、Vitest 428/428、serial release 555/555、build/public verifier 与 audit 0 通过。
- 第四轮 Spec 对 frozen diff `d9bd549487fb63b79afca0ea5bec3db5833103c500f792a5f93877907f1cca7b` 返回 ACCEPT / 0 findings；Standards 发现唯一 P1：readiness timeout 在 TERM/KILL 前冻结 phase diagnostic，清理期间晚到 stderr 虽进入 live parser，最终 phase result 仍保留旧 partial 摘要。新增 TERM 与 forced-KILL 两条 late-stderr RED，初始 milestone 为 19/21，均因实际 `partial` 而预期 `unknown` 失败。
- timeout 修复在有界 TERM/KILL/reap 完成后，从同一 privacy parser 刷新最终 diagnostic 到 phase terminal result；晚到字节更新 byteCount/hash、降级 unknown、撤销 socket milestone，且 raw stdout/stderr 仍为空。最终 milestone 21/21、real-child 13/13、control 33/33、Edge diagnostic 18/18、lint/typecheck、Vitest 44 files / 428 tests、serial release 557/557、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过；live `origin/main` 仍为 exact `b8fb2ff062e31115202cb79d2fa005f4c293b35b`。
- 第五轮 Spec 对 frozen diff `cccecc92a2010e76241d5187506dc7309b4a3d1a835ef6394b25535d57c7cb50` 返回 ACCEPT / 0 findings；Standards 确认 timeout P1 已关闭，但发现唯一新 P1：diagnostic mode 只接管 master stderr，stdout 仍无界累积并可能进入 phase/CLI error，违反 milestone-only bounded privacy 合同。新增 early-exit、readiness-timeout TERM、forced-KILL 与 post-readiness close 的 secret/newline/overflow stdout RED，初始 milestone 为 21/25、4 fail。
- stdout privacy 修复让 diagnostic-enabled master 只接受严格空 stdout；任意 stdout 字节均进入同一有界 byteCount/hash（最多 `maxBytes + 1`）、立即降级 unknown且不缓存 raw，并在 early-exit、timeout termination refresh 与 close 统一返回固定 `SSH_CONTROL_MASTER_STDOUT_INVALID`、空 stdout/stderr。non-diagnostic collector 保持原行为并由真实子进程合同覆盖。最终 milestone 25/25、real-child 13/13、control 33/33、Edge diagnostic 18/18、lint/typecheck、Vitest 44 files / 428 tests、serial release 561/561、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过。
- 第六轮 Spec 对 frozen diff `9ec5a2faaa7323025afe30de1ae0e434bd0c95243fa76a16556a955468abcea0` 发现一个 lifecycle P1：create catch 只对 timeout branded phase error 刷新 TERM/KILL 后的 terminal/output/termination/diagnostic，非 timeout 的 socket-before-auth、identity/control-check failure 仍持久化清理前摘要。Standards 独立发现 deadline P1：完整 auth bytes 与 socket 若在最后一次 poll sleep 内到达，旧 post-loop shortcut 会跳过 child/provenance/control-check revalidation，却添加 socket milestone并错误返回 before-auth unknown。新增非 timeout TERM、forced-KILL 与 deadline race RED，初始 milestone 为 25/28、3 fail。
- 第六轮修复让任意 branded SSH phase error 在有界 TERM/KILL/reap 后以 master 最终 terminal/output/termination/diagnostic 刷新，同时保留原 primary status/error code；control 合同同步证明最终态替换临时 control-check output。删除 deadline 后 socket shortcut，expiry 始终为 `SSH_CONTROL_READY_TIMEOUT`，parser fail closed且不添加未经完整 proof 的 socket milestone，也不运行 control operation。最终 milestone 28/28、control 33/33、Edge diagnostic 18/18、lint/typecheck、Vitest 44 files / 428 tests、serial release 564/564、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过。
- related gate 的 real-child 套件在聚合负载下两次命中既有 cleanup timing flake；独立 `/hunt` 探针确认 harness 会把偶发 cleanup `AggregateError` 规范化为无 `sshPhase` cause 的同名 fixed error（20 次中 1 次为 247-byte unbranded envelope，其余为 623-byte branded envelope），导致旧直接 cause 断言失败。零代码变更单文件重跑为 13/13；本 Issue 未修改该独立 fixture 问题，最终 authoritative release gate仍按仓库合同串行 564/564。
- 第七轮 Spec/Standards 对 frozen diff `167af77c86d60368cc11c88679f2d4ea7c8f27ae0961d8cabd7fae9a2c8ed7a2` 发现两个 P1：清理期晚到 stdout 会把既有 readiness timeout/identity/control-check primary 覆盖为 `SSH_CONTROL_MASTER_STDOUT_INVALID`；readiness deadline 只在 loop top 检查，进入一次迭代后的慢 identity/control-check/post-probe 可跨 deadline 后仍返回成功。新增 non-timeout TERM/KILL stdout、timeout TERM/KILL stdout primary preservation，以及 slow control-check crossing deadline RED；初始 milestone 为 26/31、5 fail。
- 第七轮修复只在 stdout 自身已成为 first primary 时使用固定 stdout error；既有 branded primary 在清理期 stdout 到达后保留原 phase/status/error code，仅刷新最终 bounded diagnostic 与 termination。单一 absolute readiness deadline 贯穿 socket read、child/launcher/master identity、control check 与 final return；control operation 接收剩余预算并由 bounded race 截止，所有跨 deadline path 均返回 timeout、fail closed且不保留 socket milestone。最终 milestone 31/31、real-child 13/13、control 33/33、Edge diagnostic 18/18、lint/typecheck、Vitest 44 files / 428 tests、serial release 567/567、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过。
- 第八轮 Spec/Standards 对 frozen diff `fc2f76eac96fe9a518bce19adf9b82b185abefcdfaa1f4e45e543daea2a55bfe` 共同发现 cleanup P1：readiness 外层 race 与默认 control check 使用相同剩余预算，外层 timer 可先赢并遗弃仍在 TERM/KILL/reap 的 owned `/usr/bin/ssh -O check`，随后提前拆 master/namespace。Standards 另发现 adapter P1：`runEdgeLaunchServicesDiagnostic` 把任何 failed `channel.close()` 压成 generic error，导致刷新后的 branded close diagnostic/termination 在 production CLI 前丢失。确定性 near-deadline real process RED 在 terminal return 时仍发现 control PID 存活；production CLI RED 不含 `control-master-close`/diagnostic graph。
- 第八轮修复在 absolute deadline 赢得 primary 后继续 await 已启动 control operation 的内部 bounded TERM/KILL/reap，再抛原 timeout并进入 master/namespace teardown；真实 detached TERM-ignoring control child 证明 terminal return 时 PID、socket/root writer 全部消失。CLI error module 提供只读 branded phase 判定，Edge adapter 只透传 1–16 个验证过的 branded close failures（多项为 bounded AggregateError），其他形状仍固定收敛；production CLI 回归证明 milestone、byteCount/hash、termination 保留且 raw warning/path 不出现。最终 milestone 32/32、real-child 13/13、control 33/33、Edge diagnostic 19/19、lint/typecheck、Vitest 44 files / 428 tests、serial release 569/569、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过。
- 第九轮复审确认第八轮 deadline cleanup P1 已关闭；Spec 对 frozen diff `2955152f2468bb3e86a5e2722ffa8eed6109666c38d9ce5e8df01748521d567c` 发现 adapter P1：只筛选 branded failures 会静默丢弃同一 close 中的 unbranded cleanup failures。Standards 独立发现 exact-identity P1：旧判定可借用 branded `cause`，且 adapter 直接透传可变外层 Error，使 borrowed cause 或事后篡改的 name/message/stack 越过信任边界。新增单一 mutated branded、三项 mixed 与 exact 16 项边界测试，初始 production CLI 为 0/3：分别泄露可变字段、丢第一项 unbranded并接受 borrowed cause、只保留 8/16 项。
- 第九轮修复以私有 WeakMap 把品牌绑定到 create 返回的 exact outer Error identity，并从冻结内部 phase evidence 重建不可变 canonical error；借用 cause 或篡改外层字段都不能成为证据。Edge close adapter 按原始顺序保留有界 1–16 项：exact branded 项规范重建，其他项映射为固定、无 stack、无原始内容的 `SSH_CONTROL_CLOSE_CLEANUP_FAILED`；多项聚合及 errors 数组冻结。focused RED→GREEN 为 3/3；相关 milestone 32/32、real-child 13/13、control 33/33、Edge diagnostic 21/21、lint/typecheck、Vitest 44 files / 428 tests、serial release 571/571、build/public verifier、audit 0、diff-check 全部通过。
- 第十轮 Spec 对 frozen diff `ee188faa1adb10dd1b7b6069dee71aa2c4510cb14c111d745bb189555af1c9ed` 返回 ACCEPT / 0 findings。Standards 确认全部既有 P1 已关闭，但发现唯一 deadline P1：post-socket `captureOwnedMasterIdentity` 的 catch 没有在构造 identity failure 前重验 absolute deadline；同步 identity probe 若跨 deadline 后 reject，会错误以 `SSH_PROCESS_IDENTITY_PROBE_FAILED` 取代 timeout primary。
- 确定性 post-socket probe RED 用同步 30 ms probe 跨过 15 ms readiness deadline 后 reject，初始精确得到 `SSH_PROCESS_IDENTITY_PROBE_FAILED`。最小修复只在该 catch 首行调用既有 `assertReadinessDeadline()`，使 deadline primary 与其 unknown bounded diagnostic 胜出且不反射 probe 错误文字。目标 1/1 GREEN；相关 milestone 33/33、real-child 13/13、control 33/33、Edge diagnostic 21/21、lint/typecheck、Vitest 44 files / 428 tests、serial release 572/572、build/public verifier与 audit 0 全部通过。
- 第十一轮 Spec 对 frozen diff `0baf08423cd22403e4e0d0035ff1ac927cabec3f93642f472ceeb9be9cc06764` 返回 ACCEPT / 0 findings。Standards 发现同一 deadline family 的两个剩余 P1：confirmed socket 与 final socket 后的 `assertOwnedMasterPid` catch 也未先重验 deadline；前置同步 socket/provenance 边界跨 deadline 后 launcher 恰好 settle 时，会让 `SSH_CONTROL_MASTER_EXIT` 抢占 timeout。
- 两个确定性 RED 分别在 child PID 第四、第五次读取时同步等待 30 ms 跨过 15 ms deadline再 settle，初始结果精确为 `SSH_CONTROL_MASTER_EXIT` / `SSH_CONTROL_MASTER_EXIT`。最小修复只在两个 catch 首行调用既有 `assertReadinessDeadline()`；两阶段现都保持 `SSH_CONTROL_READY_TIMEOUT`、timedOut 与 unknown bounded diagnostic。相关 milestone 34/34、real-child 13/13、control 33/33、Edge diagnostic 21/21、lint/typecheck、Vitest 44 files / 428 tests、serial release 573/573、build/public verifier与 audit 0 全部通过。
- 第十二轮 Standards 对 frozen diff `8f7310b2e4dde66a58abdaf7f1b27b7e6ee3999b947407091982a398d55e3bda` 返回 ACCEPT / 0 findings。Spec 发现同族唯一 P1：第一次 post-socket `assertOwnedMasterPid` 的成功路径可在同步 PID getter 内跨 deadline，但只有 catch 重验；随后 `preSocketProof` 缺失会以 `SSH_CONTROL_MASTER_CHILD_MISSING` 取代 timeout。
- 确定性 RED 让第一次 post-socket liveness PID read 同步等待 30 ms 跨过 15 ms deadline但保持 launcher存活，同时 child discovery 返回 ESRCH；初始精确得到 `SSH_CONTROL_MASTER_CHILD_MISSING`。最小修复在该 try/catch 后、进入 diagnostic/preSocketProof 分支前调用 `assertReadinessDeadline()`；现保持 timeout primary、unknown diagnostic、不含 socket milestone或 finder 原文。相关 milestone 35/35、real-child 13/13、control 33/33、Edge diagnostic 21/21、lint/typecheck、Vitest 44 files / 428 tests、serial release 574/574、build/public verifier与 audit 0 全部通过。
- 第十三轮 Standards 对 frozen diff `0a4a730a25994f52a82edbc0240df1a19e43ed36e33d7956855b76fe47f0a76c` 返回 ACCEPT / 0 findings。Spec 发现独立 privacy P1：diagnostic-mode 的 exact branded `control-exit` failure 仍保留 `ssh -O exit` 原始 stdout/stderr，经 close → Edge adapter → CLI serializer 泄露 secret host path；production CLI RED 精确包含 `/Users/admin/.ssh/private-control`。
- 修复让 diagnostic failed control-exit 在 brand 前绑定现有 master milestone summary；SSH evidence sanitizer 仅对该闭合 `control-exit` + valid diagnostic 组合清空 stdout/stderr，并生成固定 schema-v1 `opaque` byteCount/SHA-256，最多摄取 65,537 bytes。phase、stable code/message、exit/signal、termination、failure order 与非 diagnostic 行为保持不变；canonical rebuild 复用已验证 opaque summary，不重新引入 raw caller surface。actual channel close、Edge production CLI secret/path 与 65,537-byte boundary 三类 RED→GREEN。
- 第十三轮相关门禁为 CLI serializer 8/8、milestone 36/36、real-child 13/13、control 33/33、Edge diagnostic 22/22、lint/typecheck、Vitest 44 files / 428 tests、build/public verifier与 audit 0。serial release 首轮 576/577，唯一失败为已记录的 real master close-timeout fixture；同一零代码变更目标单测 1/1、随后同一完整串行命令 577/577，首轮失败未被隐藏。
- 第十四轮 Standards 对 frozen diff `067fc3edde2e1f2b7995927262b47ab6c98c6382eddc6267d5aae83869fa21d2` 发现 forged-summary P1：公开 `createSshPhaseError` 可同时传入 raw secret 与结构合法的 empty `outputDiagnostic`，旧 sanitizer 会信任伪造 summary。Spec 独立发现 raw-byte P1：summary 在 UTF-8 lossy decode/re-encode 后计算，使 `0xff`/`0xfe` 都折叠成 replacement character，且 multibyte truncation boundary 哈希的不是原始 byte prefix。
- forged-summary RED 以 70,000-byte raw stdout + secret path stderr 搭配 byteCount 0/empty SHA，初始错误接受伪造值；修复以模块私有 WeakSet 绑定 exact sanitized result 与 raw Buffer collector evidence。公开/raw create 路径始终从实际输出推导；只有内部 canonical rebuild 可按 exact identity复用冻结 summary，并由同一测试证明 canonical summary逐字段不变。
- production collector 直接从 stdout chunks 后接 stderr chunks 的原始 Buffer 计算，最多摄取 65,537 bytes，再把 WeakSet-branded fixed `opaque` summary带入 diagnostic control-exit brand；raw字符串仍为空。默认 production control operation 回归证明 `0xff`/`0xfe` 产生不同 exact SHA，且 65,536-byte prefix + 四字节 UTF-8字符只哈希其第一个原始字节。相关 CLI 8/8、milestone 38/38、real-child 13/13、control 33/33、Edge 22/22（合计 114/114）、lint/typecheck、Vitest 44 files / 428 tests、serial release 579/579、build/public verifier与 audit 0 全部通过。
- 第十五轮 Spec 对 frozen diff `30d32de5893d24b8d011549a6288f4425f17947f2e4c29fdf5325a5bf8dd2ba0` 返回 ACCEPT / 0 findings。Standards 发现两个 remaining integrity P1：独立 export 的 summary factory 仍允许 importer 为无关 bytes mint WeakSet-accepted summary再附到另一组 raw；公开 fallback 在 UTF-8 encode 前按 UTF-16 code units slice，65,536 ASCII + emoji 会哈希 lone surrogate replacement而非原始 byte prefix。
- 修复将 raw collector evidence 与完整 collected command-result identity 原子绑定在私有 WeakMap；专用 phase factory只接受该 exact result，取回其 raw Buffer summary并覆盖 caller提供的任何不相关 stdout/stderr。独立 summary不再可 mint/attach；普通 public create 也不能复用 collected summary，canonical rebuild仍只依赖 exact internal result identity。mismatched collected bytes / secret raw 回归证明最终 hash只对应 collected bytes且 secret/path不出现。
- 公开 fallback 先完整 UTF-8 encode，再执行 65,537-byte subarray；ASCII prefix + emoji 回归证明只哈希 emoji的第一个原始 byte。最终 CLI 10/10、milestone 38/38、real-child 13/13、control 33/33、Edge 22/22（合计 116/116）、lint/typecheck、Vitest 44 files / 428 tests、build/public verifier与 audit 0。serial release 首轮 580/581，唯一失败为既有 EPERM process-group timeout fixture；同一零代码变更目标单测 1/1、随后完整串行 581/581，首轮失败未被隐藏。

## GitHub Issue #55：在既有 SSH stream 内分类 post-host-key authentication boundary

- [x] RED：锁定闭合 authentication-boundary enum、exact OpenSSH/sshpass envelope、empty exit 255、rejection/exhaustion、成功与 fail-closed 拒绝面
- [x] GREEN：只扩展现有单一 control-master privacy parser 与 serializer，不增加连接、guest command、retry、fallback 或 alternate transport
- [x] 保持 exact launcher/master identity、absolute deadline、TERM/KILL/reap、raw-byte hash 与隐私边界
- [x] 增加 unit、real-child 与 production-adapter 回归，覆盖 chunk/CRLF、overflow、invalid UTF-8、warning/mixed/version drift、duplicate/conflict/order 与完整 cleanup
- [x] 串行运行 focused、lint、typecheck、Vitest、完整 release、build/public、audit、diff-check 与 orphan scan
- [ ] 完成独立 Standards / Spec fixed-point review；修复所有 finding 后复审
- [ ] commit/push focused branch；不 merge/close #55，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #55 验证计划

1. Closed boundary -> verify：summary 只增加一个闭合 enum，精确区分未证明 method attempt、已证明 method attempt 与明确 rejection/exhaustion；不声称 password submitted/accepted/rejected，除非 exact reviewed line sequence 本身证明。
2. Fail closed -> verify：unknown/mixed/version drift、duplicate/conflicting/out-of-order、overflow、invalid UTF-8 与 incomplete line 均输出 `unknown`，且不保留 raw line、prompt、credential、argv、env、path 或 inventory。
3. Single transport -> verify：production config 仍只有一个 sshpass/OpenSSH master、同一 control socket 与原 guest command；只读取原 stderr stream，不新增 probe/connection/command/retry。
4. Lifecycle -> verify：新分类不改变 child/ancestry/PID/PGID/identity、absolute deadline、control readiness、TERM/KILL/reap 与 close contracts；失败与成功均无 owned process/socket/timer survivor。
5. Repository gates -> verify：focused unit/real-child/adapter、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、orphan scan与双轴 review 全通过。
6. Forbidden scope -> verify：不访问任何 Tart VM，不运行 #52 authority，不触碰 release candidate/evidence、deployment、production、PLAN 或公共 MVP 合同。

### Issue #55 Progress Review

- TDD RED 先在现有 parser seam 锁定新增字段与 exact state matrix，focused 初始为 36/40；GREEN 只把两个原本宽松 neutral regex 收敛成闭合 post-host-key state machine，并在既有 schema-v1 summary 增加 `unproven | method-attempted | rejected-exhausted | authenticated | unknown`。`rejected-exhausted` 只在 method attempt、server continued-methods rejection、`No more authentication methods` 与 final Permission-denied 完整有序闭包成立；普通 method selection/rejection 不声称 exhaustion 或 credential submission。
- Serializer 要求显式 boundary，拒绝 missing/forged enum、complete/auth mismatch、无 host-key 的 attempt/rejection、unknown/terminal contradiction 与 impossible zero-byte/hash 组合；真实 raw bytes 仍只留 65,537-byte上限内的 byteCount/SHA-256，prompt、账号、host、path、password、argv、environment 与原始 debug line 均不进入 error graph。
- 两条真实 sshpass child fixture 分别以同一 control-master 的 method-attempted / rejected-exhausted terminal exit 255 证明 exact PID/PGID/reap 与零 survivor；production Edge CLI 回归证明新 boundary 通过原 adapter 保留，且未增加 SSH、guest command、probe、retry、fallback 或 alternate transport。
- 第一轮 Standards review 发现三个 P1：password attempt 与 publickey success 可被混合接受；对已产生的 empty snapshot 调用 `failClosed()` 未把 boundary 一并降为 unknown；公开结构可伪造 positive authentication boundary。三项均以独立 RED 复现，并按 exact method equality、原子 unknown/unknown invalidation、模块私有 WeakSet parser identity provenance 修复。`method-attempted` 与 `rejected-exhausted` 只接受 exact parser-produced identity，clone、改 hash 与任意结构伪造均被拒绝；`authenticated` 仍必须由既有 canonical authenticated milestone 交叉证明。
- 第二轮 Standards review 对 frozen diff `85f46f2dd1cb786060bd7be80e7cfd1320af9b63eeb467ef4a96f99d6c489450` 发现一个 remaining provenance P1：WeakSet 虽私有，但其 exported binder 仍允许 importer mint 任意 positive boundary。修复把完整 parser/state machine 与私有 add operation 收拢到 `open-ssh-control-diagnostic.mjs`；模块只导出两个 frozen vocabulary、parser constructor 与 non-mutating exact-identity predicate。direct import surface、frozen forgery、clone、Proxy 与 parser-output clone 回归证明没有 caller-supplied mint capability。
- review-fix focused serial 为 125/125；lint、typecheck、Vitest 44 files / 428 tests、完整 serial release 336 top-level / 590 total、production build/public verifier、audit 0、`git diff --check` 与 exact process orphan scan 全部通过。两次非串行 focused aggregate 各自出现一个不同的既有 real-child timing fixture 失败，随后同一 focused serial command 全绿；未把非串行失败隐去或冒充通过。未访问/运行 Tart VM 或 #52 authority，未触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

## GitHub Issue #56：为 unknown SSH authentication evidence 暴露有界失效原因

- [x] RED：锁定闭合 invalidation-reason enum、first-invalidating-boundary 规则、完整 parser/lifecycle 分类矩阵与 provenance/forgery/privacy 拒绝面
- [x] GREEN：只扩展现有单一 OpenSSH stream parser、control lifecycle 绑定与 CLI serializer，不增加连接、guest command、retry、fallback 或 alternate transport
- [x] 保持 raw byte hash/count、child/ancestry/PID/PGID、socket、absolute deadline、TERM/KILL/reap 与 cleanup 合同
- [x] 增加 unit、real-child 与 production-adapter 回归，覆盖 chunk/CRLF/multibyte、post-finish、clone/Proxy/frozen/forged/missing/contradictory字段和全部闭合 reason
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit、diff-check 与 exact orphan scan
- [x] 完成独立 Standards / Spec fixed-point review；修复所有 finding 后复审
- [ ] commit/push focused branch；不 merge/close #56，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #56 验证计划

1. Closed reason -> verify：`invalidationReason` 只在 classification/authenticationBoundary 均为 unknown 时出现且只能取闭合 enum；其余 summary 必须为 null。
2. Determinism -> verify：第一次使证据不再可证明的 parser/lifecycle boundary 永久胜出；之后 stream、cleanup 或 lifecycle 事件只能更新既有 byte count/hash，不能替换原因。
3. Provenance -> verify：stream reason 只由 parser state machine产生；外部 lifecycle 只经 parser-owned、无 caller reason 输入的 fail-closed path 绑定；模块不导出 reason mint/register/mark 能力，clone/Proxy/forgery均失败。
4. Privacy -> verify：serializer 只保留 enum identity 与现有 bounded summary；raw diagnostics、prompt、credential、argv、environment、path、offset、token 与 arbitrary process data 均不出现。
5. Lifecycle -> verify：新字段不改变 one-master/one-guest、identity/socket/deadline/termination/cleanup；成功和失败均无 owned process/socket/timer survivor。
6. Repository gates -> verify：focused serial、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、exact orphan scan与独立 Standards/Spec review全部通过。
7. Forbidden scope -> verify：不访问任何 Tart VM，不执行 #52 authority，不触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

### Issue #56 Progress Review

- RED 先以 43/49 锁定八项 closed enum、严格 first-invalidating-boundary、null/unknown cross-field 与 exact parser identity；GREEN 只在既有 parser summary 增加 `invalidationReason`，任何后续 bytes/lifecycle/cleanup 只更新 byteCount/hash，不能替换首因。
- `diagnostic-stream-invalid` 专门覆盖 byte/line/UTF-8/overflow 完整性；`incomplete-terminal-envelope` 只在终态已经进入 exhaustion 但缺少 final denial 的有序 envelope 使用，不把稳定的 method-attempted 边界误判为 invalid。
- 外部 process/socket/identity/deadline/cleanup 不接受 caller reason：既有 parser-owned `failClosed()` 无参数路径固定生成 `lifecycle-invalidated`；即使传入字符串也不能选择原因。模块只公开 frozen vocabulary、parser 与 non-mutating identity predicate，不公开 mint/register/mark/bind。
- serializer 要求非 null reason 只能出现在 exact parser-produced unknown/unknown summary；clone、Proxy、frozen copy、missing/unknown/contradictory reason 全部拒绝。complete/partial 与 empty unknown-unproven 精确携带 null。
- focused serial 初始 132/132、首轮 review-fix 后 133/133、Standards review-fix affected suite 106/106、Spec review-fix affected suite 108/108；真实 sshpass child 分别证明 incomplete terminal envelope，以及 readiness timeout 后 TERM/KILL/reap 刷新仍保留首个 lifecycle reason、更新 byte proof、无 raw bytes或 survivor。lint/typecheck、Vitest 44 files / 428 tests、Spec fixed-point serial release 352 top-level / 606 total、build/public verifier、audit 0、diff-check 与 exact orphan scan 全部通过。
- 全程未运行或访问 Tart/VM、#52 authority、release candidate/evidence、deployment 或 production；未修改 #52、PLAN 或公共 MVP 合同。
- Standards 首轮发现 real-child harness 对同一 scenario 重复 switch/nested ternary 的 P2；修复以一个 frozen closed config map 集中 topology、mode、diagnostics、timeout、expected error 与 phase preservation，并新增 unknown-scenario boundary regression。一次零代码变更 real-child 重跑关闭既有 socket-before-parser scheduling transient；首轮失败没有被隐藏。
- Final Standards 在首个 amended fixed point 发现 closed scenario map 可被 inherited property 命中（P2），以及 child fixture 仍重复分派新增 diagnostic mode（P3）。攻击性 RED 以 `__proto__`/`constructor` 复现 18/20；修复在每个 map lookup 使用 `Object.hasOwn`，把 child master behavior 收敛到 frozen `MASTER_MODES`，并锁定 `__proto__`/`constructor`/`toString` 在 harness 与 child dispatch 均先于 spawn/side effect fail closed。
- Final review-fix gate 中并行 `npm audit` 首次收到 registry quick-audit 400 / invalid-package-tree；`npm ls --all` 立即证明依赖树有效，随后无代码/lockfile变更的串行 audit 通过且为 0 vulnerabilities。未把 registry transient 计作通过或隐藏。
- Final Spec 在 Standards-accepted fixed point 发现两项验收证明缺口：harness 在 unknown/inherited scenario 拒绝前创建 root（P3），以及 reason tests 未显式覆盖 split multibyte 与 overlong line（P2）。root/control absence RED 为 20/24，修复把 `mkdirSync` 移到 own-property validation 后；parser 回归以分块 UTF-8 bytes 与 4,097-byte ASCII line 锁定 `diagnostic-stream-invalid`、精确 count/hash、首因不被后续 raw line 替换且 summary 不泄漏原文。
- Final Standards 与 Final Spec 在 code/test fixed point `50fc06d1a7b88d0f6c882982a456e768ecc44263` 均为 ACCEPT / 0 findings；前述 P2/P3 全部关闭。最终 ledger-only amend 后再由两轴显式确认 exact amended HEAD，不复用旧 verdict。

## GitHub Issue #57：为首个 unsupported OpenSSH diagnostic 添加有界指纹

- [x] RED：锁定 exact first unsupported raw-line fingerprint、LF/CRLF 原始终止字节、closed parser-stage/line-class、first-reason 与 privacy 合同
- [x] GREEN：只扩展现有 parser-produced summary 与 serializer/production adapter，不增加连接、guest command、retry、fallback 或 alternate transport
- [x] 证明 provenance/cardinality：unsupported-diagnostic 必须且只携带 exact parser-produced fingerprint；clone/Proxy/forgery/mutation/public export 全部 fail closed
- [x] 增加 parser、serializer、production-adapter、real-child 回归，覆盖 chunk、CRLF、multibyte/control、ambiguous prefix、deadline/TERM/KILL/reap 与 later stream hash refresh
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit、diff-check 与 exact orphan scan
- [x] 完成独立 Standards / Spec fixed-point review；修复全部 finding 后重跑门禁并复审
- [x] commit/push focused branch；不 merge/close #57，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #57 验证计划

1. Public seams -> verify：Issue 预先批准的 parser → CLI serializer → Edge production adapter → real-child 四个行为 seam 均以 RED/GREEN 覆盖，不测试私有实现细节。
2. Exact line identity -> verify：指纹只包含 schemaVersion、parserStage、lineClass、byteCount、sha256；byteCount/hash 取首个 unsupported 行的原始 bytes，LF 包含在内且 CRLF 保留 CR，不能由规范化文本重算。
3. Closed classification -> verify：stage 只取该行到达前已经证明的 parser 状态；lineClass 只按大小写敏感、无嵌套歧义的固定 ASCII prefix grammar 分类，控制字节/无效 UTF-8 继续归 diagnostic-stream-invalid。
4. First boundary -> verify：后续 unsupported/warning、finish 后 bytes、TERM/KILL/reap 与 lifecycle failClosed 不替换首个 fingerprint/reason；整体 stream byteCount/hash 仍按既有规则更新。
5. Provenance/cardinality -> verify：fingerprint 对 exact parser-produced unsupported-diagnostic 必须恰好一个，所有其他 reason/null/valid summary 必须无 fingerprint；clone、Proxy、forged fields/hash、mutation和 public mint/register path 均拒绝。
6. Repository gates -> verify：focused serial、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、exact orphan scan与独立 Standards/Spec review全部通过。
7. Forbidden scope -> verify：不访问 Tart/历史 VM，不运行 #52 authority，不触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

### Issue #57 Progress Review

- RED 以 49/56 起步：6 项为新增 vocabulary/fingerprint/stage/class/cardinality 合同 RED，另 1 项为既有 real-timer fixture 瞬态且未计入功能 RED。GREEN 只在既有 parser summary 增加 optional `unsupportedDiagnosticFingerprint`，并由既有 CLI serializer/Edge adapter 传递。
- 指纹固定为 schema v1 的 parserStage、lineClass、byteCount、sha256 五字段。只在 LF 完整终止的首个 unsupported 行产生；hash bytes 为原始 line bytes 加原始 LF，CRLF 保留 CR，不做 UTF-8 decode/re-encode 或文本规范化。invalid UTF-8、control、overlong、未终止 fragment 继续归 `diagnostic-stream-invalid` 且无 fingerprint。
- 所有 closed value 都有 production parser 可达证明：stage 为 pre-child/post-child/post-tcp/post-host-key/authentication-method/authenticated；class 为 debug1/debug2/debug3/banner/other。删除了对 unsupported 不可达的 post-finish 与 warning；banner 只接受 exact reviewed `SSH-2.0-...` ASCII grammar，大小写漂移、嵌套或 mixed prefix 归 other。
- exact parser summary identity 继续由模块私有 WeakSet 绑定；fingerprint 与 summary 均冻结，模块没有新增 mint/register/mark export。serializer 要求 exact own data-key closure、unsupported reason 与 fingerprint 一一对应，并拒绝 clone、Proxy、forged hash/field、mutation 及 valid/其他 reason 上的 extra fingerprint。
- real-child 证明 post-host-key unsupported exit 255 只暴露 bounded fingerprint；另一路证明后续 TERM/KILL cleanup bytes 只刷新整体 stream count/hash 而不替换首个 fingerprint/reason。double-TERM fixture 最初用 `.once` 导致第二个 owned-group TERM 恢复默认退出，已修成 persistent handler + private emitted flag，并以 2 次 TERM、单次 line、最终 KILL/reap/no survivor 回归锁定。
- 最终 focused serial 为 117/117；TAP 27,038 bytes / SHA-256 `4829074e78ac37ae4331bbd653baf376dba1a9c981d4a7d4aba5340c484dbd0e`。lint/typecheck 通过；Vitest 92 suites / 428/428；build/public verifier 通过；audit 0。double-TERM `.once` 回归的 option-first serial 为 612/614，失败 TAP 124,610 bytes / SHA-256 `2e84e3d7b94f383b51ee87059741ddaef977d3aa9b988f18ae9adfde3c179f98`，精确包含新/既有两项 TERM lifecycle failure；修复后完整 serial 首轮 614/615，唯一既有 EPERM process-group fixture 在返回边界尚未观察到 ESRCH，失败 TAP 123,725 bytes / SHA-256 `ddc42c72b386324135b44f8350ff49621fa172c32aee7682dcf5aa5cf6e2fd2a`。零代码 targeted 1/1 证明即时 ESRCH 与无 orphan，TAP 361 bytes / SHA-256 `02df978ee2c92d3cb47356179661b8c761112c09ba4814c3fe170a16cd79d844`；随后完整零变更 serial 为 615/615，TAP 123,104 bytes / SHA-256 `a94734da8f72af82d07ed55744598959126f47c230af900c02789fc4f1b121d5`。失败未被隐藏或当作通过。
- Standards 首轮唯一 P2 指出 direct double-TERM 回归以 pid file 充当 readiness，且任意 sleep 无法因果证明两次 TERM 都被 handler 吸收。RED 先因等待不存在的 causal ACK 为 0/1；修复为先安装 persistent handler，再发布 pid/diagnostic/exact `ready\n`，每次 TERM 追加 exact `1\n`/`2\n` ACK，测试严格等待 ready、首次 ACK+cleanup line、第二次 ACK、仍存活、SIGKILL close 与 ESRCH，并删除整个 temp root。review-fix focused 117/117，TAP 27,048 bytes / SHA-256 `199f7bbebcdbf35af4155091ee9bfab638237e8287677e9c4c60f608cc3d6613`。
- review-fix 完整 serial 首轮 614/615，唯一失败为既有 ready-success real-child 在 socket 先于父进程消费 auth diagnostic 时被瞬态观察，TAP 126,287 bytes / SHA-256 `3e5e2715ec2bdcc79243625c726a9ef0bfee52ed75f3fc4bd5c1d88f4b880b95`。零代码 targeted readiness 1/1，TAP 366 bytes / SHA-256 `4ac00dc61dc65c6e284a377eef471feb8ccd55d256e2ea78f59205448d96f840`；随后同一零变更 full serial 为 361 top-level / 615 total / 615 pass / 0 fail，TAP 123,132 bytes / SHA-256 `04ac8dd34ea9716947e90ebae994e39a9cf9aaf9e6e896b1cd9d50fc28e7ffdd`。最终 lint/typecheck、Vitest 92 suites / 428/428（JSON SHA-256 `7af76fed4b2a6254aadee212778a54061e76e4974b3741362fe3ec9d15b534f2`）、build/public verifier、audit 0、diff-check 与 orphan scan 全部通过；失败与重跑均保留证据，未当作成果。
- Final Spec 对首个 frozen diff 发现唯一 P2：旧 mixed-prefix 检测只识别行首或空格后的二级 prefix，方括号、圆括号或无分隔连接的 repeated/mixed prefix 可被误归为 debug/banner。新的 exact targeted RED 为 0/1，TAP SHA-256 `6d8dd3c48698666c542aaf135c5b1196bf460b651e0fd88b973188d047c6b516`；修复对整个 printable-ASCII line 计数所有 exact reviewed prefix occurrence，只在恆好一次且它是 leading grammar 时归 debug/banner，其余保守归 `other`。方括号、圆括号、concatenated、repeated-same 与 repeated-different 的 exact byteCount/hash/privacy GREEN 为 1/1，TAP SHA-256 `485ef06f5118bf7a47ca1065279d4a2a4e3c658f61fb2f5ab50d8f5b9e21c6f6`。
- Spec review-fix 终态门禁通过：focused serial 117/117，TAP 27,054 bytes / SHA-256 `762d4c46c54edab65045a096230f6c5cab8d2bfdc3b86c247dad47e47c6edab7`；lint/typecheck；Vitest 92 suites / 428/428，JSON SHA-256 `ae8f0e6ebb5072075ee0dcd80b71cf017373a63615099b816cb709cdda58fa06`；完整 serial release 361 top-level / 615 total / 615 pass / 0 fail，TAP 123,597 bytes / SHA-256 `db357d890a1b55195a2ad19b44cfaa3b8a28bb3906b24f6795a0027ea6baafe3`；build/public verifier、audit 0、diff-check 与 exact orphan scan。
- Spec 复审发现同族唯一剩余 P2：production leading-warning grammar 接受 exact `Warning:`，但发生次数计数器错误要求 `Warning: `，因此无空格的嵌入 warning 可漏过。no-space concatenated/bracketed/repeated 及 banner-embedded RED 为 0/1，TAP SHA-256 `ca4ef22bfa09eda9f4b616d6820aab3ecc3511c1cf34f03dfc26feb8c8454d24`；计数器与 production exact `Warning:` token 对齐后 final GREEN 1/1，TAP 351 bytes / SHA-256 `a17b32cfe3af4bb27ab154b9df393ee1b8799e20acfe16522acebe0588d0476b`，所有新样本继续断言 exact raw byteCount/hash 且 summary 不反射原文。
- Warning-token final gate：focused serial 117/117，TAP 27,029 bytes / SHA-256 `8a2e0a0d83b1e20edd6deba7ca8a7539c021fc1395362582d3cbbc4169aff38b`；lint/typecheck 通过。Vitest 首轮唯一失败是 `src/platforms/target-overrides.test.ts` 的 `isolates an enabled Dark patch to the Dark PNG`，在完整并发运行中经过 5,554ms 返回 runner `STACK_TRACE_ERROR`，结果为 92 suites / 427/428，JSON SHA-256 `d141d5c4e47941e55f855a6d7da7467335f8bfc1342f57986ac2d054f8bf454c`；该测试位于 iOS artifact rendering 而非 #57 parser/serializer/real-child 路径，耗时刚越过 Vitest 默认 5s bound。零代码 targeted 在 1,254ms 通过 1/1，log SHA-256 `33627945b70a6b8dcf475f6861291a102a67f634fb5e38ee2c8d11b7e6a5862a`；随后零变更完整 Vitest 为 92 suites / 428/428，JSON SHA-256 `cd64038efe0f6bc64f355c63c2fe27fde40698dd064c2bb06ac91fde4a230fb0`。完整 serial release 为 361 top-level / 615 total / 615 pass / 0 fail，TAP 123,602 bytes / SHA-256 `18e1b4da5a207831f3b5b27bd74d7eb3037b109e53d9e6ea802c4d96441ed24d`；build/public verifier、audit 0、diff-check 与 exact orphan scan 全部通过。首轮失败未被隐藏或当作通过。
- Final Standards 与 Final Spec 对 code/test frozen diff `ed0e3c0df99aefb82d52d050c31cdbb1857e9036a4679b9e365f3a04d4b3f35f` 均返回 ACCEPT / 0 findings。Standards 确认两个 prefix-family P2、causal TERM P2、raw-byte/privacy/provenance/cardinality 及全部 10 文件闭合；Spec 额外以 95 个 printable-ASCII offset × 5 个 production-exact secondary prefix × 4 个 primary shape 的 1,900/1,900 只读内存矩阵证明全部 mixed occurrence 保守归 `other`，同时 sole leading debug/banner 仍可达；#57 全部验收项闭合。
- 全程未运行或访问 Tart/VM、#52 authority、release candidate/evidence、deployment 或 production；未修改 #52、PLAN 或公共 MVP 合同。

## GitHub Issue #58：精确接受 OpenSSH 10.2p1 strict-KEX outgoing sequence reset diagnostic

- [x] RED：在已批准的 parser → serializer/adapter → real-child seams 锁定唯一 exact CRLF template 与全部 fail-closed 拒绝面
- [x] GREEN：只在 exact OpenSSH 10.2p1、post-host-key/pre-auth 状态接受 fixed outgoing seqnr 3；不暴露 raw/template enum，不推进 milestone/authenticationBoundary/success
- [x] 保留整体 raw byte count/hash、first-invalidating-boundary 与 later unsupported fingerprint handoff，以及 provenance/cardinality/identity/deadline/cleanup/one-master/one-command
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit、diff-check 与 exact orphan scan
- [ ] 完成独立 Standards / Spec fixed-point review；修复所有 finding 后重跑门禁并复审
- [ ] commit/push focused branch；不 merge/close #58，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #58 验证计划

1. Exact template -> verify：只接受 `debug1: ssh_packet_send2_wrapped: resetting send seqnr 3\r\n`，其 exact 58 bytes / SHA-256 与 Issue #52 fingerprint 一致；LF-only、read/incoming、其他数字、spacing/case/prefix/suffix/version drift 均 fail closed。
2. State/cardinality -> verify：必须已证明 child/TCP/host-key，且未进入 methods/attempt/authenticated；duplicate、out-of-stage、warning/unknown mixing 均 unknown，neutral line 不增加 milestone、authenticationBoundary 或 success。
3. Raw proof/handoff -> verify：线路只更新既有 overall byteCount/sha256；被接受行不产生 fingerprint，后续 unsupported 行成为精确首个 fingerprint，stage/class/bytes/hash 全部取后续行。
4. Provenance/privacy -> verify：不新增 public mint/register/enum/raw field；serializer/adapter 只传递既有 branded bounded summary，clone/Proxy/forgery 与 raw text 均不可达。
5. Lifecycle -> verify：real-child 仍只有单一 sshpass/OpenSSH control master 与单一 guest command；identity/ancestry/PGID/deadline/TERM/KILL/reap/cleanup 合同不变且零 survivor。
6. Repository gates -> verify：focused serial、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、exact orphan scan 与独立 Standards/Spec review 全通过。
7. Forbidden scope -> verify：不访问 Tart/历史 VM，不执行 #52 authority，不触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

### Issue #58 Progress Review

- TDD 先将 exact 58-byte CRLF / SHA-256 `ecc7b262f4b6e98b130d138ac0bd5f7decefbf7170a349656339d10266225071` 与 later-fingerprint handoff 锁定为 parser RED，再把同一行注入既有 method-attempted、rejected-exhausted 与 incomplete real-child lifecycle；初始 focused 为 81/86，精确 5 项能力 RED。
- GREEN 只在 parser 私有 closure 记录从 stream 本身证明的唯一 OpenSSH 10.2p1 client-version envelope 与 strict-KEX seen bit。唯一 exact outgoing seqnr 3 + CRLF 只在 child/TCP/host-key 已证明且 methods/auth 未开始时 neutral return；两项私有状态都不进入 summary/export/serializer。
- 拒绝矩阵覆盖 LF-only、seqnr 0/1/2/4/30、read/incoming reset、spacing/case/prefix/suffix drift、missing/duplicate/mixed/late version envelope、template duplicate、pre-child/post-child/post-TCP/auth-method/authenticated stage、warning/unknown mixing 与 invalid UTF-8/control bytes；全部 fail closed 且不泄漏 raw text。
- 被接受行只进入现有 overall byteCount/SHA-256，不增加 milestone/authenticationBoundary/fingerprint。后续 unsupported 行继续成为首个 fingerprint，并以自身 exact post-host-key/class/bytes/hash 交接；既有 parser-produced WeakSet provenance、serializer cardinality 与 lifecycle failClosed 不变。
- review 前自检新增 late-version replay 攻击：exact 10.2p1 version line 若只在 host-key 后出现，单靠 value/count 会错误授权 neutral template。targeted 以 0/1 RED 证明，随后新增私有 `clientVersionEnvelopeProven` 将版本证据绑定到其实际观察的 pre-TCP stage，并以 1/1 GREEN 关闭；该 bit 同样不序列化。
- Standards 首轮发现两项 P3：新增 named client-version grammar 使旧 neutral-list regex 变成 unreachable 重复定义，以及搬移 #58 ledger 时在 #56 history 留下无关空行。review-stage 最小修复删除旧 regex 与该空行，不改变 parser 行为或 Issue 历史内容。
- Fresh Spec 首轮发现一项 P1：`clientVersionEnvelopeProven` 允许在 child proof 之前到达的 exact version bytes 被后续 CHILD→TCP→host-key 转移追认。新单测以 pre-child version、后续 transport、post-child duplicate 与 post-host-key replay 三类 split 序列锁定；初始 0/1 RED，在版本证据条件增加已证明 `childObserved` 后 1/1 GREEN，milestone + real-child 87/87。pre-child bytes 从此永远不能成为后续 template 授权。
- Spec-fix 最终门禁通过：focused serial 154/154（TAP 35,881 bytes / SHA-256 `33532b8aad364a8637f5a5ede3242babcbabdf63fd7e8fd573c8933429492dd0`）、lint、typecheck、Vitest 44 files / 428/428、完整 serial release 619/619（TAP 124,282 bytes / SHA-256 `4953efb54b9953a5ab0642eafacf3cc7ce9c3f62b8dd24b82e39dacf155ee694`）、build/public verifier、audit 0、diff-check 与 exact relevant-process/open-file scan。
- 全程未运行或访问 Tart/VM、#52 authority、release candidate/evidence、deployment 或 production；未修改 #52、PLAN 或公共 MVP 合同。

## GitHub Issue #59：精确接受 OpenSSH 10.2p1 direct client EXT_INFO send diagnostic

- [x] RED：在 parser / serializer 与 real-child seam 锁定唯一 exact CRLF direct template、顺序和全部 fail-closed 拒绝面
- [x] GREEN：只在私有版本证明、accepted unique strict-KEX send reset、post-host-key/pre-auth 状态接受一次；不推进任何 milestone/authentication boundary/success
- [x] 保留 overall raw byte count/hash、first-invalidating-boundary、later fingerprint handoff、provenance/privacy 与 lifecycle/one-master/one-command
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit、diff-check 与 exact orphan scan
- [x] 完成独立 Standards / Spec fixed-point review；修复全部 finding 后重跑门禁并复审
- [ ] commit/push focused branch；不 merge/close #59，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #59 验证计划

1. Exact identity -> verify：只接受 template ID `OPENSSH10.2P1/KEX-MAYBE-SEND-EXT-INFO/direct/v1` 对应的 exact `debug1: Sending SSH2_MSG_EXT_INFO\r\n`；固定 35 bytes / live fingerprint SHA-256，LF、server/function variant 与任何 drift 均 fail closed。
2. Ordered private proof -> verify：必须先由 actual child 后、TCP 前的唯一 exact 10.2p1 version envelope授权 strict-KEX send-reset，再在 post-host-key/pre-auth 接受唯一 direct line；pre-child replay、缺失/乱序/duplicate、before-host-key、method/auth 后全部拒绝。
3. Neutrality/privacy -> verify：accepted line 只进入 existing overall byteCount/SHA-256，不新增 public export、template/raw/dynamic serialized field，不推进 milestone、authenticationBoundary、socket 或 success；clone/Proxy/forgery surfaces 不变。
4. First boundary -> verify：accepted line 自身不产生 fingerprint；后续 unsupported line 精确成为第一个 fingerprint，warning/unknown/malformed mixed output 仍按原 first-invalidating reason、raw bytes、stage/class/count/hash fail closed。
5. Lifecycle -> verify：real-child 经既有 single sshpass/OpenSSH master 与 single guest-command 路径消费 exact line；identity/ancestry/PGID/deadline/TERM/KILL/reap/cleanup 与 zero-survivor 合同不变。
6. Repository gates -> verify：focused serial、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、exact orphan scan和独立 Standards/Spec fixed-point review全部通过。
7. Forbidden scope -> verify：不访问 Tart/历史 VM，不执行 #52 authority，不触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

### Issue #59 Progress Review

- TDD 先把 exact 35-byte CRLF direct line与 live fingerprint SHA-256 `567d11794ac18f3131cd0a932396f0de66738bf04e3d1d26779e046d71b32368` 锁定在 parser/serializer 和既有 real-child authentication lifecycle；初始 milestone 62/64、real-child 24/27，合计 86/91，精确 5 项能力 RED。
- GREEN 只新增 module-private exact template constant与 `directExtInfoSendSeen` once bit。接受条件同时绑定未失效 parser、child 后/TCP 前证明的唯一 10.2p1 version、已合法接受的 strict-KEX send reset、post-host-key/pre-auth stage、CRLF 与未重复；server/function variant 仍走既有 unsupported fail-closed，不做 substring 接受。
- accepted line 只进入既有 overall byteCount/SHA-256，不增加 milestone、authenticationBoundary、socket、success、public export、serializer field或 fingerprint。后续 unsupported line仍以自身 raw CRLF bytes成为首个 fingerprint；pre-child version、missing/out-of-order/duplicate/reset前、host-key前、method/auth后、LF/drift/mixed/invalid bytes以及 failClosed/finish后 replay全部拒绝且不泄漏 raw text。
- 首轮最小 GREEN 后 milestone 64/64、real-child 27/27；补充 failClosed/finish replay regression 后 milestone 65/65，typecheck通过。
- 完整 focused serial 为 159/159：CLI 10、milestones 65、real-child 27、control 33、Edge production adapter 24；五份完整 TAP 合计 37,520 bytes且分别保留 SHA-256。lint/typecheck通过；Vitest 44 files / 428/428、exit 0，完整 serial release 624/624、125,923 bytes / SHA-256 `5b9b7f3e9b386b26f8137b9073b47ab91cad4d56a82c7963e5e8836c2e9329db`。
- build/public verifier通过，audit为 0 vulnerabilities，`git diff --check`通过。首个 open-file probe忠实看见 probe自身 shell/lsof/rg 的 worktree cwd；命令结束后从 worktree外重跑 exact process/open-file scan为 0，没有相关 process、socket或 open owner。
- 首轮独立 Spec review为 ACCEPT / 0 findings。首轮 Standards发现两项 P3：早期 ledger 移动在 #56 留下无关空行，以及 strict-reset/EXT_INFO 重复 pinned post-host-key/pre-auth predicate；只删除该空行并提取窄私有 shared state proof，两个步骤各自的 CRLF、invalid、prior-step与 once/cardinality检查仍留在本地。
- Standards review-fix 后 focused serial 159/159、lint/typecheck、Vitest 44 files / 428/428、完整 serial release 624/624（125,922 bytes / SHA-256 `11f5fe823ed30b7709e15c50adf1053c55aca88ad6469f4549f39eec8d06aae5`）、build/public verifier、audit 0、diff-check与 worktree外 exact process/open-file scan全部通过。
- Final Standards 与 Final Spec 对 amended code/test/ledger fixed point、binary diff SHA-256 `88536e3485749fa458ff8d52887945988238c1b7e0dbf5d6ed1badc914319893` 均为 ACCEPT / 0 findings；确认 shared predicate保持全部八项 pinned-state条件，两个 template-local边界与所有 #59 验收/禁止范围均未改变。
- 全程未运行或访问 Tart/VM、#52 authority、release candidate/evidence、deployment 或 production；未修改 #52、PLAN 或公共 MVP 合同。

## GitHub Issue #60：精确接受 OpenSSH 10.2p1 strict-KEX incoming sequence reset diagnostic

- [x] RED：在 parser/serializer 与 real-child seam 锁定唯一 exact CRLF incoming/read seqnr-3 template、严格前置顺序和全部 fail-closed 拒绝面
- [x] GREEN：仅在合法 10.2p1 version、outgoing reset、direct EXT_INFO send 已按序证明后，于 post-host-key/pre-auth 接受一次；保持完全 neutral
- [x] 保留 stream byte/hash、first invalidation/fingerprint handoff、私有 provenance/privacy、identity/lifecycle 与 one-master/one-command 合同
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit、diff-check 与 exact orphan scan
- [x] 完成独立 Standards / Spec fixed-point review；修复全部 finding 后重跑门禁并复审
- [ ] commit/push focused branch；不 merge/close #60，不修改 #52，不运行 Tart/authority/candidate/evidence/deploy/production

### Issue #60 验证计划

1. Exact identity -> verify：只接受 template ID `OPENSSH10.2P1/PKT-READ-STRICT-SEQNR/v1` 对应 exact `debug1: ssh_packet_read_poll2: resetting read seqnr 3\r\n`；固定 55 bytes / SHA-256，LF、send direction、其他序号与任何 drift 均 fail closed。
2. Ordered private proof -> verify：必须先由 actual child 后/TCP 前唯一 exact 10.2p1 version 授权，再依次接受 outgoing reset 与 direct EXT_INFO send；pre-child/replay、缺失/乱序/duplicate、host-key 前、method/auth 后全部拒绝。
3. Neutrality/privacy -> verify：accepted line 只进入 existing overall byteCount/SHA-256，不新增 public export、template/raw/dynamic serialized field，不推进 milestone、authenticationBoundary、socket、control 或 success。
4. First boundary -> verify：accepted line 自身不产生 fingerprint；later unsupported 精确成为首个 fingerprint，warning/unknown/malformed mixed output仍保持 first reason、stage/class/count/hash 与 raw privacy。
5. Lifecycle -> verify：real-child 经既有 single sshpass/OpenSSH master 与 single guest-command 路径消费 exact line；identity/ancestry/PGID/deadline/TERM/KILL/reap/cleanup 与 zero-survivor 不变。
6. Repository gates -> verify：focused serial、lint/typecheck、44-file Vitest、完整 serial release、build/public、audit、diff-check、exact orphan scan和独立 Standards/Spec fixed-point review全部通过。
7. Forbidden scope -> verify：不访问 Tart/历史 VM，不执行 #52 authority，不触碰 candidate/evidence、deployment、production、PLAN、#52 或公共 MVP 合同。

### Issue #60 Progress Review

- RED 在 milestone + real-child 串行集合中为 92/97：exact incoming acceptance、later-fingerprint handoff 与三条真实 authentication lifecycle 精确 5 项失败；其余旧合同和新拒绝矩阵均通过。GREEN 只增加 module-private exact constant、once bit 和有序 consume branch，同一 5 项全部关闭，exact affected 8/8。
- exact 55-byte CRLF template 的 SHA-256 为 `bfb353d2b413555f426df6630c0e4bafef61ed55e90cefb0395c0b9ba218a273`。只在 child-bound 10.2p1、outgoing seqnr-3 reset、direct EXT_INFO send、post-host-key/pre-auth、未失效状态按序成立时接受一次；只更新 overall byteCount/SHA-256，不新增 milestone、authenticationBoundary、fingerprint、public export 或 serializer field。
- 拒绝矩阵覆盖 LF、send direction、seqnr 0/1/2/4/30、missing/out-of-order predecessor、duplicate、pre-child/replayed/late/version drift、host-key 前、method/auth 后、spacing/case/prefix/suffix、warning/unknown mixing、invalid UTF-8/control 与 finish/failClosed replay；later unsupported 仍以自身 raw CRLF line 生成首个 post-host-key fingerprint。
- 五文件逐文件 serial focused 为 CLI 10/10、milestones 70/70、real-child 27/27、control 33/33、Edge adapter 24/24，合计 164/164。lint、typecheck、Vitest 44 files / 428/428、build/public verifier、audit 0 与 diff-check 已通过。
- 完整 serial release 前两次均为 629 total / 628 pass / 1 fail，但长 TAP 返回未保留失败名；给 runner 独立 PGID 并保留完整日志后，先后精确归因为既有 readiness socket-before-parent-consumption 与 unsupported fingerprint-before-parent-consumption 时序 fixture，各自零代码 targeted 1/1 通过且无 survivor。最终同一单并发全集合为 629/629、exit 0，完整 log 53,521 bytes / SHA-256 `ce8416647893c74b9483010518f50aa16b6c9033f5b873dd917f357d6cd61374`；首轮失败与中止均未隐藏或冒充通过。
- Standards 与 Spec 对 frozen binary diff SHA-256 `96b5b46d56e68aa5154fee8bed77826cf41a3eca46c6abedc6e3191086f82bc3` 分别返回 ACCEPT / 0 findings；两轴确认 exact identity/order/once/neutrality、拒绝矩阵、privacy/provenance/lifecycle、账本位置与 forbidden scope 全部闭合。

## GitHub Issue #62：准备非 Tart 物理 macOS authority 环境

- [x] 完整读取 AGENTS.md、implement skill、PLAN、#62/#52/#42/#41/#40 与 live `origin/main`
- [x] 一次性只读检查 Apple silicon、APFS、可用空间、启动卷、完整 installer、Safari、管理员/Secure Token 与启动安全边界
- [x] RED：锁定 allowlist-only、schema-only authority result shape 的严格字段、顺序、隐私与 fail-closed 分类
- [x] GREEN：实现最小 validator/schema/runbook，不创建 candidate、browser plan、release evidence、部署或生产状态
- [ ] 从 Apple 官方渠道获取完整 macOS installer，并验证完整字节 hash、Apple 签名与安装 payload
- [x] 串行运行 focused、lint/typecheck、Vitest、完整 release、build/public、audit 与 diff-check
- [x] 完成独立 code review，修复全部 concrete findings 后提交并推送独立分支；不 merge/close #62

### Issue #62 验证计划

1. Environment boundary -> verify：只记录 Apple silicon class、公开机型/芯片、OS/Safari 版本、APFS 容量与布尔权限；不输出序列号、UUID、主机名、账户、网络标识或历史 Tart 状态。
2. Physical handoff -> verify：runbook 精确分开当前系统可安全完成的准备与必须由人执行的 APFS volume、installer UI、Recovery security、重启/首次启动步骤；任何准备材料都不称作 authority pass。
3. Result contract -> verify：单一 schema 绑定环境、官方 installer/package、Edge current→previous 顺序、zero LaunchServices baseline、row-local registration/session/helpers/policy/invariance、cleanup 与 terminal classification；unknown/extra/oversized/privacy-risk 字段 fail closed。
4. Zero retry/lifecycle -> verify：结果只允许一笔 current→previous transaction；失败、完整性失败、lifecycle failure 或 unavailable 都不能组合成 passed，且 terminal cleanup 必须显式闭合。
5. Safari availability -> verify：当前 26.5.2 与旧 18.6 环境分别以真实系统 Safari 为准；installer 可用性不替代启动后版本 probe。
6. Repository gates -> verify：focused TDD、lint/typecheck、完整 Vitest/release、build/public、audit、diff-check 与 code review 全通过。
7. Forbidden scope -> verify：不访问/列出/启动/停止/删除/复用 Tart，不触碰 #61 worktree，不创建 candidate/browser plan/evidence/deploy/production，不创建 APFS volume 或重启。

### Issue #62 Progress Review

- 只读 preflight 确认 M1 Pro/arm64/16 GB、当前 macOS 与 Safari 26.5.2、主 APFS container 约 415 GB 可用、仅一个 System volume、无专用 authority 启动卷、管理员与 Secure Token 可用、SIP/Gatekeeper/FileVault 已启用；启动安全策略须在 Recovery 认证后读取。记录未保留序列号、UUID、主机名、账户或网络标识。
- Apple Software Update 明确提供完整 Ventura 13.7.8 installer。唯一 `softwareupdate --fetch-full-installer` 尝试从 18% 连续推进至 60% 后以 `An internal error occurred` / exit 1 终止；`/Applications/Install macOS Ventura.app` 不存在。未重试、未创建 APFS volume、未启动 installer、未重启，因此 installer bytes/signature/payload gate 仍未完成。
- TDD 最终 focused 8/8。schema 固定 Ventura 13.7.8 build 22H730、Safari 18.6、两条 live Microsoft pkg tuple、稳定 terminal phase/frontier、app/registration/manifest/helper/inventory identity、deep/strict signature closure、exact UTC 与隐私边界；CLI 明确输出 `schema-only`，不能单独证明 authority 或改变 Issue 状态。
- Standards/Spec 首轮对 staged diff `c58bb81a6711e9458e47a45c730273410525a8ceb216b8b2d702f746c91dca17` 均 REQUEST CHANGES。修正了 schema 自报证据冒充 cold verification、OS/build 未固定、终态可互换、UTC 归一化、row/inventory 脱钩、签名闭包、runbook 事务与 ownership freeze 边界。Standards 对后续 `8b75393826196e6014da79a3991b703da3aa60756365903b2c898a2373a66d1a` 确认前三项关闭，仅保留 phase 集合交叠 P2；最终按 Commander 指令将 unavailable/integrity/failed/lifecycle phase 拆成互不相交闭集，并以 baseline/package/row 三组 relabel RED 关闭，不新增 reviewer。
- 最终 lint、typecheck、focused 8/8、Vitest 44 files / 428 tests、build/public verifier、audit 0、diff-check 均通过。终态分类修正后的完整 serial release 为 636 项中 1 项既有 real-child socket-before-diagnostic 时序 fixture 失败，其余 635 项通过；未重跑长全集，只补同一失败 targeted 1/1，确认 #62 受影响路径与该 fixture 均通过。更早一次遗漏 serial 参数的失败也未被隐藏或冒充通过。
- 全程未访问/列出/启动/停止/删除/复用 Tart，未触碰 #61 worktree，未创建 candidate、browser plan、release evidence、部署或生产变更，也未 merge/close #62。

## GitHub Issue #63：可靠获取并物化 Ventura 13.7.8 installer

- [x] 完整读取 AGENTS.md、implement/hunt/TDD/code-review skills、PLAN、Issue #63、Issue #62 runbook、package.json 与相关 scripts/tests/tasks
- [x] 核对 live clean `origin/main`、独立 worktree/owner、无旧下载或安装命令，并创建 `codex/issue-63-resilient-installer-acquisition`
- [x] 真实 bounded probe：官方 package URL、物理接口、非 fake-IP/utun、1 KiB ceiling、硬超时、control traffic 前后不变
- [x] RED/GREEN：catalog-bound identity、checkpoint/range/object fail-closed、断线续传、整包验证与 privacy-safe cleanup
- [x] RED/GREEN：从 verified package hash 物化正常 `/Applications/Install macOS Ventura.app` 并闭合 13.7.8/22H730、manifest、signature、SharedSupport 与 readiness；live 写入因 `/Applications` 管理员权限 fail closed
- [x] 运行 focused、lint/typecheck、relevant release/full suite、build/public、audit 与 live materialization
- [x] 执行独立 Standards/Spec code review，修复全部 blocking findings
- [x] 更新本节 review 与 `tasks/lessons.md`，提交 exact SHA；不 push、merge、close Issue 或触碰 release/candidate/evidence/deploy

### Issue #63 验证计划

1. Probe boundary -> verify：从 `en0` scoped resolver 取得 task-local CDN address，以官方 HTTPS hostname/SNI/certificate 和显式 `en0` socket 绑定读取精确 1 KiB；进程级网络观测必须显示物理接口，且 package bytes/headers/range/total size 全部匹配。
2. Control/restoration -> verify：Shadowrocket 始终运行，系统代理摘要、非目标 control flow 的接口分类与 temporary-state inventory 前后相同；不改 GUI、DB、route、resolver、proxy 或 unrelated traffic。
3. Transfer identity -> verify：checkpoint 绑定 product/URL/integrity URL/catalog checksum/size、HTTPS response identity 与已验证 range digests；ETag/Last-Modified/host/range/total/checkpoint drift、gap/overlap/short read/mixed bytes全部 fail closed。
4. Whole-object gate -> verify：仅在精确 12,205,110,942 bytes、full SHA-256、integrityData/catalog checksum 关系与 Apple pkg authority chain 全部通过后允许 materialize。
5. Installer gate -> verify：目标起始不存在；仅由已验证 pkg hash 生成，闭合 Ventura 13.7.8 build 22H730、完整 regular-file/relative-symlink manifest、Apple deep/strict code signing、SharedSupport.dmg size/hash/hdiutil 与两个 readiness binary。
6. Failure/privacy -> verify：probe、recoverable interruption、integrity/materialization/cancellation/signal 各路径均恢复临时状态；持久输出只含官方 identity、normalized physical/tunnel classification、counts/hashes/status/fixed codes。
7. Repository gates -> verify：每个 vertical slice 先 RED 再 GREEN，最终 focused、lint/typecheck、serial relevant/full release、Vitest、build/public、audit、diff-check 与双轴 review 通过。

### Issue #63 Progress Review

- Live probe 从 `en0` scoped public address 对 Apple 官方对象读取精确 1 KiB，实际完成 socket 的 local address 绑定物理接口且不含 utun/fake-IP；前后系统代理摘要、Shadowrocket 进程数与 control traffic 分类不变。
- 同一 immutable object 的 194 个 range 已获取并复验；package 精确 12,205,110,942 bytes，SHA-256 `5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2`，integrityData SHA-256 `f980b92a40845b44c202364d3623a58b7bf839290c04764032814be3dde22193`，1164 个 CNKL chunks、XAR TOC `072098c6b951701714537d333f8e7dded6d64390` 与 Apple pkg signature chain 全部通过。
- 已验证 package 和 checkpoint 保留在 `/Users/dapeng/Library/Caches/com.namooca.icon/ventura-installer-093-22004`；live materialization 在写入 `/Applications/Install macOS Ventura.app` 前以固定 `MATERIALIZATION_PERMISSION_REQUIRED` fail closed，目标仍不存在，未以镜像、旧 app 或替代版本绕过。
- TDD 最终 focused 15/15；lint、typecheck、Vitest 44 files / 428 tests、serial release 652/652、build/public verifier 与 `npm audit --omit=dev --audit-level=high` 0 vulnerabilities 全部通过。`npm ci` 的全依赖审计同样报告 0；直接 full audit 的 npm quick endpoint 曾返回 `400 Invalid package tree`，`npm ls --depth=0` 为 clean。
- Standards/Spec review 对 cancellation、atomic assembly、restoration false、resume authority、destination ownership、最高层 acceptance seam、materialization journal 与 success commit I/O 窗逐项提出 blocking findings；全部按 RED/GREEN 修复，最终两轴均 APPROVE。
- 修正后的 live materialization 再次逐 chunk/TOC/whole hash/pkg signature 复验后得到同一权限阻断；destination 与 task-private materialization journal 执行后均不存在。全程未改 Shadowrocket GUI/DB/route/proxy、未触碰 APFS/reboot/Tart/#61/candidate/evidence/deploy，也未 push、merge 或 close Issue。

## GitHub Issue #63 live acceptance successor

- [x] 从 exact `d7dbd8cb04ddf8cb8c65abb885446561af2223da` 创建全新独立 successor 分支；不读取或修改旧 #63 worktree、本地 divergent `main` 或 root
- [x] 重新验证保留 package 的精确 size、full SHA-256 与 Apple Software Update signature chain；不重下载、删除或替换
- [x] fresh 重现 `PHYSICAL_INTERFACE_PROBE_INVALID`，用 allowlist-only 诊断分离 socket、URL、range headers、长度与 probe digest
- [x] RED/GREEN：将 bounded probe digest 修正为 fresh 官方 1 KiB range 与已验证 package 前缀共同确认的 canonical SHA-256
- [x] fresh live probe 通过且 temporary network state 恢复；完成 sibling sweep
- [x] 无密码、无凭据、无交互 materialization 在 package 全量复验后精确阻断；确认管理员或 Touch ID 不可避免并准备 ready-for-human handoff
- [x] 运行 focused、lint/typecheck、Vitest、serial relevant/full release、build/public、audit、diff-check
- [x] 执行双轴 Standards/Spec code review，关闭全部 concrete finding
- [x] 更新 review、评论 #63、提交 exact SHA；不 close、push main、merge 或触碰 Tart/#61/candidate/evidence/deploy/production/APFS/restart/install paths

### Issue #63 live successor 验证计划

1. Root cause -> verify：同一 fresh 官方 `en0` 传输的 socket/URL/206 headers/1 KiB length 全通过，只有旧 pinned digest 与 live bytes 不符；已验证 package 本地前 1 KiB 必须给出同一 canonical digest。
2. TDD -> verify：先仅更新 product-identity test oracle 并得到单一精确 RED，再只改生产 digest 得到 GREEN；不放宽 interface、URL、range、size、signature 或 restoration 条件。
3. Live probe -> verify：生产 CLI fresh `probe` 返回 passed，物理接口、control traffic 与 temporary-state restoration 均闭合，probe scratch 清理完成。
4. Materialization -> verify：重新逐 chunk、TOC、whole hash、pkg signature；目标起始不存在，仅由该 verified package 生成，再验证 13.7.8/22H730、manifest、deep/strict Apple signing、SharedSupport.dmg 与两个工具入口。
5. Human boundary -> verify：不请求、读取或输入密码/凭据；仅可使用明确 non-interactive 的既有授权。若不可用，目标和 journal 保持安全状态，并给出单条精确人工命令与后续自动复验入口。
6. Forbidden scope -> verify：不访问或修改旧 #63、root、Tart、#61、release candidate/evidence/deployment/production、APFS、restart、`startosinstall` 或 `createinstallmedia` 执行。

### Issue #63 live successor Progress Review

- fresh production probe 先稳定重现 `PHYSICAL_INTERFACE_PROBE_INVALID`；allowlist-only 分解证明 HTTP 206、零 redirect、official URL、`en0` local socket、public remote、1,024-byte length 与 exact Content-Range 全部通过，只有旧 pinned digest 不符。fresh 官方 bytes 与已验证 retained package 的前 1,024 bytes 均独立得到 canonical SHA-256 `d46bc8cfd508feb65974d7587380a263a501705285b03aa55445a9711aa8003c`。
- TDD 先仅更新 product-identity oracle，focused 精确 14/15 RED 且唯一差异为旧/新 digest；生产只改同一常量后 focused 15/15 GREEN。随后 production CLI fresh probe passed：physical true、tunnel false、control unchanged、temporary network state restored，probe scratch 已清理。
- retained package 重新验证为精确 12,205,110,942 bytes、SHA-256 `5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2`，`pkgutil` 返回 Apple Software Update → Apple Software Update Certification Authority → Apple Root CA。
- 普通权限 `materialize` 在重新执行 1,164 chunks、TOC、whole hash 与 pkg signature 后返回 `MATERIALIZATION_PERMISSION_REQUIRED`；destination、journal、passed result 均不存在，package 的 path/inode/size 保持不变。一次无提示 `sudo -n -v` 返回 unavailable，确认后续必须由真人完成管理员或 Touch ID 交互。
- successor 复跑 focused 15/15、lint、typecheck、Vitest 44 files / 428 tests、build/public verifier、production dependency audit 0 与 diff-check 全部通过。`npm ci` 的含 dev 完整依赖树当前报告 8 个 high；未执行越界的 breaking `audit fix`。
- 首轮完整 serial release 为 652 total / 648 pass / 4 fail，完整日志 136,415 bytes / SHA-256 `3601dad3fe4e0c3fd028c218434adf8be3cc3af50d969883f0d6692abb32a1aa`；四项均为既有 `tart-ssh-control-real-child` TERM/KILL 时序 fixture。该单文件随后独立 27/27 且无 orphan，第二次同条件完整 release 652/652，完整日志 132,625 bytes / SHA-256 `fa1e5bd15ec60a719ef756c750251dce12953298fbb93cf129cf769d1aeab540`；首次失败未隐藏或冒充通过。
- Final Standards 与 Spec review 对 `git diff d7dbd8cb04ddf8cb8c65abb885446561af2223da...HEAD` 均为 APPROVE / 0 findings / 0 blocking；确认测试中的独立 digest oracle 不是应抽取的重复，并确认没有放宽 probe、provenance、restoration 或 forbidden scope。
- ready-for-human 只需真人在普通终端执行一次 `sudo /usr/sbin/installer -pkg "$HOME/Library/Caches/com.namooca.icon/ventura-installer-093-22004/InstallAssistant.pkg" -target /` 并完成系统管理员或 Touch ID 交互；不得执行 `startosinstall` 或 `createinstallmedia`。命令成功后回复 `done`，由新 successor 只读闭合 app 版本/build、manifest、deep/strict Apple signing、SharedSupport.dmg/hdiutil 与两个工具的 presence/usage readiness；保留 package 不删除、不替换。

## GitHub Issue #64：接受 Apple 精确的 Ventura legacy resource envelope

- [x] 完整读取治理 skills/docs、Issue #64 与 Issue #63 最新 materialization 证据，并确认 clean worktree 精确位于 remote main `1b14157b93540477eaedcfc516d21b9419097223`
- [x] 在不修改 retained package 或 materialized app 的前提下重现并隔离 live root cause
- [x] RED：在最高 installer-application acceptance seam 增加 production-shaped positive compatibility fixture 与完整 focused negative matrix
- [x] GREEN：只实现一个封闭的 Apple legacy-resource-envelope outcome，保留普通 status-zero verification 与共享 codesign 语义
- [x] 闭合 same-attempt package、catalog、manifest、DMG、entrypoint 与 protected identity；静态 readiness 不执行入口程序
- [x] 运行 focused/relevant/full tests、lint、typecheck、diff-check、build、audit 与 production-safe read-only live proof
- [x] 分别按 Standards/Spec 两轴审查 final diff，关闭所有 blocking finding
- [x] 记录 bounded results、提交 exact changes 并评论 Issue #64；不 push、merge、close 或改变 Issue #63

### Issue #64 验证计划

1. Closed classifier -> verify：status-zero 保持 `verified`；compatibility 必须同时满足 exact status 1、null signal、empty stdout、单条 exact path-bound stderr、无 timeout/spawn/overflow/lifecycle failure；任何近似值失败。
2. Same-attempt evidence -> verify：compatibility 只能在同一次 verifier call 中闭合 exact package provenance/content/integrity/signature、authoritative MobileAsset catalog、app manifest、SharedSupport DMG、static entrypoint contracts、individual Apple identities与 unchanged protected identities 后到达。
3. Static readiness -> verify：只检查 mode、Mach-O architectures、signature、identifier 与 bounded embedded contract strings，不执行 `startosinstall` 或 `createinstallmedia`。
4. Outcome contract -> verify：compatible 显式报告 `deepStrict: false`，不能等同 generic success；verified 保持 `deepStrict: true`；failed 仍为 terminal。
5. Live boundary -> verify：repository gates 通过后，只对 unchanged retained package 与 existing app 执行 read-only verifier，并前后比较 inode/mtime/size/ownership。
6. Forbidden scope -> verify：不执行 installer/sudo/acquisition/cleanup/startosinstall/createinstallmedia/Tart/APFS/restart/candidate/evidence/deployment/production mutation；不把 runtime cache 当 source of truth。

### Issue #64 Progress Review

- TDD 首个 RED 是最高验收层 export 缺失；最终 focused 17/17。production-shaped positive fixture 同时覆盖 exact package/product/catalog/manifest/DMG/Apple identity/readiness/protected identity 与精确 legacy diagnostic，并保留 status-zero `verified`；负向矩阵逐项改变 command shape、product/version/build、package/integrity/TOC/signature、catalog、manifest、DMG、entrypoint/dylib 和 protected identity，全部 fail closed。
- compatibility 只存在于 exact Ventura acceptance seam：whole-app 命令仍是 `codesign --verify --deep --strict --verbose=2`；只有 status 1、null signal、empty stdout、单条 canonical path-bound stderr、无 timeout/spawn/overflow 才能得到 `apple-legacy-resource-envelope-compatible`。结果为 `deepStrict: false`，Apple display chain 独立存放在 `displayIdentity`，不声称 generic signature success；通用 app verifier 仍只接受 status zero。
- 生产 verifier 在同一次调用内重验 exact 12,205,110,942-byte package、SHA-256 `5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2`、1,164 integrity chunks、TOC、Apple package chain、authoritative DMG-internal MobileAsset 74/74、721/25 manifest、SharedSupport.dmg，以及三个 readiness 文件的 mode/architectures/Identifier/strict Apple signature/static contract；没有执行 installer entrypoint。
- live verifier 前两次按设计 fail closed，分别暴露非权威 top-level plist 假设与错误复制的 manifest hash oracle；修正后 final read-only proof passed。最终输出 3,400 bytes / SHA-256 `de208bc7eb1d30fc1a729f1fe347547041bb06ab0d11bf73379bc6c88c67bd04`，stderr 0；outcome 为 compatible、`deepStrict: false`，catalog/manifest/package/DMG/readiness 全部精确闭合。
- live 前后 app 保持 dev `16777234`、inode `451747932`、size `96`、mtime `1784971004`、mode `40755`、uid/gid `0/0`；package 保持 dev `16777234`、inode `450955568`、size `12205110942`、mtime `1784913848`、mode `100600`、uid/gid `501/20`。没有修改、删除、重签名或调整 xattr。
- 最终 lint、typecheck、diff-check、Vitest 44 files / 428 tests、build/public verifier、production dependency audit 0、focused 17/17 与 serial release 654/654 全部通过。最终完整 release TAP 133,084 bytes / SHA-256 `0190845bcd1a2d51f70eb032278912a7646e801852fd69eb58db90f2efcd04ad`。两次既有 SSH deadline/real-child timing fixture 首轮失败均保留日志，并分别 targeted 全绿、随后完整 suite 全绿；没有隐藏或冒充首次通过。`npm ci` 的完整 dev dependency audit 仍报告既有 8 high，未执行 breaking fix。
- Standards 初审发现 postflight 未显式复核 filesystem type，修复后 APPROVE；Spec 初审发现 compatible result 仍带 generic `status: valid`，拆分 `displayIdentity` 后 APPROVE。fixed-point 两轴均 0 findings / 0 blocking。
- 全程未执行 installer、sudo、acquisition、cleanup、startosinstall、createinstallmedia、真实 Tart/#61、APFS、restart、candidate/evidence/deployment/production mutation；未 push、merge、close 或改变 #63。

## GitHub Issue #67：为 Android Adaptive 与 Web Maskable Live Preview 增加 fixture-backed calibration guides

- [x] RED/GREEN：从完整性校验后的现有 fixture API 暴露精确 Android 108/72/66 与 Web 0.5/0.5/0.4 guide authority
- [x] RED/GREEN：在最高用户可见 Preview seam 覆盖默认开启、关闭/开启、supported context switching 与 unsupported stale-overlay 清除
- [x] RED/GREEN：闭合可访问名称/状态/键盘/焦点/44px、语义实线/虚线标签、四个冻结 viewport、200% zoom、无横向溢出与 reduced motion
- [x] 证明 guide state 不改变 recipe/override/source/targets/dirty/history/recovery/Save/Doctor/export/artifact/ZIP bytes
- [x] 运行 focused、lint、typecheck、Vitest、relevant Playwright 与 build/public verifier，并完成 bounded local browser evidence
- [x] 对 fixed point `306616d16b84ae1cfefce2ae69ce63829b108867` 执行并行 Standards / Spec code review，修复全部 actionable finding 后复验
- [x] 更新本节 review、提交 exact implementation、评论 #67 并保持 clean；不 push/merge/close/改 labels/deploy/触碰 release infrastructure

### Issue #67 验证计划

1. Fixture authority -> verify：production 和测试只消费 schema-checked、integrity-checked `fixtureCatalog`；独立 literal 测试锁定 Android fixture identity/hash 与 108/72/66，Web identity/hash 与 centered 0.5/0.5、radius 0.4。
2. User-visible workflow -> verify：确定性 source 导入后 Android / Adaptive 默认显示 canvas、72dp 实线 viewport 与 66dp 虚线 safe zone；关闭后全部消失、重新开启后恢复；切到 Web / Maskable 显示 centered 0.4 radius safe zone与 user-agent variability 文案。
3. Context lifecycle -> verify：单一 Preview-owned control 在 supported context 间保持 session state；Android Monochrome/Legacy/Play Store、Web Base、iOS Any/Dark/Tinted、empty 与 disabled target 均不渲染 control、label 或 stale overlay。
4. Presentation/accessibility -> verify：pixel surface 保持 square/unclipped；只移除误导性的 generic 25% presentation；control 暴露 accessible name/state、键盘与 visible focus，命中区至少 44x44，实线/虚线及文本语义不只依赖颜色。
5. Responsive/motion -> verify：1440x900、768x1024、390x844、360x640 与 200% zoom 均无水平溢出；reduced motion 下 guide/context 切换没有 morph、crossfade 或 layout animation。
6. Non-mutation -> verify：toggle/context 仅改变 session UI；前后 Project Save bytes、dirty/undo/redo、recovery、Doctor、warning confirmations、artifact path/pixel/hash 与 fixed-clock ZIP bytes保持一致。
7. Scope -> verify：Product MVP / Web Technical Preview only；不改 fixture、project schema、Doctor/export authority、release contract、candidate/evidence/deployment/production，也不触碰 Tart/#61/APFS/installers/devices/cloud/costs。

### Issue #67 Progress Review

- Primary TDD 首个 RED 在 fixture 11/11 与 production build/public verifier 均通过后，唯一失败为导入确定性 source 后找不到 `Calibration guides`；最小 GREEN 只在 Preview 增加 session-only boolean、fixture-derived overlay 和 square/unclipped canvas wrapper，focused Chromium 1/1 通过。
- Fixture seam 精确复验 Android `android-launcher-spec` v1.1.2 / `sha256-3dbcce3d755c2740ede6269a23d28ed26fa8b8ef19dfaffacd17ef7d4e3ce809` 的 108/72/66，以及 Web `web-pwa-icons-spec` v1.0.1 / `sha256-b0734b4dcfad43716602acf7671d31b620dacd789aba467dddacf4536d4f1614` 的 0.5/0.5/0.4；未修改 fixture。
- fixed-clock 非变更 E2E 比较 toggle/context 前后完整 IndexedDB recovery record/bytes、formal Save bytes、dirty/beforeunload、Undo/Redo、Doctor JSON、artifact path/hash map 与 raw ZIP bytes，全部相等；warning-review unit seam 在第一条 confirmation 后切换 guides，最终仍只提交原两条 exact confirmation keys。
- Chromium accessibility matrix 13/13 覆盖 1440x900、768x1024、390x844、360x640、dark mode、44px、键盘/visible focus、720x450 的 200% zoom 等效 reflow 与 reduced motion；完整三引擎 E2E 为 123/123。
- Bounded local browser evidence 在最终 production build 上保存 Android Adaptive on/off 1440x900、Web Maskable on 与可读 legend 390x844、iOS unsupported 390x844 五张截图；两种 viewport 均为 horizontal overflow 0。DOM 证明 Android canvas 324x324、1px guide、legend 在 canvas 下且在 Preview note 前，Web canvas 244.8x244.8、legend 在 canvas 下；切到 iOS 后 control/overlay/legend 均为 0。
- 首轮 Standards review 要求 1px guide 且图例不得覆盖资产；首轮 Spec review 要求完整 108/72/66 与 OEM/non-certified 文案、Web mask-application/唯一几何权威文案、全部 unsupported scope 与 recovery record 证据。全部按新的 RED/GREEN 修复；截图额外发现 fixed-height desktop stage 会覆盖正常流 legend，新增 legend-before-note seam 后把 supported-context surface 上限收敛为 36dvh，On/Off 尺寸保持一致。
- 首次三引擎 full E2E 为 121/123：Firefox 的 On/Off 高度差 0.000015px、WebKit 的圆心差 0.09375px 超过十进制精度 oracle；改成仍小于可见像素的显式 0.001px/0.125px 容差后，三引擎 focused 3/3 与完整 123/123 通过。最终 lint、typecheck、Vitest 44 files / 429 tests、production build/public verifier 与 Playwright 123/123 全部通过。未运行 release/candidate/native/deployment/production/Tart/APFS/installer/device/cloud/cost 路径。
- Final Standards 与 Spec review 对 `306616d16b84ae1cfefce2ae69ce63829b108867...48bfea6db1bced7bb325a7a43e8ddde683e558c9` 均为 APPROVE / 0 findings / 0 blocking；确认首轮全部 finding 已关闭，两个 context 的少量 JSX 重复是符合 minimal/surgical 的 judgement call。

## GitHub Issue #69：为 Image Source 提供等价的选择、拖放与粘贴导入

- [x] RED：在最高用户可见 Playwright seam 覆盖 Choose / Drop / focused Paste 到 Live Preview → Icon Doctor → Download 的固定时钟等价性
- [x] RED：用窄 unit/domain seam 覆盖 transfer 原子解析、editable-control 隔离、跨 transport newest-action-wins 与嵌套 drag 生命周期
- [x] GREEN：让三种 transport 汇入唯一 Source intake transaction，并复用现有 importer、history、recovery、Preview、Doctor 与 Download 契约
- [x] 验证安全拒绝、可访问性、四个冻结 viewport、200% zoom、reduced motion、隐私与非持久化边界
- [x] 运行 focused、lint、typecheck、完整 Vitest、production build/public verifier 与三引擎 Playwright，并完成 bounded local browser proof
- [x] 对实现 fixed point 并行执行 Standards / Spec code review，关闭全部 blocking finding 后复验
- [x] 更新本节 review，提交 exact implementation，评论 #69 并保持 clean；不 push/merge/close/改 labels/deploy/触碰 release infrastructure

### Issue #69 验证计划

1. Shared transaction -> verify：Choose、Drop 与 focused clipboard-file Paste 最终都只调用同一个带 request generation 的 intake transaction，并各自产生恰好一个 source replacement Undo step。
2. Atomic transfer parsing -> verify：单个本地文件可进入 importer；zero-file、multi-file、directory 与 mixed payload 在 mutation 前被具体 inline error 原子拒绝；纯文本/HTML/URL/markup paste 被忽略。
3. Focus and drag lifecycle -> verify：paste 只由聚焦的 Image Source surface 接收，editable controls 与 Text Source 不受影响；nested dragenter/dragleave 不闪烁，leave/drop/cancel/fail/complete 均清理 drag state。
4. Race and recovery -> verify：跨 picker/drop/paste 的异步竞态仍由同一递增 generation 保证 newest-action-wins；成功替换复用既有 history/recovery，失败不破坏当前 project 或 recipe。
5. Exact equivalence -> verify：固定 app clock 下，相同文件经三种 transport 得到相同 source、upload origin、recovery/formal project、Doctor、artifact path/pixel/hash map 与 raw ZIP bytes。
6. Presentation/accessibility -> verify：surface 显示格式/20 MB/8192px/50MP 边界，有 accessible name、visible focus、键盘与至少 44px target；1440x900、768x1024、390x844、360x640、200% zoom 和 reduced motion 均符合冻结契约。
7. Scope -> verify：不向 ProjectDocument/schema/provenance 写入 intake method，不改 fixture、RenderPlan、adapter、Doctor rule、artifact closure 或 Download scope；不触碰 candidate/evidence/release/deployment/production/Tart/APFS/installer/device/cloud/cost。

### Issue #69 Progress Review

- 从 clean `origin/main` exact `dfe6138bac50aafcb6f28f90ab542284d660013f` 建立独立 `codex/issue-69-image-source-intake`。Primary RED 先在最高用户可见 E2E 与窄 transfer/App seams 证明缺少 Drop/Paste surface、共享 race 与 drag lifecycle；既有 52 个 App 测试仍通过，新增 seam 按预期 RED。
- GREEN 新增纯 `DataTransfer` parser，并让 Choose、Drop、focused clipboard-file Paste 汇入唯一 `handleSourceFileIntake` transaction。该 transaction 继续调用现有 SVG/raster importer、request generation、replacement history、recovery、Preview、Doctor 与 Download；`historyRef` 只让异步完成读取最新已提交 history，避免导入期间 recipe 编辑被旧闭包覆盖。
- transfer 边界只接受恰好一个本地文件；zero/multi/directory/mixed 在任何 project mutation 前以具体 inline error 原子拒绝，`items` 为 string 但 `files` 含文件的 fallback 也拒绝。纯文本/HTML/URL paste 忽略，paste 无 document/window listener、无 clipboard permission，且只在可聚焦 Image intake surface 本身获得焦点时处理；editable controls/Text Source 保持原行为。
- 嵌套 drag depth 防止子节点 enter/leave 闪烁，并在外层 leave、drop、reject、success/failure、source tab/action 切换时清理。相同 generation 维持 picker/drop/paste 的 newest-action-wins；每次成功替换仍只增加一个既有 Undo step，失败保持当前 project 与 recipe。
- 固定时钟三 fresh context E2E 对 Choose/Drop/Paste 比较 Preview SHA-256、upload origin、recovery record、formal Save bytes、Doctor、artifact path/pixel/hash map 与 raw ZIP bytes，三引擎 focused 3/3。完整 clean serial Playwright 为 126/126；Chromium accessibility matrix 13/13 覆盖 1440x900、768x1024、390x844、360x640、200% 等效 reflow、44px、visible focus 与 reduced motion。
- bounded production-build browser proof 在 fresh session 确认桌面 1440x900 的格式/20 MB/8192 px/50 MP 全部可见、focus outline、drag active boundary/`Release to Import`，以及 390x844 自然换行无重叠；console errors 为 0。截图为 `issue-69-image-intake-desktop-fresh.png`、`issue-69-image-intake-focus.png`、`issue-69-image-intake-drag-active.png`、`issue-69-image-intake-mobile-390-source.png`。旧 service worker session 曾显示截断和 update notice，明确丢弃为 runtime cache，fresh session 才作为证据。
- 最终 lint、typecheck、production build/public verifier 通过；Vitest 45 files / 437/437；focused transfer 4/4、App 56/56、三引擎 equivalence 3/3、Chromium accessibility 13/13、完整 Playwright 126/126。Vitest 的 jsdom canvas `getContext()` 提示为既有环境提示，不影响 exit 0。
- 首轮 Standards 与 Spec 并行审查均发现两个 blocking finding：成功导入后格式/限制提示消失，以及 `items=[string]`、`files=[image]` mixed fallback 被接受。两项均按窄 RED/GREEN 修复并复验；Final Standards 与 Final Spec 均 APPROVE / 0 findings / 0 blocking。
- 测试编排中首个 Playwright 长命令被误判为外层 cell 完成，启动了多个 yielded session，出现 `NS_ERROR_NET_ERROR_RESPONSE`/timeout；停止残留 runner 后 clean serial 126/126。新增 equivalence 最初触发默认 timeout 与 Firefox sample radio 既有交互开销，删除重复 Sample/Undo baseline 并仅对该完整工作流使用 `test.slow()` 后三引擎 3/3。WebKit offline notice 有一次既有单例失败，原测试 targeted 1/1 通过。
- review 修复后第一次全量 Vitest 同样因错误理解外层 cell 与子 session 生命周期而与另一 runner 重叠；随后即使 clean 单跑仍稳定 38 项失败，最终根因是既有 App 测试把完成信号绑定到导入后会被替换的冗余 file hint，而审查要求该处持久显示安全限制。测试统一改为观察权威 `Current source` 可访问区域，App 56/56 与完整 437/437 通过；未为兼容测试回退产品提示。
- `npm ci` 报告现有 8 个 high severity dev-dependency audit findings，未执行越权 `npm audit fix`。全程未修改 ProjectDocument/schema/provenance、fixture、RenderPlan、adapter、Doctor rules、artifact closure 或 Download scope，也未运行或触碰 candidate/evidence/release plan/deployment/production/Tart/APFS/installer/device/cloud/cost。

## GitHub Issue #69 successor：关闭 Commander 集成阻断

- [x] RED/GREEN：将 `tests/e2e/delivery.spec.ts` 所有失效的 source-summary readiness locator 迁移到权威 `Current source` 可访问区域，并完成 clean 三引擎全量 Playwright
- [x] RED/GREEN：证明非 busy 的非文件 dragover 会取消浏览器默认行为、保持 file-only drag-active 视觉，并让后续 drop 到达具体原子拒绝
- [x] RED/GREEN：覆盖 pending image import 被 Text、Sample、Open、Clear、Undo supersede；释放旧 importer 后新 project 与 Preview/Doctor/recovery/Download 权威不变
- [x] RED/GREEN：覆盖 drag-enter 后显式取消，以及 async importer failure/corrupt input 后的 drag 文案和 boundary active-state 清理
- [x] 运行 focused、lint、typecheck、完整 Vitest、production build/public verifier、clean serial Chromium/Firefox/WebKit Playwright 与 diff-check
- [x] 对最终 fixed point 并行执行 Standards / Spec review；关闭全部 blocking finding 并复验受影响门禁
- [x] 更新本节 review，提交 exact successor commit，评论 #69 并保持 clean；不 push/merge/close/relabel/deploy/触碰 candidate/evidence/production/Tart/#61/APFS/installers/devices/cloud/costs

### Issue #69 successor 验证计划

1. Baseline -> verify：successor worktree 起点精确为 rejected `6cfffe76a51f3ecd3418537f5119d19728d588b2`，其父与 live `origin/main` 均为 `dfe6138bac50aafcb6f28f90ab542284d660013f`。
2. Readiness seam -> verify：所有受影响 E2E 只通过 `role=group/name=Current source` 观察导入完成，不恢复已移除的冗余摘要，也不放宽后续 Preview/Doctor/Download 行为断言。
3. Browser event chain -> verify：真实 cancelable `dragover` 在 non-busy target 上 `dispatchEvent()` 返回 false / `defaultPrevented=true`；非文件 payload 不激活视觉，随后 `drop` 到达精确拒绝且 current project 不变。
4. Newest action wins -> verify：每个显式 newer action 完成后再释放 delayed importer；旧 completion/error/finally 均不能覆盖新的 project、Preview、Doctor、recovery 或 Download authority，Undo 保留其既有语义。
5. Drag cleanup -> verify：drag-enter 后 cancellation 与 async importer rejection/corrupt input 都清零 depth/state，恢复静态 action text，并移除 active boundary attribute。
6. Final gates -> verify：focused tests 先逐项 GREEN；随后 lint、typecheck、full Vitest、build/public verifier 和独占端口的三引擎完整 Playwright 明确 exit 0，且无残留 runner。
7. Review/scope -> verify：最终 diff 相对 `6cfffe7` 只关闭上述集成阻断；Standards 与 Spec 各自 0 blocking；未改变 schema/fixture/RenderPlan/adapter/Doctor/artifact/Download/release 边界。

### Issue #69 successor Progress Review

- successor worktree 从 rejected `6cfffe76a51f3ecd3418537f5119d19728d588b2` 建立；其父与重新 fetch 后的 live `origin/main` 均为 `dfe6138bac50aafcb6f28f90ab542284d660013f`。未复用 runtime cache、旧候选或旧验证证据。
- stale readiness locator 的 focused Chromium 首轮 4/4 按预期 RED；新增 `expectCurrentSource()` 后不再拼接依赖 DOM 空白的摘要字符串，而是在 `Current source` group 内分别校验名称与 detail，focused 4/4 GREEN，后续 Preview/Doctor/Download 断言未放宽。
- 真实浏览器 `DataTransfer` / cancelable `DragEvent` 首轮证明非文件 dragover 为 `defaultPrevented=false`、`dispatchEvent=true`；最小 production GREEN 只让所有 non-busy source-target dragover 调用 `preventDefault()`。file-only drag-active 仍由 dragenter 判定，URL-only 后续 drop 到达精确原子拒绝且保留 current project。
- pending importer 对 Text、Sample、Open、Clear、Undo 的 5 个新场景全部 GREEN；临时移除 generation guard 的 mutation RED 让 Text/Sample/Open/Undo 4 项失败，证明旧 completion 会夺回 authority，随后立即恢复 production guard。Clear 依赖清空 history/project 的既有 authority，释放旧 importer 后仍无 source/Preview/recovery save 且 Download disabled。
- drag-enter 后显式 `dragEnd` 与 delayed corrupt SVG importer failure 的 2 个清理回归均 GREEN；临时移除 `onDragEnd` 的 mutation RED 精确留下 `data-drag-active=true`，恢复后两条路径都清除 action text 与 boundary active state。
- 最终 focused source-transfer/App 为 2 files / 67 tests，新增 newest-action/cleanup 为 7/7，相关三引擎 Playwright 为 15/15；lint、typecheck、production build/public verifier、完整 Vitest 45 files / 444 tests 均 exit 0。独占端口、单 worker、零 retry 的 clean serial Chromium/Firefox/WebKit 全量 Playwright 为 129/129，完成后无残留 runner。
- 首轮 Standards review 与 Spec review 均为 APPROVE / 0 blocking；台账刷新后的 Spec review 仍为 APPROVE / 0 blocking，Standards refresh 正确阻断了尚未发生的 commit/comment 被提前勾成完成。恢复 pending 后，两轴复审再次 APPROVE / 0 blocking；实际 commit/comment 随后完成并勾选。参数化测试可改 case table 仍仅为非阻塞 judgement call。最终 diff 未修改 schema、fixture、RenderPlan、adapter、Doctor rules、artifact closure、Download 或 release boundary。
- `npm ci` 仍报告既有 8 个 high severity dev-dependency audit findings；完整 Vitest 仍输出既有 jsdom canvas `getContext()` 环境提示，build 仍有既有大 chunk warning，三者均不影响 exit 0，且未执行越权 audit fix。全程未 push、merge、close、relabel、deploy，也未触碰 candidate/evidence/production/Tart/#61/APFS/installers/devices/cloud/costs。

## GitHub Issue #71：交付 Live Preview 的 Home Screen 与 Canvas scene modes

- [x] RED：在 Source → Live Preview → Icon Doctor → Download 最高 seam 锁定默认 Home Screen、两场景与 fixed-clock 全闭包不变性
- [x] RED：锁定 accessible single-selection 的 selected/focus/44px/Arrow/Home/End 行为，以及空 Source 不渲染假场景
- [x] GREEN：以 session-only Preview UI state 包装同一 canonical 512×512 sRGB RGBA canvas，不进入 project/history/recovery/Doctor/export
- [x] GREEN：实现原创、平台中性 Home Screen 与精确无 scene chrome 的 Canvas，并在两者保留 fixture-backed calibration guides
- [x] 验证四个冻结 viewport、Light/Dark、reduced motion、无 overflow、360px icon ≥180px 与无 pixel transition
- [x] 运行 focused、lint、typecheck、完整 Vitest、production build/public verifier 与 clean serial 三引擎 Playwright；捕获 bounded live browser proof
- [x] 对 `7e3898c09bc82b3f79ac49e9ffda4c75572c6743...HEAD` 并行执行 Standards/Spec review，关闭全部 blocker
- [x] 提交全部 Issue-scoped code/tests/docs，保持 worktree clean 并评论 #71；不 push/merge/close/deploy/触碰 release infrastructure

### Issue #71 验证计划

1. Scene control -> verify：有效 Source 默认 Home Screen；恰好两个 radio 语义 choice，roving focus 支持左右/上下方向键、Home、End，选择立即发生且焦点不丢失。
2. Canonical pixels -> verify：Android Adaptive/Monochrome/Legacy/Play Store、iOS Any/Dark/Tinted、Web Base/Maskable 在 Home Screen/Canvas 使用同一 512×512 sRGB RGBA canvas，scene 前后 pixel SHA-256 精确相等。
3. Full non-mutation -> verify：fixed clock 下切换 scene 前后 formal `.icon-project` bytes、recovery record、dirty/beforeunload、Undo/Redo、Doctor JSON、artifact hashes 与 raw ZIP bytes精确相等。
4. Calibration/context truth -> verify：active target、resolved scope、active scene 同时可见；Android Adaptive 与 Web Maskable guides 在两 scene 对齐且保留现有 limitation wording；Home Screen 持续声明 contextual guidance、非 device certification。
5. Clean-room presentation -> verify：Home Screen 只用原创中性 CSS composition，不使用品牌、设备图或平台 wallpaper；完整 icon 不裁切且为视觉焦点。Canvas 无 simulated chrome、scene-dependent resampling/treatment。
6. Responsive/accessibility -> verify：360×640、390×844、768×1024、1440×900 无水平 overflow；360px icon 至少 180px；ready/empty 的 Light/Dark WCAG 继续通过，normal/reduced motion 都无 crossfade/morph/pixel transition。
7. Scope -> verify：保持 Web technical preview 与 incomplete Public MVP wording、Source transport equivalence、Doctor/Download 闭包；不创建或消费 candidate/evidence/native/deployment/production，不触碰 Tart/#61/APFS/installers/devices/cloud/costs。

### Issue #71 Progress Review

- 独立 worktree 从 exact `7e3898c09bc82b3f79ac49e9ffda4c75572c6743` 开始；该 SHA 与 `origin/main` 一致。实现只引入 session-only `previewScene`，有效 Source 默认 Home Screen；两个 ARIA radio 使用 roving tabindex，支持左右/上下方向键、Home、End，并保持 44px target、visible focus 与立即切换。
- Home Screen 是无品牌、无平台 artwork/wallpaper 的中性 CSS composition，完整 canonical icon 保持焦点并持续声明 contextual guidance / not device certification；Canvas 只展示同一 canonical square render 与精确视图说明。空态不渲染 selector/scene，也不宣称 resolved canvas，只显示 `Choose a source to begin the Live Preview.`。
- 最高 seam 遍历 Android Adaptive/Monochrome/Legacy/Play Store、iOS Any/Dark/Tinted、Web Base/Maskable，Home/Canvas 均为 512×512 sRGB RGBA 且 raw pixel SHA-256 精确相等；跨 900px breakpoint 重建 canvas 后 backing store 与 hash 仍不变。fixed clock 下 `.icon-project`、recovery、dirty/history、Doctor JSON、artifact hashes 与 raw ZIP bytes 均精确不变。
- Android Adaptive 与 Web Maskable calibration overlay/legend 在两 scene 保持 fixture 几何和 truth wording；新增 legend-before-Preview-note 布局 seam。production screenshot 发现 Canvas 校准组合越界后，只收紧该 desktop scene/context 高度预算；Firefox `43.999969px` 量化用不可见的 0.001px oracle 容差处理，三引擎 focused 3/3。
- 最终 lint、typecheck、production build/public verifier 均 exit 0；Vitest 45 files / 445 tests；clean serial Playwright 为 Chromium 44/44、Firefox 44/44、WebKit 44/44，共 132/132，均单 worker、零 retry。既有 jsdom canvas 提示与 build 大 chunk warning 不影响 exit 0，未执行 audit fix。
- final production-build browser proof 在 fresh session 验证空态 context/note、桌面 Home/Canvas 与运行中 resize 到 360×640 dark/reduced-motion；三者 canonical hash 均为 `b41c1cf42f8aafbb00a044cf9f4c00e255b9f07c758decec6e092a46193c6cea`，overflow 0、scene target 高 44px、动画/transition 0s、console/page errors 0。四张截图保存在 task-scoped `/private/tmp/icon-issue71-proof.ZPkRMY/`，SHA-256 已记录。
- 首轮 Spec review 发现空态仍宣称 Home Screen，Standards refresh 进一步发现 inherited resolved-canvas 文案；均按 RED/GREEN 改为 uploader-oriented empty contract。Standards 的 HTML content-model 与 selected hairline 两个 Minor 同步修复。最终 Standards 与 Spec 均 PASS / 0 findings。
- 实施 exact commit `465f0020cd70e0733211e38ea1984c675c3baf76` 经独立 Commander 验证后集成 main，#71 随后关闭；该完成只属于 Product MVP / Web Technical Preview，不代表 Public MVP Release Qualification。

## GitHub Issue #72：交付完整桌面 A/B Compare

### Title

`Product MVP: deliver desktop A/B Compare in Live Preview`

### Body

#### Summary

在完整桌面 Live Preview 中加入纯会话态 A/B Compare。用户点击 `Compare` 时冻结当前项目为 `A · Baseline`，同时让唯一可编辑、可保存、可验证和可导出的 `B · Current` 继续实时响应现有控件。该能力只服务视觉比较，不创建第二份项目、recipe resolver、export variant 或 release qualification 路线。

#### Product contract

- 只在 `≥1180px`、存在有效可编辑项目且不 busy 时显示 Preview-owned `Compare` 入口；进入即捕获完整 ProjectDocument baseline。
- A 左、B 右、等宽并排；两侧共享 active target、scope、Home Screen / Canvas scene 与 Calibration guides，分别渲染完整 scene 和各自 overlay，并共用一份图例与平台变化/非认证说明。
- A 只读且冻结；所有现有编辑、Undo/Redo、target enabled 与 iOS appearance enabled 都只更新 B。两侧分别标明捕获时与当前 `Delivered` / `Preview only` 状态。
- 只提供 `Update baseline` 与 `Exit compare`。两份 ProjectDocument 相同时显示 `No project changes since baseline` 并禁用 Update；不提供 Apply、Restore、Promote、Swap、pixel diff、difference score 或 overlay-diff。
- Choose / Drop / Paste、Text Apply、Sample、Open、Clear，以及改变 source identity 的 Undo/Redo 都立即退出；降到 `<1180px` 同样退出。Save 只保存 B 且保持 compare，但不持久化 Baseline；Baseline 不跨退出、断点、刷新、Open 或 recovery 恢复。
- Save、Icon Doctor、warning review、Download 与 ZIP 只消费 B；Download 仍包含 B 的全部 enabled targets。Compare 不改变 project/history/dirty/recovery/Doctor/artifact/ZIP，也不构成平台认证或 Public MVP 资格证据。

#### User-visible acceptance

1. Valid desktop project -> verify：Preview header 显示可键盘操作的 Compare；激活后 A/B label、同一 target/scope/scene 与两个 canonical surfaces 同时可见。
2. Live current -> verify：shared 与 sparse target/scope recipe edit、Undo/Redo 只重绘 B；A pixels 保持冻结，直到显式 Update baseline。
3. Shared context -> verify：遍历 Android Adaptive/Monochrome/Legacy/Play Store、iOS Any/Dark/Tinted、Web Base/Maskable 与 Home Screen/Canvas，A/B 始终使用同一 context；supported calibration 在两侧锚定各自 canonical surface，unsupported context 无 stale guide。
4. Delivery truth -> verify：target / appearance enablement 改变时 compare 保持，A/B 各自状态标签诚实；active context 不成为 Download scope，disabled appearance 不被暗示为 delivered。
5. Lifecycle -> verify：Update baseline 后 A 与 B 完全相同且 action disabled；Exit、source change、Open、Clear、source-changing Undo/Redo 与 `<1180px` 都丢弃 baseline，重新进入重新捕获。
6. Exact non-mutation -> verify：固定时钟下进入、切换 context/scene/guides、Update 和 Exit 前后，formal `.icon-project` bytes、recovery record、dirty/beforeunload、history、Doctor JSON、artifact pixels/hashes 与 raw ZIP bytes完全不变。
7. Doctor / Download -> verify：Compare 中仍可 Download，warning confirmation 与 Doctor result 只绑定 B 的 immutable ExportAttempt；A 不进入 issue、artifact 或 ZIP closure。
8. Responsive / accessibility -> verify：1440×900 支持完整双列；900–1179、768、390、360 与 200% zoom 退回现有单预览且无横向 overflow。所有新控件至少 44px、native button 语义、visible focus、polite capture/update 状态；pane 可访问名称包含 A/B、target、scope、scene、delivery state；normal/reduced motion 均无 icon crossfade/morph 或 layout-size animation。

#### Out of scope

- 两份 Source、两个独立 target/scope/scene、双分支编辑器或持久化 variants。
- Apply/Restore/Promote/Swap、像素差异图、滑动 reveal、difference score 与移动端 A/B。
- ProjectDocument/schema/migration、第二套 resolver/raster backend、Doctor/export/artifact 语义变化。
- Public MVP candidate、native/browser/human/device evidence、deployment、production 或 certification 工作。

#### Blocking edge

Blocked by: None — calibration guides、等价 Source intake 与 Home Screen / Canvas 已在 #66–#71 完成并进入当前 Product MVP main。#72 只冻结产品规格；实施票粒度仍需单独批准，且尚未实现、commit、push 或 deploy。

## GitHub Issue #73：交付完整桌面 A/B Compare 纵向切片

### Issue #73 Implementation Progress

- [x] 起点门禁：独立 worktree 从规格提交 `361678990f2f92defd7ee2853f31a6ee02506051` 建立；live `origin/main` 与 merge-base 均为 `465f0020cd70e0733211e38ea1984c675c3baf76`
- [x] 规格门禁：完整读取 #73/#72 正文与评论；#73 为 Open、`ready-for-agent`、Parent #72、Blocked by None
- [x] RED：从 Source → Live Preview Compare → Icon Doctor → Download 最高 seam 锁定双 pane、生命周期与 fixed-clock 全闭包不变性
- [x] GREEN：以纯 session baseline 复用 canonical Preview renderer/context/scene/guides，保持 B 为唯一 ProjectDocument、history、recovery、Doctor、Save 与 Download 权威
- [x] 补齐 shared/sparse edit、Undo/Redo、delivery truth、source-changing exit、Update/Exit focus 与 unsupported guide 的窄 unit/component seams
- [x] 验证 1440×900 双列及 900–1179、768、390、360、200% zoom 单预览；完成键盘、读屏、44px、focus、Light/Dark、reduced motion 门禁
- [x] 运行 focused、lint、typecheck、完整 Vitest、production build/public verifier 与 clean serial Chromium/Firefox/WebKit Playwright（single worker、zero retry）
- [x] 对最终 fixed point 完成 Standards + Spec 双轴 `/code-review`，关闭全部 blocking findings 并复验
- [x] 更新本节 Review 并提交 Issue-scoped exact commit；不 push、merge、close/relabel/deploy，不触碰 release/candidate/native/device/cloud/cost 路线

### Issue #73 验证计划

1. Desktop entry → verify：仅 `≥1180px` 的有效、可编辑、非 busy 项目显示 Preview-owned Compare；进入后 A/B 等宽且共享 target/scope/scene。
2. Frozen baseline → verify：shared/sparse edits、Undo/Redo 与 delivery enablement 只改变 B；A pixels 与捕获时 delivery truth 保持，直到 Update baseline。
3. Canonical rendering → verify：两侧通过同一 target/scope resolver、512×512 renderer、Home Screen/Canvas 与 calibration overlay；共用说明且 unsupported context 无 stale guide。
4. Lifecycle → verify：Update 不进入 history/dirty/recovery，equal 时 disabled；Exit 恢复焦点；Source Choose/Drop/Paste/Text/Sample/Open/Clear、source-changing Undo/Redo 与 `<1180px` 退出并丢弃 A；Save 保持 Compare。
5. Authority closure → verify：fixed clock 下 Compare enter/context/scene/guides/Update/Exit 前后 formal project、recovery、dirty/beforeunload、history、Doctor JSON、artifact pixels/hashes 与 raw ZIP bytes逐字节不变。
6. Accessibility/responsive → verify：新 native buttons ≥44px、visible focus、polite status、完整 pane accessible names；1440×900 完整双列，其余规定宽度与 200% zoom 单预览且无水平 overflow，normal/reduced motion 无 pixel/layout animation。
7. Final gates → verify：focused RED→GREEN、lint、typecheck、full Vitest、build/public verifier、三浏览器 serial zero-retry 全部 exit 0；Standards/Spec review 0 blocking。

### Issue #73 Progress Review

- RED→GREEN：Compare 入口初始 E2E RED 已确认；完成后 Chromium 聚焦 Preview/Delivery/Accessibility 56/56。
- 权威边界：Baseline 只保存在 session state；A/B 共享 canonical resolver、renderer、scene 与 calibration overlay，B 仍是 ProjectDocument、history、recovery、Doctor、Save 和 Download 的唯一输入。
- 不变性：固定时钟 E2E 逐字节证明 Compare capture/context/scene/guides/update/exit 前后 formal project、recovery、dirty/beforeunload、history、Doctor JSON、artifact PNG RGBA hashes、artifact byte hashes 与 raw ZIP bytes不变。
- 交互与响应式：真实 production dogfood 发现并关闭 calibration legend 溢出；更新横幅压缩高度时 stage 内滚动且不覆盖 Preview note；1179px 自动丢弃 baseline、保持单 canvas、无横向 overflow。WebKit 程序化焦点可见性 RED→GREEN 已关闭。
- 自动门禁：lint、typecheck、production build/public verifier、canonical golden 1/1、Vitest 45 files / 446 tests、Chromium 57/57、Firefox 57/57、WebKit 57/57；三浏览器均 single worker、zero retry。
- 初次双轴 review：Standards 0 blocking / 1 non-blocking（单用途 media hook）；Spec 2 blocking（sparse/target/Redo seam 与 entry/context fixed-clock closure 证据不足）。已收敛 hook、补齐全部 seams，并在最终三浏览器矩阵复验。
- 最终双轴 review：Spec 0 blocking / 0 non-blocking；Standards 0 blocking / 1 non-blocking judgement call（两个专用 layout hook 的 matchMedia 样板重复）。为避免重新引入单用途通用抽象并保持 Issue #73 surgical scope，该非阻断项保留记录。
- 边界确认：本地 Issue-scoped commit 完成；未 push、merge、close/relabel、deploy，未进入 release/candidate/native/device/cloud/cost 路线。

### Title

`Deliver desktop A/B Compare through Preview, Doctor, and Download`

### Body

## Parent

#72

## What to build

交付完整桌面 A/B Compare 纵向切片：用户从 Live Preview 捕获只读 `A · Baseline`，同时让唯一项目权威 `B · Current` 继续响应现有编辑；两侧在共享 Preview Context 中并排呈现，且比较状态不改变项目、恢复、Doctor 或 Download 产物。

## Acceptance criteria

- [ ] `≥1180px` 的有效可编辑项目显示 Preview-owned `Compare`；进入时冻结完整 baseline，并以等宽 `A · Baseline` / `B · Current` 双 pane 呈现。空 Source、只读、busy 与更窄布局不提供入口。
- [ ] A 始终只读且保持捕获像素；shared recipe、sparse target/scope recipe、Undo/Redo 与 delivery enabled 状态只更新 B。两侧明确标注 target、scope、scene 与 `Delivered` / `Preview only`。
- [ ] A/B 共享 target、scope、Home Screen / Canvas 与 Calibration guides。每侧复用同一 canonical 512×512 render authority、完整 scene 和各自 overlay；supported guide 锚定各自 surface，unsupported context 不残留 stale guide，并共用一份 fixture/非认证说明。
- [ ] `Update baseline` 用当前完整 B 刷新 A，不进入 history、dirty 或 recovery；A/B ProjectDocument 相同时显示 `No project changes since baseline` 并禁用该动作。`Exit compare` 丢弃 A 并恢复焦点；不提供 Apply、Restore、Promote、Swap 或像素差异算法。
- [ ] Choose / Drop / Paste、Text Apply、Sample、Open、Clear、source-changing Undo/Redo 与降到 `<1180px` 都立即退出并丢弃 baseline。Save 保持 compare、只保存 B，且不持久化 baseline；重新进入时重新捕获。
- [ ] Compare 中 target / iOS appearance enablement 可继续变化且只更新 B；A 保留捕获时交付状态。active pane/context 不改变 Download scope，disabled appearance 不被暗示为 delivered。
- [ ] Icon Doctor、warning review、Save 与 Download 只消费 B；A 不进入 ExportAttempt、issues、artifact graph 或 ZIP。固定时钟下进入、切换 context/scene/guides、Update 与 Exit 前后，formal project、recovery、dirty/beforeunload、history、Doctor JSON、artifact pixels/hashes 与 raw ZIP bytes完全不变。
- [ ] 1440×900 完整双列；900–1179、768、390、360 与 200% zoom 使用现有单预览且无横向 overflow。新控件为 native button、至少 44px、visible focus、polite 状态；pane 可访问名称完整，normal/reduced motion 均无 icon crossfade/morph 或 layout-size animation。
- [ ] 以 RED→GREEN 锁定最高用户可见 seam，完成 focused unit/component/E2E、lint、typecheck、完整 Vitest、production build/public verifier 与 clean serial Chromium/Firefox/WebKit Playwright，并对最终 fixed point 完成 Standards + Spec 双轴 review。

## Blocked by

None — can start immediately.

## Scope boundary

- 不引入第二份 Source、独立 pane context、持久化 variant、第二套 resolver/raster backend、diff/score/reveal UI 或移动端 A/B。
- 不修改 ProjectDocument/schema/migration、Doctor/export/artifact 权威，也不进入 Public MVP candidate、native/browser/human/device evidence、deployment、production 或 certification 路线。

## GitHub Issue #75：交付 Preview、Doctor 与 Download 的精确 recipe 数值控件

### Issue #75 Implementation Progress

- [x] 起点门禁：fresh worktree 为 clean `d0d93c3b7d0f9cc73e3d551a716fdc55d6d9da72`；live `origin/main` 与固定点相同
- [x] 规格门禁：完整读取 #74/#75 正文与评论；#75 为 Open、`ready-for-agent`、Parent #74、Blocked by None
- [x] RED→GREEN：七个 slider 均有相邻精确数字输入，双向同步且只更新既有 canonical recipe field
- [x] RED→GREEN：invalid draft、blur/Enter/Escape、Arrow step 与一次 focus session 一条 Undo 满足正式合同
- [x] RED→GREEN：shared/sparse、context switch、busy/export 与 A/B Current-only 保持既有权威边界
- [x] RED→GREEN：fixed-clock real-browser Source → exact recipe → Live Preview → Icon Doctor → Download，证明 ProjectDocument/recovery/history/artifacts/raw ZIP 等价
- [x] 验证 a11y、Light/Dark、reduced motion、1440×900/768×1024/390×844/360×640/200% reflow
- [x] 运行 lint、typecheck、完整 Vitest、production build/public verifier、audit 与 clean serial zero-retry Chromium/Firefox/WebKit Playwright
- [x] 对 `d0d93c3b7d0f9cc73e3d551a716fdc55d6d9da72...HEAD` 完成 Standards + Spec 双轴 `/code-review`，修复全部实质发现并复验
- [x] 更新本节 Review、提交 Issue-scoped exact commit，保持 worktree clean；不 push/merge/close/relabel/deploy，不进入 release 路线

### Issue #75 验证计划

1. Paired controls → verify：Scale、Foreground X/Y、Padding、Gradient Angle、Background Image X/Y 各有一个带单位、范围、step、可访问名称及 44px target 的 editable number；slider 与 number 双向同步。
2. Draft boundary → verify：empty/partial/non-numeric/non-finite/out-of-range/off-step 草稿均显示字段级关联错误且不改变 Preview/ProjectDocument；blur/Enter 恢复 canonical display，Escape 恢复 focus-entry 项目且不留历史或 sparse intent。
3. History/context → verify：一个 focus session 内多次有效更新只产生一条 Undo，Redo 只重放最终值；切换 target/scope/background kind/Source mode/layout 前结束有效会话或拒绝并恢复无效草稿。
4. Shared/sparse/A-B → verify：shared 精确值传播给 inheriting scopes；Customize 只创建既有当前 field 的 sparse override；focus/no-op/invalid/Escape 不物化 override；A/B 中只更新 B · Current。
5. Authority closure → verify：busy/ExportAttempt 同时禁用 slider/number；固定时钟下 slider 与 number 的等价值产生相同 formal project、recovery、history、Preview pixels、Doctor、artifact paths/bytes/hashes 与 raw ZIP bytes，draft/session/error 不进入任何持久产物。
6. Responsive/accessibility → verify：规定的五种布局无横向 overflow，number 至少 16px、visible focus、invalid/error association、native selection/Arrow/Enter/Escape 可用，Light/Dark 与 normal/reduced motion 行为一致且无新增动画。
7. Final gates → verify：每片保留 RED 证据后最小 GREEN；阶段性 typecheck/focused test 通过；最终 lint、typecheck、full Vitest、build/public verifier、audit、三引擎 serial zero-retry Playwright 全部明确 exit 0，review 两轴无实质发现。

### Issue #75 Progress Review

- RED→GREEN：依次捕获缺少 exact Scale、缺少其余 conditional controls、无 invalid/error association、focus session 未收口、Escape 未恢复、Arrow 无步进、响应式 draft 泄漏/空 gesture、Escape 中间值写 recovery、语义 no-op `072` 重写 recovery，以及 sparse sibling/输出闭环证据不足；每项均先确认失败，再以最小 production/test 变化转绿。
- UI/interaction：七个既有 range 均保留并新增相邻 text-backed spinbutton，显示 `%`/`°`，复用既有 min/max/1-step canonical field；valid 即时更新 Preview，invalid draft 留在组件边界，blur/Enter 完成一次 gesture，Escape 取消且不留 history/recovery/sparse intent，busy 同时禁用 slider/number。
- Authority：shared slider 与 number 在固定时钟下得到相同 ProjectDocument、history/recovery、Preview pixels、Doctor、artifact bytes/hashes 与 raw ZIP；Android Play Store sparse exact 90% 只写 `android.subconfigs.playStore.recipe.foreground.scale`，sibling Preview/resolved scopes 与其余 artifact raw bytes 不变，唯一变化路径为 `android/play_store_512.png`。
- A/B/响应式/a11y：A · Baseline 冻结、B · Current 为唯一编辑/导出权威；valid/invalid context 与 899px layout 切换先结算；四个冻结 viewport、200% reflow、Light/Dark/reduced motion、16px 输入、44px target、focus/invalid/error association 均由三引擎回归覆盖。
- 门禁：`lint`、`typecheck`、production build/public verifier、build budget 240.9 KiB / 350 KiB、完整 Vitest 45 files / 454 tests、Chromium/Firefox/WebKit serial zero-retry 180/180 全部 exit 0。`npm audit --omit=dev` 为 0 vulnerabilities；完整 dev audit 仍报告基线未改 package/lock 的 `vite-plugin-pwa → workbox-build` 链 8 high，建议 breaking `--force` 降级，未在本票越界处理。
- 首轮 Standards review 发现台账占位、引用身份代替语义 no-op、可访问文案后缀承担内部类型；首轮 Spec review 同时发现 no-op recovery 与 sparse 外部差分证据不足。代码改用 `sameProjectDocument` 与显式内部标记，新增 no-op/sparse fixed-clock 证据；最终 fixed-point Standards 与 Spec refresh 均 PASS / 0 findings。
- Scope：未改 schema/migration、resolver、RenderPlan、fixtures、Doctor rules、artifact paths 或 atomic export；未部署、push、merge、close/relabel Issue，也未进入 release candidate/evidence、native/device/human、Tart/APFS/installer、cloud/cost 路线。

## Workbench UI 去描边化与紧凑化（2026-08-27，用户驱动）

用户反馈四点：图标网格去方框并扩至每行 8 个；选中图标的文字说明不再直接铺在界面上；全页控件去掉线条方框改用底色等方式；左侧栏行高过松需要紧凑。

- [x] tokens.css 新增 `--control-h`（桌面 32px，≤1024px 触屏恢复 44px），App.module.css 控件高度统一走 token；appBar 保持 52px
- [x] 图标网格：无框透明底 + hover sunken 底 + 选中 ink 14% 浅底；6→8 列（左栏 320→336px）；tooltip nth-child 6→8；骨架 18→24
- [x] 选中信息重设计：无边框紧凑行（样式 select + 颜色 + ⓘ）取代文字块，provenance/授权/商标文字移入 hover tooltip（opacity 过渡）；保留 Icon style / Icon color aria-label
- [x] 全局去描边：约 45 处 border 移除——按钮/输入/分段控件/徽标/卡片改为底色填充（subtle/sunken；选中 ink 反色或 action-soft）；settingsRail/scenarioRail 左右边线、panel 底线、workspace 底线、场景框/弹窗卡边线移除（弹窗用投影）；白色校准线保留
- [x] 紧凑化：panelHeading 40px、sourceTabs/targetList 32px、sourceSummary/effectOption/搜索输入等行高与内边距收紧；预览 rail 的 Artifact Gallery 摘要保持 ≥44px
- [x] 测试同步：App.test.tsx 'Provider · material-symbols' 改断言 toBeInTheDocument；a11y e2e 命中面断言降为 TARGET_SIZE_FLOOR=24（WCAG 2.5.8 AA；≤1024px 视口仍物理 44px）
- [x] 契约同步：.impeccable/surfaces/route.md 与 design-foundation.md 追加 Amendment A3（无描边 + 32px 紧凑控件 + 8 列无框图标网格 + ⓘ tooltip）
- [x] 验证：tsc 0 错、eslint 0 错、vitest 84 files / 853 tests 全过、production build 成功；Playwright 计算样式断言（8 列/无边框/hover/选中底色/tooltip/移动端 44px）全过

验证记录：`npx tsc -b` exit 0；`npm run lint` exit 0；`npm test` 853/853 passed（140s）；`npm run build` exit 0；样式断言：gridColumns=34px×8、perRow=8、iconBtnBorder=0px、hover bg=sunken、selected bg=ink14%、tooltip hover opacity=1、desktop --control-h=32px / 390px 视口=44px、appBar=52px。
# 侧边栏字体优化（sidebar typography compact）

## 改动（src/App.module.css）
- [x] 1. `.settingsRail` 加 compact 作用域：`--type-heading: 13px; --type-control: 13px`，包在 `@media (min-width: 768px)` 内（避免压掉移动端 16px 防缩放规则）
- [x] 2. 删除 `.panelHeading h2` 硬编码 15px（走作用域 token）
- [x] 3. 搜索框/数字输入 16px 硬编码 → `var(--type-control)`（仅侧边栏内的）
- [x] 4. 字重四档制：650→600（标题锚点/主按钮/选中态）、650→500（标签/未选项/次要按钮）、选中态补 600
- [x] 5. 修复重复定义：`.extrasBody/.extrasInput/.extrasGenerate` 删第一块、`min-height: 44px`→`var(--control-h)`；`.targetList strong/small` 合并（strong 12px/600，small mono 11px/400）
- [x] 6. `.targetList strong` 14px→12px/600

## 验证
- [x] V1. vitest 全量（853 基线）
- [x] V2. npm run build（含 tsc + budget）
- [x] V3. 受影响 Playwright：a11y spec（对比度回归）
- [x] V4. dist 计算样式断言：rail 内 h2=13px、input=13px、desktop（viewport 1440）+ mobile（viewport 390，输入回 16px）
- [x] V5. 截图目检（明/暗）

## 部署
- [x] D0. 关闭 sidebar-grok / sidebar-kimi herdr pane（证据完整性纪律）
- [x] D1. wrangler pages deploy dist → https://d7a8eee8.icon-ai0.pages.dev（production/main，2026-09-02 15:00）
- [x] D2. 线上验收（部分）：deployment 预览域全绿（homepage=新构建、CSS 106561B 含 13px scope、与本地 dist 逐字节一致）；用户 dashboard purge 后复验全绿：8/8 采样 text/css、首页引用新哈希、线上 CSS 与本地 dist 逐字节一致、13px scope 标记在线可验、HTTP 200（2026-09-02）
- [x] D3. commit 2ca5482（仅 App.module.css + tasks/todo.md，git show --stat 核对干净）+ push origin main；CI「PR verification」随 push 触发
