# 相邻嵌套圆角：只调内圆角

![对比](radius-compare.png)

外层圆角 R 由父元素决定，内层圆角 r 只有一种正确取值：与外层曲线同心。判断顺序不变：先看子元素四角是否两侧等距，等距的角沿直边量内间距 d（内描边时加上描边宽度），再按 d 与 R 的关系取 r。

| d 区间 | r |
| --- | --- |
| d ≤ 0.5R | R − d |
| 0.5R < d ≤ 1.25R | 0.5R |
| 1.25R < d < 2R | 0.5R 线性过渡到子元素自身圆角 B |
| d ≥ 2R | B（跟随子元素自己的形状约束） |

r 不超过子元素短边的一半。胶囊形（999px）与非等距角（例如左右内间距 14px、上下 6px 的按钮）保留原状：它们的形状由布局决定，改圆角会破坏形状约束。

## 本次实测的两处偏差

| 内层元素 | 外层 R | 描边 | 内间距 | d | 判定 | 原 r | 改为 | Δ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `div.cwpe-item > button.cwpe-star` | 10 | 1px | 6px | 7 | 0.5R<d≤1.25R | 7 | 5 | −2 |
| `div.cwpe-panel > button.cwpe-tbtn`（头部 28×28） | 14 | 0 | 9.5px | 9.5 | 0.5R<d≤1.25R | 8 | 7 | −1 |

## 已合规、未改动的组合

| 内层元素 | 外层 R | d | B | r | Δ |
| --- | --- | --- | --- | --- | --- |
| `div.cwpe-seg > button` | 8 | 2 | 6 | 6 | 0 |
| `div.cwpe-libtabs > button.cwpe-libt` | 8 | 2 | 6 | 6 | 0 |
| `div.cwpe-item > span.bd` | 10 | 7 | 5 | 5 | 0 |
| `div.cwpe-card > button.cwpe-reset` | 12 | 15 | 6 | 6 | 0 |
| `div.cwpe-item > button.cwpe-star`（改后复核） | 10 | 7 | 5 | 5 | 0 |
| `div.cwpe-panel > button.cwpe-tbtn`（改后复核） | 14 | 9.5 | 7 | 7 | 0 |

胶囊形的 `.cwpe-card > input` 和 Codex 原生的 `ComposerLayoutRoot`（22）→ `ComposerLayoutBody`（22，d=0）按规则不动。

## 复核方式

- `tools/expr-radius-audit.js`：遍历页面带圆角的元素，按角判断等距、计算应有 r，输出 R / 描边 / 内间距 / d / B / 实际 r / Δ。
- `tools/radius-report.mjs`：把审计 JSON 按父子对聚合，只留等距角与偏差。
- `tools/cdp-clip.mjs`：按屏幕坐标抓放大区域，做修改前后截图。
- 修改后重跑审计，13 对全部 Δ=0。