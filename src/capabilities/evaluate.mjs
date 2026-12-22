import { readFile } from 'node:fs/promises';
import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import {
  CATEGORY_CODES, LABEL_FIELDS, RULES, charLength,
} from '../shared/enums.mjs';
import { parseCsv, csvRowsToObjects } from '../data/samples.mjs';

const round4 = (n) => Math.round(n * 10000) / 10000;

const fieldOf = (row, f) => {
  const v = row?.[f];
  return typeof v === 'string' ? v : '';
};

const cmpField = (f, v) => (f === 'evidence_quote' ? v : v.trim());

function isParseableRow(row) {
  if (!row || row.status !== 'ok') return false;
  if (!LABEL_FIELDS.every((f) => typeof row[f] === 'string')) return false;
  return row.primary_category.trim() !== '';
}

function safeDiv(a, b) {
  return b === 0 ? 0 : a / b;
}

export function evaluate(predRows, goldRows) {
  const preds = Array.isArray(predRows) ? predRows : [];
  const golds = Array.isArray(goldRows) ? goldRows : [];
  const predById = new Map();
  for (const p of preds) {
    const id = fieldOf(p, 'review_id').trim();
    if (id && !predById.has(id)) predById.set(id, p);
  }

  const total = golds.length;
  const codes = CATEGORY_CODES;
  const idx = new Map(codes.map((c, i) => [c, i]));
  const confusion = codes.map(() => codes.map(() => 0));
  const errors = [];

  let valid = 0;
  let primaryHit = 0;
  let emotionHit = 0;
  let ownerHit = 0;
  let secondaryHit = 0;
  let tp = 0; let fp = 0; let fn = 0;
  let evDenom = 0; let evCompliant = 0;
  let summaryValid = 0;
  const goldByCat = new Map(codes.map((c) => [c, 0]));
  const predByCat = new Map(codes.map((c) => [c, 0]));
  const hitByCat = new Map(codes.map((c) => [c, 0]));

  for (const g of golds) {
    const id = fieldOf(g, 'review_id').trim();
    const raw = predById.get(id);
    const parseable = isParseableRow(raw);
    if (parseable) valid += 1;
    const p = parseable ? raw : {};

    const gPrimary = fieldOf(g, 'primary_category').trim();
    const pPrimary = parseable ? fieldOf(p, 'primary_category').trim() : '';
    if (gPrimary === pPrimary) primaryHit += 1;
    goldByCat.set(gPrimary, (goldByCat.get(gPrimary) ?? 0) + 1);
    if (idx.has(pPrimary)) {
      predByCat.set(pPrimary, (predByCat.get(pPrimary) ?? 0) + 1);
      if (gPrimary === pPrimary) hitByCat.set(gPrimary, (hitByCat.get(gPrimary) ?? 0) + 1);
    }
    if (idx.has(gPrimary) && idx.has(pPrimary)) {
      confusion[idx.get(gPrimary)][idx.get(pPrimary)] += 1;
    }

    const gNoise = fieldOf(g, 'is_noise').trim() === '是';
    const pNoise = parseable && fieldOf(p, 'is_noise').trim() === '是';
    if (gNoise && pNoise) tp += 1;
    else if (!gNoise && pNoise) fp += 1;
    else if (gNoise && !pNoise) fn += 1;

    if (fieldOf(g, 'emotion').trim() === (parseable ? fieldOf(p, 'emotion').trim() : '')) emotionHit += 1;
    if (fieldOf(g, 'owner').trim() === (parseable ? fieldOf(p, 'owner').trim() : '')) ownerHit += 1;
    if (fieldOf(g, 'secondary_category').trim() === (parseable ? fieldOf(p, 'secondary_category').trim() : '')) {
      secondaryHit += 1;
    }

    if (parseable && pPrimary !== 'P') {
      evDenom += 1;
      const q = fieldOf(p, 'evidence_quote');
      const title = fieldOf(g, 'title');
      const content = fieldOf(g, 'content');
      const compliant = q !== '' && charLength(q) <= RULES.QUOTE_MAX_CHARS
        && (title.includes(q) || content.includes(q));
      if (compliant) evCompliant += 1;
    }

    const summary = parseable ? fieldOf(p, 'pain_summary').trim() : '';
    if (summary !== '' && charLength(summary) <= RULES.SUMMARY_MAX_CHARS) summaryValid += 1;

    for (const f of LABEL_FIELDS) {
      const gv = cmpField(f, fieldOf(g, f));
      const pv = cmpField(f, parseable ? fieldOf(p, f) : '');
      if (gv !== pv) errors.push({ review_id: id, field: f, gold: gv, pred: pv });
    }
  }

  const precision = safeDiv(tp, tp + fp);
  const recall = safeDiv(tp, tp + fn);
  const f1 = safeDiv(2 * precision * recall, precision + recall);

  const perCategory = {};
  for (const c of codes) {
    const support = goldByCat.get(c) ?? 0;
    const predicted = predByCat.get(c) ?? 0;
    const hit = hitByCat.get(c) ?? 0;
    const pre = safeDiv(hit, predicted);
    const rec = safeDiv(hit, support);
    perCategory[c] = {
      precision: round4(pre),
      recall: round4(rec),
      f1: round4(safeDiv(2 * pre * rec, pre + rec)),
      support,
    };
  }

  const metrics = {
    total,
    valid,
    failed: total - valid,
    primary_accuracy: round4(safeDiv(primaryHit, total)),
    noise_precision: round4(precision),
    noise_recall: round4(recall),
    noise_f1: round4(f1),
    evidence_compliance_rate: round4(safeDiv(evCompliant, evDenom)),
    evidence_violation_count: evDenom - evCompliant,
    summary_valid_rate: round4(safeDiv(summaryValid, total)),
    emotion_accuracy: round4(safeDiv(emotionHit, total)),
    owner_accuracy: round4(safeDiv(ownerHit, total)),
    secondary_exact_rate: round4(safeDiv(secondaryHit, total)),
    confusion_matrix: confusion,
    per_category: perCategory,
  };
  return { metrics, errors };
}

export async function runEvaluate(predCsvPath, goldCsvPath) {
  let predText;
  let goldText;
  try {
    predText = await readFile(predCsvPath, 'utf8');
  } catch (e) {
    return fail(ERR.BAD_REQUEST, `读取预测文件失败：${e?.message || 'unknown'}`);
  }
  try {
    goldText = await readFile(goldCsvPath, 'utf8');
  } catch (e) {
    return fail(ERR.BAD_REQUEST, `读取金标文件失败：${e?.message || 'unknown'}`);
  }
  const predRows = csvRowsToObjects(parseCsv(predText));
  const goldRows = csvRowsToObjects(parseCsv(goldText));
  if (!Array.isArray(goldRows) || goldRows.length === 0) {
    return fail(ERR.BAD_REQUEST, '金标文件为空');
  }
  const { metrics, errors } = evaluate(predRows, goldRows);
  return ok({ metrics, errors });
}
