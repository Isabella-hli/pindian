import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evaluate, runEvaluate } from '../src/capabilities/evaluate.mjs';

const goldRow = (id, o) => ({
  review_id: id,
  app: '淘宝',
  rating: 1,
  version: '',
  updated: '',
  title: o.title ?? '',
  content: o.content,
  primary_category: o.primary,
  secondary_category: o.secondary ?? '',
  pain_summary: o.summary ?? '金标主诉',
  emotion: o.emotion ?? '负向',
  owner: o.owner ?? '客服',
  improvable: o.improvable ?? '是',
  is_noise: o.is_noise ?? '否',
  evidence_quote: o.quote ?? '',
});

const predRow = (id, o) => ({
  review_id: id,
  app: '淘宝',
  rating: 1,
  version: '',
  updated: '',
  title: o.title ?? '',
  content: o.content ?? '',
  primary_category: o.primary ?? '',
  secondary_category: o.secondary ?? '',
  pain_summary: o.summary ?? '',
  emotion: o.emotion ?? '',
  owner: o.owner ?? '',
  improvable: o.improvable ?? '',
  is_noise: o.is_noise ?? '',
  evidence_quote: o.quote ?? '',
  status: o.status ?? 'ok',
  attempts: 1,
  error: o.status === 'failed' ? '校验失败' : '',
});

const GOLD = [
  goldRow('r1', { content: '客服推诿', primary: 'C1', summary: '客服推诿', owner: '客服', quote: '客服推诿' }),
  goldRow('r2', { content: '客服不回消息', primary: 'C1', summary: '客服不回', owner: '客服', quote: '客服不回消息' }),
  goldRow('r3', { content: '满减虚假', primary: 'C4', secondary: 'C2', summary: '满减虚假', owner: '运营', quote: '满减虚假' }),
  goldRow('r4', { content: '气死我了', primary: 'N', summary: '辱骂无信息', owner: '无法归属', improvable: '否', is_noise: '是' }),
  goldRow('r5', { content: '气死我了啊啊', primary: 'N', summary: '辱骂无信息', owner: '无法归属', improvable: '否', is_noise: '是' }),
  goldRow('r6', { content: '很好用啊', primary: 'P', summary: '表达好评', emotion: '正向', owner: '无法归属', improvable: '否', quote: '' }),
];

const labelFields = (o) => ({
  primary: o.primary, secondary: o.secondary ?? '', summary: o.summary,
  emotion: o.emotion, owner: o.owner, improvable: o.improvable, is_noise: o.is_noise, quote: o.quote ?? '',
});

const PRED = [
  predRow('r1', {
    content: '客服推诿', ...labelFields({
      primary: 'C1', summary: '客服推诿', emotion: '负向', owner: '客服', improvable: '是', is_noise: '否', quote: '客服推诿',
    }),
  }),
  predRow('r2', {
    content: '客服不回消息', ...labelFields({
      primary: 'C4', summary: '客服不回复', emotion: '中性', owner: '运营', improvable: '是', is_noise: '否', quote: '客服不回消息',
    }),
  }),
  predRow('r3', { status: 'failed' }),
  predRow('r4', {
    content: '气死我了', ...labelFields({
      primary: 'N', summary: '纯辱骂', emotion: '负向', owner: '无法归属', improvable: '否', is_noise: '是', quote: '',
    }),
  }),
  predRow('r5', {
    content: '气死我了啊啊', ...labelFields({
      primary: 'N', summary: '纯辱骂', emotion: '负向', owner: '无法归属', improvable: '否', is_noise: '否', quote: '',
    }),
  }),
  predRow('r6', {
    content: '很好用啊', ...labelFields({
      primary: 'P', summary: '好评有用', emotion: '正向', owner: '无法归属', improvable: '否', is_noise: '否', quote: '',
    }),
  }),
];

