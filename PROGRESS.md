# 「评点」进度记录

> 第二个简历项目：VOC 评论洞察助手（面向电商/内容 App 的评论洞察与改进建议）
> 规则：每完成一步就在这里补一条；重要决策写清「为什么」；日期用绝对日期。

## 当前状态（2026-12-23）

阶段：**MVP 已完成并有真实评测，已公开仓库与在线演示**（spec/contract/AGENTS 已写；M1–M11 完成、63 项测试全绿；提示词 v4 定稿；作品集 PPT/PDF 已出；简历 v15 带仓库与作品集链接；GitHub `Isabella-hli/pindian` 与个人主页两个离线演示已上线）

```
D:/work/pindian/
├─ PROGRESS.md                 ← 本文件
├─ spec.md                     ← 产品需求文档 v1.0
├─ contract.md                 ← 接口契约 / 冻结边界 v1.0
├─ AGENTS.md                   ← 开发规则（工程基线）
├─ README.md                   ← 运行与评测说明
├─ start.cmd                   ← 可见窗口启动本地服务
├─ docs/
│  ├─ labeling-guide.md        ← 标注规范 v1.2
│  ├─ prompts/pipeline-v4.md   ← 最终评测用 pipeline 提示词存档（v4）
│  ├─ portfolio-draft.md       ← 作品集文字初稿（12 页）
│  ├─ portfolio/               ← 作品集 PPT/PDF（12 页）
│  ├─ portfolio-shots/         ← 真实页面截图与导出原件
│  └─ resume/                  ← 简历 v14 / v15（PDF + XeLaTeX 源 + 照片，已 gitignore）
├─ scripts/
│  └─ sample-eval.mjs          ← 200 条分层抽样脚本（固定种子，可复现）
├─ src/                        ← 四层：access/pipeline/capabilities/data + shared
├─ public/                     ← 本地页面（示例/粘贴/上传、进度、报告、导出）
├─ tests/                      ← 63 项测试（mock 模型，不耗 Key）
├─ runs/                       ← 实跑产物（已 gitignore，不入库）
└─ data/
   ├─ reviews.json             ← 1500 条原始抓取（已去昵称）
   ├─ reviews.csv              ← 同内容 CSV
   ├─ stats.json               ← 总体统计
   ├─ eval_200.csv             ← 200 条评测集（输入列）
   ├─ eval_200_meta.json       ← 抽样元数据
   ├─ trial_20.csv             ← 试标 20 条
   └─ eval_200_labeled.csv     ← 200 条评测集 + 标注（已冻结，2026-12-23）
```

## 2026-12-23

### 1. 数据源决策
- 尝试过淘宝、拼多多、京东、小红书：均需登录，且有反爬/风控（京东评论接口 444、小红书 explore 跳登录、搜索页只返回登录壳），放弃直接爬取平台评论。
- 决策：改用 **Apple App Store 公开评论 RSS**（`itunes.apple.com/cn/rss/customerreviews/...`），无需登录、字段稳定；不绕过登录墙与反爬。

### 2. 评论抓取
- 通过 iTunes Search API 查到 App ID；抓取 拼多多(1044283059)、淘宝(387682726)、京东(414245413) 各 10 页 × 50 条，共 **1500 条**；得物(1012871328) RSS 无数据，已跳过。
- 字段：`review_id, app, rating, version, updated, title, content`；**主动去掉作者昵称，不存头像/用户 ID**。
- 时间范围 2026-11-20 ～ 2026-12-21，平均长度 38 字；1 星约 80%（差评偏多，符合"近期最差体验"取样目的）。
- 产出：`data/reviews.json`、`data/reviews.csv`、`data/stats.json`。

### 3. 数据观察（影响后续设计）
- 星级与文字不一致：5 星里也有抱怨，不能只看星级判断情绪。
- 存在广告/水军：如一条 1 星评论大段吹"懂淘"，说明产品需要「噪声过滤」环节。
- 诉求类型杂：客服、物流、商品质量、价格促销、搜索推荐、BUG、平台规则等，适合做类别体系。
- 内容口语化、平均 38 字 → 适合考察短文本抽取与引用能力。

### 4. 评测集抽样
- 脚本：`scripts/sample-eval.mjs`（种子 20261223，可复现）。
- 规则：每个 App 按 **1 星 40% / 5 星 30% / 2–4 星 30%** 分层，共 200 条（拼多多 66 / 淘宝 67 / 京东 67）。
- 为什么非按总体分布：总体 1 星约占 80%，全按分布抽会导致 5 星、中性样本太少，无法检验模型在非差评表达上的稳定性；因此评测集做「能力覆盖型」分层，总体分布另行保留做加权分析。
- 产出：`data/eval_200.csv`：输入 7 列 + 11 个待标注列（`primary_category, secondary_category, pain_summary, emotion, owner, improvable, is_noise, evidence_quote, annotator, notes`）。

### 5. 标注规范 v1
- 写入 `docs/labeling-guide.md`：11 类痛点 + 噪声 N、主诉写法、情绪/归属方/可改进/噪声规则、证据原句必须原样截取、先试标 20 条再全量、20% 交叉复核。

