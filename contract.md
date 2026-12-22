# 「评点」接口契约（contract.md）

- 版本：v1.0（2026-12-23）
- 关联：`spec.md` v1.0、`docs/labeling-guide.md` v1.2、`data/eval_200_labeled.csv`（冻结标注）
- 本文件是**冻结边界**：字段名、枚举取值、校验规则、返回格式、接口路径、评测指标公式，冻结后不得随意改；确需修改按第 11 节走变更流程。

## 1. 技术边界

- 技术栈：Node.js ≥20（内置 `fetch` / `node:http` / `node:fs`），**零 npm 依赖**，无需数据库。
- 启动方式：`start.cmd` → `node src/server.mjs`（可见窗口，Ctrl+C 停止）；默认 `http://localhost:5177`。
- 模型（已定）：**DeepSeek**，OpenAI 兼容的 `POST {BASE_URL}/chat/completions`；环境变量配置，同一次评测/一次任务内模型固定：
  - `PINDIAN_API_KEY`（必填，由用户提供；不写入仓库/代码/日志）
  - `PINDIAN_BASE_URL`（默认 `https://api.deepseek.com/v1`）
  - `PINDIAN_MODEL`（默认 `deepseek-chat`）
  - `PINDIAN_CONCURRENCY`（默认 4，范围 1–8）
- 数据存放：一次分析任务一个目录 `runs/<jobId>/`，含 `labels.csv`（逐条结果）、`report.json`、`report.md`；不写入 `data/` 下的冻结文件。

## 2. 四层架构与目录

```
src/
├─ access/        接入层：server.mjs（HTTP + 静态页）、routes.mjs、cli.mjs
├─ pipeline/      流程层：pipeline.mjs（并发、重试、进度、失败降级）
├─ capabilities/  能力层：
│  ├─ llm.mjs       模型客户端（chatJson）
│  ├─ annotate.mjs  逐条标注（prompt 组装、JSON 解析、validateLabel、重试）
│  ├─ aggregate.mjs 确定性聚合（排行、占比、原声选取）
│  ├─ advice.mjs    改进建议生成（失败走模板兜底）
│  ├─ evaluate.mjs  评测指标计算
│  └─ export.mjs    CSV / Markdown 导出
├─ data/          数据层：jobs.mjs（任务状态 JSON）、samples.mjs（读示例数据）
└─ shared/        公共层：enums.mjs（枚举与类别名）、errors.mjs（错误码）、response.mjs（统一返回）
public/           前端页面：index.html + app.js + style.css（无框架）
tests/            单元测试（node:test）：校验、聚合、指标、导出
```

依赖方向自上而下：`access → pipeline → capabilities → data / shared`；`capabilities` 之间不互相调用 `access`。所有对外函数返回统一信封。

## 3. 统一返回格式

所有 HTTP `/api/*` 响应、所有模块对外函数的返回值：

```json
{ "code": 0, "data": {}, "msg": "ok" }
```

| code | 含义 | HTTP |
|---|---|---|
| 0 | 成功 | 200 |
| 1001 | 参数错误（缺字段、超限、格式错） | 400 |
| 1002 | 任务不存在 | 404 |
| 2001 | 模型调用失败（超时/网络/HTTP 错，重试后仍失败） | 502 |
| 2002 | 模型输出校验失败（重试后仍不合法） | 502 |
| 3001 | 导出失败 | 500 |
| 5000 | 内部错误 | 500 |

- 失败时 `data` 为 `null`，`msg` 给可读原因；不得返回堆栈。
- 单条评论失败不使整个任务失败：该条记入 `failed`，任务继续。

## 4. 数据契约

### 4.1 ReviewInput（输入一条评论）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| review_id | string | 是 | 唯一标识；缺失时用 `row-<序号>` 生成 |
| app | string | 否 | App / 平台名，默认 `未知` |
| rating | number | 否 | 1–5 整数，默认 0 表示未提供 |
| version | string | 否 | 版本号 |
| updated | string | 否 | 时间字符串，原样保留 |
| title | string | 否 | 标题 |
| content | string | 是（title 与 content 至少一个非空） | 正文 |

上传 CSV 表头必须包含 `review_id` 与 `content`（大小写不敏感，去首尾空格）；`title` 可空。单次分析条数上限 2000。

### 4.2 ReviewLabel（模型输出 + 校验后的一条标注）

字段名与 `data/eval_200_labeled.csv` 完全一致（不含 `annotator`、`notes`）：

