import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import { LIMITS } from '../shared/enums.mjs';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function getConfig(env = process.env) {
  const raw = Number.parseInt(env.PINDIAN_CONCURRENCY ?? '', 10);
  return {
    apiKey: env.PINDIAN_API_KEY || '',
    baseUrl: String(env.PINDIAN_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    model: env.PINDIAN_MODEL || 'deepseek-chat',
    concurrency: Number.isFinite(raw)
      ? clamp(raw, LIMITS.MIN_CONCURRENCY, LIMITS.MAX_CONCURRENCY)
      : LIMITS.DEFAULT_CONCURRENCY,
    timeoutMs: LIMITS.LLM_TIMEOUT_MS,
  };
}

export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  const candidates = [trimmed];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1].trim());
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) candidates.push(trimmed.slice(start, end + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function chatJson({
  system,
  user,
  temperature = 0,
  timeoutMs,
  fetchImpl = globalThis.fetch,
  config = getConfig(),
}) {
  if (!config.apiKey) return fail(ERR.LLM_FAILED, '缺少 PINDIAN_API_KEY，无法调用模型');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || config.timeoutMs || LIMITS.LLM_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res || !res.ok) {
      return fail(ERR.LLM_FAILED, `模型调用失败 HTTP ${res ? res.status : 'unknown'}`);
    }
    let payload;
    try {
      payload = await res.json();
    } catch {
      return fail(ERR.LLM_FAILED, '模型响应不是合法 JSON');
    }
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return fail(ERR.LLM_FAILED, '模型未返回内容');
    }
    const parsed = extractJson(content);
    if (!parsed) return fail(ERR.LABEL_INVALID, '模型输出不是合法 JSON 对象');
    return ok(parsed);
  } catch (e) {
    if (e?.name === 'AbortError' || controller.signal.aborted) {
      return fail(ERR.LLM_FAILED, '模型调用超时');
    }
    return fail(ERR.LLM_FAILED, `模型调用失败：${e?.message || 'unknown'}`);
  } finally {
    clearTimeout(timer);
  }
}
