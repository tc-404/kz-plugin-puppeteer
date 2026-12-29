import { useState } from 'react'
import { Play, ChevronDown, Type, Globe, Loader2, AlertCircle, Image as ImageIcon } from 'lucide-react'
import { noAuthFetch } from '../utils/api'
import { showToast } from '../hooks/useToast'
import type { RenderOptions } from '../types'

const defaultHtml = `<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{
    min-height:100vh;padding:32px;
    font-family:"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
    color:#e6edf7;
    background:
      radial-gradient(circle at 12% 18%,rgba(56,189,248,.28),transparent 38%),
      radial-gradient(circle at 88% 8%,rgba(168,85,247,.26),transparent 36%),
      radial-gradient(circle at 78% 92%,rgba(34,197,94,.18),transparent 40%),
      linear-gradient(145deg,#0b1020 0%,#111a33 55%,#0c1426 100%);
  }
  .shell{max-width:760px;margin:0 auto}
  .hero{
    position:relative;overflow:hidden;padding:28px 28px 24px;border-radius:24px;
    background:linear-gradient(135deg,rgba(255,255,255,.10),rgba(255,255,255,.04));
    border:1px solid rgba(255,255,255,.14);
    box-shadow:0 24px 60px rgba(2,8,23,.55),inset 0 1px 0 rgba(255,255,255,.18);
    backdrop-filter:blur(12px);
  }
  .hero::after{
    content:"";position:absolute;right:-70px;top:-80px;width:240px;height:240px;border-radius:50%;
    background:radial-gradient(circle,rgba(56,189,248,.42),transparent 68%);filter:blur(4px);
  }
  .topbar{display:flex;align-items:center;justify-content:space-between;gap:16px;position:relative;z-index:1}
  .brand{display:flex;align-items:center;gap:12px}
  .logo{
    width:46px;height:46px;border-radius:14px;display:grid;place-items:center;
    background:linear-gradient(135deg,#38bdf8,#818cf8 55%,#c084fc);
    box-shadow:0 10px 26px rgba(99,102,241,.45);color:#fff;
  }
  .brand h1{margin:0;font-size:21px;letter-spacing:.4px}
  .brand p{margin:3px 0 0;font-size:10px;color:#9fb3d1;letter-spacing:1.4px;text-transform:uppercase}
  .badge{
    display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;
    font-size:12px;color:#bbf7d0;background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.35);
  }
  .dot{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 12px #4ade80}
  .headline{
    margin:24px 0 8px;font-size:34px;line-height:1.22;font-weight:800;letter-spacing:.5px;
    background:linear-gradient(92deg,#f8fafc,#bae6fd 45%,#c4b5fd);
    -webkit-background-clip:text;background-clip:text;color:transparent;
  }
  .sub{margin:0;max-width:560px;font-size:13.5px;line-height:1.75;color:#a8bbd6}
  .stats{margin-top:22px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
  .stat{padding:13px 16px;border-radius:16px;background:rgba(15,23,42,.55);border:1px solid rgba(148,163,184,.18)}
  .stat b{display:block;font-size:21px;color:#f1f5f9}
  .stat span{display:block;margin-top:4px;font-size:11px;color:#94a3b8;letter-spacing:.4px}
  .grid{margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .card{
    padding:16px;border-radius:18px;background:rgba(15,23,42,.48);
    border:1px solid rgba(148,163,184,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.04);
  }
  .card h3{margin:0 0 7px;font-size:14px;color:#e2e8f0;display:flex;align-items:center;gap:8px}
  .card p{margin:0;font-size:12px;line-height:1.7;color:#94a3b8}
  .icon{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;font-size:13px;
    background:rgba(56,189,248,.14);color:#7dd3fc}
  .icon.violet{background:rgba(168,85,247,.16);color:#d8b4fe}
  .icon.green{background:rgba(34,197,94,.14);color:#86efac}
  .icon.amber{background:rgba(245,158,11,.16);color:#fcd34d}
  .bars{margin-top:14px;padding:15px 18px;border-radius:18px;background:rgba(15,23,42,.42);border:1px solid rgba(148,163,184,.14)}
  .bar-row{display:flex;align-items:center;gap:12px;font-size:12px;color:#94a3b8}
  .bar-row + .bar-row{margin-top:11px}
  .bar-label{width:86px;flex-shrink:0}
  .track{flex:1;height:8px;border-radius:999px;background:rgba(148,163,184,.16);overflow:hidden}
  .fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#38bdf8,#818cf8)}
  .fill.green{background:linear-gradient(90deg,#22c55e,#a3e635)}
  .fill.amber{background:linear-gradient(90deg,#f59e0b,#fb7185)}
  .value{width:42px;text-align:right;font-variant-numeric:tabular-nums;color:#cbd5e1}
  .footer{margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:11px;color:#7f93b0}
  .pill{padding:4px 10px;border-radius:999px;background:rgba(148,163,184,.12);border:1px solid rgba(148,163,184,.16);color:#a8bbd6}
</style>
<div class="shell">
  <section class="hero">
    <div class="topbar">
      <div class="brand">
        <div class="logo">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 17 12 22 22 17"></polyline>
            <polyline points="2 12 12 17 22 12"></polyline>
          </svg>
        </div>
        <div>
          <h1>{{title}}</h1>
          <p>Kakake Render Engine</p>
        </div>
      </div>
      <span class="badge"><span class="dot"></span> 服务正常</span>
    </div>

    <h2 class="headline">让每一张截图<br>都清晰、稳定、快速</h2>
    <p class="sub">Puppeteer 渲染服务已就绪 · 渲染时间：{{time}}。支持 HTML 模板、URL 网页、分页长图、透明背景与多种图片格式。</p>

    <div class="stats">
      <div class="stat"><b>{{stat1}}</b><span>累计渲染</span></div>
      <div class="stat"><b>{{stat2}}</b><span>平均耗时</span></div>
      <div class="stat"><b>{{stat3}}</b><span>可用并发</span></div>
    </div>

    <div class="grid">
      <div class="card">
        <h3><span class="icon">⚡</span>极速渲染</h3>
        <p>复用咔咔珂托管浏览器，默认加载策略毫秒级完成，告别无谓等待。</p>
      </div>
      <div class="card">
        <h3><span class="icon violet">✦</span>模板引擎</h3>
        <p>支持 &#123;&#123;key&#125;&#125; 占位符替换，动态内容一键生成精美图片。</p>
      </div>
      <div class="card">
        <h3><span class="icon green">◈</span>多页分片</h3>
        <p>长图自动按像素高度切分，轻松应对聊天窗口高度限制。</p>
      </div>
      <div class="card">
        <h3><span class="icon amber">◎</span>跨平台</h3>
        <p>Windows / Linux / macOS / Android WebView 全平台兼容。</p>
      </div>
    </div>

    <div class="bars">
      <div class="bar-row"><span class="bar-label">渲染性能</span><div class="track"><div class="fill" style="width:92%"></div></div><span class="value">92%</span></div>
      <div class="bar-row"><span class="bar-label">稳定性</span><div class="track"><div class="fill green" style="width:98%"></div></div><span class="value">98%</span></div>
      <div class="bar-row"><span class="bar-label">兼容性</span><div class="track"><div class="fill amber" style="width:96%"></div></div><span class="value">96%</span></div>
    </div>

    <div class="footer">
      <span>Powered by 咔咔珂 · kz-plugin-puppeteer</span>
      <span class="pill">{{footer}}</span>
    </div>
  </section>
</div>`

