# 评点 · 评论洞察助手

把一批用户评论，变成**问题排行**、**原声证据**与**改进建议**。

- 逐条标注：每条评论输出 8 个字段（主类别 C1–C11 / 无痛点好评 P / 非有效噪声 N、次要类别、25 字内主诉、情绪、责任方、可改进性、是否噪声、原文引用 ≤30 字），引用必须逐字取自原文。
- 噪声过滤：广告软文、水军、纯辱骂、无关内容单独归入噪声，不参与问题排行。
- 确定性聚合：按痛点条数排行、占比、责任方多数票、每类最多 3 条原声（优先不同 App）与 3 条典型主诉；模型只负责标注与改进建议措辞，排行与占比由代码计算，可复现。
- 导出：逐条结果 CSV（UTF-8 BOM，Excel 可开）、洞察报告 Markdown。

## 快速开始

1. 设置环境变量 `PINDIAN_API_KEY`（DeepSeek API Key，由使用者自行申请；只放环境变量，不写入仓库）。
2. 双击 `start.cmd`（可见窗口，Ctrl+C 停止；若 PATH 里没有 `node`，会回退到 Qoder 内置 Node）。
3. 浏览器打开 <http://localhost:5177>，选「示例数据」默认 20 条，点「开始分析」，查看报告并导出 CSV / Markdown。

### 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `PINDIAN_API_KEY` | 必需，DeepSeek API Key | 无 |
| `PINDIAN_BASE_URL` | OpenAI 兼容接口地址 | `https://api.deepseek.com/v1` |
| `PINDIAN_MODEL` | 模型名 | `deepseek-chat` |
| `PINDIAN_CONCURRENCY` | 并发数（1–8） | `4` |
| `PINDIAN_PORT` | 本地端口 | `5177` |

## 两种运行模式

- `pipeline`：完整类别定义 + 人工自写 few-shot + 规则 + 校验失败重试（≤2 次）+ Top5 改进建议。
- `baseline`：只给字段名与取值范围，不给定义/few-shot/规则，不重试，不生成建议。仅用于对比「流程设计」带来的增益。

## 评测

```bash
# 对 200 条标注评测集跑一遍，产出 runs/<name>/labels.csv、report.json、report.md
node src/access/cli.mjs analyze  --input data/eval_200.csv --out runs/pipeline_001 --mode pipeline --concurrency 4

# 与金标对齐，产出 metrics.json 与 errors.csv
node src/access/cli.mjs evaluate --pred runs/pipeline_001/labels.csv --gold data/eval_200_labeled.csv --out runs/pipeline_001/metrics.json
```

指标口径（主类别准确率、噪声 P/R/F1、引用合规率、主诉合格率、情绪/责任方准确率、13×13 混淆矩阵、分类别 P/R/F1）冻结在 `contract.md` §9；基线与流程版必须同模型、同温度 0、同 200 条、同脚本。

## 测试

```bash
node --test tests/
```

本机若 PATH 中没有 `node`，可用 Qoder 内置 Node（Windows）：

```bash
ELECTRON_RUN_AS_NODE=1 "/d/Program Files/Qoder/Qoder.exe" --test tests/*.test.mjs
```

测试全部使用 fake LLM，不调用真实 API。

## 目录

```
src/
├─ access/       接入层：server.mjs（HTTP + 静态页）、routes.mjs、cli.mjs
├─ pipeline/     流程层：pipeline.mjs（并发、进度、失败降级）
├─ capabilities/ 能力层：llm / annotate / aggregate / advice / evaluate / export
├─ data/         数据层：jobs.mjs（任务状态与产物）、samples.mjs（示例数据读取与 CSV 解析）
└─ shared/       公共层：enums.mjs、errors.mjs、response.mjs
public/          前端单页：index.html + app.js + style.css（无框架）
data/            评论数据（已匿名化）、评测集与标注、统计
docs/            标注规范
scripts/         抽样脚本
tests/           单元测试（node:test）
runs/            运行时产物（分析任务目录，gitignore）
```

## 文档与数据

- `spec.md`：需求与指标目标（v1.0）
- `contract.md`：冻结的接口、字段、校验、聚合与指标口径（v1.0）
- `AGENTS.md`：工程基线与模块清单
- `PROGRESS.md`：每一步的做法、决策与验证记录
- `docs/labeling-guide.md`：标注规范（v1.2）
- `data/reviews.csv`：1500 条 App Store 公开评论（拼多多/淘宝/京东各 500，已匿名化，不含用户身份信息）
- `data/eval_200_labeled.csv`：200 条评测集及 9 字段标注（AI 初标，冻结；人工复核状态见 PROGRESS）

## 作品集与真实产物

- `docs/portfolio/黄丽-评点VOC评论洞察项目-作品集.pdf`：12 页项目作品集（背景与边界 → 方案与规范 → 评测与迭代 → 真实运行与 badcase 复盘）
- `docs/portfolio/黄丽-评点VOC评论洞察项目-作品集.pptx`：可编辑源文件
- `docs/portfolio-shots/`：真实运行截图与导出原件（示例 20 条，2026-12-22 运行）
- `docs/prompts/pipeline-v4.md`：定稿流程版提示词存档
- 在线体验：<https://isabella-hli.github.io/demo/pindian/>（离线回放 20 条示例的真实运行结果，不调用模型）

## 边界与合规

- 数据只来自公开 App Store 评论 RSS；不登录、不绕过风控、不抓取需登录的平台。
- 不含 API Key、不含用户个人信息；`runs/` 与 `.env` 不进版本库。
- 工具输出是辅助判断，原声引用与结论需对照原文复核。
- 200 条评测集为 AI 初标（待人工复核）；提示词在该评测集上迭代调优，对外表述为“自建评测集上迭代调优”，不代表泛化能力。
