import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { RULES, LIMITS } from '../shared/enums.mjs';
import { annotateReview } from '../capabilities/annotate.mjs';
import { aggregate } from '../capabilities/aggregate.mjs';
import { fillAdvice } from '../capabilities/advice.mjs';
import { chatJson, getConfig } from '../capabilities/llm.mjs';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const baseOf = (review) => ({
  review_id: String(review?.review_id ?? ''),
  app: String(review?.app ?? '') || '未知',
  rating: Number.isFinite(Number(review?.rating)) ? Number(review.rating) : 0,
  version: String(review?.version ?? ''),
  updated: String(review?.updated ?? ''),
  title: String(review?.title ?? ''),
  content: String(review?.content ?? ''),
});

export async function runPipeline(reviews, {
  mode = 'pipeline',
  jobId = '',
  onProgress,
  llm = chatJson,
  adviceLlm,
  concurrency,
  model,
} = {}) {
  if (!Array.isArray(reviews) || reviews.length === 0) {
    return fail(ERR.BAD_REQUEST, '评论列表不能为空');
  }
  if (reviews.length > RULES.MAX_REVIEWS) {
    return fail(ERR.BAD_REQUEST, `单次最多处理 ${RULES.MAX_REVIEWS} 条评论`);
  }
  if (mode !== 'pipeline' && mode !== 'baseline') {
    return fail(ERR.BAD_REQUEST, 'mode 仅支持 pipeline 或 baseline');
  }
  const total = reviews.length;
  const limit = clamp(concurrency ?? getConfig().concurrency, LIMITS.MIN_CONCURRENCY, LIMITS.MAX_CONCURRENCY);
  const results = new Array(total);
  let nextIndex = 0;
  let processed = 0;

  const worker = async () => {
    while (true) {
      const i = nextIndex;
      nextIndex += 1;
      if (i >= total) return;
      const review = reviews[i];
      const base = baseOf(review);
      let item;
      try {
        const res = await annotateReview(review, { mode, llm });
        if (res.code === ERR.OK) {
          item = { ...base, label: res.data, status: 'ok', attempts: res.attempts };
        } else {
          item = {
            ...base, label: null, status: 'failed',
            attempts: res.attempts ?? 1, error: res.msg || '标注失败',
          };
        }
      } catch (e) {
        item = {
          ...base, label: null, status: 'failed',
          attempts: 1, error: `标注异常：${e?.message || 'unknown'}`,
        };
      }
      results[i] = item;
      processed += 1;
      if (typeof onProgress === 'function') {
        try { onProgress(processed, total); } catch { /* 进度回调异常不影响主流程 */ }
      }
    }
  };

  const workers = Array.from({ length: Math.min(limit, total) }, () => worker());
  await Promise.all(workers);

  const modelName = model ?? getConfig().model;
  let report = aggregate(results, { jobId, mode, model: modelName });
  if (mode === 'pipeline') {
    try {
      report = await fillAdvice(report, adviceLlm || llm);
    } catch {
      // fillAdvice 内部已逐条兜底；极端情况下保留模板前状态（advice 为空）
    }
  }
  return ok({ labels: results, report });
}
