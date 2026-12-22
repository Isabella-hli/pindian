import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import {
  parseCsv, csvRowsToObjects, reviewsFromCsv, reviewsFromPaste, parseReviewsText,
  loadSample, SAMPLE_FILES,
} from '../src/data/samples.mjs';
import {
  newJobId, createJob, getJob, updateJob, saveJobArtifacts, jobPaths, RUNS_ROOT,
} from '../src/data/jobs.mjs';

test('parseCsv 处理 BOM、引号、逗号、换行与 CRLF', () => {
  const text = '\uFEFFreview_id,content\r\n1,"a,b ""c"""\r\n2,"line1\nline2"\r\n';
  const rows = parseCsv(text);
  assert.deepEqual(rows, [
    ['review_id', 'content'],
    ['1', 'a,b "c"'],
    ['2', 'line1\nline2'],
  ]);
  assert.deepEqual(parseCsv('a,b\n'), [['a', 'b']]);
  assert.deepEqual(parseCsv(''), []);
});

test('csvRowsToObjects 按表头转对象', () => {
  const objs = csvRowsToObjects([['a', 'b'], ['1', 'x'], ['', ''], ['2', 'y']]);
  assert.deepEqual(objs, [{ a: '1', b: 'x' }, { a: '2', b: 'y' }]);
});

test('reviewsFromCsv 读取真实 eval_200.csv', async () => {
  const text = await fsp.readFile(SAMPLE_FILES.eval_200, 'utf8');
  const res = reviewsFromCsv(text);
  assert.equal(res.code, 0);
  assert.equal(res.data.length, 200);
  const r = res.data[0];
  for (const k of ['review_id', 'app', 'rating', 'version', 'updated', 'title', 'content']) {
    assert.ok(k in r, `缺少字段 ${k}`);
  }
  assert.ok(res.data.every((x) => x.review_id && (x.title || x.content)));
  assert.ok(res.data.every((x) => Number.isInteger(x.rating) && x.rating >= 0 && x.rating <= 5));
});

test('reviewsFromCsv 校验表头与行内容', () => {
  assert.equal(reviewsFromCsv('foo,bar\n1,2').code, 1001);
  assert.equal(reviewsFromCsv('review_id,content\n').code, 1001);
  assert.equal(reviewsFromCsv('review_id,title,content\n1,,').code, 1001);
  const bad = reviewsFromCsv('title,content\n好,很好用\n');
  assert.equal(bad.code, 1001);
  const okRes = reviewsFromCsv('\uFEFFReview_ID, Title, Content, Rating, App\nr1,"标题","正文",4,淘宝\n');
  assert.equal(okRes.code, 0);
  assert.deepEqual(okRes.data[0], {
    review_id: 'r1', app: '淘宝', rating: 4, version: '', updated: '', title: '标题', content: '正文',
  });
  assert.equal(reviewsFromCsv('content\n好\n').code, 1001);
  const noId = reviewsFromCsv('review_id,content\n,好\n');
  assert.equal(noId.code, 0);
  assert.equal(noId.data[0].review_id, 'row-1');
  assert.equal(noId.data[0].app, '未知');
});

test('reviewsFromCsv 超过 2000 条拒绝', () => {
  const lines = ['review_id,content'];
  for (let i = 0; i < 2001; i++) lines.push(`r${i},内容${i}`);
  const res = reviewsFromCsv(lines.join('\n'));
  assert.equal(res.code, 1001);
});

test('reviewsFromPaste 与 parseReviewsText 自动识别', () => {
  const p = reviewsFromPaste('第一条评论\n\n第二条评论\n', { defaultApp: '拼多多' });
  assert.equal(p.code, 0);
  assert.equal(p.data.length, 2);
  assert.deepEqual(p.data[1], {
    review_id: 'row-2', app: '拼多多', rating: 0, version: '', updated: '', title: '', content: '第二条评论',
  });
  assert.equal(reviewsFromPaste('   ').code, 1001);

  const csvText = 'review_id,content\nr1,hello\n';
  assert.equal(parseReviewsText(csvText).data[0].review_id, 'r1');
  assert.equal(parseReviewsText('只有一行文字').data[0].content, '只有一行文字');
});

test('loadSample 读取示例并截断', async () => {
  const res = await loadSample('eval_200', 5);
  assert.equal(res.code, 0);
  assert.equal(res.data.reviews.length, 5);
  assert.equal(res.data.total, 200);
  const all = await loadSample('reviews', 99999);
  assert.equal(all.code, 0);
  assert.equal(all.data.reviews.length, 1500);
  assert.equal((await loadSample('nope', 5)).code, 1001);
  assert.equal((await loadSample('eval_200', 0)).data.reviews.length, 1);
});

test('jobs 生命周期：创建、更新、读取、写产物', async () => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pindian-jobs-'));
  assert.equal((await createJob('../evil', { total: 1 }, { baseDir })).code, 1001);
  const id = newJobId(new Date(2026, 11, 23, 10, 30, 5));
  assert.match(id, /^20261223-103005-\d{3}$/);

  const created = await createJob(id, { total: 200, mode: 'pipeline' }, { baseDir });
  assert.equal(created.code, 0);
  assert.equal(created.data.status, 'running');
  assert.equal(created.data.processed, 0);

  const updated = await updateJob(id, { processed: 20 }, { baseDir });
  assert.equal(updated.data.processed, 20);
  assert.equal(updated.data.total, 200);

  const got = await getJob(id, { baseDir });
  assert.equal(got.code, 0);
  assert.equal(got.data.processed, 20);
  assert.equal((await getJob('missing-id', { baseDir })).code, 1002);
  assert.equal((await getJob('../x', { baseDir })).code, 1002);

  const artifacts = await saveJobArtifacts(id, {
    labelsCsv: 'a,b\r\n1,2\r\n',
    report: { jobId: id },
  }, { baseDir });
  assert.equal(artifacts.code, 0);
  const p = jobPaths(id, baseDir);
  assert.equal(await fsp.readFile(p.labels, 'utf8'), 'a,b\r\n1,2\r\n');
  assert.deepEqual(JSON.parse(await fsp.readFile(p.report, 'utf8')), { jobId: id });
  assert.equal(RUNS_ROOT.endsWith(path.join('pindian', 'runs')), true);
  await fsp.rm(baseDir, { recursive: true, force: true });
});
