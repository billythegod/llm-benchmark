// 端到端联调的公共部分：在项目内的临时目录起一份真实服务，开无头浏览器，
// 收集控制台报错 / 页面异常 / 失败的请求，并提供截图、跳转、调接口的小工具。
//
//   const app = await createHarness({ name: 'tasks' });
//   await app.open({ seed: true });            // 打开应用（空库时在欢迎引导里选"载入示例数据"）
//   await app.step('做一件事', async () => { ... });
//   await app.finish();                        // 收尾并打印报告，返回退出码
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/.shots');
const KEEP = process.argv.includes('--keep');
// 只用项目目录里自带的无头 shell，不碰系统 Chrome
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(ROOT, '.cache/browsers');

export async function createHarness({ name = 'run', viewport = { width: 1440, height: 900 } } = {}) {
  const shots = path.join(SHOTS, name);
  const dataDir = path.join(ROOT, 'tests/.tmp', `e2e-${name}-${Date.now()}`);
  rmSync(shots, { recursive: true, force: true });
  mkdirSync(shots, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  const { startServer } = await import('../../server/main.js');
  const { chromium } = await import('playwright');
  // 服务和地址都用 let：restartServer() 会用同一个数据目录重新启动
  let server = await startServer({ port: 0, host: '127.0.0.1', dataDir, open: false });
  let base = server.url.replace(/\/$/, '');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'zh-CN' });
  const page = await context.newPage();

  const problems = [];
  const results = [];
  const page_ = page;
  page_.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`控制台 ${message.type()}：${message.text()}`);
    }
  });
  page_.on('pageerror', (error) => problems.push(`页面异常：${error.message}`));
  page_.on('requestfailed', (request) => problems.push(`请求失败：${request.url().replace(base, '')} ${request.failure()?.errorText ?? ''}`));
  page_.on('response', (response) => {
    if (response.status() >= 400 && !response.url().includes('/api/import')) {
      problems.push(`HTTP ${response.status()}：${response.url().replace(base, '')}`);
    }
  });

  async function call(method, url, body) {
    const response = await fetch(base + url, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`${method} ${url} → ${response.status} ${payload?.error ?? ''}`);
    return payload;
  }

  const app = {
    base,
    page,
    context,
    dataDir,
    shots,
    problems,
    results,
    api: {
      get: (url) => call('GET', url).then((payload) => payload.data),
      post: (url, body) => call('POST', url, body).then((payload) => payload.data),
      patch: (url, body) => call('PATCH', url, body).then((payload) => payload.data),
      delete: (url) => call('DELETE', url).then((payload) => payload.data),
    },
    /** 当前全量数据（直接问服务端， bypass 界面） */
    async state() {
      return app.api.get('/api/state');
    },
    async shot(file) {
      // 等入场 / 退场动画走完再截，不然截到的是半透明的中间帧
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(shots, `${file}.png`) });
    },
    async goto(hash, wait = 500) {
      await page.evaluate((target) => {
        window.location.hash = target;
      }, hash);
      await page.waitForTimeout(wait);
    },
    async step(label, fn) {
      const started = Date.now();
      try {
        await fn();
        results.push({ label, ok: true });
        console.log(`✔ ${label}（${Date.now() - started}ms）`);
      } catch (error) {
        results.push({ label, ok: false });
        console.log(`✖ ${label}：${String(error.message).split('\n')[0]}`);
      }
    },
    /** 打开应用。空库时会先看到欢迎引导：seed 为 true 就载入示例数据，否则空白开始 */
    async open({ seed = true } = {}) {
      await page.goto(base, { waitUntil: 'networkidle' });
      const welcome = page.locator('.dialog-welcome');
      if (await welcome.count()) {
        await page.getByRole('button', { name: seed ? '载入示例数据' : '空白开始' }).click();
      }
      await page.waitForSelector('.sidebar', { timeout: 8000 });
      await page.waitForTimeout(700);
    },
    /** 关掉服务再用同一个数据目录重新启动：验证数据真的落了盘，重启后还在 */
    async restartServer() {
      await server.close();
      server = await startServer({ port: 0, host: '127.0.0.1', dataDir, open: false });
      base = server.url.replace(/\/$/, '');
      app.base = base;
      return base;
    },
    async finish() {
      await browser.close().catch(() => {});
      await server.close();
      if (!KEEP) rmSync(dataDir, { recursive: true, force: true });
      const unique = [...new Set(problems)];
      const passed = results.filter((item) => item.ok).length;
      console.log(`\n步骤：${passed}/${results.length} 通过`);
      console.log(unique.length ? `控制台与网络问题（${unique.length} 条）：\n- ${unique.join('\n- ')}` : '控制台与网络：干净');
      console.log(`截图：${path.relative(ROOT, shots)}/`);
      return passed === results.length && unique.length === 0 ? 0 : 1;
    },
  };
  console.log(`服务：${base}    数据：${path.relative(ROOT, dataDir)}\n`);
  return app;
}
