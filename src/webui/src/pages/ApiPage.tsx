import { useState } from 'react'
import { Zap, Image, Shield, Settings, ChevronDown, Lock, Globe } from 'lucide-react'

interface ApiEndpoint {
    id: string;
    method: 'GET' | 'POST' | 'GET|POST'
    path: string
    description: string
    noAuth?: boolean
    params?: { name: string; type: string; required: boolean; desc: string }[]
    response?: string
}

const apiEndpoints: { section: string; icon: React.ReactNode; items: ApiEndpoint[] }[] = [
    {
        section: '核心渲染',
        icon: <Image size={18} className="text-primary" />,
        items: [
            {
                id: 'api-screenshot',
                method: 'POST',
                path: '/screenshot',
                description: '通用截图接口，支持 URL、file:// 本地文件或直接传入 HTML 字符串。截图参数最全，适合需要分页、透明背景、等待条件的场景。',
                noAuth: true,
                params: [
                    { name: 'file', type: 'string', required: true, desc: '目标内容：http(s) URL、file:// 路径或 HTML 字符串' },
                    { name: 'file_type', type: 'string', required: false, desc: 'auto（默认，自动识别）| htmlString（明确按 HTML 渲染）' },
                    { name: 'data', type: 'object', required: false, desc: '模板数据，支持 {{key}} 简单占位符替换（非 Handlebars）' },
                    { name: 'selector', type: 'string', required: false, desc: 'CSS 选择器，只截取指定元素；默认 body' },
                    { name: 'type', type: 'string', required: false, desc: 'png（默认）| jpeg | webp' },
                    { name: 'quality', type: 'number', required: false, desc: 'jpeg / webp 质量 1–100，默认 90' },
                    { name: 'encoding', type: 'string', required: false, desc: 'base64（默认）| binary' },
                    { name: 'fullPage', type: 'boolean', required: false, desc: '是否截取整个页面，默认 false' },
                    { name: 'omitBackground', type: 'boolean', required: false, desc: '隐藏默认背景（透明 PNG），默认 false' },
                    { name: 'multiPage', type: 'boolean|number', required: false, desc: '分页截图：true 自动按 2000px 切分，或指定每页高度（px）' },
                    { name: 'setViewport', type: 'object', required: false, desc: '{ width, height, deviceScaleFactor }' },
                    { name: 'pageGotoParams', type: 'object', required: false, desc: '{ waitUntil, timeout }；默认 waitUntil 为 load，等异步请求可显式传 networkidle0' },
                    { name: 'waitForSelector', type: 'string', required: false, desc: '等待该选择器出现后再截图' },
                    { name: 'waitForTimeout', type: 'number', required: false, desc: '截图前额外等待毫秒数' },
                    { name: 'headers', type: 'object', required: false, desc: '请求 URL 时附加的 HTTP 头' },
                    { name: 'retry', type: 'number', required: false, desc: '失败重试次数，默认 1' },
                ],
                response: `{
  "code": 0,
  "data": "Base64String...",   // encoding=base64 时；multiPage 时为数组
  "time": 121                  // 耗时(ms)
}`,
            },
            {
                id: 'api-render',
                method: 'POST',
                path: '/render',
                description: '/screenshot 的语义化别名，专门用于 HTML 模板渲染；html 优先于 file，selector 默认 body。',
                noAuth: true,
                params: [
                    { name: 'html', type: 'string', required: true, desc: 'HTML 模板字符串（也可只传 file）' },
                    { name: 'data', type: 'object', required: false, desc: '模板插值数据，替换 {{key}}' },
                    { name: 'selector', type: 'string', required: false, desc: '元素选择器，默认 body；其余参数同 /screenshot' },
                ],
                response: `{
  "code": 0,
  "data": "Base64String...",
  "time": 121
}`,
            },
            {
                id: 'api-screenshot-get',
                method: 'GET',
                path: '/screenshot',
                description: '轻量级 URL 截图接口，适合快速调试；不支持 POST 接口里的分页、模板数据等高级参数。',
                noAuth: true,
                params: [
                    { name: 'url', type: 'string', required: true, desc: '目标网页地址（http/https）' },
                    { name: 'selector', type: 'string', required: false, desc: '元素选择器' },
                    { name: 'fullPage', type: 'boolean', required: false, desc: '传 true 截取整页' },
                    { name: 'type', type: 'string', required: false, desc: 'png（默认）| jpeg | webp' },
                    { name: 'encoding', type: 'string', required: false, desc: 'base64（默认）| binary' },
                    { name: 'raw', type: 'boolean', required: false, desc: '传 true 直接返回 image/* 图片流，不包 JSON' },
                ],
            },
        ],
    },
    {
        section: '浏览器与状态',
        icon: <Shield size={18} className="text-primary" />,
        items: [
            {
                id: 'api-browser-status',
                method: 'GET',
                path: '/browser/status',
                description: '获取当前 Puppeteer 实例的详细状态，包含咔咔珂托管浏览器 / Android WebView / 远程浏览器的来源信息。',
                noAuth: true,
                response: `{
  "code": 0,
  "data": {
    "connected": true,
    "mode": "local",
    "version": "Chrome/159.0.8154.112",
    "pageCount": 1,
    "provider": "kakake-managed",
    "providerLabel": "咔咔珂托管 Chrome（插件拉起）",
    "cdpUrl": "http://127.0.0.1:9333",
    "browserId": "chrome",
    "owned": true,
    "proxy": { "server": "" },
    "totalRenders": 12,
    "failedRenders": 0
  }
}`,
            },
            {
                id: 'api-sys-status',
                method: 'GET',
                path: '/status',
                description: '获取插件整体运行统计与浏览器状态快照（网页后台顶栏每 5 秒刷新一次）。',
                noAuth: true,
                response: `{
  "code": 0,
  "data": {
    "pluginName": "kz-plugin-puppeteer",
    "version": "1.1.0",
    "uptime": 128000,
    "uptimeFormatted": "2分钟8秒",
    "enabled": true,
    "browser": { "connected": true, "totalRenders": 12, "failedRenders": 0, "pageCount": 1 }
  }
}`,
            },
            {
                id: 'api-browser-ops',
                method: 'POST',
                path: '/browser/{action}',
                description: '生命周期控制，action 支持 start / stop / restart。需咔咔珂控制台登录（同源 Cookie）。',
                noAuth: false,
                response: `{ "code": 0, "message": "浏览器已重启" }`,
            },
        ],
    },
    {
        section: '后台配置与安装',
        icon: <Settings size={18} className="text-primary" />,
        items: [
            {
                id: 'api-sys-env',
                method: 'GET',
                path: '/environment',
                description: '汇总咔咔珂托管浏览器（data/runtime-deps/browsers）、系统浏览器、当前连接状态与运行配置，供插件后台展示。',
                noAuth: false,
                response: `{
  "code": 0,
  "data": {
    "platform": "linux", "arch": "arm64", "isAndroid": false,
    "browsersDir": "data/runtime-deps/browsers",
    "kakakeBrowsers": [ { "id": "chrome", "installed": true, "executablePath": "..." } ],
    "systemBrowsers": [],
    "active": { "connected": true, "providerLabel": "..." },
    "renderToolsPath": "/render-tools"
  }
}`,
            },
            {
                id: 'api-sys-config',
                method: 'GET|POST',
                path: '/config',
                description: '读取 / 热更新插件配置，保存在 data/kz-plugin-puppeteer/config.json。浏览器相关项在下次启动 / 重连后生效。',
                noAuth: false,
                response: `{
  "code": 0,
  "message": "ok",
  "data": {
    "enabled": true,
    "debug": false,
    "browser": {
      "browserId": "auto",
      "maxPages": 10,
      "timeout": 30000,
      "headless": true,
      "args": ["--no-sandbox"],
      "defaultViewportWidth": 800,
      "defaultViewportHeight": 600,
      "deviceScaleFactor": 1,
      "proxy": { "server": "" }
    }
  }
}`,
            },
            {
                id: 'api-browser-install',
                method: 'POST',
                path: '/browser/install',
                description: '插件内置浏览器安装器：下载 Chrome for Testing 官方包，纯 Node 解压到咔咔珂同一托管目录（不依赖系统 unzip / PowerShell，旧版咔咔珂也可用）。body 传 {"browserId":"chrome"} 或 "chromium"；Android 不支持。',
                noAuth: false,
                params: [
                    { name: 'browserId', type: 'string', required: true, desc: 'chrome | chromium（Edge 仅支持系统已安装版本）' },
                ],
                response: `{ "code": 0, "message": "已开始安装", "data": { "phase": "resolving", "percent": 2, "browserId": "chrome", "startedAt": "..." } }`,
            },
            {
                id: 'api-browser-install-status',
                method: 'GET',
                path: '/browser/install/status',
                description: '查询内置安装器进度，phase 为 resolving / downloading / extracting / deps / verifying / done / error。',
                noAuth: false,
                response: `{
  "code": 0,
  "data": {
    "phase": "extracting", "percent": 80, "browserId": "chrome",
    "message": "正在解压…（120/400）", "error": "", "startedAt": "..."
  }
}`,
            },
        ],
    },
]

