import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillAdvice } from '../src/capabilities/advice.mjs';

const issue = (rank, patch = {}) => ({
  rank,
  category: `C${rank}`,
  name: `类别${rank}`,
  count: 10 - rank,
  ratio: 10,
  owner: '运营',
  sample_summaries: ['砍一刀'],
  quotes: [{ review_id: 'r1', app: '拼多多', rating: 1, quote: '砍一刀快把我砍死了' }],
  advice: [],
  adviceSource: '',
  ...patch,
});

const mkReport = () => ({
  jobId: 'j1',
  generatedAt: '2026-12-23T00:00:00.000Z',
  mode: 'pipeline',
  model: 'deepseek-chat',
  meta: { total: 0, insightCount: 0, praiseCount: 0, noiseCount: 0, failedCount: 0, emotion: {}, byApp: {} },
  issues: [1, 2, 3, 4, 5, 6].map((i) => issue(i)),
  noise: { count: 0, samples: [] },
  failures: [],
});

test('fillAdvice：只给 Top5 生成建议，第 6 名保持空', async () => {
  let calls = 0;
  const llm = async (args) => {
    calls++;
    assert.equal(args.temperature, 0);
    assert.ok(args.user.includes('问题类别：'));
    assert.ok(args.user.includes('用户原声'));
    return { code: 0, data: { advice: ['优化入口', '补充提示'] }, msg: 'ok' };
  };
  const original = mkReport();
  const out = await fillAdvice(original, llm);
  assert.equal(calls, 5);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(out.issues[i].advice, ['优化入口', '补充提示']);
    assert.equal(out.issues[i].adviceSource, 'llm');
  }
  assert.deepEqual(out.issues[5].advice, []);
  assert.equal(out.issues[5].adviceSource, '');
  assert.deepEqual(original.issues[0].advice, []);
});

test('fillAdvice：建议清洗为 1–3 条非空字符串', async () => {
  const llm = async () => ({
    code: 0,
    data: { advice: [' 第一条 ', '', '第二条', '第三条', '第四条'] },
    msg: 'ok',
  });
  const out = await fillAdvice(mkReport(), llm);
  assert.deepEqual(out.issues[0].advice, ['第一条', '第二条', '第三条']);
  assert.equal(out.issues[0].adviceSource, 'llm');
});

test('fillAdvice：模型失败/异常/格式错走模板兜底', async () => {
  const expected = ['针对「砍一刀」类问题，由运营侧优先处理。'];
  const failLlm = async () => ({ code: 2001, data: null, msg: '模型调用失败' });
  const a = await fillAdvice(mkReport(), failLlm);
  assert.deepEqual(a.issues[0].advice, expected);
  assert.equal(a.issues[0].adviceSource, 'fallback');

  const throwLlm = async () => { throw new Error('boom'); };
  const b = await fillAdvice(mkReport(), throwLlm);
  assert.deepEqual(b.issues[0].advice, expected);
  assert.equal(b.issues[0].adviceSource, 'fallback');

  const badShape = async () => ({ code: 0, data: { advice: '不是数组' }, msg: 'ok' });
  const c = await fillAdvice(mkReport(), badShape);
  assert.deepEqual(c.issues[0].advice, expected);
  assert.equal(c.issues[0].adviceSource, 'fallback');

  const emptyAdvice = async () => ({ code: 0, data: { advice: ['  ', ''] }, msg: 'ok' });
  const d = await fillAdvice(mkReport(), emptyAdvice);
  assert.deepEqual(d.issues[0].advice, expected);
  assert.equal(d.issues[0].adviceSource, 'fallback');
});

test('fillAdvice：没有主诉时模板用类别名', async () => {
  const r = mkReport();
  r.issues[0].sample_summaries = [];
  r.issues[0].owner = '产品';
  const failLlm = async () => ({ code: 2001, data: null, msg: 'down' });
  const out = await fillAdvice(r, failLlm);
  assert.deepEqual(out.issues[0].advice, ['针对「类别1」类问题，由产品侧优先处理。']);
});
