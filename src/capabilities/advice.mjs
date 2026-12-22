import { LIMITS } from '../shared/enums.mjs';
import { ERR } from '../shared/errors.mjs';
import { chatJson } from './llm.mjs';

const SYSTEM = `你是电商/内容 App 的产品运营顾问。根据一个用户评论问题类别，给出 1–3 条具体、可执行的改进建议。
要求：每条建议不超过 40 字，针对根因、能在产品/运营/客服/物流/规则侧落地；不要空话。
只输出 JSON 对象：{"advice":["建议1","建议2"]}`;

const fallbackAdvice = (issue) => {
  const topic = (issue.sample_summaries && issue.sample_summaries[0]) || issue.name || issue.category;
  return [`针对「${topic}」类问题，由${issue.owner}侧优先处理。`];
};

const buildAdviceUser = (issue) => {
  const lines = [
    `问题类别：${issue.category} ${issue.name}`,
    `评论条数：${issue.count}，占比：${issue.ratio}%`,
    `主要责任方：${issue.owner}`,
  ];
  if (issue.sample_summaries?.length) {
    lines.push(`典型主诉：${issue.sample_summaries.join('；')}`);
  }
  if (issue.quotes?.length) {
    lines.push('用户原声：');
    for (const q of issue.quotes) lines.push(`- 「${q.quote}」（${q.app}，${q.rating}星）`);
  }
  lines.push('请输出改进建议 JSON。');
  return lines.join('\n');
};

export async function fillAdvice(report, llm = chatJson) {
  const next = structuredClone(report);
  for (const issue of next.issues) {
    if (issue.rank > LIMITS.ADVICE_TOP_N) continue;
    let advice = [];
    let source = 'fallback';
    try {
      const res = await llm({ system: SYSTEM, user: buildAdviceUser(issue), temperature: 0 });
      const raw = res && res.code === ERR.OK ? res.data?.advice : null;
      if (Array.isArray(raw)) {
        advice = raw
          .filter((a) => typeof a === 'string')
          .map((a) => a.trim())
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      advice = [];
    }
    if (advice.length === 0) {
      advice = fallbackAdvice(issue);
      source = 'fallback';
    } else {
      source = 'llm';
    }
    issue.advice = advice;
    issue.adviceSource = source;
  }
  return next;
}