| 字段 | 取值 | 约束 |
|---|---|---|
| primary_category | `C1`–`C11` / `P` / `N` | 必填，单选 |
| secondary_category | `C1`–`C11` 或空串 | 0–1 个；`primary` 为 P/N 时必须空；不得等于 primary |
| pain_summary | string | 必填，去空白后 1–25 字（按 Unicode 字符数） |
| emotion | `负向` / `中性` / `正向` | 必填；按内容判断，不照搬星级 |
| owner | `产品` / `运营` / `客服` / `物流` / `商家` / `平台规则` / `无法归属` | 必填 |
| improvable | `是` / `否` / `不确定` | 必填；primary 为 P/N 时必须为 `否` |
| is_noise | `是` / `否` | 必填；`primary == N` ⇔ `is_noise == 是` |
| evidence_quote | string | `primary` 为 C1–C11 时必填；P 可空；N 可空；非空时必须是 `title` 或 `content` 的**原样子串**，且 ≤30 字 |

**validateLabel(review, label) 校验顺序**（返回 `{ ok, errors[] }`，errors 为英文/中文可读错误码列表）：
1. 8 个字段齐全且为字符串；枚举合法；
2. `primary` 为 P/N → `secondary` 必须空串；
3. `primary` 为 C1–C11 且 `secondary` 非空 → `secondary != primary`；
4. `is_noise` 与 `primary` 一致性（见上表）；
5. `primary` 为 P/N → `improvable == 否`；
6. `pain_summary` 1–25 字；
7. `evidence_quote`：C 类必须非空；非空时 ≤30 字且 `title.includes(q) || content.includes(q)`（严格逐字，不做全半角/空白归一化）；
8. `primary == P` → `emotion == 正向`；`primary == N` → `emotion != 正向`。

任一校验失败 → 该条带错误信息重试（最多 2 次重试，即共 3 次尝试）；仍失败则记为 `failed`，**不得**使用未通过校验的标签参与聚合。

### 4.3 LabeledReview（流程层产出一条）

```json
{
  "review_id": "14883559232",
  "app": "拼多多", "rating": 1, "version": "8.34.0", "updated": "...",
  "title": "...", "content": "...",
  "label": { "primary_category": "C4", "secondary_category": "", "pain_summary": "砍一刀活动让人不堪其扰", "emotion": "负向", "owner": "运营", "improvable": "是", "is_noise": "否", "evidence_quote": "砍一刀快把我砍死了" },
  "status": "ok",
  "attempts": 1
}
```
失败时 `label` 为 `null`、`status` 为 `"failed"`、`error` 为可读原因。

## 5. 处理流程契约（pipeline）

`runPipeline(reviews, options)`：

1. 输入校验：条数 1–2000，字段按 4.1 规整；重复 `review_id` 取首条并在结果里保留原样即可（不去重）。
2. 模式：
   - `mode: "pipeline"`（默认，产品模式）：
     - prompt 包含：完整类别定义（C1–C11/P/N 及其说明）+ 5 条 few-shot + 输出 JSON schema 要求 + 规则（内容负面即负向、星级不可信、P/N 规则）。
     - few-shot 来源：人工自写，或从 `data/reviews.csv` 中**排除 eval_200 后**剩余的 1300 条里挑选（`trial_20.csv` 与 eval_200 完全重叠，禁止使用）；实现时需脚本核对与 eval_200 无重叠。
     - 每条评论一次模型调用（`temperature: 0`，要求只输出 JSON）；解析失败视同校验失败并重试。
   - `mode: "baseline"`（仅评测用）：最简系统提示词（只给字段名和取值范围，**不给**类别定义、few-shot、规则），不重试校验失败（失败即失败）。
3. 并发 `PINDIAN_CONCURRENCY`，逐条完成后更新进度；单条超时 60s。
4. 返回 `{ code, data: { labels: LabeledReview[], report: Report }, msg }`。

**聚合定义（确定性，`aggregate(labels)`）**：
- `insight` 集 = `status == "ok"` 且 `primary_category` 为 C1–C11 的评论；
- `ratio` = 该类条数 / `insight` 总条数（保留 1 位小数百分数）；
- `issues` 按条数降序，并列按类别代码升序；`owner` 取该类内出现最多的 owner（并列取枚举顺序靠前者）；
- 每类 `quotes` 最多 3 条，优先取不同 App、`evidence_quote` 非空的评论，按输入原顺序；每条引用带 `review_id, app, rating, quote`；
- 每类 `sample_summaries` 最多 3 条不同 `pain_summary`；
- 改进建议：只对排行前 5 的类别生成，每类 1–3 条；模型失败时用模板 `"针对「{pain_summary}」类问题，由{owner}侧优先处理。"` 兜底，并标 `adviceSource: "fallback"`。

