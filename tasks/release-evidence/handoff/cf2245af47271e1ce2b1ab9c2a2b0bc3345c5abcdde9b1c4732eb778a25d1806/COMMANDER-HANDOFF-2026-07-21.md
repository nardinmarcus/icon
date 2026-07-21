# Icon Commander handoff — 2026-07-21

## 当前权威状态

- 仓库：`nardinmarcus/icon`
- 分支：`main`
- 候选源码 HEAD：`37b7507f83084c4886134d4363dfe9a9996d6a3b`
- 生产站点：`https://icon.namooca.com`
- 冻结候选：`sha256-cf2245af47271e1ce2b1ab9c2a2b0bc3345c5abcdde9b1c4732eb778a25d1806`
- 候选闭包：305 files / 4,139,658 bytes
- 证据状态：10 passed / 3 blocked / 0 pending / 1 unsupported
- Web 技术预览已通过当前机器可控证据；PLAN 定义的公共 MVP 尚未达到。

Issue #10 已在独立终验后合并、推送并关闭。其证据包含自动门禁、Android API 37 权威、七条真实桌面浏览器行、官方浏览器版本新鲜度、Cloudflare 生产部署与回读，以及可冷验证的候选 ZIP。

## 仍开放的真实外部门禁

- [#3](https://github.com/nardinmarcus/icon/issues/3)：Xcode 26.6、SDK 26.5 与 CoreSimulator 1051.55 可见，但 iOS 26.5 Platform 和 Simulator runtime 未安装。候选绑定的五文件预检通过，device/simulator build 未开始。探测期间 `simctl list runtimes` 曾意外触发 Xcode 自动组件设置；未执行安装器、sudo、`softwareupdate`、App Store、`xcodebuild -runFirstLaunch` 或下载命令。该事实已写入 Issue。
- [#4](https://github.com/nardinmarcus/icon/issues/4)：没有连接可用的实体 iPhone/iPad，无法执行真实 iOS Safari 在线/离线权威。
- [#5](https://github.com/nardinmarcus/icon/issues/5)：缺少真人 VoiceOver、NVDA、JAWS 会话及对应 Windows 环境/操作者。
- [#6](https://github.com/nardinmarcus/icon/issues/6)：尚未组织 5–10 名首次目标用户；没有候选绑定的匿名 cohort/attempt 记录。
- [#7](https://github.com/nardinmarcus/icon/issues/7)：缺少目标年份主流笔记本、实体移动设备及真人 200% zoom、reduced-motion、forced-colors/high-contrast 验收。

以上每个 Issue 都已在不同的 fresh Session 中执行并由 Commander 独立复核。各分支均无 Git 修改或提交，因此没有可合并内容；Issue 保持 `OPEN / ready-for-human`。不要用自动化、模拟器、响应式视口、桌面 WebKit 或 agent 自测替代真人/实体设备权威。

## 下一步执行顺序

1. 外部条件到位后，为 #3、#4、#5、#6、#7 分别新建独立 Session；它们可并行收集互不依赖的原始记录。
2. 任何产品或候选可见文件变更都会使当前候选失效，必须停止外部验收并重新冻结 successor candidate、重建全部候选证据。
3. 只有 #3–#7 全部真实通过、证据提升并分别合并关闭后，才为 [#8](https://github.com/nardinmarcus/icon/issues/8) 新建独立 Session，运行严格公共 MVP 终审。
4. #8 的严格 verifier 必须 exit 0；在此之前继续使用“Web 技术预览”，不得称为公共 MVP。

## 新会话启动检查

按顺序读取：`AGENTS.md`、`PLAN.md`、`tasks/todo.md`、`tasks/lessons.md`、`tasks/release-evidence/release-candidate.json`、`tasks/release-evidence/mvp-evidence.json`，再读取目标 GitHub Issue 及其最新评论。Git、持久 evidence 和真实外部环境是事实源；不要从旧 worktree、`.tmp` 或 runtime cache 推断完成状态。

快速复核：

```bash
npm run release:candidate:verify
npm run verify:mvp-evidence -- --allow-incomplete
npm run verify:mvp-evidence
```

当前预期退出码依次为 `0 / 0 / 2`。第三条只因上述外部门禁返回 2。

历史失败审计 worktree `issue10-final`、`issue10-final-2`、`issue10-final-3` 仍保留，仅用于审计；不得当作当前分支、候选或证据真源。
