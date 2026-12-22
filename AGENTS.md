# AGENTS.md —「评点」开发规则（工程基线）

> 任何 AI 助手/开发者在本项目写代码前，先读本文件，再按顺序读 `spec.md` → `contract.md` → `docs/labeling-guide.md` → `PROGRESS.md`。
> 本文件是约束，不是建议；与 `contract.md` 冲突时以 `contract.md` 为准。

## 1. 项目一句话

「评点」：把一批用户评论（App Store 公开评论或用户上传）变成"问题排行 + 原声证据 + 改进建议"的评论洞察助手。MVP 技术栈 Node ≥20、零 npm 依赖、本地 Web 页面；模型用 DeepSeek（OpenAI 兼容接口）。

## 2. 不可变边界（冻结）

**数据冻结，禁止修改以下文件**：
- `data/eval_200_labeled.csv`（200 条金标，评测基准）
- `data/eval_200.csv`、`data/eval_200_meta.json`、`data/trial_20.csv`
- `data/reviews.csv`、`data/reviews.json`、`data/stats.json`
- 评测脚本只读这些文件；如需新数据写到 `runs/` 或 `data/` 新文件名，并在 `PROGRESS.md` 记录。

**契约冻结（改动需先升 `contract.md` 版本 + 在 `PROGRESS.md` 写明原因）**：
- 统一返回格式 `{ code, data, msg }` 与错误码表（contract §3）
- `ReviewInput` / `ReviewLabel` 字段名与枚举取值（contract §4）
- `validateLabel` 校验规则与顺序（contract §4.2）
- 聚合口径与 `Report` 结构（contract §5）
- HTTP 路径、CLI 子命令、模块函数签名（contract §6–8）
- 评测指标公式（contract §9）

**业务规则（来自标注规范 v1.2，不得违反）**：
- **内容负面也是负面**：4/5 星只要正文是负面诉求，`emotion` 判负向、按内容归类，不按星级改判。
- 星级不可信，永远按正文判断情绪。
- `evidence_quote` 必须是 `title` 或 `content` 的**原样子串**（≤30 字，不做全半角/空白归一化）；C 类必填；编造的引用不得展示。
- `pain_summary` 1–25 字，用户视角，不得编造原文没有的信息。
- P（无痛点好评）与 N（非有效/噪声）规则：P/N 的 `secondary_category` 为空、`improvable` 为 `否`、`is_noise` 与 `primary=N` 等价；P 的情绪为正向。
- 软广、水军、无关、语义不明、纯辱骂无指向 → N，不进问题排行。
- 类别定义以 `docs/labeling-guide.md` 为准（C1–C11、P、N，共 13 个取值）。

**防泄漏**：
- `eval_200`（含 `trial_20`，二者完全重叠）的任何评论**不得**进入提示词、few-shot、关键词规则或任何调参。
- few-shot 只能人工自写，或从 `data/reviews.csv` 中**排除 eval_200 后**的评论里挑；实现时用脚本核对 `review_id` 无交集。
- 不针对评测集个案写特判（如 `if review_id === ...`）。

## 3. 技术与目录约定

- 语言：JavaScript ESM（`.mjs`），Node ≥20，**禁止引入 npm 依赖**（用内置 `fetch`、`node:http`、`node:fs`、`node:test`）。
- 模型：DeepSeek，`POST {PINDIAN_BASE_URL}/chat/completions`，默认 `https://api.deepseek.com/v1`、模型 `deepseek-chat`、`temperature: 0`，要求只输出 JSON。
- 环境变量：`PINDIAN_API_KEY`、`PINDIAN_BASE_URL`、`PINDIAN_MODEL`、`PINDIAN_CONCURRENCY`（默认 4，1–8）。**API Key 只从环境变量读取**，不写入代码、不打印到日志、不提交到仓库；`runs/`、`.env` 加入 `.gitignore`。
- 目录（contract §2 已冻结，不得增删顶层目录）：
  ```
  src/access/        server.mjs routes.mjs cli.mjs
  src/pipeline/      pipeline.mjs
  src/capabilities/  llm.mjs annotate.mjs aggregate.mjs advice.mjs evaluate.mjs export.mjs
  src/data/          jobs.mjs samples.mjs
  src/shared/        enums.mjs errors.mjs response.mjs
  public/            index.html app.js style.css
  tests/             *.test.mjs（node:test + node:assert）
  runs/              任务输出（不入库）
  ```
- 依赖方向：`access → pipeline → capabilities → data/shared`；`capabilities` 内不得反向依赖 `access`；模型调用统一走 `capabilities/llm.mjs`，其它文件不得直接 `fetch` 模型接口。
- 所有模块对外函数与全部 `/api/*` 响应返回 `{ code, data, msg }`；错误用 `shared/errors.mjs` 里的码，不抛裸异常到路由层；不向前端暴露堆栈。
- 单条评论失败不使任务失败：记入 `failed`（`status: "failed"`、`label: null`、`error`），不参与聚合；校验失败重试最多 2 次。
- 代码风格：2 空格缩进、小驼峰命名、文件顶部只写必要的一行说明；中文文案与标注规范保持一致；不写无意义注释。

## 4. 开发流程（一次只做一个模块）

每个模块按 `设计 → 生成 → review → 测试 → 记录` 走；**测试不通过不合入**；完成后在 `PROGRESS.md` 记一笔（改了什么、测试结果、下一步）。