**Report 结构（冻结）**：

```json
{
  "jobId": "20261223-001",
  "generatedAt": "2026-12-23T10:00:00.000Z",
  "mode": "pipeline",
  "model": "xxx",
  "meta": { "total": 200, "insightCount": 106, "praiseCount": 47, "noiseCount": 47, "failedCount": 0,
            "emotion": { "负向": 118, "中性": 8, "正向": 0 }, "byApp": { "拼多多": 66, "淘宝": 67, "京东": 67 } },
  "issues": [
    { "rank": 1, "category": "C4", "name": "价格与促销", "count": 23, "ratio": 21.7,
      "owner": "运营", "sample_summaries": ["...", "..."],
      "quotes": [{ "review_id": "…", "app": "拼多多", "rating": 1, "quote": "…" }],
      "advice": ["…"], "adviceSource": "llm" }
  ],
  "noise": { "count": 47, "samples": [{ "review_id": "…", "app": "淘宝", "quote": "…" }] },
  "failures": [{ "review_id": "…", "error": "…" }]
}
```
- `issues` 包含所有出现的 C 类，按 rank 排序；`noise.samples` 最多 3 条；`failures` 与 `meta.failedCount` 一致。
- `emotion` 只统计 `insight` 集。

## 6. HTTP 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 前端单页 |
| GET | `/api/health` | `data: { status: "ok", model: "…" }` |
| POST | `/api/analyze` | 创建分析任务 |
| GET | `/api/jobs/:jobId` | 任务进度 |
| GET | `/api/jobs/:jobId/report` | 报告（Report 对象） |
| GET | `/api/jobs/:jobId/export?format=csv\|md` | 导出文件内容 |

**POST /api/analyze** 请求体（三选一，互斥）：
```json
{ "source": "paste",  "content": "每行一条或 CSV 文本", "app": "可选默认App名" }
{ "source": "sample", "sample": "eval_200", "limit": 50, "mode": "pipeline" }
{ "source": "reviews","reviews": [ ReviewInput, ... ], "mode": "pipeline" }
```
- `limit` 1–2000；`sample` 仅允许 `eval_200`（200 条）或 `reviews`（1500 条，取前 limit 条）。
- `mode` 仅允许 `pipeline` / `baseline`，默认 `pipeline`。
- 返回 `data: { jobId, total }`；任务后台异步执行。

**GET /api/jobs/:jobId** 返回 `data: { jobId, status: "running" | "done" | "failed", processed, total, error }`。

**GET /api/jobs/:jobId/export?format=md** 返回 `data: { filename, content }`；csv 为逐条 LabeledReview 展开（列：输入 7 列 + 8 个标签列 + `status, attempts, error`）；md 为可读洞察报告（概览表、问题排行表、每类原声与建议、失败/噪声统计）。

## 7. 模块函数签名（供测试与评测直接调用）

```js
// capabilities/llm.mjs
chatJson({ system, user, temperature = 0, timeoutMs = 60000 }) → Promise<{ code, data: object|null, msg }>

// capabilities/annotate.mjs
validateLabel(review, label) → { ok: boolean, errors: string[] }
annotateReview(review, { mode, llm }) → Promise<{ code, data: ReviewLabel|null, msg, attempts }>
buildPrompt(mode) → { system: string, fewShots: Array<{input, output}> }  // pipeline 与 baseline 共用入口

// capabilities/aggregate.mjs
aggregate(labels, { jobId, mode, model }) → Report（不含 advice 时可先置空，由 advice 补齐）

// capabilities/advice.mjs
fillAdvice(report, llm) → Promise<Report>

// capabilities/evaluate.mjs
evaluate(predLabels, goldLabels) → Metrics
runEvaluate(predCsvPath, goldCsvPath) → { code, data: Metrics, msg }

// pipeline/pipeline.mjs
runPipeline(reviews, { mode, jobId, onProgress }) → Promise<{ code, data: { labels, report }, msg }>
```

## 8. CLI 契约

```
node src/access/cli.mjs analyze  --input <csv> --out runs/<name> [--limit N] [--mode pipeline|baseline] [--concurrency 4]
node src/access/cli.mjs evaluate --pred runs/<name>/labels.csv --gold data/eval_200_labeled.csv --out runs/<name>/metrics.json
```
- `analyze` 产出 `runs/<name>/labels.csv`（列同 6 节导出 csv）、`report.json`、`report.md`，退出码 0/1。
- `evaluate` 产出 `metrics.json` 与 `errors.csv`（列：`review_id, field, gold, pred`，逐条列出不一致字段）。

## 9. 评测指标契约（冻结公式）