// 兼容 method-badge 样式：GET|POST 归到 POST 色系，宽度自适应
function methodBadge(method: ApiEndpoint['method']): string {
    if (method === 'GET') return 'method-badge method-GET'
    if (method === 'GET|POST') return 'method-badge method-POST w-16'
    return 'method-badge method-POST'
}

function ApiCard({ endpoint, isOpen, onToggle }: { endpoint: ApiEndpoint; isOpen: boolean; onToggle: () => void }) {
    return (
        <div id={endpoint.id} className="card overflow-hidden">
            <button
                type="button"
                onClick={onToggle}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-100 hover:bg-muted"
            >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className={methodBadge(endpoint.method)}>{endpoint.method}</span>
                    <code className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium text-ink">{endpoint.path}</code>
                    <span className={`badge hidden sm:inline-flex ${endpoint.noAuth ? 'badge-success' : 'badge-warning'}`}>
                        {endpoint.noAuth ? '免登录' : '需登录'}
                    </span>
                </div>
                <ChevronDown size={16} className={`flex-shrink-0 text-ink-3 transition-transform duration-150 ${isOpen ? '' : '-rotate-90'}`} />
            </button>

            {isOpen && (
                <div className="border-t border-line px-4 pb-5 pt-4 md:px-5">
                    <p className="mb-4 text-[13px] leading-relaxed text-ink-2">{endpoint.description}</p>

                    {!endpoint.noAuth && (
                        <div className="mb-4 flex items-center gap-2 rounded-control border border-warning/20 bg-warning-soft px-3 py-2 text-[12px] text-warning">
                            <Lock size={13} className="flex-shrink-0" />
                            需咔咔珂控制台登录；在插件后台内为同源请求，自动携带登录 Cookie
                        </div>
                    )}

                    {endpoint.params && endpoint.params.length > 0 && (
                        <>
                            <div className="mb-2 text-[12px] font-semibold text-ink">
                                {endpoint.method === 'GET' ? 'Query 参数' : '请求体 (JSON)'}
                            </div>
                            <div className="overflow-x-auto rounded-control border border-line">
                                <table className="w-full border-collapse text-[13px]">
                                    <thead>
                                        <tr className="border-b border-line bg-muted">
                                            <th className="px-3 py-2 text-left text-[12px] font-medium text-ink-3">参数名</th>
                                            <th className="px-3 py-2 text-left text-[12px] font-medium text-ink-3">类型</th>
                                            <th className="px-3 py-2 text-left text-[12px] font-medium text-ink-3">必填</th>
                                            <th className="px-3 py-2 text-left text-[12px] font-medium text-ink-3">说明</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {endpoint.params.map((param) => (
                                            <tr key={param.name} className="border-b border-line last:border-0">
                                                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] text-ink">{param.name}</td>
                                                <td className="px-3 py-2.5">
                                                    <span className="badge badge-neutral font-mono">{param.type}</span>
                                                </td>
                                                <td className="whitespace-nowrap px-3 py-2.5">
                                                    {param.required ? (
                                                        <span className="text-[12px] font-medium text-danger">必填</span>
                                                    ) : (
                                                        <span className="text-[12px] text-ink-3">可选</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">{param.desc}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}

                    {endpoint.response && (
                        <>
                            <div className="mb-2 mt-5 text-[12px] font-semibold text-ink">响应示例</div>
                            <pre className="code-block whitespace-pre">{endpoint.response}</pre>
                        </>
                    )}
                </div>
            )}
        </div>
    )
}

export default function ApiPage() {
    const [openCards, setOpenCards] = useState<Set<string>>(new Set(['api-screenshot']))

    const toggleCard = (id: string) => {
        setOpenCards((prev) => {
            const next = new Set(prev)
            if (next.has(id)) {
                next.delete(id)
            } else {
                next.add(id)
            }
            return next
        })
    }

    return (
        <div className="flex flex-col items-start gap-8 lg:flex-row">
            {/* TOC */}
            <aside className="sticky top-20 hidden w-48 flex-shrink-0 lg:block">
                <nav className="card p-2">
                    <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">开始</div>
                    <a
                        onClick={() => document.getElementById('api-quickstart')?.scrollIntoView({ behavior: 'smooth' })}
                        className="block cursor-pointer rounded-control px-3 py-1.5 text-[13px] text-ink-2 transition-colors duration-100 hover:bg-muted hover:text-ink"
                    >
                        调用说明
                    </a>

                    {apiEndpoints.map((section) => (
                        <div key={section.section} className="mt-3">
                            <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">{section.section}</div>
                            {section.items.map((item) => (
                                <a
                                    key={item.id}
                                    onClick={() => {
                                        setOpenCards((prev) => new Set([...prev, item.id]))
                                        setTimeout(() => document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth' }), 100)
                                    }}
                                    className="block cursor-pointer truncate rounded-control px-3 py-1.5 font-mono text-[12px] text-ink-2 transition-colors duration-100 hover:bg-muted hover:text-ink"
                                >
                                    {item.path}
                                </a>
                            ))}
                        </div>
                    ))}
                </nav>
            </aside>

            {/* Content */}
            <div className="w-full min-w-0 flex-1 space-y-10">
                {/* Quick Start */}
                <section id="api-quickstart">
                    <h3 className="mb-4 flex items-center gap-2 text-[16px] font-semibold text-ink">
                        <Zap size={18} className="text-primary" />
                        调用说明
                    </h3>

                    <div className="card card-pad mb-6">
                        <h4 className="mb-4 text-[14px] font-semibold text-ink">咔咔珂扩展插件路径与鉴权</h4>

                        <div className="space-y-4">
                            <div>
                                <div className="mb-2 flex flex-wrap items-center gap-2">
                                    <span className="badge badge-success">免登录</span>
                                    <span className="text-[13px] font-medium text-ink-2">渲染 / 状态查询，供其它插件与外部程序调用</span>
                                </div>
                                <div className="code-block">
                                    <span className="text-ink-3">{'{host}'}</span>
                                    <span className="text-success">/plugin/kz-plugin-puppeteer/api</span>
                                    <span className="text-warning">{'/{endpoint}'}</span>
                                </div>
                                <p className="hint">
                                    不带账号段（扩展插件无账号层）；公网可达，咔咔珂宿主会做限流，请勿把控制台端口直接暴露到公网，也不建议用 file:// 渲染敏感本地文件。
                                </p>
                            </div>

                            <div>
                                <div className="mb-2 flex flex-wrap items-center gap-2">
                                    <span className="badge badge-warning">需登录</span>
                                    <span className="text-[13px] font-medium text-ink-2">配置 / 环境 / 浏览器控制与安装，插件后台使用</span>
                                </div>
                                <div className="code-block">
                                    <span className="text-ink-3">{'{host}'}</span>
                                    <span className="text-info">/api/Plugin/ext/kz-plugin-puppeteer</span>
                                    <span className="text-warning">{'/{endpoint}'}</span>
                                </div>
                                <p className="hint">
                                    鉴权沿用咔咔珂控制台登录 Cookie（同源请求自动携带），不是独立的 WebUI Token；未登录返回 401。
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="card card-pad">
                        <h4 className="mb-3 flex items-center gap-2 text-[14px] font-semibold text-ink">
                            <Globe size={15} className="text-ink-3" />
                            调用示例
                        </h4>
                        <pre className="code-block whitespace-pre">{`// 其他插件 / 外部程序调用（无需登录，注意服务仅部署在可信网络）
const response = await fetch('http://127.0.0.1:8787/plugin/kz-plugin-puppeteer/api/render', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        html: '<div style="padding:20px;background:#fff;"><h1>Hello {{name}}</h1></div>',
        data: { name: 'World' },
        encoding: 'base64'
    })
});
const result = await response.json();
// result.data 为 Base64 编码的图片数据，result.time 为耗时(ms)`}</pre>
                    </div>
                </section>

                {/* API Sections */}
                {apiEndpoints.map((section) => (
                    <section key={section.section}>
                        <h3 className="mb-4 flex items-center gap-2 text-[16px] font-semibold text-ink">
                            {section.icon}
                            {section.section}
                        </h3>

                        <div className="space-y-3">
                            {section.items.map((endpoint) => (
                                <ApiCard
                                    key={endpoint.id}
                                    endpoint={endpoint}
                                    isOpen={openCards.has(endpoint.id)}
                                    onToggle={() => toggleCard(endpoint.id)}
                                />
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        </div>
    )
}
