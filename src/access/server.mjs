import http from 'node:http';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fail } from '../shared/response.mjs';
import { ERR, httpStatusFor } from '../shared/errors.mjs';
import { LIMITS } from '../shared/enums.mjs';
import { getConfig } from '../capabilities/llm.mjs';
import { createRouter } from './routes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'public');

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

const MAX_BODY_BYTES = 10 * 1024 * 1024;

function sendJson(res, status, envelope) {
  const body = JSON.stringify(envelope);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createAppServer(deps = {}) {
  const router = createRouter(deps);

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, fail(ERR.BAD_REQUEST, '非法请求地址'));
      return;
    }
    const method = req.method || 'GET';

    if (method === 'GET' && Object.hasOwn(STATIC_FILES, url.pathname)) {
      const [file, contentType] = STATIC_FILES[url.pathname];
      try {
        const content = await fsp.readFile(path.join(PUBLIC_DIR, file));
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': content.length,
          'Cache-Control': 'no-cache',
        });
        res.end(content);
      } catch (e) {
        const body = fail(ERR.INTERNAL, `读取页面失败：${e?.message || 'unknown'}`);
        sendJson(res, 500, body);
      }
      return;
    }

    if (!url.pathname.startsWith('/api/')) {
      sendJson(res, 404, fail(ERR.JOB_NOT_FOUND, '页面不存在'));
      return;
    }

    if (method === 'GET' && url.pathname === '/api/health') {
      sendJson(res, 200, await router.handle({ method, pathname: url.pathname, query: url.searchParams }));
      return;
    }
    if (method === 'GET' && url.pathname.startsWith('/api/jobs/')) {
      const envelope = await router.handle({
        method, pathname: url.pathname, query: url.searchParams,
      });
      sendJson(res, envelope ? httpStatusFor(envelope.code) : 404, envelope || fail(ERR.JOB_NOT_FOUND, '接口不存在'));
      return;
    }

    if (method === 'POST' && url.pathname === '/api/analyze') {
      let body;
      try {
        const text = await readBody(req);
        body = text.trim() === '' ? {} : JSON.parse(text);
      } catch (e) {
        const msg = e?.message === 'BODY_TOO_LARGE' ? '请求体过大（上限 10MB）' : '请求体不是合法 JSON';
        sendJson(res, 400, fail(ERR.BAD_REQUEST, msg));
        return;
      }
      try {
        const envelope = await router.handle({
          method, pathname: url.pathname, query: url.searchParams, body,
        });
        sendJson(res, httpStatusFor(envelope.code), envelope);
      } catch (e) {
        sendJson(res, 500, fail(ERR.INTERNAL, `服务器内部错误：${e?.message || 'unknown'}`));
      }
      return;
    }

    sendJson(res, 404, fail(ERR.JOB_NOT_FOUND, '接口不存在'));
  });

  server.router = router;
  return server;
}

export function startServer({
  port = Number.parseInt(process.env.PINDIAN_PORT ?? '', 10) || LIMITS.DEFAULT_PORT,
  deps = {},
} = {}) {
  const server = createAppServer(deps);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      const addr = server.address();
      resolve({
        server,
        router: server.router,
        port: addr && typeof addr === 'object' ? addr.port : port,
      });
    });
  });
}

export async function main() {
  const { port } = await startServer();
  const cfg = getConfig();
  process.stdout.write(`评点已启动：http://localhost:${port}\n`);
  process.stdout.write(`模型：${cfg.model}  并发：${cfg.concurrency}  API Key：${cfg.apiKey ? '已配置' : '未配置（请设置环境变量 PINDIAN_API_KEY）'}\n`);
  process.stdout.write('按 Ctrl+C 停止服务。\n');
}

const isDirectRun = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().catch((e) => {
    process.stderr.write(`启动失败：${e?.message || e}\n`);
    process.exitCode = 1;
  });
}
