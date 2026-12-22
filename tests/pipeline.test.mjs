import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../src/pipeline/pipeline.mjs';

const good = {
  primary_category: 'C4', secondary_category: '', pain_summary: '砍一刀活动让人不堪其扰',
  emotion: '负向', owner: '运营', improvable: '是', is_noise: '否', evidence_quote: '砍一刀快把我砍死了',
};
const mkReview = (i) => ({
  review_id: `r${i}`, app: '拼多多', rating: 1, version: '1', updated: '2026-12-07',
  title: '……', content: '砍一刀快把我砍死了',
});
const okAnnotator = async () => ({ code: 0, data: good, msg: 'ok' });
const okAdvice = async () => ({ code: 0, data: { advice: ['简化活动规则'] }, msg: 'ok' });

test('runPipeline：成功路径、进度回调与聚合/建议衔接', async () => {
  const progress = [];
  let adviceCalls = 0;
  const res = await runPipeline([mkReview(1), mkReview(2), mkReview(3)], {
    jobId: 'j1', model: 'deepseek-chat', llm: okAnnotator, concurrency: 2,
    adviceLlm: async (args) => { adviceCalls++; return okAdvice(args); },
    onProgress: (p, t) => progress.push([p, t]),
  });
  assert.equal(res.code, 0);
  assert.equal(res.data.labels.length, 3);
  for (const l of res.data.labels) {
    assert.equal(l.status, 'ok');
    assert.equal(l.app, '拼多多');
    assert.equal(l.rating, 1);
    assert.equal(l.attempts, 1);
    assert.deepEqual(l.label, good);
  }
  assert.deepEqual(progress.map((p) => p[0]).sort((a, b) => a - b), [1, 2, 3]);
  assert.ok(progress.every((p) => p[1] === 3));

  const r = res.data.report;
  assert.equal(r.jobId, 'j1');
  assert.equal(r.mode, 'pipeline');
  assert.equal(r.model, 'deepseek-chat');
  assert.equal(r.meta.total, 3);
  assert.equal(r.meta.insightCount, 3);
  assert.equal(r.meta.failedCount, 0);
  assert.equal(r.issues.length, 1);
  assert.equal(r.issues[0].category, 'C4');
  assert.equal(r.issues[0].count, 3);
  assert.equal(r.issues[0].ratio, 100);
  assert.deepEqual(r.issues[0].advice, ['简化活动规则']);
  assert.equal(r.issues[0].adviceSource, 'llm');
  assert.equal(adviceCalls, 1);
});

test('runPipeline：并发上限生效', async () => {
  let active = 0;
  let maxActive = 0;
  const llm = async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    return { code: 0, data: good, msg: 'ok' };
  };
  const reviews = Array.from({ length: 6 }, (_, i) => mkReview(i + 1));
  const res = await runPipeline(reviews, { llm, concurrency: 2, mode: 'baseline' });
  assert.equal(res.code, 0);
  assert.equal(res.data.labels.length, 6);
  assert.equal(maxActive, 2);
});

test('runPipeline：校验失败重试耗尽记为 failed，不影响整批', async () => {
  let calls = 0;
  const llm = async () => { calls++; return { code: 0, data: { ...good, evidence_quote: '编造' }, msg: 'ok' }; };
  const res = await runPipeline([mkReview(1)], { llm, concurrency: 1 });
  assert.equal(res.code, 0);
  assert.equal(calls, 3);
  const item = res.data.labels[0];
  assert.equal(item.status, 'failed');
  assert.equal(item.label, null);
  assert.equal(item.attempts, 3);
  assert.match(item.error, /校验失败（尝试 3 次）/);
  const r = res.data.report;
  assert.equal(r.meta.total, 1);
  assert.equal(r.meta.failedCount, 1);
  assert.equal(r.meta.insightCount, 0);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.failures, [{ review_id: 'r1', error: item.error }]);
});

test('runPipeline：首次失败重试后成功', async () => {
  let calls = 0;
  const llm = async () => {
    calls++;
    return calls === 1
      ? { code: 0, data: { ...good, pain_summary: '超长'.repeat(20) }, msg: 'ok' }
      : { code: 0, data: good, msg: 'ok' };
  };
  const res = await runPipeline([mkReview(1)], { llm, adviceLlm: okAdvice, concurrency: 1 });
  assert.equal(res.data.labels[0].status, 'ok');
  assert.equal(res.data.labels[0].attempts, 2);
  assert.equal(calls, 2);
});

test('runPipeline：模型调用失败与异常都降级为 failed，任务不失败', async () => {
  const downLlm = async () => ({ code: 2001, data: null, msg: '模型调用失败 HTTP 500' });
  const a = await runPipeline([mkReview(1), mkReview(2)], { llm: downLlm, concurrency: 2, mode: 'pipeline' });
  assert.equal(a.code, 0);
  assert.ok(a.data.labels.every((l) => l.status === 'failed' && l.attempts === 1 && /模型调用失败/.test(l.error)));
  assert.equal(a.data.report.meta.failedCount, 2);

  const throwLlm = async () => { throw new Error('boom'); };
  const b = await runPipeline([mkReview(1)], { llm: throwLlm, concurrency: 1 });
  assert.equal(b.code, 0);
  assert.equal(b.data.labels[0].status, 'failed');
  assert.match(b.data.labels[0].error, /标注异常：boom/);
});

test('runPipeline：baseline 模式不调用改进建议', async () => {
  let adviceCalls = 0;
  const res = await runPipeline([mkReview(1)], {
    mode: 'baseline', llm: okAnnotator, concurrency: 1,
    adviceLlm: async () => { adviceCalls++; return okAdvice(); },
  });
  assert.equal(res.code, 0);
  assert.equal(adviceCalls, 0);
  assert.equal(res.data.report.mode, 'baseline');
  assert.deepEqual(res.data.report.issues[0].advice, []);
  assert.equal(res.data.report.issues[0].adviceSource, '');
});

test('runPipeline：参数校验', async () => {
  assert.equal((await runPipeline([], { llm: okAnnotator })).code, 1001);
  assert.equal((await runPipeline(null, { llm: okAnnotator })).code, 1001);
  assert.equal((await runPipeline([mkReview(1)], { mode: 'xxx', llm: okAnnotator })).code, 1001);
  const tooMany = Array.from({ length: 2001 }, (_, i) => mkReview(i));
  assert.equal((await runPipeline(tooMany, { llm: okAnnotator })).code, 1001);
});
