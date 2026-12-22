import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate } from '../src/capabilities/aggregate.mjs';

const mk = (id, app, rating, patch, extra = {}) => ({
  review_id: id, app, rating, version: '', updated: '', title: '', content: '',
  label: {
    primary_category: 'C4', secondary_category: '', pain_summary: '默认主诉',
    emotion: '负向', owner: '运营', improvable: '是', is_noise: '否', evidence_quote: '',
    ...patch,
  },
  status: 'ok',
  attempts: 1,
  ...extra,
});

const labels = [
  mk('a1', '拼多多', 1, { primary_category: 'C4', owner: '运营', pain_summary: '砍一刀', evidence_quote: '砍一刀' }),
  mk('a2', '拼多多', 1, { primary_category: 'C4', owner: '运营', pain_summary: '砍一刀', evidence_quote: '活动套路' }),
  mk('a3', '淘宝', 2, { primary_category: 'C4', owner: '商家', pain_summary: '优惠券不能用', evidence_quote: '' }),
  mk('a4', '京东', 4, { primary_category: 'C4', owner: '运营', pain_summary: '买完降价', evidence_quote: '买完就降价' }),
  mk('b1', '拼多多', 2, { primary_category: 'C2', owner: '物流', pain_summary: '超时', evidence_quote: '超时' }),
  mk('b2', '京东', 2, { primary_category: 'C2', owner: '产品', pain_summary: '不送上门', evidence_quote: '不送上门' }),
  mk('c1', '淘宝', 3, { primary_category: 'C1', owner: '客服', emotion: '中性', pain_summary: '客服不回', evidence_quote: '客服不回' }),
  mk('p1', '淘宝', 5, { primary_category: 'P', pain_summary: '无痛点', emotion: '正向', owner: '无法归属', improvable: '否' }),
  mk('p2', '京东', 5, { primary_category: 'P', pain_summary: '很好', emotion: '正向', owner: '无法归属', improvable: '否' }),
  mk('n1', '淘宝', 1, { primary_category: 'N', is_noise: '是', improvable: '否', owner: '无法归属', emotion: '负向', pain_summary: '纯辱骂', evidence_quote: '垃圾' }),
  mk('n2', '拼多多', 1, { primary_category: 'N', is_noise: '是', improvable: '否', owner: '无法归属', emotion: '中性', pain_summary: '软广', evidence_quote: '加我微信' }),
  mk('n3', '淘宝', 2, { primary_category: 'N', is_noise: '是', improvable: '否', owner: '无法归属', emotion: '中性', pain_summary: '语义不明', evidence_quote: '' }),
  mk('n4', '京东', 1, { primary_category: 'N', is_noise: '是', improvable: '否', owner: '无法归属', emotion: '负向', pain_summary: '广告', evidence_quote: '广告' }),
  { review_id: 'f1', app: '淘宝', rating: 2, version: '', updated: '', title: '', content: '', label: null, status: 'failed', attempts: 3, error: '校验失败（尝试 3 次）：x' },
];

test('aggregate：meta 计数与情绪只统计 insight 集', () => {
  const r = aggregate(labels, { jobId: 'j1', mode: 'pipeline', model: 'deepseek-chat' });
  assert.equal(r.jobId, 'j1');
  assert.equal(r.mode, 'pipeline');
  assert.equal(r.model, 'deepseek-chat');
  assert.equal(r.meta.total, 14);
  assert.equal(r.meta.insightCount, 7);
  assert.equal(r.meta.praiseCount, 2);
  assert.equal(r.meta.noiseCount, 4);
  assert.equal(r.meta.failedCount, 1);
  assert.deepEqual(r.meta.emotion, { 负向: 6, 中性: 1, 正向: 0 });
  assert.equal(Object.values(r.meta.byApp).reduce((a, b) => a + b, 0), 14);
  assert.equal(r.meta.byApp['拼多多'], 4);
  assert.equal(r.meta.byApp['京东'], 4);
  assert.equal(r.meta.byApp['淘宝'], 6);
});

