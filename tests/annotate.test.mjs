import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCsvObjects, SAMPLE_FILES } from '../src/data/samples.mjs';
import {
  validateLabel, pickLabel, buildPrompt, buildUserPrompt, annotateReview, FEW_SHOTS,
} from '../src/capabilities/annotate.mjs';

const review = {
  review_id: 't1', app: '测试', rating: 2,
  title: '外卖超时券还不能叠加', content: '午餐超时一个小时，补的券还限制单笔使用',
};
const good = {
  primary_category: 'C2', secondary_category: 'C4', pain_summary: '外卖超时补偿券不能叠加',
  emotion: '负向', owner: '物流', improvable: '是', is_noise: '否', evidence_quote: '午餐超时一个小时',
};
const clone = (o) => ({ ...o });
const errsOf = (patch, rev = review, base = good) => validateLabel(rev, { ...clone(base), ...patch }).errors;

test('validateLabel：合法 C 类、P、N 标签通过', () => {
  assert.deepEqual(validateLabel(review, good), { ok: true, errors: [] });
  assert.equal(validateLabel(review, {
    primary_category: 'P', secondary_category: '', pain_summary: '无具体痛点，表达好评',
    emotion: '正向', owner: '无法归属', improvable: '否', is_noise: '否', evidence_quote: '',
  }).ok, true);
  assert.equal(validateLabel(review, {
    primary_category: 'N', secondary_category: '', pain_summary: '纯辱骂无有效信息',
    emotion: '中性', owner: '无法归属', improvable: '否', is_noise: '是', evidence_quote: '',
  }).ok, true);
});

test('validateLabel：字段缺失与枚举非法', () => {
  const missing = clone(good);
  delete missing.evidence_quote;
  assert.equal(validateLabel(review, missing).ok, false);
  assert.equal(validateLabel(review, null).ok, false);
  assert.ok(errsOf({ primary_category: 'C99' }).some((e) => e.includes('primary_category')));
  assert.ok(errsOf({ secondary_category: 'P' }).some((e) => e.includes('secondary_category')));
  assert.ok(errsOf({ emotion: '开心' }).some((e) => e.includes('emotion')));
  assert.ok(errsOf({ owner: '用户' }).some((e) => e.includes('owner')));
  assert.ok(errsOf({ improvable: '可以' }).some((e) => e.includes('improvable')));
  assert.ok(errsOf({ is_noise: '可能' }).some((e) => e.includes('is_noise')));
});

test('validateLabel：P/N 与 secondary、is_noise、improvable、emotion 的一致性', () => {
  const p = {
    primary_category: 'P', secondary_category: '', pain_summary: '很好用', emotion: '正向',
    owner: '无法归属', improvable: '否', is_noise: '否', evidence_quote: '',
  };
  const n = {
    primary_category: 'N', secondary_category: '', pain_summary: '纯辱骂', emotion: '负向',
    owner: '无法归属', improvable: '否', is_noise: '是', evidence_quote: '',
  };
  assert.ok(validateLabel(review, { ...p, secondary_category: 'C1' }).errors.some((e) => e.includes('secondary')));
  assert.ok(validateLabel(review, { ...n, secondary_category: 'C2' }).errors.some((e) => e.includes('secondary')));
  assert.ok(validateLabel(review, { ...good, secondary_category: 'C2' }).errors.some((e) => e.includes('不得等于')));
  assert.equal(validateLabel(review, { ...good, secondary_category: '' }).ok, true);
  assert.ok(validateLabel(review, { ...n, is_noise: '否' }).errors.some((e) => e.includes('is_noise')));
  assert.ok(validateLabel(review, { ...good, is_noise: '是' }).errors.some((e) => e.includes('is_noise')));
  assert.ok(validateLabel(review, { ...p, improvable: '是' }).errors.some((e) => e.includes('improvable')));
  assert.ok(validateLabel(review, { ...n, improvable: '不确定' }).errors.some((e) => e.includes('improvable')));
  assert.ok(validateLabel(review, { ...p, emotion: '中性' }).errors.some((e) => e.includes('emotion')));
  assert.ok(validateLabel(review, { ...n, emotion: '正向' }).errors.some((e) => e.includes('emotion')));
});

test('validateLabel：主诉长度 1–25 字', () => {
  assert.equal(validateLabel(review, { ...good, pain_summary: '一'.repeat(25) }).ok, true);
  assert.ok(errsOf({ pain_summary: '一'.repeat(26) }).some((e) => e.includes('25')));
  assert.ok(errsOf({ pain_summary: '   ' }).some((e) => e.includes('不能为空')));
});

test('validateLabel：证据引用必须原样子串且 ≤30 字', () => {
  assert.ok(errsOf({ evidence_quote: '' }).some((e) => e.includes('必填')));
  assert.ok(errsOf({ evidence_quote: '编造的引用' }).some((e) => e.includes('原样子串')));
  assert.equal(validateLabel(review, { ...good, evidence_quote: '外卖超时券还不能叠加' }).ok, true);
  const rev = { title: '', content: 'x'.repeat(30) };
  const base = { ...good, primary_category: 'C1', secondary_category: '', owner: '客服', evidence_quote: 'x'.repeat(30) };
  assert.equal(validateLabel(rev, base).ok, true);
  assert.ok(validateLabel(rev, { ...base, evidence_quote: 'x'.repeat(31) }).errors.some((e) => e.includes('30')));
  const n = {
    primary_category: 'N', secondary_category: '', pain_summary: '纯辱骂', emotion: '负向',
    owner: '无法归属', improvable: '否', is_noise: '是', evidence_quote: '',
  };
  assert.equal(validateLabel(review, n).ok, true);
  assert.ok(validateLabel(review, { ...n, evidence_quote: '不存在的原句' }).errors.some((e) => e.includes('原样子串')));
});

