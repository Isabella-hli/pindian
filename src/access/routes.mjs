import { promises as fsp } from 'node:fs';
import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { LIMITS, RULES } from '../shared/enums.mjs';
import {
  SAMPLE_FILES, loadSample, normalizeLimit, parseReviewsText,
} from '../data/samples.mjs';
import {
  RUNS_ROOT, newJobId, createJob, getJob, updateJob, saveJobArtifacts, jobPaths,
} from '../data/jobs.mjs';
import { runPipeline } from '../pipeline/pipeline.mjs';
import { getConfig } from '../capabilities/llm.mjs';
import {
  labelsToCsv, buildMarkdown, exportCsv, exportMarkdown,
} from '../capabilities/export.mjs';

const clampRating = (raw) => {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n > 5 ? 5 : n;
};

const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

const normalizeReview = (r, i) => {
  const title = str(r.title);
  const content = str(r.content);
  if (!title.trim() && !content.trim()) return null;
  return {
    review_id: str(r.review_id).trim() || `row-${i + 1}`,
    app: str(r.app).trim() || '未知',
    rating: clampRating(r.rating),
    version: str(r.version),
    updated: str(r.updated),
    title,
    content,
  };
};

function progressView(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    processed: job.processed ?? 0,
    total: job.total ?? 0,
    error: job.error ?? null,
  };
}

