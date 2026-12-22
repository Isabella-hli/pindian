// 作品集截图：用本机 Chrome 无头模式经 CDP 操作真实页面并截图
// 用法：node scripts/capture-shots.mjs [outDir]，需先启动本地服务（http://localhost:5177）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const OUT = path.resolve(process.argv[2] || 'docs/portfolio-shots');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const BASE = 'http://localhost:5177';
const W = 1440;
const H = 960;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error(`等待超时：${url}`);
}

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }
  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'evaluate error');
    return r.result?.value;
  }
  async waitFor(expression, timeoutMs = 30000, stepMs = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (await this.eval(expression)) return;
      await sleep(stepMs);
    }
    throw new Error(`等待条件超时：${expression}`);
  }
  close() {
    try { this.ws?.close(); } catch { /* ignore */ }
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dlDir = path.join(OUT, 'downloads');
  fs.rmSync(dlDir, { recursive: true, force: true });
  fs.mkdirSync(dlDir, { recursive: true });

  const health = await waitHttp(`${BASE}/api/health`);
  if (health.code !== 0) throw new Error('服务 health 异常');

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pindian-shot-'));
  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    `--window-size=${W},${H}`,
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore' });
  chrome.on('error', (e) => console.error('chrome spawn error', e.message));

  try {
    await waitHttp(`http://127.0.0.1:${PORT}/json/version`);
    const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
    const cdp = new Cdp(tab.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true });

    const shot = async (name, opts = {}) => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!opts.clip, ...(opts.clip ? { clip: opts.clip } : {}) });
      const buf = Buffer.from(r.data, 'base64');
      fs.writeFileSync(path.join(OUT, name), buf);
      console.log('saved', name, buf.length);
    };

    const rectOf = async (selector) => {
      await cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.scrollIntoView({ block: 'start' }); return true; })()`);
      await sleep(350);
      return cdp.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const r = el.getBoundingClientRect();
        const pad = 16;
        return {
          x: Math.max(0, r.x + window.scrollX - pad),
          y: Math.max(0, r.y + window.scrollY - pad),
          width: Math.min(${W}, r.width + pad * 2),
          height: r.height + pad * 2,
        };
      })()`);
    };

    // 1) 首页
    await cdp.send('Page.navigate', { url: `${BASE}/` });
    await cdp.waitFor(`document.readyState === 'complete' && !!document.querySelector('#submit-btn')`);
    await sleep(500);
    await shot('s1-home.png');

    // 2) 运行进度（示例 20 条，pipeline）
    await cdp.eval(`document.querySelector('#submit-btn').click()`);
    await cdp.waitFor(`(() => { const p = document.querySelector('#progress-panel'); const t = document.querySelector('#progress-text').textContent; return p && !p.hidden && t && !t.startsWith('0 /'); })()`, 20000, 100);
    await sleep(120);
    await shot('s6-progress.png');

    // 3) 等分析完成（报告出现、按钮恢复）
    await cdp.waitFor(`(() => { const r = document.querySelector('#report-panel'); const b = document.querySelector('#submit-btn'); return r && !r.hidden && b && !b.disabled && b.textContent === '开始分析'; })()`, 180000, 300);
    await sleep(900);
    // 报告顶部（概览 + 排行开头）
    await cdp.eval(`(() => { const el = document.querySelector('#report-panel'); el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); return true; })()`);
    await sleep(500);
    await shot('s2-report-overview.png');

    // 4) 第一条问题展开（默认第一条已展开）
    const issueRect = await rectOf('#issue-list .issue');
    fs.writeFileSync(path.join(OUT, '_rect-issue.json'), JSON.stringify(issueRect));
    const r1 = await cdp.eval(`(() => { const el = document.querySelector('#issue-list .issue'); el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height }; })()`);
    await sleep(400);
    await shot('s3-issue-detail.png');

    // 5) 噪声 + 失败
    await cdp.eval(`(() => { const els = [...document.querySelectorAll('.section-title')]; const el = els.find(e => e.textContent.includes('已过滤噪声')); if (el) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -30); } return !!el; })()`);
    await sleep(400);
    await shot('s4-noise-failures.png');

    // 6) 导出 CSV / Markdown（真实点击触发下载，再打开下载文件截图）
    await cdp.eval(`(() => { document.querySelector('#export-csv').scrollIntoView({ block: 'center' }); return true; })()`);
    await sleep(300);
    await shot('s5-export-buttons.png');
    await cdp.eval(`document.querySelector('#export-csv').click()`);
    await sleep(800);
    await cdp.eval(`document.querySelector('#export-md').click()`);
    await sleep(1200);
    const files = fs.readdirSync(dlDir);
    console.log('downloads:', files.join(', '));

    const meta = await cdp.eval(`(() => ({ jobText: document.querySelector('#report-meta').textContent, issues: [...document.querySelectorAll('#issue-list .issue summary')].map(s => s.textContent.replace(/\\s+/g, ' ').trim()), noise: document.querySelector('#noise-count').textContent, fail: document.querySelector('#failure-count').textContent, overview: document.querySelector('#overview').textContent.replace(/\\s+/g, ' ').trim() }))()`);
    fs.writeFileSync(path.join(OUT, '_page-facts.json'), JSON.stringify(meta, null, 2));

    const csvFile = files.find((f) => f.endsWith('.csv'));
    const mdFile = files.find((f) => f.endsWith('.md'));
    if (csvFile) {
      await cdp.send('Page.navigate', { url: `file:///${path.join(dlDir, csvFile).replace(/\\/g, '/')}` });
      await sleep(900);
      await shot('s5-export-csv.png');
    }
    if (mdFile) {
      await cdp.send('Page.navigate', { url: `file:///${path.join(dlDir, mdFile).replace(/\\/g, '/')}` });
      await sleep(900);
      await shot('s5-export-md.png');
    }

    cdp.close();
    console.log('done ->', OUT);
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
