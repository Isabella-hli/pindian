import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/access/server.mjs';

const LABEL = {
  primary_category: 'C1', secondary_category: '', pain_summary: '客服推诿',
  emotion: '负向', owner: '客服', improvable: '是', is_noise: '否', evidence_quote: '客服推诿',
};
const fakeLlm = async () => ({ code: 0, data: { ...LABEL }, msg: 'ok' });
const fakeAdvice = async () => ({ code: 0, data: { advice: ['增加人工客服入口'] }, msg: 'ok' });

async function withServer(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pindian-srv-'));
  const server = createAppServer({
    baseDir: dir, llm: fakeLlm, adviceLlm: fakeAdvice, model: 'fake-model', concurrency: 2,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const api = async (p, init) => {
    const res = await fetch(`${base}${p}`, init);
    const body = await res.json();
    return { status: res.status, body };
  };
  const post = (p, data) => api(p, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const waitDone = async (jobId) => {
    for (let i = 0; i < 200; i += 1) {
      const r = await api(`/api/jobs/${jobId}`);
      if (r.body.data?.status !== 'running') return r.body.data;
      await new Promise((res) => setTimeout(res, 10));
    }
    throw new Error('等待任务超时');
  };
  try {
    await fn({ dir, base, api, post, waitDone, server });
  } finally {
    await server.router.waitIdle();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
}

test('GET /api/health 与静态首页', async () => {
  await withServer(async ({ base, api }) => {
    const h = await api('/api/health');
    assert.equal(h.status, 200);
    assert.deepEqual(h.body, { code: 0, data: { status: 'ok', model: 'fake-model' }, msg: 'ok' });
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /评点/);
    const missing = await api('/api/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 1002);
    const page404 = await api('/nope');
    assert.equal(page404.status, 404);
    assert.equal(page404.body.code, 1002);
  });
});

test('reviews 来源：创建任务 → 进度 → 报告 → 导出 → 落盘', async () => {
  await withServer(async ({ dir, api, post, waitDone }) => {
    const created = await post('/api/analyze', {
      source: 'reviews',
      reviews: [
        { review_id: 'x1', app: '淘宝', rating: 1, title: '推诿', content: '客服推诿' },
        { review_id: 'x2', app: '京东', rating: 1, content: '客服推诿' },
      ],
    });
    assert.equal(created.status, 200);
    assert.equal(created.body.code, 0);
    assert.equal(created.body.data.total, 2);
    const { jobId } = created.body.data;
    assert.match(jobId, /^\d{8}-\d{6}-\d{3}$/);

    const done = await waitDone(jobId);
    assert.equal(done.status, 'done');
    assert.equal(done.processed, 2);
    assert.equal(done.total, 2);
    assert.equal(done.error, null);

    const report = await api(`/api/jobs/${jobId}/report`);
    assert.equal(report.status, 200);
    const rep = report.body.data;
    assert.equal(rep.meta.total, 2);
    assert.equal(rep.meta.insightCount, 2);
    assert.equal(rep.issues[0].category, 'C1');
    assert.deepEqual(rep.issues[0].advice, ['增加人工客服入口']);

    const csv = await api(`/api/jobs/${jobId}/export?format=csv`);
    assert.equal(csv.body.code, 0);
    assert.equal(csv.body.data.filename, `${jobId}-labels.csv`);
    assert.ok(csv.body.data.content.startsWith('\uFEFF'));
    assert.match(csv.body.data.content, /review_id,app,rating/);
    const md = await api(`/api/jobs/${jobId}/export?format=md`);
    assert.equal(md.body.data.filename, `${jobId}-report.md`);
    assert.match(md.body.data.content, /# 评点/);

    const badFmt = await api(`/api/jobs/${jobId}/export?format=xls`);
    assert.equal(badFmt.status, 400);
    assert.equal(badFmt.body.code, 1001);

    assert.equal(JSON.parse(await readFile(path.join(dir, jobId, 'report.json'), 'utf8')).meta.total, 2);
    assert.match(await readFile(path.join(dir, jobId, 'labels.csv'), 'utf8'), /x1,淘宝,1/);
    assert.match(await readFile(path.join(dir, jobId, 'report.md'), 'utf8'), /问题排行/);
    const jobFile = JSON.parse(await readFile(path.join(dir, jobId, 'job.json'), 'utf8'));
    assert.equal(jobFile.status, 'done');
    assert.equal(jobFile.processed, 2);
  });
});

test('paste 与 sample 来源', async () => {
  await withServer(async ({ post, waitDone }) => {
    const pasted = await post('/api/analyze', { source: 'paste', content: '客服推诿\n客服推诿', app: '拼多多' });
    assert.equal(pasted.body.code, 0);
    assert.equal(pasted.body.data.total, 2);
    const d1 = await waitDone(pasted.body.data.jobId);
    assert.equal(d1.status, 'done');

    const sampled = await post('/api/analyze', { source: 'sample', sample: 'eval_200', limit: 3, mode: 'baseline' });
    assert.equal(sampled.body.code, 0);
    assert.equal(sampled.body.data.total, 3);
    const d2 = await waitDone(sampled.body.data.jobId);
    assert.equal(d2.status, 'done');
  });
});

test('参数校验与任务不存在', async () => {
  await withServer(async ({ api, post }) => {
    assert.equal((await post('/api/analyze', { source: 'xxx' })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'paste', content: '' })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'paste', content: 123 })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'reviews', reviews: [] })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'reviews', reviews: [{ content: '  ' }] })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'sample', sample: 'nope' })).body.code, 1001);
    assert.equal((await post('/api/analyze', { source: 'sample', sample: 'eval_200', limit: 2, mode: 'bad' })).body.code, 1001);
    assert.equal((await post('/api/analyze', [1, 2])).body.code, 1001);

    const badRaw = await api('/api/analyze', { method: 'POST', body: '{oops' });
    assert.equal(badRaw.status, 400);
    assert.equal(badRaw.body.code, 1001);

    const notFound = await api('/api/jobs/20990101-000000-000');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.code, 1002);
    assert.equal((await api('/api/jobs/20990101-000000-000/report')).body.code, 1002);
    assert.equal((await api('/api/jobs/20990101-000000-000/export?format=csv')).body.code, 1002);
    assert.equal((await api('/api/jobs/bad..id')).body.code, 1002);
  });
});