test('evaluate：指标公式手算对拍', () => {
  const { metrics, errors } = evaluate(PRED, GOLD);
  assert.equal(metrics.total, 6);
  assert.equal(metrics.valid, 5);
  assert.equal(metrics.failed, 1);
  assert.equal(metrics.primary_accuracy, 0.6667);
  assert.equal(metrics.emotion_accuracy, 0.6667);
  assert.equal(metrics.owner_accuracy, 0.6667);
  assert.equal(metrics.secondary_exact_rate, 0.8333);
  assert.equal(metrics.noise_precision, 1);
  assert.equal(metrics.noise_recall, 0.5);
  assert.equal(metrics.noise_f1, 0.6667);
  assert.equal(metrics.evidence_compliance_rate, 0.5);
  assert.equal(metrics.evidence_violation_count, 2);
  assert.equal(metrics.summary_valid_rate, 0.8333);
  assert.equal(metrics.confusion_matrix.length, 13);
  assert.ok(metrics.confusion_matrix.every((row) => row.length === 13 && row.every((n) => Number.isInteger(n) && n >= 0)));
  assert.equal(metrics.confusion_matrix[0][0], 1);
  assert.equal(metrics.confusion_matrix[0][3], 1);
  assert.equal(metrics.confusion_matrix[12][12], 2);
  assert.equal(metrics.confusion_matrix[11][11], 1);
  assert.deepEqual(metrics.per_category.C1, { precision: 1, recall: 0.5, f1: 0.6667, support: 2 });
  assert.deepEqual(metrics.per_category.C4, { precision: 0, recall: 0, f1: 0, support: 1 });
  assert.deepEqual(metrics.per_category.N, { precision: 1, recall: 1, f1: 1, support: 2 });
  assert.deepEqual(metrics.per_category.P, { precision: 1, recall: 1, f1: 1, support: 1 });

  const r2 = errors.find((e) => e.review_id === 'r2' && e.field === 'primary_category');
  assert.deepEqual(r2, { review_id: 'r2', field: 'primary_category', gold: 'C1', pred: 'C4' });
  assert.equal(errors.filter((e) => e.review_id === 'r3').length, 8);
  assert.equal(errors.filter((e) => e.review_id === 'r4').length, 1);
  assert.equal(errors.filter((e) => e.review_id === 'r1').length, 0);
});

test('evaluate：失败与缺失预测一律记错', () => {
  const gold = [GOLD[0], GOLD[1]];
  const preds = [{ ...PRED[0], status: 'ok' }];
  const { metrics } = evaluate(preds, gold);
  assert.equal(metrics.valid, 1);
  assert.equal(metrics.failed, 1);
  assert.equal(metrics.primary_accuracy, 0.5);
  assert.equal(metrics.noise_f1, 0);
  assert.equal(metrics.summary_valid_rate, 0.5);
});

test('evaluate：引用超长与非子串均违规', () => {
  const gold = [GOLD[0]];
  const tooLong = '客'.repeat(31);
  const m1 = evaluate([{ ...PRED[0], evidence_quote: tooLong }], gold).metrics;
  assert.equal(m1.evidence_violation_count, 1);
  const m2 = evaluate([{ ...PRED[0], evidence_quote: '编造的引用' }], gold).metrics;
  assert.equal(m2.evidence_compliance_rate, 0);
});

test('runEvaluate：读写 CSV 文件', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pindian-eval-'));
  try {
    const header = 'review_id,app,rating,version,updated,title,content,primary_category,secondary_category,pain_summary,emotion,owner,improvable,is_noise,evidence_quote,status,attempts,error';
    const predLines = [header];
    for (const p of PRED) {
      predLines.push([p.review_id, p.app, p.rating, '', '', p.title, p.content, p.primary_category, p.secondary_category,
        p.pain_summary, p.emotion, p.owner, p.improvable, p.is_noise, p.evidence_quote, p.status, p.attempts, p.error].map((v) => {
        const s = String(v ?? '');
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(','));
    }
    const goldHeader = 'review_id,app,rating,version,updated,title,content,primary_category,secondary_category,pain_summary,emotion,owner,improvable,is_noise,evidence_quote,annotator,notes';
    const goldLines = [goldHeader];
    for (const g of GOLD) {
      goldLines.push([g.review_id, g.app, g.rating, '', '', g.title, g.content, g.primary_category, g.secondary_category,
        g.pain_summary, g.emotion, g.owner, g.improvable, g.is_noise, g.evidence_quote, 'AI初标', ''].join(','));
    }
    const predPath = path.join(dir, 'labels.csv');
    const goldPath = path.join(dir, 'gold.csv');
    await writeFile(predPath, `\uFEFF${predLines.join('\r\n')}\r\n`, 'utf8');
    await writeFile(goldPath, `\uFEFF${goldLines.join('\r\n')}\r\n`, 'utf8');
    const res = await runEvaluate(predPath, goldPath);
    assert.equal(res.code, 0);
    assert.equal(res.data.metrics.total, 6);
    assert.equal(res.data.metrics.primary_accuracy, 0.6667);
    assert.equal(res.data.errors.length > 0, true);

    const miss = await runEvaluate(path.join(dir, 'nope.csv'), goldPath);
    assert.equal(miss.code, 1001);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
