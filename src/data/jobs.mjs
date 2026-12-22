import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RUNS_ROOT = path.resolve(__dirname, '..', '..', 'runs');

const JOB_ID_RE = /^[A-Za-z0-9_-]+$/;

const jobDir = (jobId, baseDir = RUNS_ROOT) => path.join(baseDir, jobId);
const jobFile = (jobId, baseDir = RUNS_ROOT) => path.join(jobDir(jobId, baseDir), 'job.json');

const pad = (n, len = 2) => String(n).padStart(len, '0');

export function newJobId(now = new Date()) {
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  const rand = Math.floor(Math.random() * 1000);
  return `${y}${m}${d}-${hh}${mm}${ss}-${pad(rand, 3)}`;
}

export async function createJob(jobId, meta = {}, { baseDir = RUNS_ROOT } = {}) {
  if (!JOB_ID_RE.test(jobId)) return fail(ERR.BAD_REQUEST, '非法 jobId');
  const now = new Date().toISOString();
  const job = {
    jobId,
    status: 'running',
    processed: 0,
    total: meta.total ?? 0,
    error: null,
    createdAt: now,
    updatedAt: now,
    ...meta,
  };
  await fsp.mkdir(jobDir(jobId, baseDir), { recursive: true });
  await fsp.writeFile(jobFile(jobId, baseDir), JSON.stringify(job, null, 2), 'utf8');
  return ok(job);
}

export async function getJob(jobId, { baseDir = RUNS_ROOT } = {}) {
  if (!JOB_ID_RE.test(String(jobId ?? ''))) return fail(ERR.JOB_NOT_FOUND, '任务不存在');
  try {
    const text = await fsp.readFile(jobFile(jobId, baseDir), 'utf8');
    return ok(JSON.parse(text));
  } catch (e) {
    if (e.code === 'ENOENT') return fail(ERR.JOB_NOT_FOUND, '任务不存在');
    throw e;
  }
}

export async function updateJob(jobId, patch, { baseDir = RUNS_ROOT } = {}) {
  const cur = await getJob(jobId, { baseDir });
  if (cur.code !== ERR.OK) return cur;
  const job = {
    ...cur.data,
    ...patch,
    jobId,
    updatedAt: new Date().toISOString(),
  };
  await fsp.writeFile(jobFile(jobId, baseDir), JSON.stringify(job, null, 2), 'utf8');
  return ok(job);
}

export async function saveJobArtifacts(jobId, { labelsCsv, report }, { baseDir = RUNS_ROOT } = {}) {
  if (!JOB_ID_RE.test(String(jobId ?? ''))) return fail(ERR.BAD_REQUEST, '非法 jobId');
  const dir = jobDir(jobId, baseDir);
  await fsp.mkdir(dir, { recursive: true });
  if (typeof labelsCsv === 'string') {
    await fsp.writeFile(path.join(dir, 'labels.csv'), labelsCsv, 'utf8');
  }
  if (report) {
    await fsp.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  }
  return ok({ dir, files: ['labels.csv', 'report.json'] });
}

export const jobPaths = (jobId, baseDir = RUNS_ROOT) => ({
  dir: jobDir(jobId, baseDir),
  job: jobFile(jobId, baseDir),
  labels: path.join(jobDir(jobId, baseDir), 'labels.csv'),
  report: path.join(jobDir(jobId, baseDir), 'report.json'),
  markdown: path.join(jobDir(jobId, baseDir), 'report.md'),
});
