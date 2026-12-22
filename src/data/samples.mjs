import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { LIMITS, RULES } from '../shared/enums.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

export const SAMPLE_FILES = {
  eval_200: path.join(PROJECT_ROOT, 'data', 'eval_200.csv'),
  reviews: path.join(PROJECT_ROOT, 'data', 'reviews.csv'),
};

export const GOLD_FILE = path.join(PROJECT_ROOT, 'data', 'eval_200_labeled.csv');

export function parseCsv(text) {
  let s = String(text ?? '');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function csvRowsToObjects(rows) {
  if (!rows.length) return [];
  const header = rows[0].map((h) => String(h).trim());
  return rows.slice(1)
    .filter((r) => r.some((c) => String(c).trim() !== ''))
    .map((r) => {
      const obj = {};
      header.forEach((h, i) => {
        obj[h] = r[i] ?? '';
      });
      return obj;
    });
}

export async function readCsvObjects(filePath) {
  const text = await fsp.readFile(filePath, 'utf8');
  return csvRowsToObjects(parseCsv(text));
}

const toRating = (raw) => {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n > 5 ? 5 : n;
};

export function reviewsFromCsv(text, { defaultApp = '未知' } = {}) {
  const rows = parseCsv(text);
  if (!rows.length) return fail(ERR.BAD_REQUEST, '输入为空');
  const header = rows[0].map((h) => String(h).trim().toLowerCase());
  const idx = (name) => header.indexOf(name);
  if (idx('review_id') === -1 || idx('content') === -1) {
    return fail(ERR.BAD_REQUEST, 'CSV 表头必须包含 review_id 和 content');
  }
  const cell = (r, name) => {
    const i = idx(name);
    return i === -1 ? '' : String(r[i] ?? '').trim();
  };
  const dataRows = rows.slice(1).filter((r) => r.some((c) => String(c).trim() !== ''));
  if (!dataRows.length) return fail(ERR.BAD_REQUEST, 'CSV 中没有评论数据');
  if (dataRows.length > RULES.MAX_REVIEWS) {
    return fail(ERR.BAD_REQUEST, `单次最多处理 ${RULES.MAX_REVIEWS} 条评论`);
  }
  const reviews = [];
  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    const title = cell(r, 'title');
    const content = cell(r, 'content');
    if (!title && !content) {
      return fail(ERR.BAD_REQUEST, `第 ${i + 2} 行缺少评论内容`);
    }
    reviews.push({
      review_id: cell(r, 'review_id') || `row-${i + 1}`,
      app: cell(r, 'app') || defaultApp,
      rating: toRating(cell(r, 'rating')),
      version: cell(r, 'version'),
      updated: cell(r, 'updated'),
      title,
      content,
    });
  }
  return ok(reviews);
}

export function reviewsFromPaste(text, { defaultApp = '未知' } = {}) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return fail(ERR.BAD_REQUEST, '粘贴内容为空');
  if (lines.length > RULES.MAX_REVIEWS) {
    return fail(ERR.BAD_REQUEST, `单次最多处理 ${RULES.MAX_REVIEWS} 条评论`);
  }
  const reviews = lines.map((line, i) => ({
    review_id: `row-${i + 1}`,
    app: defaultApp,
    rating: 0,
    version: '',
    updated: '',
    title: '',
    content: line,
  }));
  return ok(reviews);
}

export function parseReviewsText(text, opts = {}) {
  const firstLine = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .find((l) => l.trim() !== '') || '';
  const lower = firstLine.toLowerCase();
  if (lower.includes(',') && lower.includes('review_id') && lower.includes('content')) {
    return reviewsFromCsv(text, opts);
  }
  return reviewsFromPaste(text, opts);
}

export function normalizeLimit(limit, fallback = LIMITS.SAMPLE_DEFAULT_LIMIT) {
  const n = Number.parseInt(limit, 10);
  if (!Number.isFinite(n)) return fallback;
  if (n < 1) return 1;
  if (n > RULES.MAX_REVIEWS) return RULES.MAX_REVIEWS;
  return n;
}

export async function loadSample(sample, limit, opts = {}) {
  if (!Object.hasOwn(SAMPLE_FILES, sample)) {
    return fail(ERR.BAD_REQUEST, 'sample 仅支持 eval_200 或 reviews');
  }
  const text = await fsp.readFile(SAMPLE_FILES[sample], 'utf8');
  const parsed = reviewsFromCsv(text, opts);
  if (parsed.code !== ERR.OK) return parsed;
  const n = normalizeLimit(limit);
  return ok({ reviews: parsed.data.slice(0, n), total: parsed.data.length });
}
