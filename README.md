# kz-plugin-puppeteer

咔咔珂（kakake）**扩展类插件**（`kz-plugin-`）：Puppeteer 渲染服务，提供 HTML / 模板 / URL 截图 API 与网页后台。

由原 NapCat 插件 [napcat-plugin-puppeteer](https://github.com/AQiaoYo/napcat-plugin-puppeteer) 改造而来，适配咔咔珂扩展插件规范。插件**内置浏览器安装器**（纯 Node 下载官方 Chrome for Testing 并解压到咔咔珂同一托管目录，不依赖系统 `unzip` / PowerShell），同时复用咔咔珂「渲染工具」托管的浏览器；Android 使用系统 WebView 渲染，无需安装桌面浏览器。

## 特性

- 多源输入：URL、HTML 字符串、本地 `file://` 文件
- 模板渲染：`{{key}}` 占位符替换
- 截图策略：元素截图 / 整页 / 像素分页（`multiPage`）、PNG / JPEG / WebP、`quality`、透明背景
- 并发控制：`maxPages` 信号量排队
- 浏览器来源：
  1. 远程浏览器 WebSocket（`ws://...`）
  2. Android 系统 WebView CDP 桥接（咔咔珂 APK 内置）
  3. 自定义浏览器路径
  4. **咔咔珂托管浏览器**（`data/runtime-deps/browsers/<id>/`，仅托管 **Chrome / Chromium**；Edge 咔咔珂只探测使用系统已安装版本；宿主注入 `kakake_api` 时走 `browser_acquire` / `browser_start` / `browser_touch` / `browser_release`）
  5. 系统已安装浏览器（Chrome / Edge / Chromium / Brave）
- 不绑定任何连接、不接消息事件、只有总开关；数据目录 `data/kz-plugin-puppeteer/`

## 构建

```bash
npm install
npm run build          # 后端打包 index.mjs + 前端构建 + 组装 dist/
npm run typecheck      # 后端类型检查
python pack.py         # 把 dist/ 打成 kz-plugin-puppeteer-v<版本>.zip
```

Windows 下可直接双击 **`build.bat`**：自动检查依赖 → 构建 → 调用 `pack.py` 在源码根目录生成 `kz-plugin-puppeteer-v<version>.zip`（解压后顶层目录为 `kz-plugin-puppeteer/`，可直接上传到咔咔珂插件页或解压进 `plugins/`）。

需要 Node ≥ 20（打包需要 Python 3）。构建产物在 `dist/`，把 `dist/` 改名为插件目录名 `kz-plugin-puppeteer` 后放进咔咔珂 `plugins/` 即可。

> 依赖（`puppeteer-core`、`adm-zip`）已被 Vite 打进 `dist/index.mjs`，安装到咔咔珂时不需要 `node_modules`。

## GitHub 发布自动化

`.github/workflows/release.yml` 在 GitHub 上**发布 Release 时**自动执行（与「官方 - 钙妻」同一套机制）：

1. 检出 Release 对应的 tag；
2. `npm ci` → `npm test`（类型检查）→ `npm run build`；
3. `python3 pack.py` 生成 `kz-plugin-puppeteer-v<version>.zip`；
4. `gh release upload` 把 zip 上传到该 Release 的附件区（`--clobber` 覆盖同名附件）。

发布前把 `package.json` 与 `plugin.json` 的 `version` 改好并打 tag 创建 Release 即可。

## 安装与启用

1. 将构建出的 `kz-plugin-puppeteer/` 放进 `kakake/plugins/`（或在控制台上传 zip / 插件商店安装）；
2. 控制台 → 插件 → 打开「Puppeteer 渲染服务」的**总开关**（新插件默认关闭）；
3. 安装浏览器：在插件后台「系统设置 → 浏览器环境」点未安装的 Chrome / Chromium 的**立即安装**（插件内置安装器，旧版咔咔珂缺 `unzip` 也能用，安装到咔咔珂同一个托管目录），或到控制台 → **渲染工具** → **浏览器环境** 安装；Edge 不在咔咔珂托管范围，只能使用系统已安装版本；也可用系统浏览器 / 远程浏览器 / Android 系统 WebView；
4. 插件后台地址：`/plugin/kz-plugin-puppeteer/page/admin`。

详细使用说明见 [`插件文档.md`](./插件文档.md)。

## 自检

```bash
node scripts/smoke-test.mjs
```

脚本会用最小 ctx 模拟扩展插件环境并真实启动浏览器，覆盖：路由注册、状态/环境接口、中文模板渲染、整页 JPEG、分页 PNG、URL 截图、`raw` 图片流、本地文件、`waitForSelector`、配置落盘、浏览器启停。

## 目录

```text
src/
  index.ts                    扩展插件入口：plugin_init / plugin_cleanup / 路由 / 导出
  config.ts                   默认配置与咔咔珂控制台配置 Schema
  core/state.ts               全局状态、配置清洗与持久化
  services/browser-env.ts     咔咔珂托管浏览器 / 系统浏览器探测（跨平台）
  services/puppeteer-service.ts 浏览器生命周期、CDP 连接、截图核心
  webui/                      React 单文件后台（Vite 构建）
scripts/
  assemble.mjs                组装 dist/
  smoke-test.mjs              真实渲染自检
```

## 许可

MIT License：原项目 © AQiaoYo；kakake 扩展修改 © tc-404。
