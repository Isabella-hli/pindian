import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { INPUT_FIELDS, LABEL_FIELDS } from '../shared/enums.mjs';

export const CSV_HEADER = [...INPUT_FIELDS, ...LABEL_FIELDS, 'status', 'attempts', 'error'];

export function csvEscape(value) {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function labelsToCsv(labels) {
  const lines = [CSV_HEADER.map(csvEscape).join(',')];
  for (const it of labels || []) {
    const label = it?.label || {};
    const row = [
      ...INPUT_FIELDS.map((f) => it?.[f] ?? ''),
      ...LABEL_FIELDS.map((f) => (it?.label ? (label[f] ?? '') : '')),
      it?.status || 'failed',
      it?.attempts ?? 0,
      it?.status === 'ok' ? '' : (it?.error || ''),
    ];
    lines.push(row.map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

const fmtRatio = (n) => `${Number(n).toFixed(1)}%`;

export function buildMarkdown(report) {
  const r = report || {};
  const meta = r.meta || {};
  const lines = [];
  lines.push('# 评点 · 评论洞察报告', '');
  lines.push(`- 任务：${r.jobId || '-'}`);
  lines.push(`- 生成时间：${r.generatedAt || '-'}`);
  lines.push(`- 模式：${r.mode || '-'}`);
  lines.push(`- 模型：${r.model || '-'}`, '');

  lines.push('## 一、概览', '');
  lines.push('| 指标 | 数值 |', '|---|---|');
  lines.push(`| 评论总数 | ${meta.total ?? 0} |`);
  lines.push(`| 有效痛点评论 | ${meta.insightCount ?? 0} |`);
  lines.push(`| 无痛点好评 | ${meta.praiseCount ?? 0} |`);
  lines.push(`| 噪声（已过滤） | ${meta.noiseCount ?? 0} |`);
  lines.push(`| 处理失败 | ${meta.failedCount ?? 0} |`);
  lines.push(`| 处理覆盖率 | ${meta.total ? fmtRatio(((meta.total - (meta.failedCount || 0)) / meta.total) * 100) : '0.0%'} |`);
  const em = meta.emotion || {};
  lines.push(`| 痛点评论情绪 | 负向 ${em['负向'] ?? 0} / 中性 ${em['中性'] ?? 0} / 正向 ${em['正向'] ?? 0} |`);
  lines.push('');
  const apps = Object.entries(meta.byApp || {});
  if (apps.length) lines.push(`按 App：${apps.map(([a, n]) => `${a} ${n}`).join(' / ')}`, '');

  lines.push('## 二、问题排行', '');
  if (!r.issues || r.issues.length === 0) {
    lines.push('暂无有效痛点评论。', '');
  } else {
    lines.push('| 排名 | 类别 | 条数 | 占比 | 主要责任方 |');
    lines.push('|---|---|---|---|---|');
    for (const it of r.issues) {
      lines.push(`| ${it.rank} | ${it.category} ${it.name} | ${it.count} | ${fmtRatio(it.ratio)} | ${it.owner} |`);
    }
    lines.push('');
  }

  lines.push('## 三、问题详情与改进建议', '');
  if (!r.issues || r.issues.length === 0) {
    lines.push('无。', '');
  } else {
    for (const it of r.issues) {
      lines.push(`### ${it.rank}. ${it.category} ${it.name}（${it.count} 条，${fmtRatio(it.ratio)}，${it.owner}）`, '');
      if (it.sample_summaries?.length) {
        lines.push(`典型主诉：${it.sample_summaries.join('；')}`, '');
      }
      if (it.quotes?.length) {
        lines.push('用户原声：');
        for (const q of it.quotes) {
          const stars = q.rating ? `${q.rating}★` : '未评分';
          lines.push(`- 「${q.quote}」—— ${q.app || '未知'} · ${stars}（${q.review_id}）`);
        }
        lines.push('');
      }
      if (it.advice?.length) {
        lines.push(it.adviceSource === 'fallback' ? '改进建议（模板兜底）：' : '改进建议：');
        for (const a of it.advice) lines.push(`- ${a}`);
        lines.push('');
      }
    }
  }

  lines.push(`## 四、已过滤噪声（${r.noise?.count ?? 0} 条）`, '');
  if (r.noise?.samples?.length) {
    for (const s of r.noise.samples) {
      lines.push(`- 「${s.quote}」—— ${s.app || '未知'}（${s.review_id}）`);
    }
  } else {
    lines.push('无噪声样本。');
  }
  lines.push('');

  lines.push(`## 五、处理失败（${meta.failedCount ?? 0} 条）`, '');
  if (r.failures?.length) {
    for (const f of r.failures) lines.push(`- ${f.review_id}：${f.error}`);
  } else {
    lines.push('无。');
  }
  lines.push('');
  return lines.join('\n');
}

export function exportCsv(jobId, labels) {
  try {
    return ok({ filename: `${jobId || 'pindian'}-labels.csv`, content: labelsToCsv(labels) });
  } catch (e) {
    return fail(ERR.EXPORT_FAILED, `导出 CSV 失败：${e?.message || 'unknown'}`);
  }
}

export function exportMarkdown(jobId, report) {
  try {
    return ok({ filename: `${jobId || 'pindian'}-report.md`, content: buildMarkdown(report) });
  } catch (e) {
    return fail(ERR.EXPORT_FAILED, `导出 Markdown 失败：${e?.message || 'unknown'}`);
  }
}
