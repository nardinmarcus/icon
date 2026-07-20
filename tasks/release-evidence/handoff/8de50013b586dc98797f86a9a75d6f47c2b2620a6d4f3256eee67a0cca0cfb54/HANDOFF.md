# Icon Web MVP Handoff — 2026-07-20

## 当前结论

`icon` 的本轮 Web MVP 已部署到 `https://icon.namooca.com`，当前冻结候选、线上字节、真实浏览器离线行为和交付 ZIP 已闭环验证。完整公共 evidence manifest 仍诚实保持 `incomplete`，因为 iOS/Xcode、物理 iOS Safari、真人任务与辅助技术会话属于尚未取得的外部权威；这些不阻断当前 Web MVP 在线使用。

## 不可变身份

- 候选：`sha256-8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54`
- 候选闭包：294 files，3,899,898 bytes
- Cloudflare Pages 项目：`icon`，production branch `main`
- 当前生产部署：`e256608e-cf8c-480a-876c-84eb1ba6e068`
- 部署 URL：`https://e256608e.icon-ai0.pages.dev`
- 正式域名：`https://icon.namooca.com`
- 交付 ZIP：`tasks/release-evidence/handoff/8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54/icon-mvp-candidate-8de50013.zip`
- ZIP SHA-256：`9846e05f8e51ccd14a031d21e582c47205f77d72646ed860c1985cf08c2f6dfd`
- ZIP：1,456,756 bytes，295 entries（294 个候选文件 + 候选清单）

## 已完成并持久化

- 自动门禁：lint、typecheck、44 files / 428 Vitest、Chromium/Firefox/WebKit 114/114、Web 3/3、golden 1/1、audit 0。
- Android：API 37.0 权威 Gradle/AAPT2/APK、三层 framework raster、安装与 Launcher Activity 已通过。
- 桌面浏览器：Chrome `151.0.7922.34` / `150.0.7871.128`、Edge `150.0.4078.83` / `149.0.4022.98`、Firefox `152.0.6` / `151.0.4`、Safari `26.5.2` 全部完成候选绑定的 Save/Open、取消原子性、Service Worker、关闭源站后的离线恢复和默认三目标 ZIP。
- 官方版本目录：Chromium Dashboard、Chrome for Testing、Microsoft Edge Update、Mozilla Product Details 已于最终审计时重新拉取并持久化；六个 Chrome/Edge/Firefox 实测版本仍匹配当前与前一稳定里程碑。
- 性能：preview response P95 `14.9 ms / 300 ms`；默认三目标 export P95 `377.3 ms / 3000 ms`；50/50 样本通过。
- 自动无障碍：Chromium、Firefox、WebKit 合计 36/36，0 skipped / unexpected / flaky。
- 生产回读：11 个线上资源、安全 headers、PathKit WASM bytes/MIME/precache、公开信息页、Chrome Service Worker 断网重载和在线/离线 29-entry / 28-artifact ZIP 均通过。
- 交付闭包：ZIP 条目与候选清单完全相等；在全新目录解包并 `git init` 后，294 文件逐一重哈希得到同一候选 ID；`unzip -t` 无错误。

## 当前 evidence 状态

`10 passed / 3 blocked / 0 pending / 1 unsupported`

仍未关闭：

1. `native-projects-all-platforms`：组合门禁等待 iOS 权威结果。
2. `ios-xcode`：本机没有选中的完整 Xcode 26.6；结构预检通过，但不能冒充 `xcodebuild` / `actool` / `Assets.car` 权威。
3. `task-performance-accessibility`：等待 5–10 名首次用户观察、目标年份主流笔记本、真人 VoiceOver/NVDA/JAWS、真实移动端、200% zoom、reduced-motion 与 forced-colors 会话。
4. `offline-browser-matrix`：七条桌面行和官方目录已完成；只剩受支持物理 iPhone/iPad 上的真实 iOS Safari authority，因此为 `unsupported`。

Xcode 不是当前 Web MVP、Cloudflare 部署或浏览器导出的依赖；只在关闭 iOS Asset Catalog 与三平台组合门禁时需要。

## 下一会话的事实源

按以下顺序读取，不要从 `.tmp` 推断发布状态：

1. `tasks/release-evidence/release-candidate.json`
2. `tasks/release-evidence/mvp-evidence.json`
3. `tasks/release-evidence/records/browser/8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54/`
4. `tasks/release-evidence/records/native/8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54/`
5. `tasks/release-evidence/records/deployment/8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54/`
6. `tasks/release-evidence/records/manual/8de50013b586dc98797f86a9a75d6f47c2b2620a6d4f3256eee67a0cca0cfb54/`

快速复核：

```bash
npm run release:candidate:verify
node scripts/verify-mvp-evidence.mjs --allow-incomplete
node scripts/verify-mvp-evidence.mjs
```

前两条应通过；第三条应因上述真实外部门禁返回 `exit 2`，不是产品回归。

## 继续工作的边界

- 若只继续产品设计或 Web 迭代，先明确会旋转候选；任何候选可见文件变更都需要重新生成候选并重建对应证据。
- 若关闭 iOS 门禁，先安装/选择完整 Xcode，再运行 candidate-bound iOS release 与 native evidence recorder；不得复用旧候选结果。
- 若关闭浏览器矩阵，只需要物理 iOS Safari 权威；桌面七行和官方版本目录无需无条件重跑。
- 若关闭性能/无障碍门禁，新增真人和目标硬件记录；现有自动证据只能作为部分证据。
- 生产域名和 Pages 绑定已经 active；候选不变时不要重复部署。
- 当前 Git 为 unborn `main`，没有 `HEAD`，工作区文件均未跟踪；不要把 Git 状态误当成候选状态，也不要未经明确决定创建首个提交。

## 建议的新会话开场

> 继续 `/Users/dapeng/projects/icon`。先读当前候选 handoff、release-candidate 和 mvp-evidence；不要重跑已完成的桌面浏览器矩阵或重新部署同一候选。优先决定下一阶段是产品迭代，还是补齐物理 iOS Safari / Xcode / 真人辅助技术外部门禁。
