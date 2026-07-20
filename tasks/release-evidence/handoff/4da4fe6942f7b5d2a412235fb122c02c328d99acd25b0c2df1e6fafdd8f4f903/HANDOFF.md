# Icon Web technical preview successor handoff — 2026-07-21

## 当前结论

Issue #2 已从 `origin/main` 的冻结源码 `8eaab2557fd9c9df4036b00ab6c8e4c56e3cd3c6` 创建并只使用一个 successor candidate。该候选已完成自动门禁、Android API 37.0 权威、七条桌面真实浏览器行、官方版本新鲜度、Cloudflare Pages 确定性部署、生产 HTTP 与浏览器回读，并已生成独立交付 ZIP。公共 evidence manifest 仍诚实保持 `incomplete`，仅因为票据批准保留的 Xcode、实体 iOS Safari、真人与目标硬件外部门禁。

## 不可变身份

- 候选：`sha256-4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903`
- 候选闭包：298 files，3,913,697 bytes
- Cloudflare Pages 项目：`icon`，production branch `main`
- 生产部署：`3c961091-e1cf-436d-ad27-bf874eb014cd`
- 部署 URL：`https://3c961091.icon-ai0.pages.dev`
- 正式域名：`https://icon.namooca.com`
- 交付 ZIP：`tasks/release-evidence/handoff/4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903/icon-mvp-candidate-4da4fe69.zip`
- ZIP SHA-256：`c8f5344f24e9144202124dc20e7cae5cc5c386ce3dfc417cda4d32fa36563cb3`
- ZIP：1,463,268 bytes，299 entries（298 个候选文件 + 候选清单）

## 已完成并持久化

- 自动门禁：lint、typecheck、44 files / 428 Vitest、Chromium/Firefox/WebKit 114/114、Web 3/3、golden 1/1、dependency audit 0。
- Android：API 37.0 framework raster、exact RGBA comparison、APK 安装与 MAIN/LAUNCHER Activity presentation 全部通过。
- iOS：结构预检通过；本机只有 Command Line Tools，因此没有冒充完整 Xcode 26.6 authority。
- 桌面浏览器：Chrome `151.0.7922.34` / `150.0.7871.128`、Edge `150.0.4078.83` / `149.0.4022.98`、Firefox `152.0.6` / `151.0.4`、Safari `26.5.2` 全部完成候选绑定的 Save/Open、取消原子性、Service Worker、关闭源站后的离线恢复和默认三目标 ZIP。
- 官方版本目录：Chromium Dashboard、Chrome for Testing、Microsoft Edge Update、Mozilla Product Details 已在浏览器运行后重新拉取并持久化；Chrome、Edge、Firefox 实测行仍匹配当前与前一稳定里程碑。
- 生产回读：11 个线上资源、安全 headers、PathKit WASM bytes/MIME/precache、公开信息页，以及 Chrome Service Worker 在线/离线导出均通过。
- 交付闭包：ZIP 条目与候选清单完全相等；`unzip -t` 无错误；在全新目录解包并 `git init` 后，298 个文件逐一重哈希得到同一候选 ID。

## 当前 evidence 状态

`10 passed / 3 blocked / 0 pending / 1 unsupported`

仍未关闭：

1. `native-projects-all-platforms`：组合门禁等待 iOS 权威结果。
2. `ios-xcode`：本机没有选中的完整 Xcode 26.6；结构预检通过，但不能冒充 `xcodebuild` / `actool` / `Assets.car` 权威。
3. `offline-browser-matrix`：七条桌面行和官方目录已完成；只剩受支持物理 iPhone/iPad 上的真实 iOS Safari authority，因此为 `unsupported`。
4. `task-performance-accessibility`：等待 5–10 名首次用户观察、目标年份主流笔记本、真人 VoiceOver/NVDA/JAWS、真实移动端、200% zoom、reduced-motion 与 forced-colors 会话。

## 下一会话的事实源

按以下顺序读取，不要从 `.tmp` 或 runtime cache 推断发布状态：

1. `tasks/release-evidence/release-candidate.json`
2. `tasks/release-evidence/mvp-evidence.json`
3. `tasks/release-evidence/records/automated/4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903/`
4. `tasks/release-evidence/records/native/4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903/`
5. `tasks/release-evidence/records/browser/4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903/`
6. `tasks/release-evidence/records/deployment/4da4fe6942f7b5d2a412235fb122c02c328d99acd25b0c2df1e6fafdd8f4f903/`

快速复核：

```bash
npm run release:candidate:verify
npm run verify:mvp-evidence -- --allow-incomplete
npm run verify:mvp-evidence
```

前两条应返回 0；第三条应因上述真实外部门禁返回 2，而不是产品回归。

## 继续工作的边界

- 候选可见文件一旦改变，必须旋转候选并重建全部相关证据；本 handoff 的旧证据不能转移到新候选。
- 若关闭 iOS 门禁，先安装并选择完整 Xcode 26.6，再运行候选绑定的 iOS authority 与 native recorder。
- 若关闭浏览器矩阵，只需要补物理 iOS Safari authority；当前桌面七行与官方版本目录属于本候选持久记录。
- 若关闭性能/无障碍门禁，新增真人与目标硬件记录；自动证据不能替代这些外部权威。
- 候选不变时不要重复部署或从 `.tmp` 重建发布结论。