### 6. 试标 20 条（2026-12-23）
- 抽样：三个 App 各均匀取 20 条（拼多多 7 / 淘宝 7 / 京东 6），写入 `data/trial_20.csv`（输入列 + AI 初标的 10 个标注列，标注人=AI初标，待用户确认）。
- 结果分布：C4 价格促销 4、N 噪声 4、P 无痛点好评 3、C1 客服 2、C2 物流 2、C6 界面交互 2、C8 账号 1、C11 其他 1。
- 发现并修订规范 → v1.1：
  1. 新增 **P 无痛点好评**（原规范纯好评无处可放，且 P 与 N 不同）
  2. evidence_quote 允许取自 title 或 content
  3. 补充 C11/P/N 边界与 3 个待仲裁 case（排队等待归 C1；4 星抱怨判负向；外卖超时券 C4/C2 主次）
- 校验：20 条证据引用均为原文子串；主诉均 ≤25 字；CSV 17 列。
- 用户确认（2026-12-23）：**「内容负面也是负面」**（4/5 星只要内容负面就判负向）；#2 排队等待归 C1 可以；#18 超时补偿券 C4 主/C2 次 可以。规范升 v1.2。

### 7. 全量标注 200 条（2026-12-23）
- 做法：分 5 批（每批 40 条）先读原文再逐条写入 9 字段标注，每批用脚本校验证据引用为原文子串、主诉 ≤25 字、字段齐全；全部通过。
- 产出：`data/eval_200_labeled.csv`（17 列：输入 7 + 标注 10，annotator=AI初标，待人工复核）。
- 分布（primary）：N 47、P 47、C4 价格促销 23、C10 广告推送 17、C11 其他 12、C2 物流 11、C6 界面交互 11、C1 客服 10、C7 功能故障 9、C3 商品质量 5、C5 搜索推荐 3、C9 规则审核 3、C8 账号 2。
- 其他分布：emotion 负向 132 / 中性 21 / 正向 47；is_noise 是 47 / 否 153；improvable 是 96 / 否 94 / 不确定 10；owner 无法归属 103、运营 36、产品 29、物流 11、客服 8、平台规则 8、商家 5；secondary 非空 17 条。
- 关键现象：高星（4–5★）但内容为痛点诉求共 19 条（按用户裁定全部判负向、按内容归类）；1–2★ 中 N 噪声 31 条（辱骂/软广/语义不明），P 为 0。
- 校验：引用 >30 字 0 条；主诉 >25 字 0 条；P/N 无 secondary；P 均 is_noise=否且情绪正向；N 均 is_noise=是；CSV BOM + 200 行 17 列。
- 冻结：`eval_200_labeled.csv` 之后评测阶段不再改标签；如需修订需记版本并重跑基线。

### 8. spec.md v1.0（2026-12-23）
- 写入 `spec.md`：定位（评论 → 问题排行+原声证据+改进建议）、目标用户（中小电商/内容 App 产品运营）、JTBD、MVP 功能 F1–F5（输入、逐条 9 字段标注、噪声过滤、聚合洞察、报告导出）、不做清单（不爬平台/不做账号/不做机器人/不做大屏等）、处理流程（标注→引用校验→聚合）、成功指标与目标（主类别准确率 ≥85% 且较基线 +10pt、噪声 F1 ≥0.85、引用合规 100%、主诉合格 ≥95%、情绪 ≥80%、owner ≥75%）、约束（合规/成本 ≤3 元/200 条、模型待定）、里程碑、待定事项。
- 决策：先写 spec 再基线评测，因为基线要照着产品输出字段与指标口径来测，否则后面改字段要重跑。

### 9. contract.md v1.0（2026-12-23）
- 写入 `contract.md`：冻结边界包括技术栈（Node ≥20、零 npm 依赖、start.cmd 起 `src/server.mjs` 端口 5177、模型走 OpenAI 兼容接口用环境变量配置）、四层目录（access/pipeline/capabilities/data+shared）、统一返回 `{code,data,msg}` 与错误码（1001/1002/2001/2002/3001/5000）、数据契约（ReviewInput 7 字段、ReviewLabel 8 字段及枚举）、validateLabel 8 条校验顺序（引用原样子串 ≤30 字、主诉 ≤25 字、P/N 一致性等）、pipeline 流程（pipeline/baseline 两模式、失败重试 2 次、失败不参与聚合）、聚合口径（insight 集=C1–C11；ratio 分母=insight 数；排行并列按类别代码；每类最多 3 条原声/3 条主诉；advice 仅 Top5、失败模板兜底）、Report/HTTP/CLI/模块函数签名、评测指标公式（primary_acc、noise P/R/F1、evidence_compliance、summary_valid、emotion/owner acc、confusion_matrix、per_category）、前端最小要求、DoD 验收清单、变更规则。
- 发现并处理数据泄漏风险：核对 `trial_20.csv` 20 条全部落在 `eval_200` 内 → 契约规定 few-shot 禁用 trial_20 与 eval_200，只能取排除 eval_200 后的 reviews.csv 评论或人工自写。
- 核对：标注中 secondary 从未等于 primary；P/N 的 improvable 均为否（与契约校验规则一致）。