test('aggregate：排行、占比、owner 多数与并列规则', () => {
  const r = aggregate(labels);
  assert.deepEqual(r.issues.map((i) => i.category), ['C4', 'C2', 'C1']);
  assert.deepEqual(r.issues.map((i) => i.rank), [1, 2, 3]);
  const c4 = r.issues[0];
  assert.equal(c4.name, '价格与促销');
  assert.equal(c4.count, 4);
  assert.equal(c4.ratio, 57.1);
  assert.equal(c4.owner, '运营');
  const c2 = r.issues[1];
  assert.equal(c2.ratio, 28.6);
  assert.equal(c2.owner, '产品');
  assert.equal(r.issues[2].ratio, 14.3);
  assert.equal(r.issues[2].owner, '客服');
  for (const i of r.issues) {
    assert.deepEqual(i.advice, []);
    assert.equal(i.adviceSource, '');
  }
});

test('aggregate：数量并列时按类别代码 C1<C5<C10 升序', () => {
  const r = aggregate([
    mk('x1', '淘宝', 1, { primary_category: 'C10', owner: '产品', evidence_quote: '广告' }),
    mk('x2', '淘宝', 1, { primary_category: 'C5', owner: '产品', evidence_quote: '搜不到' }),
    mk('x3', '淘宝', 1, { primary_category: 'C1', owner: '客服', evidence_quote: '客服' }),
  ]);
  assert.deepEqual(r.issues.map((i) => i.category), ['C1', 'C5', 'C10']);
});

test('aggregate：典型原声优先不同 App、最多 3 条', () => {
  const r = aggregate(labels);
  const c4 = r.issues.find((i) => i.category === 'C4');
  assert.deepEqual(c4.quotes.map((q) => q.review_id), ['a1', 'a4', 'a2']);
  assert.equal(c4.quotes[0].app, '拼多多');
  assert.equal(c4.quotes[0].rating, 1);
  assert.equal(c4.quotes[0].quote, '砍一刀');
  assert.equal(c4.quotes.length, 3);
  const c2 = r.issues.find((i) => i.category === 'C2');
  assert.equal(c2.quotes.length, 2);
});

test('aggregate：主诉去重最多 3 条', () => {
  const r = aggregate(labels);
  const c4 = r.issues.find((i) => i.category === 'C4');
  assert.deepEqual(c4.sample_summaries, ['砍一刀', '优惠券不能用', '买完降价']);
  const c2 = r.issues.find((i) => i.category === 'C2');
  assert.deepEqual(c2.sample_summaries, ['超时', '不送上门']);
});

test('aggregate：噪声样本与失败清单', () => {
  const r = aggregate(labels);
  assert.equal(r.noise.count, 4);
  assert.deepEqual(r.noise.samples.map((s) => s.app), ['淘宝', '拼多多', '京东']);
  assert.deepEqual(r.noise.samples[0], { review_id: 'n1', app: '淘宝', quote: '垃圾' });
  assert.equal(r.noise.samples.length, 3);
  assert.deepEqual(r.failures, [{ review_id: 'f1', error: '校验失败（尝试 3 次）：x' }]);
});

test('aggregate：空输入与全部失败不崩溃', () => {
  const empty = aggregate([]);
  assert.equal(empty.meta.total, 0);
  assert.equal(empty.meta.insightCount, 0);
  assert.deepEqual(empty.issues, []);
  assert.deepEqual(empty.noise, { count: 0, samples: [] });
  assert.deepEqual(empty.failures, []);

  const failed = aggregate([{ review_id: 'f', app: 'x', status: 'failed', label: null, error: 'e' }]);
  assert.equal(failed.meta.failedCount, 1);
  assert.equal(failed.issues.length, 0);
  assert.deepEqual(failed.meta.emotion, { 负向: 0, 中性: 0, 正向: 0 });
});
