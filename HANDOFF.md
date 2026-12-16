# 交接说明（给下一个接手的 agent）

> 这份文件只写给接手的人（或 agent）。项目自己的说明看 [README.md](README.md)，完整变更史看 [CHANGELOG.md](CHANGELOG.md)。

## 0. 一页概览

**是什么**：Offer Compare —— 把几个工作 Offer 拆成「收入成本 / 时间自由 / 居住舒适 / 职业成长 / 稳定性」五个可比较的维度，打权重、算分、排名，并且每个结论都能回答「为什么」。纯前端（Vite 8 + 原生 JS + 手写 SVG/CSS），没有服务器、没有数据库，数据全在浏览器 `localStorage`。

**当前状态**：版本 **1.14.0**，git 干净，最近提交 `66dd4a4 feat: 第一屏只问三样（1.14.0）`。

| 项目 | 状态 |
|---|---|
| 源码 | `src/` 45 个文件，原生 ES Module，无框架无图表库 |
| 自测 | `npm test` 十一层、约 1.66 万条断言，全绿 |
| 浏览器冒烟 | `npm run smoke` 30/30（headless Edge） |
| 构建 | `npm run build` 通过；`npm run demo:html` 产出单文件网页（约 217 kB，双击可开） |
| Lint / 格式 | ESLint 9 flat config + Prettier 3，均干净 |
| 发布 | `CHANGELOG.md` 单一来源 → `npm run gen:changelog` → `src/data/releases.generated.js`；`npm run check:release` 校验 4 项 |

**没做且明确搁置的**：没有部署上线和域名；没有真机（iOS/Android）实测；埋点开关留着但没选服务商；没有后端。

## 1. 上手 5 分钟

```bash
npm ci                 # 用 package-lock.json 装依赖（Node 22+；当前开发机 Node 24）
npm run dev            # http://localhost:5273
npm test               # 十一层断言，一条不能红
npm run build          # 产物在 dist/
npm run smoke          # 真浏览器冒烟；需要本机 Edge（可用 OC_EDGE 指定浏览器路径）
npm run lint && npm run format:check
npm run demo:html      # 生成单文件网页 offer-compare-demo.html
```

调试直接用页面 URL 状态，不用点：`#step=1..4`、`#step=4&calib=demo`、`#step=4&demo=partial`、`?test=1` 体验模式、`#r=v1.…` 只读分享。

## 2. 地图：先读哪几个文件

按顺序读，二十分钟能摸清全貌：

1. [README.md](README.md) —— 功能、四步交互、已知简化、发版流程
2. [docs/逆向拆解.md](docs/逆向拆解.md) —— 20 节，每一节是一个**为什么这样做**的决策记录（数学骨架、Fallback、为什么 LLM 只放输入层、为什么加第五维……）
3. [docs/深度测评.md](docs/深度测评.md) —— 自己挑自己毛病的历史记录（12 个模型缺陷 + 风险清单 + 还剩什么没修），想改模型前必读
4. [src/data/presets.js](src/data/presets.js) —— 五维定义、五个人格权重、四份示例 Offer
5. [src/domain/](src/domain) —— 全部纯函数：`offers.js`（解析+Fallback+钳制）→ `metrics.js`（18 个子指标）→ `scoring.js`（权重/排名/置信度）→ `explain.js`（归因/反事实/报告）
6. [src/ui/store.js](src/ui/store.js) —— 唯一的状态容器（持久化、hash 路由、校准流程、导入、只读模式）

依赖方向：`data → domain → ui → main.js`，`services` 只被 `ui` 调。**`domain/` 不许 import `ui/` 或 `services/`。**

## 3. 必须守住的不变量（改代码前先看这一节）

这些是产品可信度的地基，也是面试/评审时被追问的地方：

1. **评分链路永不经过模型**。`normalizeWeights → scoreOffer → rankOffers → findCounterfactual` 必须同输入同输出可复现。LLM 只允许做两件事：产出可人工核对的输入（聊天记录 → 字段），或改写已经算完的结论（问题清单 / 三种受众说法 / 谈薪邮件）；没有密钥或调用失败就退回模板，**结论和数字都由代码给定**（见 [src/services/narrate.js](src/services/narrate.js) 与 `docs/逆向拆解.md` §15、§16）。
2. **没有月薪不参与排名**（`comparable = metrics.resolved.base != null`），降级成「信息不足」并留在「未参与比较」卡里，不猜。
3. **越界输入要钳制并告诉用户**（`FIELD_RANGES` + `issues`，见 [src/domain/offers.js](src/domain/offers.js)）；UI 必须显示「估算 N 项」「含 N 项模型推断」这类来源标签。
4. **解释必须闭合**：各维度贡献之和应等于分差；剔除维度时残差超阈值要提示（`contributionGap`，见 [src/domain/explain.js](src/domain/explain.js)）。
5. **文案里的数字要有探针撑腰**。例如校准只承诺「看方向」（`scripts/audit-model.mjs` §7 的蒙特卡洛结果），不许在 UI/文档写「误差 ±10 分」。
6. **版本只有一个源**：改 `CHANGELOG.md` → `npm run gen:changelog`；`src/data/changelog.js` 不许再出现手写 `RELEASES`，`check:release` 会拦。
7. **加功能就加测试**：新脚本 `scripts/test-*.mjs` 挂进 `package.json` 的 `test` 链；改 UI 结构时同步 `scripts/smoke.mjs`。
8. **测试、lint、build 全绿才提交**；提交信息沿用现状前缀（`feat:` / `fix:` / `docs:` / `test:` / `chore:`），中文一句话写清"做了什么"。
9. **不引后端、不引新依赖**，除非用户明确要求——当前"零后端"是产品承诺的一部分（数据只在本地）。
10. **源码改动用 node 脚本的 `fs.readFileSync/writeFileSync`**（先 `replace(/\r\n/g, '\n')` 再写回）；本机是 Windows，PowerShell 的 `Get-Content | Set-Content` 会把 UTF-8 中文读成 GBK 直接写坏文件，`node -e` 的引号也会被吞。