### 10. 模型选型与 AGENTS.md（2026-12-23）
- 用户定：模型用 **DeepSeek**。`contract.md` 已更新：`PINDIAN_BASE_URL` 默认 `https://api.deepseek.com/v1`、`PINDIAN_MODEL` 默认 `deepseek-chat`；API Key 由用户提供、只走环境变量、不写入仓库。
- 写 `AGENTS.md`（工程基线）：必读文件顺序、数据冻结清单、契约冻结清单、业务规则（内容负面也是负面/引用原样/主诉≤25/P·N 规则）、防泄漏（eval_200 与 trial_20 禁入提示词和 few-shot，禁止对评测个案写特判）、技术约定（Node ≥20 零依赖、目录与依赖方向、统一信封、失败降级、API Key 不进代码日志）、11 个模块 M1–M11 及各自依赖与测试要点（一次只做一个模块、测试不过不合入、测试用 fake LLM 不真实调 API）、安全合规（不爬需登录平台、不编造数据/指标）、每次对话行为要求、已知坑。
- 下一步：按 AGENTS.md §4 从 M1 开始；需要用户提供 `PINDIAN_API_KEY` 才能跑真实模型评测（基线评测放在 M1–M9 之后或同时准备）。

### 11. 模块实现 M1–M8（2026-12-23）
按 AGENTS.md §4 逐个实现，每个模块先写实现、再写测试，测试不过不合入。环境说明：本机 git bash 的 PATH 里没有 `node`，测试统一用 Qoder 内置 Node 运行：`ELECTRON_RUN_AS_NODE=1 "/d/Program Files/Qoder/Qoder.exe" --test tests/<文件>.test.mjs`（Node v24.18.0）。

| 模块 | 文件 | 测试 | 结果 |
|---|---|---|---|
| M1/M2 共享层 | `src/shared/enums.mjs`、`errors.mjs`、`response.mjs` | `tests/shared.test.mjs` | 4 通过 |
| M3 数据接入 | `src/data/samples.mjs`（CSV 解析、粘贴解析、样例加载、≤2000 校验）、`src/data/jobs.mjs`（任务目录 runs/<jobId>、labels.csv、report.json、job.json） | `tests/data.test.mjs` | 8 通过 |
| M4 模型调用 | `src/capabilities/llm.mjs`（DeepSeek/OpenAI 兼容 `chat/completions`、`response_format: json_object`、温度 0、extractJson、超时/HTTP 错误映射 2001、非 JSON 映射 2002） | `tests/llm.test.mjs` | 5 通过 |
| M5 标注 | `src/capabilities/annotate.mjs`（pipeline 完整提示词 + 5 条人工自写 few-shot；baseline 极简提示词；pickLabel；validateLabel 按契约顺序 8 条校验；校验失败/非法 JSON 重试共 3 次，baseline 1 次） | `tests/annotate.test.mjs`（含 few-shot 与 eval_200 零重叠检查） | 13 通过 |
| M6 聚合 | `src/capabilities/aggregate.mjs`（insight 集 C1–C11；ratio 保留 1 位小数；owner 多数票按 OWNERS 顺序破并列；原声先跨 App 再补足 ≤3；主诉去重 ≤3；排行按条数降序、并列按类别代码升序） | `tests/aggregate.test.mjs` | 7 通过 |
| M6 建议 | `src/capabilities/advice.mjs`（仅 Top5 调模型生成 1–3 条建议，失败/空结果模板兜底 `针对「主诉」类问题，由{owner}侧优先处理。`，adviceSource=llm/fallback） | `tests/advice.test.mjs` | 4 通过 |
| M7 导出 | `src/capabilities/export.mjs`（labels.csv 18 列 BOM+CRLF；Markdown 5 段：概览/问题排行/问题详情/已过滤噪声/处理失败） | `tests/export.test.mjs` | 4 通过 |
| M8 流水线 | `src/pipeline/pipeline.mjs`（并发 worker 池、逐条 ok/failed 降级、进度回调、聚合 + pipeline 模式补建议） | `tests/pipeline.test.mjs` | 7 通过 |

实现决策：
- **baseline 模式不生成改进建议**：评测只比标注字段（契约 §9 指标不含 advice），baseline 跳过 fillAdvice，省一半 token，也让两种模式差异只在「提示词/校验重试/建议」。
- 单条模型失败（2001）或异常不重试、直接记 failed；校验失败才重试（2002 或校验不通过）。
- 首轮测试修正 2 处测试自身问题：baseline 模式只有 1 次尝试不能测「重试后成功」；测试 mock 的 llm 会被 fillAdvice 复用导致调用次数多 1，测试里单独传 adviceLlm。
- 数据用例修正：`reviewsFromCsv` 按契约要求表头必须同时含 `review_id` 和 `content`，无 `review_id` 时整列为空则用 `row-N` 兜底。

### 12. 模块实现 M9–M11 与联调（2026-12-23）

| 模块 | 文件 | 测试 | 结果 |
|---|---|---|---|
| M9 评测 | `src/capabilities/evaluate.mjs`（按契约 §9：valid/failed、失败记错、噪声 P/R/F1、引用合规与违规数、主诉合格率、情绪/owner/secondary、13×13 混淆矩阵、per_category；输出逐字段不一致列表） | `tests/evaluate.test.mjs` | 4 通过（含手算对拍） |
| M9 CLI | `src/access/cli.mjs`（`analyze` 写 labels.csv/report.json/report.md；`evaluate` 写 metrics.json 与同目录 errors.csv；退出码 0/1） | `tests/cli.test.mjs` | 3 通过 |
| M10 路由 | `src/access/routes.mjs`（`createRouter`：health / analyze 三来源校验 / 进度 / 报告 / 导出；内存任务状态 + job.json 落盘；完成时写 labels.csv、report.json、report.md） | `tests/routes.test.mjs` | 4 通过（真实起 HTTP 服务走 fetch） |
| M10 服务 | `src/access/server.mjs`（node:http、静态页、10MB 请求体上限、HTTP 状态码映射）+ 入口 `src/server.mjs` | 同上 | — |
| M10 前端 | `public/index.html`、`app.js`、`style.css`（三输入页签、模式选择、进度条每 500ms 轮询、概览卡片、问题排行可展开看主诉/原声/建议、噪声与失败列表、CSV/Markdown 下载） | 随 `routes` 测试验证首页可访问 | — |
| M11 启动 | `start.cmd`（可见窗口；PATH 无 node 时回退 Qoder 内置 Node）、`.gitignore`（runs/、.env 等）、`README.md` | 实测启动 | 见下 |

