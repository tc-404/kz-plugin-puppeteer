#!/usr/bin/env node
/**
 * 组装可安装到咔咔珂 plugins/<插件ID>/ 的产物目录 dist/：
 * - index.mjs（vite 已生成）
 * - webui/（前端构建产物）
 * - plugin.json / package.json / 插件文档.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const WEBUI_DIST = path.join(ROOT, 'src', 'webui', 'dist');

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, item.name);
    const d = path.join(dest, item.name);
    if (item.isDirectory()) copyDirSync(s, d);
    else if (item.isFile()) fs.copyFileSync(s, d);
  }
}

if (!fs.existsSync(path.join(DIST, 'index.mjs'))) {
  console.error('[assemble] 缺少 dist/index.mjs，请先执行 vite build');
  process.exit(1);
}
if (!fs.existsSync(path.join(WEBUI_DIST, 'index.html'))) {
  console.error('[assemble] 缺少 src/webui/dist/index.html，请先构建前端');
  process.exit(1);
}

fs.rmSync(path.join(DIST, 'webui'), { recursive: true, force: true });
copyDirSync(WEBUI_DIST, path.join(DIST, 'webui'));

for (const file of ['plugin.json', '插件文档.md']) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIST, file));
}

// 运行期产物只保留咔咔珂读取的字段（依赖已打包进 index.mjs，不需要 node_modules）
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const runtimePkg = {
  name: pkg.name,
  plugin: pkg.plugin,
  version: pkg.version,
  type: 'module',
  main: pkg.main,
  description: pkg.description,
  author: pkg.author,
  license: pkg.license,
};
fs.writeFileSync(path.join(DIST, 'package.json'), JSON.stringify(runtimePkg, null, 2) + '\n', 'utf-8');

console.log('[assemble] 已组装 dist/: index.mjs + webui/ + plugin.json + package.json + 插件文档.md');
