import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { reviewsFromCsv } from '../data/samples.mjs';
import { runPipeline } from '../pipeline/pipeline.mjs';
import { labelsToCsv, buildMarkdown, csvEscape } from '../capabilities/export.mjs';
import { runEvaluate } from '../capabilities/evaluate.mjs';

export function parseArgs(argv) {
  const [command, ...rest] = argv || [];
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) {
      opts[a.slice(2, eq)] = a.slice(eq + 1);
    } else {
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[a.slice(2)] = next;
        i += 1;
      } else {
        opts[a.slice(2)] = 'true';
      }
    }
  }
  return { command, opts };
}

function parseIntOpt(v, fallback) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export async function analyzeCommand(opts = {}, deps = {}) {
  const input = opts.input;
  const outDir = opts.out;
  if (!input || !outDir) return fail(ERR.BAD_REQUEST, 'analyze 需要 --input 与 --out');
  const mode = opts.mode || 'pipeline';
  if (mode !== 'pipeline' && mode !== 'baseline') {
    return fail(ERR.BAD_REQUEST, 'mode 仅支持 pipeline 或 baseline');
  }

  let text;
  try {
    text = await readFile(input, 'utf8');
  } catch (e) {
    return fail(ERR.BAD_REQUEST, `读取输入文件失败：${e?.message || 'unknown'}`);
  }
  const parsed = reviewsFromCsv(text);
  if (parsed.code !== ERR.OK) return parsed;
  let reviews = parsed.data;
  const limit = parseIntOpt(opts.limit, 0);
  if (limit > 0) reviews = reviews.slice(0, limit);
  if (reviews.length === 0) return fail(ERR.BAD_REQUEST, '输入没有可处理评论');

  const absOut = path.resolve(outDir);
  const jobId = path.basename(absOut);
  const res = await runPipeline(reviews, {
    mode,
    jobId,
    concurrency: parseIntOpt(opts.concurrency, undefined),
    llm: deps.llm,
    adviceLlm: deps.adviceLlm,
    model: deps.model,
  });
  if (res.code !== ERR.OK) return res;

  const { labels, report } = res.data;
  try {
    await mkdir(absOut, { recursive: true });
    await writeFile(path.join(absOut, 'labels.csv'), labelsToCsv(labels), 'utf8');
    await writeFile(path.join(absOut, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await writeFile(path.join(absOut, 'report.md'), buildMarkdown(report), 'utf8');
  } catch (e) {
    return fail(ERR.EXPORT_FAILED, `写入输出失败：${e?.message || 'unknown'}`);
  }
  return ok({
    outDir: absOut,
    jobId,
    total: labels.length,
    failed: report.meta.failedCount,
    files: ['labels.csv', 'report.json', 'report.md'],
    report,
  }, 'ok');
}

function errorsToCsv(errors) {
  const header = ['review_id', 'field', 'gold', 'pred'];
  const lines = [header.join(',')];
  for (const e of errors || []) {
    lines.push([e.review_id, e.field, e.gold, e.pred].map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export async function evaluateCommand(opts = {}) {
  const { pred, gold, out } = opts;
  if (!pred || !gold || !out) return fail(ERR.BAD_REQUEST, 'evaluate 需要 --pred、--gold 与 --out');
  const res = await runEvaluate(pred, gold);
  if (res.code !== ERR.OK) return res;
  const { metrics, errors } = res.data;
  const metricsPath = path.resolve(out);
  const errorsPath = path.join(path.dirname(metricsPath), 'errors.csv');
  try {
    await mkdir(path.dirname(metricsPath), { recursive: true });
    await writeFile(metricsPath, `${JSON.stringify(metrics, null, 2)}\n`, 'utf8');
    await writeFile(errorsPath, errorsToCsv(errors), 'utf8');
  } catch (e) {
    return fail(ERR.EXPORT_FAILED, `写入评测结果失败：${e?.message || 'unknown'}`);
  }
  return ok({ metricsPath, errorsPath, metrics }, 'ok');
}

const USAGE = `用法:
  node src/access/cli.mjs analyze  --input <csv> --out runs/<name> [--limit N] [--mode pipeline|baseline] [--concurrency 4]
  node src/access/cli.mjs evaluate --pred runs/<name>/labels.csv --gold data/eval_200_labeled.csv --out runs/<name>/metrics.json`;

export async function main(argv = process.argv.slice(2)) {
  const { command, opts } = parseArgs(argv);
  let res;
  if (command === 'analyze') res = await analyzeCommand(opts);
  else if (command === 'evaluate') res = await evaluateCommand(opts);
  else {
    process.stderr.write(`${USAGE}\n`);
    return 1;
  }
  if (res.code !== ERR.OK) {
    process.stderr.write(`失败 [${res.code}]：${res.msg}\n`);
    return 1;
  }
  if (command === 'analyze') {
    const d = res.data;
    process.stdout.write(`完成：${d.total} 条，失败 ${d.failed} 条，输出目录 ${d.outDir}\n`);
  } else {
    const m = res.data.metrics;
    process.stdout.write(`完成：valid ${m.valid}/${m.total}，primary_accuracy ${m.primary_accuracy}，noise_f1 ${m.noise_f1}\n`);
    process.stdout.write(`指标：${res.data.metricsPath}\n不一致明细：${res.data.errorsPath}\n`);
  }
  return 0;
}

const isDirectRun = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write(`未捕获异常：${e?.stack || e}\n`);
    process.exitCode = 1;
  });
}