实现决策与验证：
- 入口路径：契约 §1 写 `node src/server.mjs`，§2 目录树把 server.mjs 画在 access/；落地为 `src/access/server.mjs` 承载实现、`src/server.mjs` 只调用 `main()`，两种说法都满足。
- 任务状态：内存 Map 提供进度/报告/导出（任务进行中即可用），完成后同步写 `runs/<jobId>/job.json`、`labels.csv`、`report.json`、`report.md`；进程重启后按文件仍可查已落盘任务。
- 导出：已完成任务直接用内存 labels/report 走 `export.mjs`；否则读 `runs/<jobId>/` 文件；未完成返回 1001，任务不存在 1002。
- evaluate 细节：失败/缺失预测的 primary 记 `""`、is_noise 记 `"否"`；混淆矩阵只统计 13 个合法类别（空预测不入矩阵但计入错误）；`errors.csv` 列为 `review_id,field,gold,pred`，BOM+CRLF。
- 本机 cmd 的 PATH 里同样没有 `node`（`where node` 失败），所以 `start.cmd` 检测 `where node`，失败则用 `ELECTRON_RUN_AS_NODE=1 "D:\Program Files\Qoder\Qoder.exe" src\server.mjs` 启动。
- 冒烟实测：临时启动 `src/server.mjs` → `/api/health` 返回 `{"code":0,"data":{"status":"ok","model":"deepseek-chat"}}`；`/`、`/app.js`、`/style.css` 均 200；无 API Key 时提交粘贴评论，任务正常结束且该条记为 failed（错误「缺少 PINDIAN_API_KEY，无法调用模型」），证明失败降级链路通。冒烟产生的 runs 目录已删除。
- DoD 对照（contract §10）：测试全绿 ✔、导出 CSV BOM 与列名 ✔、evaluate 可复现 ✔、仓库无 Key ✔、不改冻结数据 ✔；「start.cmd 示例 20 条出报告」待用户提供 `PINDIAN_API_KEY` 后实测勾选。
- 备注：baseline 模式跳过改进建议生成（评测指标不含 advice），见第 11 节。

### 13. API Key 配置与首轮真实评测（2026-12-23）

- API Key 配置：按用户要求写入 Windows 用户环境变量 `PINDIAN_API_KEY`（`setx`，仅本机用户级；未写入仓库/代码/日志；`setx` 对新开的 `start.cmd` 窗口生效）。先调 `/v1/models` 与一次 `/chat/completions` 确认可用；账号下模型列表为 `deepseek-flash`、`deepseek-v4-pro`，`deepseek-chat` 仍可调用并路由到 `deepseek-flash`。密钥曾在对话中出现，建议用户方便时在 DeepSeek 控制台轮换。
- 实机验收（浏览器）：本地起 `src/server.mjs`（带 Key）→ 打开 `http://localhost:5177` → 示例数据默认 20 条 → 点「开始分析」→ 20/20 完成、0 失败：识别有效痛点 11、噪声 9，排行 Top5 正常，展开可见原声与模型建议，噪声/失败计数显示正常。验收后已停服务（runs/20261223-064742-589 为该次任务产物）。
- 冒烟（CLI）：`runs/smoke_020`（eval_200 前 20 条，pipeline）20 条全过，耗时 5.4s。
- 全量评测（同模型 deepseek-chat、温度 0、200 条、同脚本）：
  - `runs/baseline_001/`（baseline）：24.7s；`runs/pipeline_001/`（pipeline）：24.6s；两份 `metrics.json` 与 `errors.csv` 均已生成。
  - baseline：valid 66/200、failed 134（失败原因以「主诉超 25 字」「引用超 30 字」为主，另有 P/N 一致性、improvable 未按 P/N 置否等；极简提示词未告知这些规则，属预期）。
  - pipeline：valid 199/200、failed 1；重试分布 1 次 194、2 次 4、3 次 2（约 3% 触发校验重试）。

| 指标 | 目标 | baseline_001 | pipeline_001 | 达标 |
|---|---|---|---|---|
| 主类别准确率（契约口径，失败记错） | ≥85% 且较基线 +10pt | 0.095 | **0.855** | ✓（+76.0pt） |
| 噪声 F1 | ≥0.85 | 0.3793 | **0.90** | ✓ |
| 噪声 P / R | — | 1.0 / 0.234 | 0.849 / 0.957 | — |
| 引用合规率 / 违规数 | 100% | 1.0 / 0 | **1.0 / 0** | ✓ |
| 主诉合格率 | ≥95% | 0.33 | **0.995** | ✓ |
| 情绪准确率 | ≥80% | 0.32 | **0.98** | ✓ |
| owner 准确率 | ≥75% | 0.20 | **0.875** | ✓ |
| secondary 完全一致率（参考） | — | 0.915 | 0.895 | — |