function defaultTemplateData(): string {
    return JSON.stringify({
        title: '咔咔珂渲染服务',
        time: new Date().toLocaleString('zh-CN', { hour12: false }),
        stat1: '12,860',
        stat2: '86 ms',
        stat3: '8 / 10',
        footer: 'v1.1.1 · 稳定版',
    }, null, 2)
}

// 预设测试 URL
const presetUrls = [
    { label: 'Google 搜索', url: 'https://www.google.com' },
    { label: 'Google 图片', url: 'https://www.google.com/search?q=cat&tbm=isch' },
    { label: 'GitHub', url: 'https://github.com' },
    { label: 'Bing', url: 'https://www.bing.com' },
]

export default function TestPage() {
    const [testType, setTestType] = useState<'html' | 'url'>('html')
    const [content, setContent] = useState(defaultHtml)
    const [templateData, setTemplateData] = useState(defaultTemplateData)
    const [showAdvanced, setShowAdvanced] = useState(false)

    // Advanced options
    const [width, setWidth] = useState('')
    const [height, setHeight] = useState('')
    const [scale, setScale] = useState('')
    const [selector, setSelector] = useState('')
    const [waitSelector, setWaitSelector] = useState('')
    const [omitBg, setOmitBg] = useState(false)
    const [delay, setDelay] = useState('')

    // Result
    const [result, setResult] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [renderTime, setRenderTime] = useState<number | null>(null)
    const [error, setError] = useState<string | null>(null)

    const handleTypeChange = (type: 'html' | 'url') => {
        setTestType(type)
        if (type === 'url' && (content.trim().startsWith('<') || !content)) {
            setContent('https://napneko.github.io/')
        } else if (type === 'html' && content.startsWith('http')) {
            setContent(defaultHtml)
        }
    }

    const runTest = async () => {
        setLoading(true)
        setError(null)
        setResult(null)
        setRenderTime(null)

        try {
            let data: Record<string, unknown> | undefined
            try {
                data = templateData ? JSON.parse(templateData) : undefined
            } catch {
                throw new Error('模板数据 JSON 格式错误')
            }

            const body: RenderOptions = {
                encoding: 'base64',
                data,
                selector: selector || undefined,
                waitForSelector: waitSelector || undefined,
                omitBackground: omitBg,
                waitForTimeout: delay ? parseInt(delay) : undefined,
            }

            // Viewport
            if (width || height || scale) {
                body.setViewport = {
                    width: width ? parseInt(width) : undefined,
                    height: height ? parseInt(height) : undefined,
                    deviceScaleFactor: scale ? parseFloat(scale) : undefined,
                }
            }

            if (testType === 'html') {
                body.html = content
            } else {
                body.file = content
                body.file_type = 'auto'
            }

            const endpoint = testType === 'html' ? '/render' : '/screenshot'
            const startTime = Date.now()
            const res = await noAuthFetch<string | string[]>(endpoint, {
                method: 'POST',
                body: JSON.stringify(body),
            })
            const duration = Date.now() - startTime

            if (res.code === 0 && res.data) {
                const imgData = Array.isArray(res.data) ? res.data[0] : res.data
                setResult(imgData)
                setRenderTime(res.time || duration)
            } else {
                setError(res.message || '渲染失败')
            }
        } catch (e) {
            setError((e as Error).message)
            showToast((e as Error).message, 'error')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="grid gap-4 md:grid-cols-2 md:gap-6 md:h-[calc(100vh-136px)] md:min-h-[560px]">
            {/* Left Panel - Parameters */}
            <section className="card flex flex-col overflow-hidden">
                <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
                    <Type size={16} className="text-ink-3" />
                    <h3 className="text-[14px] font-semibold text-ink">测试参数</h3>
                </div>

                <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto p-4 md:p-5">
                    {/* Type Select */}
                    <div>
                        <label className="label">渲染类型</label>
                        <select
                            value={testType}
                            onChange={(e) => handleTypeChange(e.target.value as 'html' | 'url')}
                            className="input-field"
                        >
                            <option value="html">HTML 字符串</option>
                            <option value="url">URL 地址</option>
                        </select>
                    </div>

                    {/* Preset URLs (only for URL type) */}
                    {testType === 'url' && (
                        <div>
                            <label className="label flex items-center gap-1.5">
                                <Globe size={13} />
                                快速测试
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {presetUrls.map((preset) => (
                                    <button
                                        key={preset.url}
                                        onClick={() => setContent(preset.url)}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        {preset.label}
                                    </button>
                                ))}
                            </div>
                            <p className="hint">点击按钮快速填充 URL，可用于测试代理是否生效</p>
                        </div>
                    )}

                    {/* Content */}
                    <div>
                        <label className="label">内容</label>
                        <textarea
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            className="input-field h-auto min-h-[180px] resize-y p-3 font-mono text-[12px] leading-relaxed md:min-h-[220px]"
                            placeholder={testType === 'html' ? '输入 HTML 代码...' : '输入 URL (例如 https://example.com)...'}
                        />
                    </div>

                    {/* Template Data (only for HTML) */}
                    {testType === 'html' && (
                        <div>
                            <label className="label">模板数据 (JSON)</label>
                            <input
                                value={templateData}
                                onChange={(e) => setTemplateData(e.target.value)}
                                className="input-field font-mono text-[12px]"
                                placeholder='{"time": "2024-01-01"}'
                            />
                        </div>
                    )}

                    {/* Advanced Options */}
                    <div className="overflow-hidden rounded-control border border-line">
                        <button
                            type="button"
                            onClick={() => setShowAdvanced(!showAdvanced)}
                            className="flex w-full cursor-pointer items-center justify-between bg-muted px-4 py-2.5 text-left transition-colors duration-100 hover:bg-line/40"
                        >
                            <span className="text-[12px] font-medium text-ink-2">高级选项</span>
                            <ChevronDown
                                size={15}
                                className={`text-ink-3 transition-transform duration-150 ${showAdvanced ? 'rotate-180' : ''}`}
                            />
                        </button>

                        {showAdvanced && (
                            <div className="space-y-4 border-t border-line p-4">
                                <div className="grid grid-cols-3 gap-3">
                                    <div>
                                        <label className="mb-1.5 block text-[12px] text-ink-3">宽度</label>
                                        <input
                                            type="number"
                                            value={width}
                                            onChange={(e) => setWidth(e.target.value)}
                                            className="input-field h-9 min-h-0 px-2.5 py-0 text-[12px]"
                                            placeholder="1280"
                                        />
                                    </div>
                                    <div>
                                        <label className="mb-1.5 block text-[12px] text-ink-3">高度</label>
                                        <input
                                            type="number"
                                            value={height}
                                            onChange={(e) => setHeight(e.target.value)}
                                            className="input-field h-9 min-h-0 px-2.5 py-0 text-[12px]"
                                            placeholder="800"
                                        />
                                    </div>
                                    <div>
                                        <label className="mb-1.5 block text-[12px] text-ink-3">缩放</label>
                                        <input
                                            type="number"
                                            value={scale}
                                            onChange={(e) => setScale(e.target.value)}
                                            className="input-field h-9 min-h-0 px-2.5 py-0 text-[12px]"
                                            placeholder="2"
                                            step="0.5"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="mb-1.5 block text-[12px] text-ink-3">选择器</label>
                                        <input
                                            value={selector}
                                            onChange={(e) => setSelector(e.target.value)}
                                            className="input-field h-9 min-h-0 px-2.5 py-0 font-mono text-[12px]"
                                            placeholder="body"
                                        />
                                    </div>
                                    <div>
                                        <label className="mb-1.5 block text-[12px] text-ink-3">等待元素</label>
                                        <input
                                            value={waitSelector}
                                            onChange={(e) => setWaitSelector(e.target.value)}
                                            className="input-field h-9 min-h-0 px-2.5 py-0 font-mono text-[12px]"
                                            placeholder="#app"
                                        />
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                    <label htmlFor="omitBg" className="flex cursor-pointer items-center gap-2 text-[12px] text-ink-2">
                                        <input
                                            type="checkbox"
                                            id="omitBg"
                                            checked={omitBg}
                                            onChange={(e) => setOmitBg(e.target.checked)}
                                            className="h-4 w-4 rounded border-line-strong text-primary accent-[rgb(var(--c-primary))]"
                                        />
                                        透明背景
                                    </label>
                                    <div className="flex items-center gap-2">
                                        <label className="text-[12px] text-ink-3">延迟 (ms)</label>
                                        <input
                                            type="number"
                                            value={delay}
                                            onChange={(e) => setDelay(e.target.value)}
                                            className="input-field h-9 min-h-0 w-20 px-2.5 py-0 text-[12px]"
                                            placeholder="0"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Run Button */}
                <div className="border-t border-line px-4 py-3.5 md:px-5">
                    <button
                        onClick={runTest}
                        disabled={loading}
                        className="btn btn-primary btn-lg w-full"
                    >
                        {loading ? <Loader2 size={16} className="animate-spin" /> : <Play size={15} />}
                        {loading ? '渲染中…' : '执行渲染'}
                    </button>
                </div>
            </section>

            {/* Right Panel - Result */}
            <section className="card flex h-[56vh] min-h-[320px] flex-col overflow-hidden md:h-full md:min-h-0">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                    <h3 className="text-[14px] font-semibold text-ink">结果预览</h3>
                    {renderTime !== null && (
                        <span className="badge badge-neutral tabular">耗时 {renderTime} ms</span>
                    )}
                </div>

                <div className="custom-scrollbar flex flex-1 flex-col items-center justify-center overflow-auto bg-canvas p-4 md:p-5">
                    {loading ? (
                        <div className="flex flex-col items-center gap-3 text-ink-3">
                            <Loader2 size={22} className="animate-spin text-primary" />
                            <span className="text-[13px]">渲染中…</span>
                        </div>
                    ) : error ? (
                        <div className="flex max-w-full items-start gap-2 rounded-control border border-danger/20 bg-danger-soft px-3.5 py-3 text-[13px] text-danger">
                            <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                            <span className="break-words">{error}</span>
                        </div>
                    ) : result ? (
                        <div className="flex max-h-full w-full flex-col items-center overflow-auto p-1">
                            <img
                                src={`data:image/png;base64,${result}`}
                                alt="Render Result"
                                className="h-auto max-w-full rounded-control border border-line bg-white shadow-card"
                            />
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-2 text-ink-3">
                            <ImageIcon size={22} />
                            <span className="text-[13px]">等待渲染</span>
                        </div>
                    )}
                </div>
            </section>
        </div>
    )
}
