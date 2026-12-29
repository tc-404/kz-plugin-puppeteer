#!/usr/bin/env node
/**
 * 渲染插件自检脚本（真实渲染，不依赖咔咔珂主进程）
 *
 * 用法：node scripts/smoke-test.mjs [dist/index.mjs]
 * 作用：
 *  - 用最小 ctx 模拟咔咔珂扩展插件环境，调用 plugin_init
 *  - 调用 /info、/status、/environment、/render、/screenshot、/config 等路由处理器
 *  - 真实启动浏览器（优先咔咔珂托管浏览器 → 系统浏览器），输出 PNG/JPEG 校验魔数
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'index.mjs'));
const TMP = path.join(ROOT, '.tmp-smoke', String(Date.now()));
const PLUGIN_ID = 'kz-plugin-puppeteer';
const DATA_ROOT = path.join(TMP, 'data');
const DATA_PATH = path.join(DATA_ROOT, PLUGIN_ID);
fs.mkdirSync(DATA_PATH, { recursive: true });

const results = [];
let failed = 0;

function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function makeRes() {
  const state = { status: 200, headers: {}, body: null, type: '' };
  const res = {
    status(code) { state.status = code; return res; },
    type(t) { state.type = t; return res; },
    json(data) { state.body = data; return res; },
    send(data) { state.body = data; return res; },
    setHeader(k, v) { state.headers[k] = v; return res; },
    sendFile(p) { state.body = p; return res; },
    redirect(u) { state.status = 302; state.body = u; return res; },
    get _state() { return state; },
  };
  return { res, state };
}

// 路由表：handler 接收 (req, res)
const routes = { get: new Map(), post: new Map(), getNoAuth: new Map(), postNoAuth: new Map() };
const pages = [];
const statics = [];
const loggerLines = [];

const ctx = {
  pluginName: PLUGIN_ID,
  pluginPath: path.join(ROOT, 'dist'),
  dataPath: DATA_PATH,
  configPath: path.join(DATA_PATH, 'config.json'),
  logger: {
    log: (...a) => loggerLines.push(['log', ...a]),
    debug: (...a) => loggerLines.push(['debug', ...a]),
    info: (...a) => loggerLines.push(['info', ...a]),
    warn: (...a) => loggerLines.push(['warn', ...a]),
    error: (...a) => loggerLines.push(['error', ...a]),
  },
  router: {
    static: (u, l) => statics.push({ u, l }),
    get: (p, h) => routes.get.set(p, h),
    post: (p, h) => routes.post.set(p, h),
    getNoAuth: (p, h) => routes.getNoAuth.set(p, h),
    postNoAuth: (p, h) => routes.postNoAuth.set(p, h),
    page: (p) => pages.push(p),
  },
  NapCatConfig: {
    combine: (...items) => items.flat(),
    boolean: (key, label, def, desc) => ({ key, type: 'boolean', label, default: def, description: desc }),
    number: (key, label, def, desc) => ({ key, type: 'number', label, default: def, description: desc }),
    text: (key, label, def, desc) => ({ key, type: 'string', label, default: def, description: desc }),
    select: (key, label, options, def, desc) => ({ key, type: 'select', label, options, default: def, description: desc }),
    multiSelect: (key, label, options, def, desc) => ({ key, type: 'multi-select', label, options, default: def, description: desc }),
    html: (content) => ({ key: '_html', type: 'html', content }),
    plainText: (content) => ({ key: '_text', type: 'text', content }),
  },
  frameworkEnv: { frameworkId: 'kakake', frameworkVersion: '0.7.3-beta.2', adminHost: '127.0.0.1', adminPort: 18787 },
};

async function callRoute(method, routePath, { query = {}, body = undefined } = {}) {
  const table = method === 'GET' ? routes.getNoAuth : routes.postNoAuth;
  const handler = table.get(routePath) || (method === 'GET' ? routes.get : routes.post).get(routePath);
  if (!handler) throw new Error(`route not found: ${method} ${routePath}`);
  const { res, state } = makeRes();
  const req = { query, body, params: {}, headers: {}, path: routePath, method };
  await handler(req, res);
  return state;
}

function pngOk(b64) {
  const buf = Buffer.from(String(b64), 'base64');
  return buf.length > 1000 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}
function jpegOk(b64) {
  const buf = Buffer.from(String(b64), 'base64');
  return buf.length > 500 && buf[0] === 0xff && buf[1] === 0xd8;
}

async function main() {
  console.log(`[smoke] 入口: ${ENTRY}`);
  console.log(`[smoke] 临时数据目录: ${TMP}`);
  const mod = await import(pathToFileURL(ENTRY).href);
  check('入口导出 plugin_init', typeof mod.plugin_init === 'function');
  check('入口导出 plugin_cleanup', typeof mod.plugin_cleanup === 'function');
  check('入口导出 renderHtml/screenshot', typeof mod.renderHtml === 'function' && typeof mod.screenshot === 'function');

  await mod.plugin_init(ctx);
  check('plugin_init 完成且注册路由', routes.postNoAuth.has('/render') && routes.postNoAuth.has('/screenshot') && routes.post.has('/config'));
  check('注册后台页面（admin / 旧路径）', pages.some((p) => p.path === 'admin') && pages.some((p) => p.path === 'puppeteer-dashboard'));
  check('注册静态目录', statics.some((s) => s.u === '/static' && s.l === 'webui'));

  // /info
  const info = await callRoute('GET', '/info');
  check('/info', info.state === 0 || info.body?.code === 0, JSON.stringify(info.body));

  // /status
  const status = await callRoute('GET', '/status');
  check('/status 返回浏览器状态', status.body?.code === 0 && !!status.body?.data?.browser, status.body?.data?.browser?.providerLabel || '');

  // /environment（auth）
  const envRes = await callRoute('GET', '/environment');
  const env = envRes.body?.data;
  check('/environment 检测环境', envRes.body?.code === 0 && Array.isArray(env?.kakakeBrowsers) && Array.isArray(env?.systemBrowsers), `平台=${env?.platform}/${env?.arch} 托管=${env?.kakakeBrowsers?.filter(b => b.installed).length} 系统=${env?.systemBrowsers?.filter(b => !b.managed).length}`);
  check('/environment 托管列表不含 Edge（Edge 仅系统使用）', Array.isArray(env?.kakakeBrowsers) && env.kakakeBrowsers.every((b) => b.id !== 'edge'), (env?.kakakeBrowsers || []).map((b) => b.id).join(','));

  // HTML 渲染（中文 + 模板 + selector）
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;font-family:"Microsoft YaHei","PingFang SC",sans-serif;background:#f0f7ff}
    #card{width:420px;padding:20px;border-radius:16px;background:linear-gradient(135deg,#ffffff,#e8f3ff);box-shadow:0 8px 24px rgba(0,80,160,.15)}
    h1{color:#1677ff;margin:0 0 8px;font-size:24px}
    p{margin:4px 0;color:#555}
  </style></head><body><div id="card"><h1>{{title}}</h1><p>当前时间：{{time}}</p><p>编号：{{id}}</p></div></body></html>`;
  const render = await callRoute('POST', '/render', {
    body: { html, data: { title: '咔咔珂渲染实测 🎨', time: '2026-12-29 20:00', id: 'A-001' }, selector: '#card', encoding: 'base64', type: 'png' },
  });
  check('/render 中文模板 HTML → PNG', render.body?.code === 0 && pngOk(render.body?.data), `time=${render.body?.time}ms`);
  if (pngOk(render.body?.data)) fs.writeFileSync(path.join(TMP, 'render-card.png'), Buffer.from(render.body.data, 'base64'));

  // HTML 全页 JPEG + quality
  const jpeg = await callRoute('POST', '/screenshot', {
    body: { file: html, file_type: 'htmlString', data: { title: 'JPEG 测试', time: 'now', id: 7 }, fullPage: true, type: 'jpeg', quality: 85, encoding: 'base64' },
  });
  check('/screenshot HTML 全页 JPEG', jpeg.body?.code === 0 && jpegOk(jpeg.body?.data), `time=${jpeg.body?.time}ms`);
  if (jpegOk(jpeg.body?.data)) fs.writeFileSync(path.join(TMP, 'fullpage.jpg'), Buffer.from(jpeg.body.data, 'base64'));

  // 分页截图
  const tall = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}#box{width:600px;background:linear-gradient(#fff,#e0f0ff)} .row{height:80px;line-height:80px;text-align:center;font-size:20px;border-bottom:1px solid #cde}</style></head><body><div id="box">${Array.from({ length: 60 }, (_, i) => `<div class="row">第 ${i + 1} 行</div>`).join('')}</div></body></html>`;
  const multi = await callRoute('POST', '/screenshot', {
    body: { file: tall, file_type: 'htmlString', selector: '#box', multiPage: 1600, encoding: 'base64', type: 'png' },
  });
  check('/screenshot 分页截图', multi.body?.code === 0 && Array.isArray(multi.body?.data) && multi.body.data.length >= 3 && multi.body.data.every(pngOk), `pages=${multi.body?.data?.length}`);
  if (Array.isArray(multi.body?.data)) multi.body.data.forEach((b, i) => fs.writeFileSync(path.join(TMP, `page-${i + 1}.png`), Buffer.from(b, 'base64')));

  // 本地 HTTP URL 截图（真实网络请求 + GET raw 图片流）
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:30px;background:#111;color:#fff;font-family:sans-serif}h1{color:#4fc3f7}</style></head><body><h1>URL 截图测试</h1><p>来自本地 HTTP 服务</p></body></html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const urlShot = await callRoute('GET', '/screenshot', { query: { url: `http://127.0.0.1:${port}/`, type: 'png' } });
  check('/screenshot GET URL', urlShot.body?.code === 0 && pngOk(urlShot.body?.data), `time=${urlShot.body?.time}ms`);
  const rawShot = await callRoute('GET', '/screenshot', { query: { url: `http://127.0.0.1:${port}/`, raw: 'true' } });
  check('/screenshot GET raw 返回图片流', rawShot.status === 200 && Buffer.isBuffer(rawShot.body) && rawShot.body[0] === 0x89, `type=${rawShot.type}`);
  server.close();

  // file:// 本地文件 + 模板
  const localHtml = path.join(TMP, 'local.html');
  fs.writeFileSync(localHtml, '<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:40px;font-size:28px}</style><h1>文件渲染：{{name}}</h1>', 'utf-8');
  const fileShot = await callRoute('POST', '/screenshot', {
    body: { file: `${pathToFileURL(localHtml).href}`, data: { name: 'kz-plugin-puppeteer' }, selector: 'h1', encoding: 'base64' },
  });
  check('file:// 本地 HTML 文件渲染', fileShot.body?.code === 0 && pngOk(fileShot.body?.data), `time=${fileShot.body?.time}ms`);

  // waitForSelector + 动态 DOM
  const dyn = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:20px}</style><div id="app">加载中</div><script>setTimeout(()=>{document.getElementById('app').textContent='动态内容已就绪';document.body.style.background='#e8ffe8';},300)</script>`;
  const dynShot = await callRoute('POST', '/render', {
    body: { html: dyn, waitForSelector: '#app', waitForTimeout: 450, encoding: 'base64' },
  });
  check('waitForSelector + waitForTimeout', dynShot.body?.code === 0 && pngOk(dynShot.body?.data), `time=${dynShot.body?.time}ms`);

  // 错误处理
  const bad = await callRoute('POST', '/render', { body: {} });
  check('缺少参数返回 400', bad.status === 400 && bad.body?.code === -1, JSON.stringify(bad.body));

  // 配置读写 + 持久化
  const cfgPost = await callRoute('POST', '/config', {
    body: { enabled: true, debug: true, browser: { maxPages: 3, timeout: 15000, browserId: 'auto', args: [], proxy: { server: '' } } },
  });
  check('POST /config 保存配置', cfgPost.body?.code === 0, JSON.stringify(cfgPost.body?.data?.browser?.maxPages));
  const cfgDisk = JSON.parse(fs.readFileSync(path.join(DATA_PATH, 'config.json'), 'utf-8'));
  check('config.json 落盘', cfgDisk.browser?.maxPages === 3 && cfgDisk.debug === true && cfgDisk.enabled === true);
  const cfgGet = await callRoute('GET', '/config');
  check('GET /config 读取', cfgGet.body?.data?.browser?.maxPages === 3);
  const modCfg = await mod.plugin_get_config(ctx);
  check('plugin_get_config 钩子', modCfg?.browser?.maxPages === 3 && modCfg?.debug === true);

  // 浏览器控制接口
  const start = await callRoute('POST', '/browser/stop');
  check('POST /browser/stop', start.body?.code === 0);
  const stopped = await callRoute('GET', '/browser/status');
  check('/browser/status 停止后 connected=false', stopped.body?.data?.connected === false);
  const restarted = await callRoute('POST', '/browser/start');
  check('POST /browser/start 重新连接', restarted.body?.code === 0, restarted.body?.message || '');
  const restartedStatus = await callRoute('GET', '/browser/status');
  check('重启后 connected=true', restartedStatus.body?.data?.connected === true, restartedStatus.body?.data?.providerLabel || '');

  await mod.plugin_cleanup(ctx);
  fs.writeFileSync(path.join(TMP, 'logger.log'), loggerLines.map((l) => l.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).join('\n'), 'utf-8');

  console.log(`\n[smoke] 产物目录: ${TMP}`);
  console.log(`[smoke] 通过 ${results.length - failed}/${results.length}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error('SMOKE TEST CRASH:', e);
  process.exitCode = 1;
});
