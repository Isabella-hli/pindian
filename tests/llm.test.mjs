import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getConfig, extractJson, chatJson } from '../src/capabilities/llm.mjs';

const cfg = (extra = {}) => ({
  apiKey: 'sk-test', baseUrl: 'https://api.example.com/v1', model: 'deepseek-chat', concurrency: 4, timeoutMs: 1000, ...extra,
});

test('getConfig 默认值与并发夹取', () => {
  const c = getConfig({});
  assert.equal(c.apiKey, '');
  assert.equal(c.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(c.model, 'deepseek-chat');
  assert.equal(c.concurrency, 4);
  assert.equal(getConfig({ PINDIAN_CONCURRENCY: '99' }).concurrency, 8);
  assert.equal(getConfig({ PINDIAN_CONCURRENCY: '0' }).concurrency, 1);
  assert.equal(getConfig({ PINDIAN_BASE_URL: 'https://x.com/v1///', PINDIAN_MODEL: 'm' }).baseUrl, 'https://x.com/v1');
  assert.equal(getConfig({ PINDIAN_MODEL: 'm' }).model, 'm');
});

test('extractJson 解析纯 JSON、代码块与夹带文本', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('结果如下：{"a":3} 完毕'), { a: 3 });
  assert.equal(extractJson('not json'), null);
  assert.equal(extractJson('[1,2]'), null);
  assert.equal(extractJson(''), null);
  assert.equal(extractJson(null), null);
});

test('chatJson 成功调用：URL/头/体正确且解析 content', async () => {
  let captured;
  const fakeFetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '```json\n{"x": 1}\n```' } }] }),
    };
  };
  const res = await chatJson({ system: 'S', user: 'U', config: cfg(), fetchImpl: fakeFetch });
  assert.equal(res.code, 0);
  assert.deepEqual(res.data, { x: 1 });
  assert.equal(captured.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk-test');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.model, 'deepseek-chat');
  assert.equal(body.temperature, 0);
  assert.deepEqual(body.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }]);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.ok(captured.init.signal instanceof AbortSignal);
});

test('chatJson 失败路径：无 key / HTTP 错 / 内容空 / 非 JSON / 超时 / 网络错', async () => {
  assert.equal((await chatJson({ system: 'S', user: 'U', config: cfg({ apiKey: '' }) })).code, 2001);

  const http500 = await chatJson({
    system: 'S', user: 'U', config: cfg(),
    fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
  });
  assert.equal(http500.code, 2001);
  assert.match(http500.msg, /500/);

  const empty = await chatJson({
    system: 'S', user: 'U', config: cfg(),
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [] }) }),
  });
  assert.equal(empty.code, 2001);

  const badJson = await chatJson({
    system: 'S', user: 'U', config: cfg(),
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '不是JSON' } }] }) }),
  });
  assert.equal(badJson.code, 2002);

  const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const timeout = await chatJson({
    system: 'S', user: 'U', config: cfg(),
    fetchImpl: async () => { throw abortErr; },
  });
  assert.equal(timeout.code, 2001);
  assert.match(timeout.msg, /超时/);

  const netErr = await chatJson({
    system: 'S', user: 'U', config: cfg(),
    fetchImpl: async () => { throw new Error('ECONNRESET'); },
  });
  assert.equal(netErr.code, 2001);
  assert.match(netErr.msg, /ECONNRESET/);
});

test('chatJson 真实定时器超时会中止请求', async () => {
  const fakeFetch = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  const res = await chatJson({ system: 'S', user: 'U', config: cfg({ timeoutMs: 20 }), timeoutMs: 20, fetchImpl: fakeFetch });
  assert.equal(res.code, 2001);
  assert.match(res.msg, /超时/);
});