export function createRouter({
  baseDir = RUNS_ROOT,
  llm,
  adviceLlm,
  concurrency,
  model,
} = {}) {
  const jobs = new Map();
  const pending = new Set();

  function startJob(jobId, reviews, { mode, source }) {
    const state = {
      jobId, status: 'running', processed: 0, total: reviews.length, error: null,
      mode, source, labels: null, report: null,
    };
    jobs.set(jobId, state);
    const task = (async () => {
      try {
        const res = await runPipeline(reviews, {
          mode,
          jobId,
          concurrency,
          llm,
          adviceLlm,
          model,
          onProgress: (p, t) => { state.processed = p; state.total = t; },
        });
        if (res.code !== ERR.OK) {
          state.status = 'failed';
          state.error = res.msg || '分析失败';
        } else {
          state.labels = res.data.labels;
          state.report = res.data.report;
          state.processed = state.total;
          const paths = jobPaths(jobId, baseDir);
          await saveJobArtifacts(jobId, {
            labelsCsv: labelsToCsv(state.labels),
            report: state.report,
          }, { baseDir });
          await fsp.writeFile(paths.markdown, buildMarkdown(state.report), 'utf8');
          state.status = 'done';
        }
      } catch (e) {
        state.status = 'failed';
        state.error = `分析异常：${e?.message || 'unknown'}`;
      }
      try {
        await updateJob(jobId, {
          status: state.status,
          processed: state.processed,
          error: state.error,
        }, { baseDir });
      } catch {
        // 任务状态落盘失败不影响结果读取（内存中仍保留）
      }
    })();
    pending.add(task);
    task.finally(() => pending.delete(task));
  }

  async function handleAnalyze(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fail(ERR.BAD_REQUEST, '请求体必须是 JSON 对象');
    }
    const { source } = body;
    const mode = body.mode === undefined ? 'pipeline' : body.mode;
    if (mode !== 'pipeline' && mode !== 'baseline') {
      return fail(ERR.BAD_REQUEST, 'mode 仅支持 pipeline 或 baseline');
    }

    let reviews;
    let sourceTag;
    if (source === 'paste') {
      if (typeof body.content !== 'string') return fail(ERR.BAD_REQUEST, 'content 必须为字符串');
      const app = typeof body.app === 'string' && body.app.trim() ? body.app.trim() : '未知';
      const parsed = parseReviewsText(body.content, { defaultApp: app });
      if (parsed.code !== ERR.OK) return parsed;
      reviews = parsed.data;
      sourceTag = 'paste';
    } else if (source === 'sample') {
      if (!Object.hasOwn(SAMPLE_FILES, body.sample)) {
        return fail(ERR.BAD_REQUEST, 'sample 仅支持 eval_200 或 reviews');
      }
      const parsed = await loadSample(body.sample, normalizeLimit(body.limit, LIMITS.SAMPLE_DEFAULT_LIMIT));
      if (parsed.code !== ERR.OK) return parsed;
      reviews = parsed.data.reviews;
      sourceTag = `sample:${body.sample}`;
    } else if (source === 'reviews') {
      if (!Array.isArray(body.reviews) || body.reviews.length === 0) {
        return fail(ERR.BAD_REQUEST, 'reviews 不能为空');
      }
      if (body.reviews.length > RULES.MAX_REVIEWS) {
        return fail(ERR.BAD_REQUEST, `单次最多处理 ${RULES.MAX_REVIEWS} 条评论`);
      }
      reviews = [];
      for (let i = 0; i < body.reviews.length; i += 1) {
        const raw = body.reviews[i];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          return fail(ERR.BAD_REQUEST, `第 ${i + 1} 条评论格式错误`);
        }
        const r = normalizeReview(raw, i);
        if (!r) return fail(ERR.BAD_REQUEST, `第 ${i + 1} 条评论缺少 title/content`);
        reviews.push(r);
      }
      sourceTag = 'reviews';
    } else {
      return fail(ERR.BAD_REQUEST, 'source 仅支持 paste、sample 或 reviews');
    }
    if (reviews.length === 0) return fail(ERR.BAD_REQUEST, '评论列表不能为空');

    const jobId = newJobId();
    const created = await createJob(jobId, {
      total: reviews.length, mode, source: sourceTag,
    }, { baseDir });
    if (created.code !== ERR.OK) return created;
    startJob(jobId, reviews, { mode, source: sourceTag });
    return ok({ jobId, total: reviews.length });
  }

  async function handleProgress(jobId) {
    const state = jobs.get(jobId);
    if (state) return ok(progressView(state));
    const persisted = await getJob(jobId, { baseDir });
    if (persisted.code !== ERR.OK) return persisted;
    return ok(progressView(persisted.data));
  }

  async function handleReport(jobId) {
    const state = jobs.get(jobId);
    if (state) {
      if (state.status === 'running') return fail(ERR.BAD_REQUEST, '任务尚未完成');
      if (state.status === 'failed') return fail(ERR.BAD_REQUEST, state.error || '任务失败');
      return ok(state.report);
    }
    const paths = jobPaths(jobId, baseDir);
    try {
      const text = await fsp.readFile(paths.report, 'utf8');
      return ok(JSON.parse(text));
    } catch (e) {
      if (e.code !== 'ENOENT') return fail(ERR.INTERNAL, `读取报告失败：${e?.message || 'unknown'}`);
      const persisted = await getJob(jobId, { baseDir });
      if (persisted.code !== ERR.OK) return persisted;
      return fail(ERR.BAD_REQUEST, '报告尚未生成');
    }
  }

  async function handleExport(jobId, query) {
    const format = query?.get?.('format') || '';
    if (format !== 'csv' && format !== 'md') {
      return fail(ERR.BAD_REQUEST, 'format 仅支持 csv 或 md');
    }
    const state = jobs.get(jobId);
    if (state && state.status === 'done') {
      return format === 'csv'
        ? exportCsv(jobId, state.labels)
        : exportMarkdown(jobId, state.report);
    }
    if (state && state.status === 'running') return fail(ERR.BAD_REQUEST, '任务尚未完成');
    if (state && state.status === 'failed') return fail(ERR.BAD_REQUEST, state.error || '任务失败');

    const paths = jobPaths(jobId, baseDir);
    const filePath = format === 'csv' ? paths.labels : paths.markdown;
    const filename = `${jobId}-${format === 'csv' ? 'labels.csv' : 'report.md'}`;
    try {
      const content = await fsp.readFile(filePath, 'utf8');
      return ok({ filename, content });
    } catch (e) {
      if (e.code !== 'ENOENT') return fail(ERR.EXPORT_FAILED, `导出失败：${e?.message || 'unknown'}`);
      const persisted = await getJob(jobId, { baseDir });
      if (persisted.code !== ERR.OK) return persisted;
      return fail(ERR.BAD_REQUEST, '任务尚未完成或已失败');
    }
  }

  async function handle({ method, pathname, query, body } = {}) {
    if (method === 'GET' && pathname === '/api/health') {
      return ok({ status: 'ok', model: model ?? getConfig().model });
    }
    if (method === 'POST' && pathname === '/api/analyze') {
      return handleAnalyze(body);
    }
    const m = /^\/api\/jobs\/([^/]+)(?:\/(report|export))?$/.exec(pathname || '');
    if (method === 'GET' && m) {
      let jobId;
      try {
        jobId = decodeURIComponent(m[1]);
      } catch {
        return fail(ERR.JOB_NOT_FOUND, '任务不存在');
      }
      if (!m[2]) return handleProgress(jobId);
      if (m[2] === 'report') return handleReport(jobId);
      return handleExport(jobId, query);
    }
    return null;
  }

  async function waitIdle() {
    while (pending.size > 0) {
      await Promise.allSettled([...pending]);
    }
  }

  return { handle, waitIdle };
}