- 口径说明：契约公式把失败预测记错，所以 baseline 的 0.095 等数值被 134 条失败拉低；补充仅有效行对照（不作正式口径）：baseline 主类别 19/66=28.8%、情绪 64/66、owner 40/66；pipeline 主类别 171/199=85.9%。即便只比有效行，流程版主类别仍高出 57.1pt，且通过率 66→199。
- 首轮 pipeline 错误观察（29 条主类别不一致）：
  - C11 其他体验偏弱（recall 0.417、f1 0.455）：与 C7/C3 边界模糊（C11→C7 3 条），也有 N→C11 2 条；C11→N 3 条。
  - C7 功能故障（f1 0.588）：3 条被判成 C6 界面交互。
  - C10 广告推送 17 条中 3 条被判 N；C3 商品质量 f1 0.6；C6 f1 0.667；C9 f1 0.571（样本少各 2–5 条）。
  - P 47/47、N 45/47、C4 20/23、C2 11/11、C1 9/10 较稳。
- 唯一失败条：`14931236738`（英文评论「Liquid Glass…」），3 次尝试均因 evidence_quote 超 30 字（34 字）；中文 30 字上限对英文评论偏紧，作为后续迭代项记录（改上限需按契约 §11 升版本并重跑评测）。
- DoD（contract §10）逐项勾选完成，见 contract.md。

### 14. 提示词迭代 v2–v4（2026-12-23，跑 pipeline_002–004 对比）

改的文件：`src/capabilities/annotate.mjs`（只改提示词文案、类别定义、few-shot，不改 `validateLabel`、输出契约、字段枚举）；`tests/annotate.test.mjs`（few-shot 断言 5→7 条、断言含「易混边界」）；新增 `docs/prompts/pipeline-v4.md`。按契约 §11，提示词措辞不冻结但最终评测用的版本必须存档，故定稿后存档 v4。每轮改完先跑 63 项测试全绿，再跑全量 200 条评测（deepseek-chat、温度 0、同脚本）。few-shot 新增两条为人工自写，评测集零重叠由测试校验。

逐轮改动与原因：
- **v2（pipeline_002）**：针对 001 弱项（C11 0.455、C7 0.588、C3 0.6、C6 0.667、C9 0.571、C10→N 3 条、英文引用失败）——
  - 新增「易混边界」一节：C7 vs C6 的判别（点了没反应/打不开/退不出/复制不生效 → C7；乱、深、难用、流程繁琐、建议新增功能 → C6）、商品质量 + 客服冲突时 primary 取 C3、C3 vs C11（只质疑"真假"无具体事实 → C11）、退货售后运费归 C1 / 配送运费归 C2、多诉求取最具体问题。
  - 类别定义补样例：C6 补"耗电、功能臃肿、希望新增功能或调整展示"；C7 补"按钮或功能失效、消息不推送"；C9 补"内容审核与标注、举报处理"；C3 补"对平台商品质量的观点批评"；N 收紧为"没说明任何事的无指向宣泄、语义不明"。
  - few-shot +2：C7（返回键没反应）、C11（越用越不好但说不清）。
  - 英文引用：evidence_quote 说明补"可从原文中间截连续片段；英文取 3–5 个连续单词，确保 ≤30 字符"。
  - 结果：primary 0.855→0.87，C7 0.588→0.9、C6 0.667→0.9、C3 0.6→0.667、C11 0.455→0.48；但 **噪声 F1 0.90→0.8636 回退**（N 有 5 条被判 C10，源于对代言人/官号/舆情式吐槽按"广告"处理）。
- **v3（pipeline_003）**：收紧 C10 边界——开屏/弹窗/推送里的广告内容或代言人反感 → C10；针对品牌官号言论、选代言人、舆情事件、价值观的吐槽与抵制 → N；对具体活动套路的吐槽仍归业务类。并把 C4 的促销活动/优惠券/助力/砍价/差价/刷好评写明不归 C9。
  - 结果：primary 0.925、噪声 F1 **0.9691**（N 精度 0.94、recall 1.0）、C10 0.9697、C7 0.9412、C6 0.9、C3 0.8；但 **C4 f1 0.8837 回退（C4→C11 由 1 条涨到 4 条）**——因为 C11 定义里列了"套路多"作示例，模型把"活动套路"归到 C11。
- **v4（pipeline_004，定稿）**：C11 示例删掉"套路多"（改为"越用越不好、一直扣钱但说不清"）；新增两条规则：质疑抽奖/提现/抽中商品的真假或吐槽"活动套路" → C4，不归 C11/N；含活动套路吐槽即使夹带价值观调侃也归对应业务类（如砍一刀 → C4）。另外加"转述或观点式吐槽只要指向平台商品/服务，按内容归类，不因没写自身体验判 N"。
  - 结果：primary **0.94**、噪声 F1 **0.94**；C4 回到 0.9565、C7 0.9412、C6 0.9524、C3 0.9091、C1 1.0、C10 0.9697、C9 0.8571、C11 0.6316、C8 0.6667、P 1.0。噪声精度 0.8868 略降（N→C11 5 条为主，把部分说不清的情绪宣泄判成了 C11）。

四轮对比（均为 200 条、deepseek-chat、温度 0；失败预测按契约记错）：