test('pickLabel 规整模型输出', () => {
  assert.deepEqual(pickLabel({ ...good, secondary_category: ' C4 ', pain_summary: ' 主诉 ', extra: 1 }), {
    ...good, secondary_category: 'C4', pain_summary: '主诉',
  });
  assert.equal(pickLabel({ primary_category: 'C1' }).evidence_quote, '');
  assert.equal(pickLabel(null).pain_summary, '');
});

test('buildPrompt：pipeline 含类别定义/few-shot/规则，baseline 极简', () => {
  const p = buildPrompt('pipeline');
  assert.equal(p.fewShots.length, 7);
  assert.ok(p.system.includes('客服与售后'));
  assert.ok(p.system.includes('内容负面就是负向'));
  assert.ok(p.system.includes('示例 7'));
  assert.ok(p.system.includes('易混边界'));
  assert.ok(p.system.includes('evidence_quote'));
  const b = buildPrompt('baseline');
  assert.equal(b.fewShots.length, 0);
  assert.ok(!b.system.includes('客服与售后'));
  assert.ok(!b.system.includes('内容负面'));
  assert.ok(!b.system.includes('示例'));
  assert.ok(b.system.includes('primary_category'));
  assert.equal(buildPrompt().fewShots.length, 7);
});

test('few-shot 与 eval_200 零重叠（人工自写，不泄漏评测集）', async () => {
  const gold = await readCsvObjects(SAMPLE_FILES.eval_200);
  for (const ex of FEW_SHOTS) {
    const { title, content } = ex.input;
    for (const row of gold) {
      assert.notEqual(row.content, content);
      assert.notEqual(row.title, title);
      assert.ok(!String(row.content).includes(content));
    }
    const out = ex.output;
    assert.equal(validateLabel({ title, content }, out).ok, true, `few-shot 自身需通过校验: ${title}`);
  }
});

test('annotateReview：一次成功', async () => {
  const calls = [];
  const llm = async (args) => { calls.push(args); return { code: 0, data: good, msg: 'ok' }; };
  const res = await annotateReview(review, { llm });
  assert.equal(res.code, 0);
  assert.deepEqual(res.data, good);
  assert.equal(res.attempts, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].temperature, 0);
  assert.ok(calls[0].user.includes('<review>'));
  assert.ok(calls[0].user.includes(review.content));
});

test('annotateReview：校验失败带错误信息重试并成功', async () => {
  const calls = [];
  const bad = { ...good, evidence_quote: '编造的引用' };
  const llm = async (args) => {
    calls.push(args);
    return calls.length === 1 ? { code: 0, data: bad, msg: 'ok' } : { code: 0, data: good, msg: 'ok' };
  };
  const res = await annotateReview(review, { llm });
  assert.equal(res.code, 0);
  assert.equal(res.attempts, 2);
  assert.equal(calls.length, 2);
  assert.ok(!calls[0].user.includes('未通过校验'));
  assert.ok(calls[1].user.includes('未通过校验'));
  assert.ok(calls[1].user.includes('原样子串'));
});

test('annotateReview：重试耗尽记为校验失败；baseline 不重试', async () => {
  const bad = { ...good, evidence_quote: '编造' };
  let n = 0;
  const llm = async () => { n++; return { code: 0, data: bad, msg: 'ok' }; };
  const res = await annotateReview(review, { llm });
  assert.equal(res.code, 2002);
  assert.equal(res.data, null);
  assert.equal(res.attempts, 3);
  assert.equal(n, 3);
  assert.match(res.msg, /校验失败（尝试 3 次）/);

  let m = 0;
  const baseRes = await annotateReview(review, { mode: 'baseline', llm: async () => { m++; return { code: 0, data: bad, msg: 'ok' }; } });
  assert.equal(baseRes.code, 2002);
  assert.equal(baseRes.attempts, 1);
  assert.equal(m, 1);
});

test('annotateReview：非 JSON 输出重试；模型调用失败不重试', async () => {
  let k = 0;
  const llm = async () => {
    k++;
    return k === 1 ? { code: 2002, data: null, msg: '模型输出不是合法 JSON' } : { code: 0, data: good, msg: 'ok' };
  };
  const res = await annotateReview(review, { llm });
  assert.equal(res.code, 0);
  assert.equal(res.attempts, 2);

  let c = 0;
  const llmDown = async () => { c++; return { code: 2001, data: null, msg: '模型调用失败 HTTP 500' }; };
  const down = await annotateReview(review, { llm: llmDown });
  assert.equal(down.code, 2001);
  assert.equal(down.attempts, 1);
  assert.equal(c, 1);
});

test('buildUserPrompt 带反馈', () => {
  const u = buildUserPrompt(review, '上次输出未通过校验：x。');
  assert.ok(u.includes('上次输出未通过校验：x。'));
  assert.ok(buildUserPrompt(review).endsWith('只输出 JSON 对象。'));
});
