# Icon Web technical preview successor handoff — 2026-07-21

## 当前结论

Issue #10 从冻结源码 `90ca5ac83769e6c226c7d03ce5a1137f134f844f` 创建且只使用了一个新 successor candidate。该候选未引用此前 Issue #10 尝试的运行时或持久记录作为证明，已依次完成自动门禁、Android API 37.0 权威、诚实的 iOS Xcode 运行、候选专属 Cloudflare Pages 部署与生产回读、七条桌面真实浏览器行、官方发布版本新鲜度以及独立交付 ZIP。公共 evidence manifest 仍诚实保持 `incomplete`，只因为 Xcode/CoreSimulator、实体 iOS Safari、真人与目标硬件等外部门禁尚未关闭。

## 不可变身份

- 候选：`sha256-cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806`
- 候选闭包：305 files，4,139,658 bytes
- Cloudflare Pages 项目：`icon`，production branch `main`
- 生产部署：`8e38ddb2-565c-4d14-a3c1-ac5dd4ea4cc1`
- 部署 URL：`https://8e38ddb2.icon-ai0.pages.dev`
- 正式域名：`https://icon.namooca.com`
- 交付 ZIP：`tasks/release-evidence/handoff/cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806/icon-mvp-candidate-cf2245af.zip`
- ZIP SHA-256：`d3f9abc4d09c8a1399624ec2d0f8c16c155f7593ff7a2ebbe66cfec1718066f0`
- ZIP：1,518,176 bytes，306 entries（305 个候选文件 + 候选清单）

## 已完成并持久化

- 自动门禁：lint、typecheck、44 files / 428 Vitest、Chromium/Firefox/WebKit 114/114、Web 3/3、golden 1/1、dependency audit 0。
- Android：API 37.0 framework raster、exact RGBA comparison、APK 安装与 MAIN/LAUNCHER Activity presentation 全部通过。
- iOS：候选绑定的物化与结构预检通过；完整 Xcode 26.6 / iOS SDK 26.5 的真实 device-build 诚实返回外部环境门禁，因为本机 CoreSimulator `1051.50.0` 低于 Xcode 要求的 `1051.55.0`。该结果以 `unavailable` 持久化，没有冒充 iOS authority 通过。
- 桌面浏览器：Chrome `151.0.7922.34` / `150.0.7871.129`、Edge `150.0.4078.83` / `149.0.4022.98`、Firefox `152.0.6` / `151.0.4`、Safari `26.5.2` 均完成候选绑定的 Save/Open、取消原子性、Service Worker、关闭源站后的离线恢复和默认三目标 ZIP；各行单 worker、零重试、严格串行且只运行一次。
- 官方版本目录：Chromium Dashboard、Chrome for Testing、Microsoft Edge Update、Mozilla Product Details 均在七条桌面浏览器完成后重新拉取并持久化于 `release-catalog-31a571939408701cca067c01c5281ad8dd41b4d95b98eec75acbf440f2418c52`；Chrome、Edge、Firefox 实测行匹配当前与前一稳定里程碑。
- 生产回读：canonical origin、四个公开信息页、`update.json`、指纹资源、PathKit WASM bytes/MIME/hash/precache、安全 headers，以及真实 Chrome Service Worker 在线/离线导出均通过。
- 交付闭包：ZIP 连续构建两次得到相同 SHA-256；`unzip -t` 无错误；在全新目录解包后，305 个文件逐一复核 bytes/hash，并从身份输入重新得到同一候选 ID；ZIP 条目与候选清单加 manifest 完全相等。

## 当前 evidence 状态

`10 passed / 3 blocked / 0 pending / 1 unsupported`

仍未关闭：

1. `native-projects-all-platforms`：Android 已通过，组合门禁等待 iOS authority。
2. `ios-xcode`：等待将 CoreSimulator 更新到 Xcode 26.6 所需版本并补齐可用的 iOS 26.5 destination 后重新运行真实 device-build。
3. `offline-browser-matrix`：七条桌面行与官方版本目录已完成；只剩受支持的实体 iPhone/iPad 上真实 iOS Safari authority，因此保持 `unsupported`。
4. `task-performance-accessibility`：等待 5–10 名首次用户观察、目标年份主流笔记本、真人 VoiceOver/NVDA/JAWS、真实移动端、200% zoom、reduced-motion 与 forced-colors 会话。

## 下一会话的事实源

按以下顺序读取，不要从 `.tmp` 或 runtime cache 推断发布状态：

1. `tasks/release-evidence/release-candidate.json`
2. `tasks/release-evidence/mvp-evidence.json`
3. `tasks/release-evidence/records/automated/cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806/`
4. `tasks/release-evidence/records/native/cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806/`
5. `tasks/release-evidence/records/browser/cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806/`
6. `tasks/release-evidence/records/deployment/cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806/`

快速复核：

```bash
npm run release:candidate:verify
npm run verify:mvp-evidence -- --allow-incomplete
npm run verify:mvp-evidence
```

前两条应返回 0；第三条应只因上述真实外部门禁返回 2，而不是产品回归。

## 继续工作的边界

- 候选可见文件一旦改变，必须旋转候选并重建全部相关证据；本 handoff 的证据不能转移到新候选。
- 关闭 iOS 门禁前先满足已记录的 Xcode/CoreSimulator/iOS destination 环境条件，再运行候选绑定的 iOS authority 与 native recorder。
- 关闭浏览器矩阵只需新增物理 iPhone/iPad Safari authority；当前桌面七行与官方版本目录属于本候选持久记录。
- 关闭性能/无障碍门禁需新增真人与目标硬件记录；自动证据不能替代这些外部权威。
- 候选不变时不要重复部署，也不要从 `.tmp` 重建发布结论。
