# Icon

[English](README.md) | [简体中文](README.zh-CN.md)

![带平台遮罩、安全区与 Icon Doctor 的图标校准预览](assets/readme/hero.svg)

**把一份 Logo（或短文本）在浏览器本地编译成通过校验的 Android / iOS / Web 图标资产包，预览真实平台遮罩与安全区。**

状态：**Web 技术预览 / 有限发布**（`v0.1.0`，私有包）。这不是「公共 MVP 已就绪」的声明。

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

你带上已有标识（图片、安全 SVG 或短文本），调一份共享配方，在 Android / iOS / Web 遮罩下预览，处理 **Icon Doctor** 问题，然后一次下载包含全部已启用目标的原子 ZIP（含集成说明与校验报告）。

## 功能

- **素材：** 本地 PNG / JPEG / 静态 WebP / 安全 SVG；短文本 + 内置已核对许可证字体；少量标明「示例」的 Try a sample
- **目标：** Android（自适应、Legacy、单色 / Themed、Play Store 512）、iOS AppIcon 目录（Any，可选 Dark / Tinted）、Web（favicon、touch、普通与 maskable PWA 图标、manifest 片段）
- **校准预览：** 平台遮罩、安全区参考线、配方实时更新
- **Icon Doctor：** 阻断错误会拦住导出；警告可在下载前确认
- **原子导出：** Download 打包全部已启用目标；任一目标被阻断则不生成 ZIP
- **项目文件：** 保存 / 打开 `.icon-project`；会话中断可用浏览器恢复
- **本地优先：** 应用与资产加载后，核心编辑、预览与默认三目标导出可离线进行

## 使用

1. 进入空白工作台，**Upload** 素材（或选一个标明示例的 sample）。
2. 确认 **Android**、**iOS**、**Web** 目标（新项目默认全开）。
3. 按需调整前景缩放 / 位置 / padding / trim、背景和确定性效果。
4. 切换目标查看遮罩与安全区。
5. 过一遍 **Icon Doctor**，先修阻断项。
6. **Download** 一次拿到全部已启用目标的 ZIP。
7. 需要续作时 **Save** `.icon-project`。

MVP 界面文案为 English。

## 原理

<details>
<summary>流水线（简）</summary>

1. 导入把素材收成项目文档（共享配方 + 稀疏目标覆盖）。
2. 渲染计划为各产物定义生成规范像素。
3. 平台适配器按版本化 fixture 生成 Android / iOS / Web 目录树。
4. Doctor 做结构与策略校验（例如 maskable 安全区）。
5. 导出把产物、集成说明和校验报告打进同一个 ZIP。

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

开发时只跑聚焦测试；PR CI 会运行完整单测、一次构建和三个浏览器引擎。候选、证据、原生和部署门禁只用于明确的 Public MVP Release Qualification 工作。详见[验证策略](docs/agents/verification.md)。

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
