---
target: v3.1 方案稿整体评估
total_score: 30
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
timestamp: 2026-08-26T06-05-03Z
slug: tmp-ui-redesign-proposal-html
---
# Critique: .tmp/ui-redesign-proposal.html (v3.1 Platform Ledger 方案稿)

⚠️ DEGRADED: single-context (no sub-agent tool exposed in this session)

## Design Health Score: 30/40 (Good)
| # | Heuristic | Score |
|---|-----------|-------|
| 1 | Visibility of System Status | 3 |
| 2 | Match System / Real World | 3 |
| 3 | User Control and Freedom | 3 |
| 4 | Consistency and Standards | 3 — 三种"选中"词汇并存 |
| 5 | Error Prevention | 3 |
| 6 | Recognition Rather Than Recall | 3 |
| 7 | Flexibility and Efficiency | 3 |
| 8 | Aesthetic and Minimalist Design | 3 |
| 9 | Error Recovery | 3 |
| 10 | Help and Documentation | 3 |

## Design Specificity
签名层（校准井 mask/safe-zone/度量标注、窄体×mono 双字体角色、发卡线仪器节奏）产品特异性强；控件层（分段控件、搜索、Chip、Switch）是直角化的通用 SaaS 词汇，未承载产品性格。Detector: 26 findings (12 字号 off-ramp / 8 调色板外颜色 / 5 圆角外值 / 1 dark-glow)。浏览器注入 117 条：undersized-ui-text ×95, low-contrast ×17 (--faint 3.0:1 违反 AA), tiny-text ×12。

## Priority Issues
- [P1] --faint #8b909a 在 #f7f8f9 上 3.0:1，17 处语义文本低对比，违反 AA → 语义 meta 升 --mute
- [P1] 全面 0 圆角与用户诉求冲突 → 圆角阶梯（控件 8 / 磁贴 10 / 井 12 / 999 保留），契约修订 A2
- [P2] 微字号过载（95 处 <11px，CJK 会糊）→ 语义 meta 底线 11px
- [P2] 控件命中面积 <44px（switch 32×18、icon-btn 32、滑杆拇指 10px 方块）→ 透明 padding 撑命中区 + 圆形拇指
- [P2] 三种选中词汇（seg 白卡 / chip 墨底 / tile 青环）→ 统一墨边框+浅底，青色只留度量与聚焦
- [P3] Hover Card 零偏移彩色光晕 → 带偏移中性阴影；caret 颜色未主题化；macOS disabled 仅靠透明度

## Persona Red Flags
- Alex: 图标网格只能鼠标逐点、+100 需点击，缺键盘流
- Jordan: specimen/safe-zone 术语无解释；纯图形图标对新手是门槛
- Sam: 命中面积不足 + faint 低对比文本不可读
