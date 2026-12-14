# Icon

[English](README.md) | [简体中文](README.zh-CN.md)

![带平台遮罩、安全区与 Icon Doctor 的图标校准预览](assets/readme/hero.svg)

**把一份图片、目录图标或短文本 Source 在浏览器本地编译成通过校验的 Android / iOS / Web App 图标资产包，并检查受治理的平台遮罩与安全区。**

状态：**Web 技术预览 / 有限发布**（`v0.1.0`，私有包）。这不是「公共 MVP 已就绪」的声明。

## 当前范围

[PLAN.md](PLAN.md) 保留完整实施账本；全部工作的实时状态以完整的 [GitHub Issues tracker](https://github.com/nardinmarcus/icon/issues) 为准。[#100](https://github.com/nardinmarcus/icon/issues/100) 只负责其产品 program 与子票，不覆盖独立的维护、交付或资格工作。

- **当前 Supported：** Android、iOS、Web 与 opt-in macOS、Windows Win32；新项目默认启用前三个目标，显式启用 macOS 后交付正式 AppIcon Asset Catalog，显式启用 Windows Win32 后交付经官方 Windows 工具链验证的正式 ICO 与 Win32 resource integration。
- **已交付的 Workbench 增量：** Live Preflight、Pasted SVG、覆盖全部 Enabled Targets 的 Artifact Gallery、by-value Recipe Presets、含中日韩字体的 Unicode Text 与 Registered Fonts，以及双语 Extras Bundle（PNG、WebP 与 canonical SVG，含显式 Cancel/focus 和强制的最大请求性能合同）。#100 的能力票据 #109 与 #116–#126 均已关闭。
- **尚未完成：** 真实支持设备的 Project Share 证据（[#114](https://github.com/nardinmarcus/icon/issues/114)）、首次使用用户研究（[#6](https://github.com/nardinmarcus/icon/issues/6)），以及 Public MVP Release Qualification（已冻结，#297）。
- **交付状态：** [icon.namooca.com](https://icon.namooca.com) 上的 Web Technical Preview 由 `main` 部署到 Cloudflare Pages（项目 `icon`，生产分支 `main`），每次生产部署都记录来源 commit。这不是 Public MVP Release Qualification。[#157](https://github.com/nardinmarcus/icon/issues/157) 建立了可追溯的交付通道。

## 快速开始

需要 **Node.js >= 22.12**（见 `package.json` 的 `engines`）。

```bash
npm install
npm run dev
```

打开 Vite 打印的地址（一般为 `http://localhost:5173`）。

> [!NOTE]
> **本地边界：** 源图、项目内容、渲染结果和诊断报告留在浏览器内，工作台不会把它们上传到应用后端。详见 [Privacy](public/privacy.html)。

## 它做什么

Icon 是给开发者用的 **App 图标编译器与校验器**，不是通用 Logo 设计器。

你带上已有标识（目录图标、图片、安全 SVG 或短 ASCII 文本），调一份共享配方，检查 Android / iOS / Web 的受治理场景与真实编译产物，处理 **Icon Doctor** 问题，复核不可变 Delivery Manifest，再一次下载包含全部已启用目标的原子 ZIP（含集成说明与校验报告）。

## 功能

- **素材：** governed offline/open-source icon catalogs 与 Iconify discovery；本地 PNG / JPEG / 静态 WebP / 安全 SVG 的选择、拖放和剪贴板输入；经同一 safe-SVG 合同处理的 raw SVG text 粘贴；1–12 个 ASCII 字符 + 12 款内置已核对许可证字体；标明来源的示例
- **目标：** Supported Android（自适应、Legacy、单色 / Themed、Play Store 512）、iOS AppIcon 目录（Any，可选 Dark / Tinted）、Web（favicon、touch、普通与 maskable PWA 图标、manifest 片段）、显式启用后的 macOS AppIcon Asset Catalog（十个扁平 PNG 槽位、`Contents.json`、集成 README），以及显式启用后的 Windows Win32 交付（五帧封闭 ICO、`resource.h`、`app.rc`、集成 README）
- **校准预览：** 平台遮罩、安全区参考线、Home Screen / Canvas scene、桌面 A/B Compare 与只读 Layers summary
- **Scenario Gallery：** 受治理的 Android、iOS、Web Preview Context，与编译证据明确分开
- **产物检查：** Manifest-backed Download Review，以及由真实编译 bytes 构建的 active-target Artifact Gallery
- **Icon Doctor：** 阻断错误会拦住导出；警告可在下载前确认；snapshot-bound Live Preflight 只展示 declared partial subset，不替代完整 Download readiness
- **原子导出：** Download finalize 已复核的同一个 Delivery Compilation Attempt，打包全部已启用目标；任一目标被阻断则不生成 ZIP
- **项目文件：** 保存 / 打开 / 系统共享完全相同的 `.icon-project` bytes；会话中断可用浏览器恢复
- **PNG Extras：** 为 1–20 个唯一的 16–4096 正方形 PNG 尺寸生成独立 deterministic bundle，并提供 inventory 与 provenance；Workbench 显式 Cancel/focus 与 maximum-request performance 验收仍开放
- **Workbench 呈现：** English / 简体中文、System / Light / Dark Appearance、keyboard commands 与可发现的快捷键 Help
- **本地优先：** 应用与资产加载后，核心编辑、预览与默认三目标导出可离线进行

## 使用

1. 进入空白工作台，**Upload** 素材（或选一个标明示例的 sample）。
2. 确认 **Android**、**iOS**、**Web** 目标（新项目默认全开）。
3. 按需调整前景缩放 / 位置 / padding / trim、背景和确定性效果。
4. 切换 target 或 Scenario Gallery entry，检查受治理的遮罩、安全区和平台 context。
5. 在 Artifact Gallery 检查真实 active-target files，再过一遍 **Icon Doctor** 并修复阻断项。
6. 点击 **下载 ZIP**，一步编译并下载全部已启用目标的原子 ZIP。有阻断错误或未复核的警告时会停下并定位原因；如需先看文件清单，可用 **文件 → 先检查文件再下载** 打开 Manifest-backed Download Review。
7. 需要续作时 **Save** 或 **Share** 同一组 canonical `.icon-project` bytes。

Workbench UI 支持 English 与简体中文。Machine identifier、serialized contract、Artifact path、packaged file 和 copied diagnostics 保持 canonical English。

## 原理

<details>
<summary>流水线（简）</summary>

1. 导入把 Source 规范化为一份 Icon Project（共享配方 + 稀疏目标覆盖）。
2. 一个不可变 Delivery Compilation Attempt 冻结项目与受治理 dependency identities。
3. RenderPlan 与平台 adapter 按版本化 fixture 生成真实 Android / iOS / Web Artifact bytes。
4. Immutable Delivery Manifest revisions 是 Download Review、Artifact Gallery、Icon Doctor projection 与最终交付的唯一文件清单。
5. 复核后由同一个 attempt 打包最终 Manifest entries 与 canonical Doctor report，再复开 ZIP 校验闭包与 hash。

产品合同与发布门禁见 [PLAN.md](PLAN.md)。界面规则见 [DESIGN.md](DESIGN.md)。

</details>

## 开发

```bash
npm install
npm run dev          # Vite 工作台
npm test             # Vitest 单测
npm run lint
npm run typecheck
npm run build        # 一次生产构建（含公开文件校验）
npm run preview      # 预览生产构建
```

开发时只跑聚焦测试；PR CI 会运行完整单测、一次构建和三个浏览器引擎。候选、证据和原生门禁只用于明确的 Public MVP Release Qualification 工作。部署只由明确的 delivery 或 qualification ticket 触发；[#157](https://github.com/nardinmarcus/icon/issues/157) 是独立的 current-main Web Technical Preview delivery lane。详见[验证策略](docs/agents/verification.md)。

## 文档

| 文档 | 作用 |
|------|------|
| [PLAN.md](PLAN.md) | 产品范围、平台合同、隐私、发布门禁 |
| [DESIGN.md](DESIGN.md) | UI 体系（Calibrated Gallery） |
| [public/privacy.html](public/privacy.html) | 隐私 / 本地边界 |
| [public/notices.html](public/notices.html) | 声明 |
| [public/sources.html](public/sources.html) | 来源 |
| [public/integration.html](public/integration.html) | 集成说明文案 |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | 第三方声明 |
| [AGENTS.md](AGENTS.md) | Agent / 协作入口 |
| [docs/agents/verification.md](docs/agents/verification.md) | 开发、PR 与发布验证分层 |

## 许可证

本包为 **私有**（`package.json` 中 `"private": true`）。仓库根目录没有公开开源许可证文件。

捆绑的第三方材料见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与生成的 public notices 页面。
