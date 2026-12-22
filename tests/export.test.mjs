import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/data/samples.mjs';
import {
  CSV_HEADER, csvEscape, labelsToCsv, buildMarkdown, exportCsv, exportMarkdown,
} from '../src/capabilities/export.mjs';

const labels = [
  {
    review_id: 'r1', app: '拼多多', rating: 1, version: '8.34.0', updated: '2026-12-07',
    title: '标题,带逗号', content: '正文里有"引号"和,逗号\n还有换行',
    label: {
      primary_category: 'C4', secondary_category: '', pain_summary: '砍一刀活动让人不堪其扰',
      emotion: '负向', owner: '运营', improvable: '是', is_noise: '否', evidence_quote: '砍一刀快把我砍死了',
    },
    status: 'ok', attempts: 1,
  },
  {
    review_id: 'r2', app: '京东', rating: 5, version: '', updated: '', title: '', content: '很好',
    label: {
      primary_category: 'P', secondary_category: '', pain_summary: '无具体痛点，表达好评',
      emotion: '正向', owner: '无法归属', improvable: '否', is_noise: '否', evidence_quote: '',
    },
    status: 'ok', attempts: 2,
  },
  {
    review_id: 'r3', app: '淘宝', rating: 2, version: '', updated: '', title: '', content: '差',
    label: null, status: 'failed', attempts: 3, error: '校验失败（尝试 3 次）：evidence_quote 不是原样子串',
  },
];

const report = {
  jobId: '20261223-100000-001',
  generatedAt: '2026-12-23T10:00:00.000Z',
  mode: 'pipeline',
  model: 'deepseek-chat',
  meta: {
    total: 3, insightCount: 1, praiseCount: 1, noiseCount: 0, failedCount: 1,
    emotion: { 负向: 1, 中性: 0, 正向: 0 }, byApp: { 拼多多: 1, 京东: 1, 淘宝: 1 },
  },
  issues: [{
    rank: 1, category: 'C4', name: '价格与促销', count: 1, ratio: 100,
    owner: '运营', sample_summaries: ['砍一刀活动让人不堪其扰'],
    quotes: [{ review_id: 'r1', app: '拼多多', rating: 1, quote: '砍一刀快把我砍死了' }],
    advice: ['简化活动规则'], adviceSource: 'llm',
  }],
  noise: { count: 0, samples: [] },
  failures: [{ review_id: 'r3', error: '校验失败（尝试 3 次）：evidence_quote 不是原样子串' }],
};

test('csvEscape 转义逗号、引号、换行', () => {
  assert.equal(csvEscape('abc'), 'abc');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('a"b'), '"a""b"');
  assert.equal(csvEscape('a\nb'), '"a\nb"');
  assert.equal(csvEscape(null), '');
  assert.equal(csvEscape(3), '3');
});

test('labelsToCsv：BOM、18 列表头、转义与失败行', () => {
  const csv = labelsToCsv(labels);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(CSV_HEADER.length, 18);
  assert.deepEqual(CSV_HEADER.slice(0, 7), ['review_id', 'app', 'rating', 'version', 'updated', 'title', 'content']);
  assert.deepEqual(CSV_HEADER.slice(-3), ['status', 'attempts', 'error']);

  const rows = parseCsv(csv);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], CSV_HEADER);
  assert.ok(rows.every((r) => r.length === 18));

  const r1 = rows[1];
  assert.equal(r1[5], '标题,带逗号');
  assert.equal(r1[6], '正文里有"引号"和,逗号\n还有换行');
  assert.equal(r1[7], 'C4');
  assert.equal(r1[14], '砍一刀快把我砍死了');
  assert.equal(r1[15], 'ok');
  assert.equal(r1[16], '1');
  assert.equal(r1[17], '');

  const r2 = rows[2];
  assert.equal(r2[7], 'P');
  assert.equal(r2[14], '');
  assert.equal(r2[16], '2');

  const r3 = rows[3];
  assert.equal(r3[7], '');
  assert.equal(r3[14], '');
  assert.equal(r3[15], 'failed');
  assert.equal(r3[16], '3');
  assert.match(r3[17], /校验失败/);
});

test('buildMarkdown：报告结构与内容', () => {
  const md = buildMarkdown(report);
  assert.ok(md.includes('# 评点 · 评论洞察报告'));
  assert.ok(md.includes('## 一、概览'));
  assert.ok(md.includes('| 评论总数 | 3 |'));
  assert.ok(md.includes('按 App：拼多多 1 / 京东 1 / 淘宝 1'));
  assert.ok(md.includes('## 二、问题排行'));
  assert.ok(md.includes('| 1 | C4 价格与促销 | 1 | 100.0% | 运营 |'));
  assert.ok(md.includes('### 1. C4 价格与促销（1 条，100.0%，运营）'));
  assert.ok(md.includes('「砍一刀快把我砍死了」—— 拼多多 · 1★'));
  assert.ok(md.includes('- 简化活动规则'));
  assert.ok(md.includes('## 四、已过滤噪声（0 条）'));
  assert.ok(md.includes('## 五、处理失败（1 条）'));
  assert.ok(md.includes('- r3：校验失败'));

  const emptyMd = buildMarkdown({});
  assert.ok(emptyMd.includes('暂无有效痛点评论。'));
  assert.ok(emptyMd.includes('无噪声样本。'));
  assert.ok(emptyMd.includes('无。'));
});

test('exportCsv / exportMarkdown 返回统一信封', () => {
  const c = exportCsv('job1', labels);
  assert.equal(c.code, 0);
  assert.equal(c.data.filename, 'job1-labels.csv');
  assert.equal(c.data.content, labelsToCsv(labels));
  const m = exportMarkdown('job1', report);
  assert.equal(m.code, 0);
  assert.equal(m.data.filename, 'job1-report.md');
  assert.equal(m.data.content, buildMarkdown(report));
  assert.equal(exportCsv('', []).code, 0);
});