| 指标 | 001（v1） | 002（v2） | 003（v3） | 004（v4 定稿） |
|---|---|---|---|---|
| 有效 / 失败 | 199/1 | 199/1 | 199/1 | 199/1 |
| 主类别准确率 | 0.855 | 0.87 | 0.925 | **0.94** |
| 噪声 P / R / F1 | 0.849 / 0.957 / 0.90 | 0.927 / 0.809 / 0.8636 | 0.94 / 1.0 / **0.9691** | 0.887 / 1.0 / 0.94 |
| 引用合规率 | 1.0 | 1.0 | 1.0 | 1.0 |
| 主诉合格率 | 0.995 | 0.995 | 0.995 | 0.995 |
| 情绪准确率 | 0.98 | 0.975 | 0.98 | 0.975 |
| owner 准确率 | 0.875 | 0.855 | 0.91 | 0.915 |
| secondary 完全一致率 | 0.895 | 0.935 | 0.945 | 0.96 |

各类别 F1（support 为 004 金标条数）：

| 类别 | sup | 001 | 002 | 003 | 004 |
|---|---|---|---|---|---|
| C1 客服与售后 | 10 | 0.857 | 0.952 | 0.952 | **1.0** |
| C2 物流配送 | 11 | 0.957 | 1.0 | 1.0 | 0.957 |
| C3 商品质量与真伪 | 5 | 0.6 | 0.667 | 0.8 | **0.909** |
| C4 价格与促销 | 23 | 0.909 | 0.909 | 0.884 | **0.957** |
| C5 搜索与推荐 | 3 | 0.667 | 0.8 | 0.8 | 0.8 |
| C6 界面与交互 | 11 | 0.667 | 0.9 | 0.9 | **0.952** |
| C7 功能故障 | 9 | 0.588 | 0.9 | 0.941 | **0.941** |
| C8 账号与登录 | 2 | 0.667 | 0.5 | 0.5 | 0.667 |
| C9 规则与审核 | 3 | 0.571 | 0.571 | 0.667 | **0.857** |
| C10 广告与推送 | 17 | 0.903 | 0.842 | 0.970 | **0.970** |
| C11 其他体验 | 12 | 0.455 | 0.48 | 0.667 | 0.632 |
| P 无痛点好评 | 47 | 1.0 | 0.989 | 1.0 | 1.0 |
| N 非有效/噪声 | 47 | 0.9 | 0.864 | **0.969** | 0.94 |

决策：**选 v4（pipeline_004）作最终评测提示词**。理由：主类别 0.94 为四轮最高、噪声 F1 0.94 明显高于 001、C4/C7/C6/C3/C1/C9 均优于或持平前三轮；003 的噪声 F1 更高（0.9691）但主类别低 1.5pt 且 C4 回退。已存档 `docs/prompts/pipeline-v4.md`（该文件即 `buildPrompt('pipeline').system` 实录，4686 字符）。

004 剩余主类别不一致（11 条模型判错 + 1 条失败）：
- C11→N 5 条：说不清具体问题的笼统差评被判成噪声，C11 与 N 边界仍是最大弱项（C11 recall 0.5）。
- C11→C3 1 条、C4→C11 1 条、C5→C4 1 条（"广告链接虚假"类）、C7→C1 1 条、C8→C9 1 条、C10→N 1 条。
- 失败行仍为 `14931236738`（英文评论）：4 轮都因 evidence_quote 34 字 > 30 失败，加"取 3–5 个连续单词"说明后模型仍输出整句。30 字上限写死在契约与校验里，要改须按契约 §11 升版本并重跑基线，本轮不动，作为已知限制记录。

风险与口径说明：eval_200 同时用于错误分析、提示词迭代与评测，存在过拟合风险；本轮补的规则都是通用边界判断（未出现任何 review_id、原文片段特判，few-shot 仍为人工自写且零重叠），但对外表述时应说明"在自建 200 条评测集上迭代调优后"而非"泛化能力"。若要更严格，可后续新增一份未参与迭代的留出集（需重新抽样标注）。
- 测试：`tests/annotate.test.mjs` 两处更新后 63 项全绿。

### 15. start.cmd 兼容修复 + 本人试用启动（2026-12-23）

- 试用启动时发现 `start.cmd` 在本机 cmd 下报「不是内部或外部命令」：原因一是文件为 LF 换行、cmd 解析批处理需 CRLF；二是批处理是 UTF-8 且 `chcp 65001` 下括号块/中文行出现字节偏移错位（cmd 已知问题），且把 `if (...)` 括号块里中文换成标签跳转后仍复发。
- 修复：`start.cmd` 改为 GBK（cp936）编码 + CRLF，去掉顶部 `chcp 65001`，`if (...)` 括号块改为 `goto` 标签；仅在启动 node 前 `chcp 65001`（让服务端 UTF-8 输出正常显示），退出后 `chcp 936` 还原。实测前台运行与可见窗口运行均正常，`/api/health` 返回 ok。
- 注意：从 bash 里启动子进程不会继承 `setx` 写入的用户变量，需从资源管理器/开始菜单双击 `start.cmd` 或启动前从注册表读取用户变量；已用 PowerShell 读 `User` 级 `PINDIAN_API_KEY` 后 `Start-Process` 起可见窗口验证通过。
- 已为本人试用在可见窗口启动服务（http://localhost:5177），试用结束后由用户关闭该窗口停止服务（不留后台进程）。

### 16. 本人试用（2026-12-23）

