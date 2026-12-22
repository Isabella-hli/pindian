// 从 data/reviews.json 分层抽样 200 条评测集，输出 data/eval_200.csv
// 分层：每个 App 按 1星 40% / 5星 30% / 2-4星 30% 抽取；2-4星内部按可得数量等比例分配
// 随机数带固定种子，结果可复现
import fs from 'node:fs';
import path from 'node:path';

const root = 'D:/work/pindian';
const reviews = JSON.parse(fs.readFileSync(path.join(root, 'data/reviews.json'), 'utf8'));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261223);
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const APPS = [['拼多多', 66], ['淘宝', 67], ['京东', 67]];
const p1 = 0.4, p5 = 0.3;

const picked = [];
const meta = { totalPool: reviews.length, seed: 20261223, rule: '1star 40% / 5star 30% / 2-4star 30% per app', byApp: {} };

for (const [app, n] of APPS) {
  const pool = reviews.filter(r => r.app === app);
  const groups = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const r of pool) groups[r.rating].push(r);
  for (const k of Object.keys(groups)) groups[k] = shuffle(groups[k]);

  const n1 = Math.round(n * p1);
  const n5 = Math.round(n * p5);
  const mid = n - n1 - n5;
  const midPool = groups[2].length + groups[3].length + groups[4].length;
  const picks = { 1: groups[1].slice(0, n1), 5: groups[5].slice(0, n5), 2: [], 3: [], 4: [] };
  let remaining = mid;
  for (const k of [2, 3, 4]) {
    const q = Math.round(mid * groups[k].length / midPool);
    picks[k] = groups[k].slice(0, Math.min(q, groups[k].length));
  }
  let got = picks[1].length + picks[2].length + picks[3].length + picks[4].length + picks[5].length;
  for (const k of [4, 3, 2]) {
    while (got < n && picks[k].length < groups[k].length) { picks[k].push(groups[k][picks[k].length]); got++; }
  }
  for (const k of [1, 5]) {
    while (got < n && picks[k].length < groups[k].length) { picks[k].push(groups[k][picks[k].length]); got++; }
  }
  let appRows = [...picks[1], ...picks[2], ...picks[3], ...picks[4], ...picks[5]];
  if (appRows.length > n) appRows = appRows.slice(0, n);
  appRows.sort((a, b) => (a.rating - b.rating) || a.review_id.localeCompare(b.review_id));
  picked.push(...appRows);
  meta.byApp[app] = { sampled: appRows.length, ratings: appRows.reduce((o, r) => (o[r.rating] = (o[r.rating] || 0) + 1, o), {}) };
}

const esc = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const header = [
  'review_id', 'app', 'rating', 'version', 'updated', 'title', 'content',
  'primary_category', 'secondary_category', 'pain_summary', 'emotion', 'owner', 'improvable', 'is_noise', 'evidence_quote', 'annotator', 'notes'
];
const lines = [header.join(',')];
for (const r of picked) {
  lines.push([r.review_id, r.app, r.rating, r.version, r.updated, r.title, r.content, '', '', '', '', '', '', '', '', '', ''].map(esc).join(','));
}
fs.writeFileSync(path.join(root, 'data/eval_200.csv'), '\ufeff' + lines.join('\r\n'), 'utf8');
fs.writeFileSync(path.join(root, 'data/eval_200_meta.json'), JSON.stringify(meta, null, 1), 'utf8');
console.log(JSON.stringify(meta, null, 1));