## 4. 已知限制（不是 bug，是取舍）

摘自 README「已知简化」与 `docs/深度测评.md` §9–§11，完整列表在 `src/data/sources.js` 与界面「数据从哪来 / 我做不到的」弹层里：

- 无社保缴费基数上限；年终奖并入综合所得计税（没做单独计税）；城市数据为估算值（18 城 + 其他城市），没有真实房源与薪资数据源。
- 人格预设权重是手调的，不是问卷标定；16 道二选一只能分辨方向，分辨不了 15 分 vs 20 分。
- 等价月薪是线性外推，涨薪 >30% 时会被税和房租占比掰弯。
- 稳定性只来自「单位性质 + 用工性质」（两事实两约定），公司经营状况、裁员传闻、编制改革细则都没进模型；央企名录是 2026-10 快照。
- LLM 导入可能抽错、可能被原文指令干扰、需要网络与密钥、没有缓存批量；`amenity`/`industry` 是城市级配置，始终按已知计入覆盖率。
- 没做：真机实测、部署上线、埋点选型（`src/services/analytics.js` 的 `CONFIG` 默认空）。

## 5. 如果继续深挖，建议的候选任务（按价值排序）

1. **五险一金按城市基数 + 年终奖单独计税**：改 [src/domain/metrics.js](src/domain/metrics.js) 的 `estimateNet`/`takeHomeMonthly`；城市字段在 [src/data/cities.js](src/data/cities.js)；需加 `test-domain.mjs` 断言（例如同一薪资在不同基数城市税后差多少）。验收：`tax`/`socialInsurance` 拆分可解释。
2. **同城自动调权**：换城市后权重不动是已知缺陷，可在 `store.js` 里做"城市变了就提示是否用该城人格预设"，注意别破坏"权重只由用户/校准决定"的语义。
3. **实时公司经营数据**：目前只有 100 家央企名录快照 + 2 条公开事实。接入需要外部数据源与出处规范（`docs/逆向拆解.md` §16 已写明"没有可引用数据源就不写死分数"的原则）。
4. **部署与只读分享增强**：`share.js` 的 `#r=v1.…` 已把整个状态放进 hash（长链接），可改短链/静态托管；`public/og.png` 与 `index.html` 的 OG 标签是本地相对路径，部署后需换绝对地址。
5. **埋点选型**：填 `src/services/analytics.js` 的 `CONFIG`（plausible/umami），只发事件名不发内容。
6. **真机与打印核对**：按 [docs/上线清单.md](docs/上线清单.md) 过一遍；`docs/实测脚本.md` 有 8 人盲测流程与 `npm run tests:report` 汇总命令。

## 6. 交接包内容

- 整个 git 仓库（含 `.git` 历史，共 111 个 tracked 文件）
- 生成物：`offer-compare-demo.html`（单文件网页，可直接双击）
- **不含**：`node_modules/`（`npm ci` 还原）、`dist/`（`npm run build` 还原）

## 7. 环境备忘

- 开发机：Windows 11，Node v24.21.0，npm 11.19.0；CI 用 Node 22（`.github/workflows/ci.yml`：`npm ci` + `npm test` + `npm run build` + JS 体积上限 400 kB）。
- LLM 配置在页面「从聊天记录导入 → 接口配置」里填，存在浏览器 `localStorage`（deepseek / openai / custom 三种预设，BYO key）。
- smoke 需要本机 Edge；`OC_EDGE` 可覆盖路径。
- 截图：`node scripts/shot.mjs <url> <out.png> [width] [print] [fresh]`，依赖本机 Chrome/Edge 与 CDP。
- 发版：`npm run release -- 1.15.0 "一句话标题"` 或手动改 `package.json` + 在 `CHANGELOG.md` 顶部插入带 `<!-- site -->` 段落的新小节，再 `npm run gen:changelog && npm run check:release`。

## 8. 署名与用途

原始项目来自用户 2026-04 简历中的「Offer Compare | AI 城市 Offer 决策辅助系统」（独立设计开发），本仓库是按该公开描述做的逆向重建与持续迭代 Demo。对外表述时如实说明来源，不要写成"从零原创的商业产品"。