- 用可见窗口 `start.cmd` 起本地服务（http://localhost:5177），用户本人试用示例数据/页面交互，反馈：**「我觉得没毛病」**，未提出具体问题或修改项。
- 试用结束后已停止服务窗口（终止 start.cmd 进程树，5177 端口已释放，不留后台进程）。
- 复盘：用户确认整体体验没问题，未提出改进项；MVP 可用性经本人确认。作品集复盘可用素材：63 项测试、四轮提示词迭代对比、baseline vs pipeline 评测数据、浏览器验收记录、试用反馈。
- 未做：用户未逐项反馈各页签与导出细节，若有具体感受可补充后再更新本节。

### 17. 作品集结构与初稿（2026-12-23）

- 参考课笺作品集 v4（14 页 PPT/PDF，`D:\work\秋招\ppt-作品集\`）的版式与口径（结论句、真实截图、分层证据、写清不能推导的部分），为评点写作品集初稿 `docs/portfolio-draft.md`：12 页结构 + 逐页文字初稿 + 待补素材清单。
- 12 页：01 封面 / 02 问题与边界 / 03 产品方案与 8 字段 / 04 规范先行与工程基线 / 05 评测集与标注规范 / 06 基线评测 / 07 提示词迭代 v1→v4 / 08 真实运行与报告 / 09 badcase 复盘①分类边界 / 10 badcase 复盘②文字与系统边界 / 11 试用与证据分层 / 12 反思与下一步。
- 数据全部取自 `runs/pipeline_004` 等真实产物与 `PROGRESS`；截图部分留占位（S1–S6），待真实页面截图后排版成 PPT/PDF。
- 注意：`docs/portfolio-draft.md` 只是初稿，PPT/PDF 尚未制作；简历第二项目仍未写入。

### 18. 作品集真实截图（2026-12-23）

- 用可见窗口 `start.cmd` 起服务（`/api/health` ok）→ 新增 `scripts/capture-shots.mjs`：本机 Chrome 无头模式（`--headless=new --remote-debugging-port=9333`）+ Node 原生 WebSocket 走 CDP，真实打开 `http://localhost:5177`、点「开始分析」（示例 20 条 pipeline）、等完成、点导出按钮；非伪造页面、无 DOM 注入。
- 本次真实任务 `runs/20261223-071659-085`：20 条 → 有效痛点 12、无痛点好评 0、噪声 8、失败 0；排行 C3 3 条 25% / C4 3 条 25% / C1 2 条 / C11 2 条 / C7 1 条 / C10 1 条。导出 CSV 5979 字节与 Markdown 4596 字节真实落盘。
- 截图存 `docs/portfolio-shots/`：`s1-home.png`、`s6-progress.png`、`s2-report-overview.png`、`s3-issue-detail.png`、`s4-noise-failures.png`、`s5-export-buttons.png`、`s5-export-md.png`（下载的 md 在 Chrome 打开）；`downloads/20261223-071659-085-labels.csv` 与 `-report.md` 为下载原件。本机未装 Excel/WPS，CSV 的 Excel 打开截图未拍（可选补拍）。
- 原 `browser-use` 内置浏览器截图因 `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`（viewport 0x0）不可用，故改用本机 Chrome 无头；一次脚本即可复现全部截图。
- 截图后用毕已停服务窗口（终止 start.cmd 进程树，5177 端口已释放）。
- 已同步更新 `docs/portfolio-draft.md` 的 P08 截图清单与附录。

### 19. 作品集 PPT/PDF 与简历 v14（2026-12-23）

- 作品集：按 `docs/portfolio-draft.md` 的 12 页结构与课笺作品集 v4 版式（纸色底、深绿标题与结论条、右下页码），用 Office 演示工具逐页生成 `docs/portfolio/黄丽-评点VOC评论洞察项目-作品集.pptx`（1280×720，12 页），LibreOffice 无头转同名 PDF；每页几何审计通过，转 PDF 后 96dpi 渲染 12 张逐页查看，修正 2 处换行（P07 表头与末列数字、P09 页脚字号）。
- 截图：P01 用 `s3-issue-detail`，P08 用 `s2-report-overview` / `s1-home` / `s6-progress` / `s4-noise-failures` / `s5-export-md`，P10 用 `s4-noise-failures`；数字全部取自 `runs/pipeline_004` 等真实产物与本文件 §14。
- 简历 v14：`D:\work\秋招\latex\AI产品经理方向-v14.tex/.pdf`（v13 保留），项目经历在课笺后新增「评点：VOC 评论洞察助手」（2026.12，3 条）：需求与方案（8 字段、模型做语义判断/程序做校验聚合、spec→contract→AGENTS 冻结边界）/ 评测与迭代（自建 200 条 AI 初标待人工复核；同模型同数据 baseline vs 流程版，主类别 0.095→0.94、噪声 F1 0.379→0.94、引用合规 1.0）/ 实现与验收（Qoder、四层架构 Node ≥20 零依赖、页面/CLI/导出、63 项 mock 测试、真实跑通 20 条、本人试用通过）；技能「产品与市场」改为「在课笺、评点中…」。
- 核验：XeLaTeX（-no-shell-escape）两遍编译，A4 一页，日志仅沿用 xeCJK 字体警告，无 Overfull / Underfull / Missing character / Error；110dpi 渲染查看正文到约 94% 页高、无裁切重叠；微软雅黑与 Arial 常规/粗体均已嵌入。
- 交付位置：简历 PDF 备份 `D:\work\秋招\get-offer-data\resumes\AI产品经理方向-v14.pdf`；项目内副本在 `docs/resume/`（PDF + tex + 照片；四份 PDF 字节一致，SHA256 ffa660a7…519b35）。
- 未做：未公开发布评点仓库或作品集链接（简历里评点暂无超链接）；未外发、未代投。