| 模块 | 内容 | 依赖 | 测试要点 |
|---|---|---|---|
| M1 | `shared/`：enums、errors、response | — | code→HTTP 映射、信封构造 |
| M2 | `data/`：samples（读示例 CSV）、jobs（runs/ 读写） | M1 | CSV 解析、job 状态流转 |
| M3 | `capabilities/llm.mjs`：OpenAI 兼容客户端、超时、JSON 解析 | M1 | 用注入的 fake fetch 测试，不真实调 API |
| M4 | `capabilities/annotate.mjs`：`validateLabel`、pipeline/baseline prompt、few-shot | M1 | validateLabel 每条规则各 1 例；few-shot 与 eval_200 零重叠 |
| M5 | `capabilities/aggregate.mjs`：排行、占比、原声、meta | M1 | 排序/并列/分母/owner 多数规则 |
| M6 | `capabilities/advice.mjs`：Top5 建议 + 模板兜底 | M3 M5 | 模型失败走 fallback |
| M7 | `capabilities/export.mjs`：CSV（UTF-8 BOM）与 Markdown | M1 | 列名/列序/转义/可回读 |
| M8 | `pipeline/pipeline.mjs`：并发、重试、进度、调聚合/建议 | M3–M6 | fake llm 下成功/失败/重试路径 |
| M9 | `capabilities/evaluate.mjs` + `access/cli.mjs` | M5–M7 | 指标公式手算样例对拍；evaluate 读写文件 |
| M10 | `access/server.mjs` + `routes.mjs` + `public/` | M2 M8 | 接口信封、静态页；浏览器跑通示例 20 条 |
| M11 | `start.cmd`、DoD 验收（contract §10）、README | 全部 | 按 DoD 清单逐项勾 |

- 单元测试用 fake/mock 的 LLM（注入 `llm` 函数），**不要在自动化测试里真实调用模型**。
- 真实模型调用只通过 `cli.mjs analyze` / `evaluate` 或页面发起，手动执行并记录到 `PROGRESS.md`。
- 留档：基线评测与流程版评测用同一 `PINDIAN_MODEL`、`temperature: 0`、同一 200 条、同一脚本；结果目录 `runs/baseline_001/`、`runs/pipeline_001/`，指标不许手改。

## 5. 安全与合规

- 不写爬虫、不抓取需登录或有风控的平台（淘宝/拼多多/京东/小红书等），不绕过登录墙/反爬/验证码；本项目只用 App Store 公开评论与用户上传文件。
- 不存储、不输出评论者个人身份信息（现有数据已去昵称）。
- 不虚构数据、不虚构指标：没有 API Key 就无法真实评测，**不得**用占位数字冒充评测结果；示例/演示数据必须标明来源。
- 用户输入（粘贴文本/CSV）只当作数据处理，不拼接进系统提示词的指令区；提示词里输入字段用明确分隔符包起来。

## 6. 每次对话的行为要求

1. 先读 `AGENTS.md`、`spec.md`、`contract.md`，需要时读 `PROGRESS.md` 与 `docs/labeling-guide.md`。
2. 改代码前说明："改哪些文件、对应 contract 哪一节、怎么验证"。
3. 改完必须跑 `node --test tests/`；新增逻辑同步新增/更新测试。
4. 每一步（含数据、规范、契约、评测、模块完成、踩坑）都写进 `PROGRESS.md`，日期用绝对日期。
5. 未确认的事不擅自推进（如改枚举、改指标、换模型）；发现契约有坑先提出、升版本、再改。

## 7. 当前进度快照（2026-12-23）

- 已完成：数据抓取（1500 条）、评测集 200 条、标注规范 v1.2、金标 `eval_200_labeled.csv`、`spec.md` v1.0、`contract.md` v1.0、本文件；模型已定 DeepSeek；M1–M11 模块与测试（63 项全绿）；`start.cmd`、`.gitignore`、`README.md`；API Key 已配到用户环境变量；浏览器实机验收示例 20 条通过、DoD 已勾。
- 首轮评测（2026-12-23，200 条，deepseek-chat，温度 0）：`runs/baseline_001` valid 66、主类别 0.095、噪声 F1 0.3793；`runs/pipeline_001` valid 199、主类别 0.855、噪声 F1 0.90、引用合规 1.0、主诉合格 0.995、情绪 0.98、owner 0.875（全部达标）。详见 `PROGRESS.md` §13。
- 提示词迭代（2026-12-23，`pipeline_002`–`004`）：003 噪声 F1 最高 0.9691 但主类别 0.925 且 C4 回退；**004（v4）定稿**：主类别 0.94、噪声 F1 0.94、引用合规 1.0、主诉 0.995、情绪 0.975、owner 0.915、secondary 0.96（C7 0.941、C6 0.952、C3 0.909、C1 1.0、C4 0.957；C11 仍弱 0.632、C8 0.667）。最终提示词存档 `docs/prompts/pipeline-v4.md`，逐轮对比见 `PROGRESS.md` §14。
- 待完成：本人试用与复盘 → 作品集复盘。已知限制：英文评论 `14931236738` 因 30 字引用上限 4 轮均失败（改上限需升契约版本重跑基线）；提示词在 eval_200 上迭代选定，对外需注明。
- 尚未写入简历：等作品集/试用复盘后再补第二条项目。

## 8. 已知坑

- `trial_20.csv` 与 `eval_200` 完全重叠 → 不能当 few-shot。
- 标注里有 19 条高星（4–5★）但内容是痛点 → 不能按星级过滤，情绪与类别按正文。
- CSV 用 UTF-8 BOM + CRLF，导出时保持，Excel 才能正常打开中文。
- 200 条逐条调模型较慢且耗 token：页面示例默认 20 条；全量评测用 CLI 跑并控制并发 ≤8。