评测对象：对 `data/eval_200_labeled.csv` 全 200 条各跑一遍（预测 CSV 按 `review_id` 对齐）。

- `valid` = 预测中 `status == "ok"` 且 8 个标签字段可解析的条数；`failed = 200 - valid`。
- 失败/缺失预测在下列各项中一律**记为预测错误**（`primary_category` 记 `""`，`is_noise` 记 `"否"`）。
- `primary_accuracy` = `pred.primary_category == gold.primary_category` 的条数 / 200。
- 噪声识别（正类 = `is_noise` 为 `是`）：
  - `noise_precision = TP / (TP + FP)`，`noise_recall = TP / (TP + FN)`，`noise_f1 = 2PR / (P + R)`（分母为 0 时记 0）。
- `evidence_compliance_rate` = 在 `valid` 且预测 `primary_category` 非 `P` 的条数中，`evidence_quote` 非空、≤30 字且是原文子串的比例；同时输出 `evidence_violation_count`。
- `summary_valid_rate` = 所有预测行中 `pain_summary` 非空且 ≤25 字且不含明显新增信息（自动检查：非空+字数，人工抽查"不编造"）的比例。
- `emotion_accuracy`、`owner_accuracy` 同 `primary_accuracy` 口径（分母 200）。
- 另输出：`confusion_matrix`（13×13，行=gold，列=pred）、`per_category`（每类 precision/recall/f1/support）、`secondary_exact_rate`（secondary_category 完全一致率，参考指标）。
- `metrics.json` 顶层字段：`{ total, valid, failed, primary_accuracy, noise_precision, noise_recall, noise_f1, evidence_compliance_rate, evidence_violation_count, summary_valid_rate, emotion_accuracy, owner_accuracy, secondary_exact_rate, confusion_matrix, per_category }`。

**基线与流程版规则**：
- 同一 `PINDIAN_MODEL`、`temperature: 0`、同一 200 条、同一评测脚本与公式。
- baseline 的 system 提示词只含字段名与取值范围，不得含类别定义、few-shot、判断规则；不做校验重试。
- 两次运行分别产出 `runs/baseline_001/` 与 `runs/pipeline_001/`，指标写进 `PROGRESS.md` 与评测记录。
- 禁止用 `eval_200` 的任何条目做 few-shot 或写进提示词（`trial_20.csv` 20 条全部落在 eval_200 内，同样禁用）；few-shot 只能取自排除 eval_200 后的 `reviews.csv` 评论或人工自写。

## 10. 前端最小要求 & 验收标准

**页面（单页，无登录）**：
1. 输入区：上传 CSV（本地解析后以 `reviews` 提交）、粘贴文本（`paste`）、选示例（`sample: eval_200`，条数默认 20，可改）；
2. 进度区：显示 `processed/total` 与状态，失败时显示错误；
3. 报告区：概览（有效/好评/噪声/失败、情绪分布）、问题排行（类别、条数、占比、owner）、展开后见典型原声（含 App、星级）与改进建议；
4. 导出按钮：CSV、Markdown；
5. 失败条数与噪声样本在报告内可见。

**验收标准（Definition of Done）**：
- [x] `start.cmd` 启动后浏览器可用，示例 20 条跑通并出报告（2026-12-23 实机验收，runs/20261223-064742-589）；
- [x] 所有成功标签通过 `validateLabel`（引用合规 100%）；失败条数正确显示；
- [x] 导出 CSV 可被 Excel 打开（UTF-8 BOM）且列名符合 6 节；导出 MD 结构完整；
- [x] `evaluate` 对同一份预测与金标可复现 `metrics.json`；
- [x] `tests/` 下 `node --test` 全绿，至少覆盖：validateLabel 各规则、aggregate 排序/占比、evaluate 指标公式、CSV 导出解析（共 63 项）；
- [x] 仓库不含 API Key；`runs/` 不写入 `data/` 冻结文件；不改 `data/eval_200_labeled.csv`。

## 11. 变更规则与待定项

- 冻结范围内（第 3–9 节）任何改动：先在本文件升版本（v1.1…）+ 写 `PROGRESS.md` 记录原因 → 再改代码；若改动影响与金标的可比性，必须重跑基线评测。
- 不冻结：提示词措辞、模型选型、并发数、前端样式、代码内部实现；但提示词变更若用于最终评测，需在评测记录里留档。
- 已定：模型用 **DeepSeek**（`deepseek-chat`，OpenAI 兼容接口）；API Key 由用户提供，通过环境变量注入，不写入仓库。
- 待定（实现前确认）：few-shot 选条脚本（确认与 eval_200 无重叠）；建议生成的 token 预算。