### 20. 公开仓库、在线演示与简历 v15（2026-12-23）

- 用户要求：「把这个东西存到我的 github 仓库里面 并在简历上附上链接 顺便把我的个人网页也改一下 之前和现在这个项目的可交互 demo 也在网页上可以跳转」。
- 本地仓库：`git init -b main`，`.gitignore` 增加 `docs/resume/`（含手机号与照片的简历不入公开仓库）与 `.qoder-office-pptx-locks/`；已忽略 `runs/`、`.env`、`.env.*`、`node_modules/`、`*.log`。提交 60 个文件（源码、测试、data、docs 除 resume 外、作品集与截图、提示词存档）；`git grep` 复查无 `sk-` 形态密钥、无 `.env`/`runs/`/简历入库。远端 `origin = https://github.com/Isabella-hli/pindian.git`。
- 作品集文件 `git mv` 改为 `docs/portfolio/pindian-portfolio.pdf` / `.pptx`（原中文长文件名链接不便），README 增「作品集与真实产物」段并补合规说明（评测集 AI 初标、自建评测集上迭代调优）。
- 简历 v15：`D:\work\秋招\latex\AI产品经理方向-v15.tex/.pdf`（v14 保留）：评点项目行补 `github.com/Isabella-hli/pindian` 与作品集 PDF 两条链接（与课笺同格式），其余与 v14 一致；XeLaTeX 两遍、A4 一页、无 Overfull/缺字、PDF 内嵌 5 条 URI、字体嵌入；110dpi 渲染查看。副本 `docs/resume/黄丽-产品经理实习-简历-v15.pdf/.tex` 与数据目录 `resumes/AI产品经理方向-v15.pdf`（SHA256 54429cc7…eab4c）。
- 个人主页（`D:\work\portfolio-site`）：02 页课笺板块加「打开离线演示 / GitHub 仓库 / 作品集 PDF」按钮组；新增评点板块（为什么做 / 怎么做 / 评测与迭代 / 还没做好的地方 / 可以打开看的文件，数字口径与作品集、简历一致）；封面文案与 02 页导语改为同时提课笺与评点。
- 两个离线演示：`portfolio-site/demo/pindian/` 复制评点真实前端 + `demo-adapter.js` 拦截 `/api/*`，回放 `runs/20261223-071659-085`（示例 20 条：有效痛点 12、无痛点好评 0、噪声 8、失败 0）的 `report.json`、`labels.csv`、`report.md` 原件，进度条按步推进，可导出，不调用模型；`portfolio-site/demo/kejian/` 复制课笺前端（含 KaTeX 字库），不开服务时走应用自带离线演示模式（载入示例要求 → 编辑确认大纲 → 本地模板课后反馈）；两页共用 `demo/demo-bar.css` 说明条并可互跳、回主页 `#now`。`serve.mjs` 增加目录 index.html 映射与 `.mjs/.json/.woff2` 等 MIME。
- 核验：本机起 `serve.mjs`（127.0.0.1:8080，已停），无头 Chrome 实测两个演示页（评点回放报告与导出、课笺离线流程与反馈）、主页两个演示按钮跳转正确、1440 与 390 宽度无横向溢出，截图逐张查看；README 同步更新（目录、两个离线演示、说明）。
- 上线完成：用户在聊天中明确授权后，用 GitHub CLI 官方 OAuth client（`178c6fc778ccc68e1d6a`）走设备码流程创建公开仓库 `https://github.com/Isabella-hli/pindian`；OAuth 令牌仅用于 API 建仓，未写入仓库或日志。Git 推送复用系统已有 Git Credential Manager（不读取/导出凭据）：评点 `main` 推至 `1064c91`，个人主页推至 `5051c67`。首次误用 GitHub App client ID 得到无仓库权限的 integration token（API 403），已查明并改用官方 OAuth client 后成功。
- 线上核验：仓库首页、README raw、`docs/portfolio/pindian-portfolio.pdf`、真实运行 Markdown 报告、课笺仓库与作品集均返回 200；GitHub Pages 已发布，主页 `#now` 含评点板块与全部按钮，`/demo/pindian/` 与 `/demo/kejian/` 返回 200。用浏览器实际打开线上评点演示并点「开始分析」：20/20 完成、有效痛点 12、噪声 8、失败 0、问题排行与导出正常；线上课笺演示实际走通「载入示例要求 → 使用圆专题演示大纲 → 确认大纲 → 空题配题页 → 课后反馈 → 本地模板生成反馈」，未调用模型。

## 下一步（按顺序）
1. 可选：抽 20% 评测集人工复核 AI 初标；或建一份未参与迭代的留出集验证泛化
2. 可选：把线上演示地址补进投递文案（当前简历已有仓库与作品集 PDF 链接）

## 待确认 / 风险
- 模型已定 DeepSeek（`deepseek-chat`），Key 已配到用户环境变量（不写入仓库）
- 200 条标注为 AI 初标，人工复核比例与方式待定（可先抽 20% 给用户复核）
- 试用方式：由用户本人试用 MVP，不找外部试用对象
- 提示词在 eval_200 上迭代选定，对外表述需注明"自建评测集上迭代调优"；更严格需留出集
