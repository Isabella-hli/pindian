import {
  CATEGORY_NAMES, INSIGHT_CATEGORY_CODES, OWNERS, EMOTIONS, LIMITS,
} from '../shared/enums.mjs';

const pickOwner = (items) => {
  const counts = new Map();
  for (const it of items) {
    const o = it.label.owner;
    counts.set(o, (counts.get(o) || 0) + 1);
  }
  let best = '无法归属';
  let bestCount = -1;
  for (const o of OWNERS) {
    const c = counts.get(o) || 0;
    if (c > bestCount) {
      best = o;
      bestCount = c;
    }
  }
  return bestCount > 0 ? best : '无法归属';
};

const pickQuotes = (items, max) => {
  const out = [];
  const used = new Set();
  const seenApps = new Set();
  for (const it of items) {
    if (out.length >= max) break;
    const q = it.label.evidence_quote;
    if (!q || seenApps.has(it.app)) continue;
    seenApps.add(it.app);
    used.add(it);
    out.push({ review_id: it.review_id, app: it.app, rating: it.rating, quote: q });
  }
  for (const it of items) {
    if (out.length >= max) break;
    if (used.has(it)) continue;
    const q = it.label.evidence_quote;
    if (!q) continue;
    used.add(it);
    out.push({ review_id: it.review_id, app: it.app, rating: it.rating, quote: q });
  }
  return out;
};

const uniqueSummaries = (items, max) => {
  const out = [];
  for (const it of items) {
    const s = it.label.pain_summary;
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
};

export function aggregate(labels, { jobId = '', mode = 'pipeline', model = '', now = new Date() } = {}) {
  const list = Array.isArray(labels) ? labels : [];
  const okList = list.filter((it) => it && it.status === 'ok' && it.label);
  const insight = okList.filter((it) => INSIGHT_CATEGORY_CODES.includes(it.label.primary_category));
  const praiseCount = okList.filter((it) => it.label.primary_category === 'P').length;
  const noiseList = okList.filter((it) => it.label.primary_category === 'N');
  const failed = list.filter((it) => !(it && it.status === 'ok' && it.label));

  const emotion = Object.fromEntries(EMOTIONS.map((e) => [e, 0]));
  for (const it of insight) {
    if (it.label.emotion in emotion) emotion[it.label.emotion] += 1;
  }

  const byApp = {};
  for (const it of list) {
    const app = (it && it.app) || '未知';
    byApp[app] = (byApp[app] || 0) + 1;
  }

  const insightCount = insight.length;
  const groups = new Map();
  for (const it of insight) {
    const c = it.label.primary_category;
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(it);
  }

  const issues = [...groups.entries()]
    .map(([category, items]) => ({
      category,
      name: CATEGORY_NAMES[category],
      count: items.length,
      ratio: insightCount ? Math.round((items.length / insightCount) * 1000) / 10 : 0,
      owner: pickOwner(items),
      sample_summaries: uniqueSummaries(items, LIMITS.MAX_SUMMARIES_PER_ISSUE),
      quotes: pickQuotes(items, LIMITS.MAX_QUOTES_PER_ISSUE),
      advice: [],
      adviceSource: '',
    }))
    .sort((a, b) => (b.count - a.count)
      || INSIGHT_CATEGORY_CODES.indexOf(a.category) - INSIGHT_CATEGORY_CODES.indexOf(b.category))
    .map((issue, i) => ({ rank: i + 1, ...issue }));

  const noiseSamples = pickQuotes(noiseList, LIMITS.MAX_NOISE_SAMPLES)
    .map(({ review_id, app, quote }) => ({ review_id, app, quote }));

  return {
    jobId,
    generatedAt: now.toISOString(),
    mode,
    model,
    meta: {
      total: list.length,
      insightCount,
      praiseCount,
      noiseCount: noiseList.length,
      failedCount: failed.length,
      emotion,
      byApp,
    },
    issues,
    noise: { count: noiseList.length, samples: noiseSamples },
    failures: failed.map((it) => ({
      review_id: it?.review_id ?? '',
      error: it?.error || '未知错误',
    })),
  };
}
