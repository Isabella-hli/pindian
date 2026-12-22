import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyzeCommand, evaluateCommand, parseArgs } from '../src/access/cli.mjs';
import { parseCsv, csvRowsToObjects } from '../src/data/samples.mjs';

const LABEL = {
  primary_category: 'C1', secondary_category: '', pain_summary: '客服推诿',
  emotion: '负向', owner: '客服', improvable: '是', is_noise: '否', evidence_quote: '客服推诿',
};
const fakeLlm = async () => ({ code: 0, data: { ...LABEL }, msg: 'ok' });
const fakeAdvice = async () => ({ code: 0, data: { advice: ['增加人工客服入口'] }, msg: 'ok' });

const INPUT_CSV = '\uFEFFreview_id,app,rating,version,updated,title,content\r\n'
  + 'a1,淘宝,1,,,推诿,客服推诿\r\n'
  + 'a2,京东,1,,,推诿,客服推诿\r\n';

test('parseArgs：命令与选项解析', () => {
  const r = parseArgs(['analyze', '--input', 'in.csv', '--out=runs/x', '--limit', '10', '--verbose']);
  assert.equal(r.command, 'analyze');
  assert.deepEqual(r.opts, { input: 'in.csv', out: 'runs/x', limit: '10', verbose: 'true' });
});

test('analyzeCommand：写出 labels.csv / report.json / report.md', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pindian-cli-'));
  try {
    const input = path.join(dir, 'input.csv');
    const out = path.join(dir, 'run-1');
    await writeFile(input, INPUT_CSV, 'utf8');
    const res = await analyzeCommand({ input, out }, { llm: fakeLlm, adviceLlm: fakeAdvice, model: 'fake-model' });
    assert.equal(res.code, 0);
    assert.equal(res.data.total, 2);
    assert.equal(res.data.failed, 0);
    assert.equal(res.data.jobId, 'run-1');

    await access(path.join(out, 'labels.csv'));
    const report = JSON.parse(await readFile(path.join(out, 'report.json'), 'utf8'));
    assert.equal(report.jobId, 'run-1');
    assert.equal(report.mode, 'pipeline');
    assert.equal(report.meta.total, 2);
    assert.equal(report.issues[0].category, 'C1');
    assert.deepEqual(report.issues[0].advice, ['增加人工客服入口']);
    const md = await readFile(path.join(out, 'report.md'), 'utf8');
    assert.match(md, /问题排行/);
    const rows = csvRowsToObjects(parseCsv(await readFile(path.join(out, 'labels.csv'), 'utf8')));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].status, 'ok');
    assert.equal(rows[0].primary_category, 'C1');

    const limited = await analyzeCommand({ input, out: path.join(dir, 'run-2'), limit: '1' }, { llm: fakeLlm, adviceLlm: fakeAdvice });
    assert.equal(limited.code, 0);
    assert.equal(limited.data.total, 1);

    const badMode = await analyzeCommand({ input, out, mode: 'xxx' }, { llm: fakeLlm });
    assert.equal(badMode.code, 1001);
    const missing = await analyzeCommand({ input }, { llm: fakeLlm });
    assert.equal(missing.code, 1001);
    const badFile = await analyzeCommand({ input: path.join(dir, 'nope.csv'), out }, { llm: fakeLlm });
    assert.equal(badFile.code, 1001);
    const badCsv = path.join(dir, 'bad.csv');
    await writeFile(badCsv, 'foo,bar\n1,2\n', 'utf8');
    assert.equal((await analyzeCommand({ input: badCsv, out }, { llm: fakeLlm })).code, 1001);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('evaluateCommand：写 metrics.json 与 errors.csv，与 analyze 产出衔接', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pindian-cli-eval-'));
  try {
    const input = path.join(dir, 'input.csv');
    const out = path.join(dir, 'run-1');
    await writeFile(input, INPUT_CSV, 'utf8');
    const analyzed = await analyzeCommand({ input, out }, { llm: fakeLlm, adviceLlm: fakeAdvice });
    assert.equal(analyzed.code, 0);

    const gold = path.join(dir, 'gold.csv');
    await writeFile(gold, '\uFEFFreview_id,app,rating,version,updated,title,content,primary_category,secondary_category,pain_summary,emotion,owner,improvable,is_noise,evidence_quote,annotator,notes\r\n'
      + 'a1,淘宝,1,,,推诿,客服推诿,C1,,客服推诿,负向,客服,是,否,客服推诿,AI初标,\r\n'
      + 'a2,京东,1,,,推诿,客服推诿,C2,,物流慢,负向,物流,是,否,客服推诿,AI初标,\r\n', 'utf8');
    const metricsPath = path.join(out, 'metrics.json');
    const res = await evaluateCommand({ pred: path.join(out, 'labels.csv'), gold, out: metricsPath });
    assert.equal(res.code, 0);
    const metrics = JSON.parse(await readFile(metricsPath, 'utf8'));
    assert.equal(metrics.total, 2);
    assert.equal(metrics.valid, 2);
    assert.equal(metrics.primary_accuracy, 0.5);
    const errCsv = await readFile(path.join(out, 'errors.csv'), 'utf8');
    const errRows = csvRowsToObjects(parseCsv(errCsv));
    assert.ok(errRows.some((e) => e.review_id === 'a2' && e.field === 'primary_category' && e.gold === 'C2' && e.pred === 'C1'));
    assert.ok(errRows.every((e) => Object.keys(e).join(',') === 'review_id,field,gold,pred'));

    assert.equal((await evaluateCommand({ pred: 'x', gold })).code, 1001);
    assert.equal((await evaluateCommand({ pred: path.join(dir, 'nope.csv'), gold, out: metricsPath })).code, 1001);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
