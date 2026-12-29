import {useState, useEffect, useCallback, useRef} from 'react'
import {
    Globe,
    Image,
    Settings as SettingsIcon,
    AlertCircle,
    Info,
    Monitor,
    Server,
    Lock,
    RefreshCw,
    ExternalLink,
    Smartphone,
} from 'lucide-react'
import {authFetch} from '../utils/api'
import {showToast} from '../hooks/useToast'
import type {PluginConfig, BrowserEnvironment, InstalledBrowser} from '../types'

// 默认浏览器启动参数（与后端 DEFAULT_BROWSER_CONFIG.args 保持一致）
const defaultBrowserArgs = [
    '--window-size=800,600',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--no-zygote',
    '--disable-extensions',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-crash-reporter',
    '--disable-translate',
    '--disable-notifications',
    '--disable-device-discovery-notifications',
    '--disable-accelerated-2d-canvas',
]

const defaultSettings = {
    browserId: 'auto' as 'auto' | 'chrome' | 'edge' | 'chromium',
    maxPages: 10,
    lockTimeout: 30000,
    executablePath: '',
    browserWSEndpoint: '',
    browserArgs: defaultBrowserArgs.join(', '),
    headless: true,
    debug: false,
    autoStart: true,
    defaultWidth: 800,
    defaultHeight: 600,
    defaultScale: 1,
    proxyServer: '',
    proxyUsername: '',
    proxyPassword: '',
    proxyBypassList: '',
}

function getInitialConfig() {
    return {
        browserId: defaultSettings.browserId,
        maxPages: defaultSettings.maxPages,
        lockTimeout: defaultSettings.lockTimeout,
        executablePath: '',
        browserWSEndpoint: '',
        browserArgs: '',
        headless: true,
        defaultWidth: defaultSettings.defaultWidth,
        defaultHeight: defaultSettings.defaultHeight,
        defaultScale: defaultSettings.defaultScale,
        debug: false,
        autoStart: true,
        proxyServer: '',
        proxyUsername: '',
        proxyPassword: '',
        proxyBypassList: '',
    }
}

function getResetConfig() {
    return {
        ...getInitialConfig(),
        autoStart: defaultSettings.autoStart,
    }
}

/** args 数组 → 输入框文本：兼容旧配置里 --window-size=800 / 600 被拆成两项的情况 */
function argsToText(args: string[]): string {
    const parts: string[] = []
    for (const raw of args || []) {
        const arg = String(raw || '').trim()
        if (!arg) continue
        if (arg.startsWith('-')) parts.push(arg)
        else if (parts.length) parts[parts.length - 1] += ' ' + arg
        else parts.push(arg)
    }
    return parts
        .map((p) => p.replace(/^(--window-size=)(\d+)\s+(\d+)$/, '$1$2,$3'))
        .join(', ')
}

/** 输入框文本 → args 数组：只在下一个 "--" 参数前分逗号，避免拆坏 --window-size=800,600 */
function textToArgs(text: string): string[] {
    return (text || '')
        .split(/,\s*(?=--)|[\r\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
}

function platformLabel(env: BrowserEnvironment | null): string {
    if (!env) return ''
    if (env.platform === 'win32') return 'Windows'
    if (env.platform === 'darwin') return 'macOS'
    if (env.platform === 'android') return 'Android / Termux'
    return env.platform || 'Linux'
}

function installPhaseLabel(phase?: string): string {
    switch (phase) {
        case 'resolving': return '解析下载地址'
        case 'downloading': return '下载中'
        case 'extracting': return '解压中'
        case 'deps': return '安装运行依赖'
        case 'verifying': return '校验中'
        case 'done': return '安装完成'
        case 'error': return '安装失败'
        default: return '准备中'
    }
}

function browserBadgeText(type: string): string {
    if (type === 'chrome') return 'C'
    if (type === 'edge') return 'E'
    if (type === 'brave') return 'B'
    return 'Cr'
}

function BrowserRow({
    browser,
    actionLabel,
    onAction,
}: {
    browser: InstalledBrowser
    actionLabel?: string
    onAction?: () => void
}) {
    return (
        <div className="flex flex-col gap-3 rounded-control border border-line bg-muted px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control border border-line bg-surface text-[12px] font-semibold text-ink">
                    {browserBadgeText(browser.type)}
                </div>
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium capitalize text-ink">{browser.type}</span>
                        {browser.managed && (
                            <span className="badge badge-primary">咔咔珂托管</span>
                        )}
                        {browser.channel !== 'stable' && (
                            <span className="badge badge-neutral uppercase">
                                {browser.channel}
                            </span>
                        )}
                    </div>
                    <div className="mt-1 truncate font-mono text-[12px] text-ink-3" title={browser.executablePath}>
                        {browser.executablePath}
                    </div>
                </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-3 self-end sm:self-auto">
                {browser.version && <span className="tabular text-[12px] text-ink-3">{browser.version}</span>}
                {actionLabel && onAction && (
                    <button onClick={onAction} className="btn btn-secondary btn-sm">
                        {actionLabel}
                    </button>
                )}
            </div>
        </div>
    )
}

export default function SettingsPage() {
    const [config, setConfig] = useState(getInitialConfig())
    const [env, setEnv] = useState<BrowserEnvironment | null>(null)
    const [showResetConfirm, setShowResetConfirm] = useState(false)
    const [installingId, setInstallingId] = useState<'chrome' | 'edge' | 'chromium' | null>(null)
    const [installJob, setInstallJob] = useState<{ phase: string; percent: number; message: string } | null>(null)
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const installTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const loadedRef = useRef(false)
    const dirtyRef = useRef(false)

    const stopInstallPolling = () => {
        if (installTimerRef.current) {
            clearTimeout(installTimerRef.current)
            installTimerRef.current = null
        }
    }

    useEffect(() => () => stopInstallPolling(), [])

    const loadEnvironment = useCallback(async () => {
        try {
            const data = await authFetch<BrowserEnvironment>('/environment')
            if (data.code === 0 && data.data) setEnv(data.data)
        } catch (e) {
            console.error('Failed to load browser environment:', e)
        }
    }, [])

    const loadSettings = useCallback(async () => {
        try {
            const data = await authFetch<PluginConfig>('/config')
            if (data.code === 0 && data.data) {
                const cfg = data.data
                setConfig({
                    browserId: cfg.browser?.browserId || 'auto',
                    maxPages: cfg.browser?.maxPages || defaultSettings.maxPages,
                    lockTimeout: cfg.browser?.timeout || defaultSettings.lockTimeout,
                    executablePath: cfg.browser?.executablePath || '',
                    browserWSEndpoint: cfg.browser?.browserWSEndpoint || '',
                    browserArgs: argsToText(cfg.browser?.args || []),
                    headless: cfg.browser?.headless !== false,
                    defaultWidth: cfg.browser?.defaultViewportWidth || defaultSettings.defaultWidth,
                    defaultHeight: cfg.browser?.defaultViewportHeight || defaultSettings.defaultHeight,
                    defaultScale: cfg.browser?.deviceScaleFactor || defaultSettings.defaultScale,
                    debug: cfg.debug || false,
                    autoStart: cfg.enabled !== false,
                    proxyServer: cfg.browser?.proxy?.server || '',
                    proxyUsername: cfg.browser?.proxy?.username || '',
                    proxyPassword: cfg.browser?.proxy?.password || '',
                    proxyBypassList: cfg.browser?.proxy?.bypassList || '',
                })
            }
        } catch (e) {
            showToast('加载配置失败: ' + (e as Error).message, 'error')
        } finally {
            loadedRef.current = true
        }
    }, [])

    useEffect(() => {
        void loadSettings()
        void loadEnvironment()
    }, [loadSettings, loadEnvironment])

    const buildConfigPayload = useCallback(() => ({
        enabled: config.autoStart,
        debug: config.debug,
        browser: {
            browserId: config.browserId,
            maxPages: config.maxPages,
            timeout: config.lockTimeout,
            headless: config.headless,
            executablePath: config.executablePath.trim(),
            browserWSEndpoint: config.browserWSEndpoint.trim(),
            args: textToArgs(config.browserArgs),
            defaultViewportWidth: config.defaultWidth,
            defaultViewportHeight: config.defaultHeight,
            deviceScaleFactor: config.defaultScale,
            // 始终提交完整对象，留空即清除旧代理配置
            proxy: {
                server: config.proxyServer.trim(),
                username: config.proxyUsername || undefined,
                password: config.proxyPassword || undefined,
                bypassList: config.proxyBypassList || undefined,
            },
        },
    }), [config])

    const saveSettings = useCallback(async (showSuccess = false) => {
        if (!loadedRef.current) return
        try {
            await authFetch('/config', {
                method: 'POST',
                body: JSON.stringify(buildConfigPayload()),
            })
            if (showSuccess) showToast('配置已保存', 'success')
        } catch (e) {
            showToast('保存失败: ' + (e as Error).message, 'error')
        }
    }, [buildConfigPayload])

    const updateConfig = <K extends keyof typeof config>(key: K, value: typeof config[K]) => {
        dirtyRef.current = true
        setConfig((prev) => ({...prev, [key]: value}))
    }

    // 配置变化自动保存（拖动输入框时防抖）
    useEffect(() => {
        if (!loadedRef.current || !dirtyRef.current) return
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(() => {
            dirtyRef.current = false
            void saveSettings(false)
        }, 800)
    }, [config, saveSettings])

    const handleResetClick = async () => {
        if (!showResetConfirm) {
            setShowResetConfirm(true)
            setTimeout(() => setShowResetConfirm(false), 3000)
            return
        }
        setShowResetConfirm(false)
        const newConfig = getResetConfig()
        dirtyRef.current = false
        setConfig(newConfig)
        try {
            await authFetch('/config', {
                method: 'POST',
                body: JSON.stringify({
                    enabled: newConfig.autoStart,
                    debug: false,
                    browser: {
                        browserId: 'auto',
                        maxPages: newConfig.maxPages,
                        timeout: newConfig.lockTimeout,
                        executablePath: '',
                        browserWSEndpoint: '',
                        args: [],
                        headless: true,
                        defaultViewportWidth: newConfig.defaultWidth,
                        defaultViewportHeight: newConfig.defaultHeight,
                        deviceScaleFactor: newConfig.defaultScale,
                        proxy: {server: ''},
                    },
                }),
            })
            showToast('已恢复默认配置', 'success')
        } catch (e) {
            showToast('恢复默认配置失败: ' + (e as Error).message, 'error')
        }
    }

    const useKakakeBrowser = (id: 'chrome' | 'edge' | 'chromium') => {
        // 用托管浏览器：指定优先浏览器 + 清空自定义路径（自定义路径优先级更高）
        dirtyRef.current = true
        setConfig((prev) => ({...prev, browserId: id, executablePath: ''}))
        showToast(`已选择咔咔珂托管浏览器：${id}`, 'success')
    }

    const useSystemBrowserPath = (p: string) => {
        dirtyRef.current = true
        setConfig((prev) => ({...prev, executablePath: p}))
        showToast('已填入浏览器路径', 'success')
    }

    // 「立即安装」：走插件内置安装器（不依赖宿主的 /api/browser/install，旧版咔咔珂缺 unzip 也能装）。
    // 下载 Chrome for Testing 官方包并解压到咔咔珂托管目录 data/runtime-deps/browsers/<id>，与咔咔珂共用。
    const installManaged = async (browserId: 'chrome' | 'edge' | 'chromium') => {
        if (installingId || env?.isAndroid) return;
        const startedAt = Date.now();
        const label = browserId === 'chrome' ? 'Chrome' : browserId === 'chromium' ? 'Chromium' : 'Edge';
        setInstallingId(browserId);
        setInstallJob({ phase: 'resolving', percent: 0, message: '正在启动安装…' });

        try {
            const res = await authFetch('/browser/install', {
                method: 'POST',
                body: JSON.stringify({ browserId }),
            });
            if (res.code !== 0) throw new Error(res.message || '启动安装失败');
        } catch (e) {
            setInstallingId(null);
            setInstallJob(null);
            const msg = e instanceof Error ? e.message : String(e);
            showToast(`启动安装失败：${msg}`, 'error');
            return;
        }

        const finish = async (ok: boolean, message: string) => {
            stopInstallPolling();
            setInstallingId(null);
            setInstallJob(null);
            showToast(message, ok ? 'success' : 'error');
            if (!ok) {
                void loadEnvironment();
                return;
            }
            await loadEnvironment();
            // 自动重启插件浏览器，让新安装的托管浏览器立即生效（auto 优先托管 Chrome → Chromium）
            try {
                const r = await authFetch('/browser/restart', { method: 'POST' });
                if (r.code === 0) showToast('已切换到新安装的浏览器', 'success');
            } catch {
                showToast('安装完成；如未切换请到仪表盘点击「重启」', 'info');
            }
        };

        const poll = async () => {
            try {
                const res = await authFetch<any>('/browser/install/status');
                const job = res.data || {};
                const jobStartedAt = job.startedAt ? new Date(job.startedAt).getTime() : 0;
                // 忽略开始安装前遗留的旧任务状态
                const stale = jobStartedAt > 0 && jobStartedAt < startedAt - 1500;

                if (!stale && job.phase && job.phase !== 'idle') {
                    if (job.browserId === browserId || !job.browserId) {
                        setInstallJob({
                            phase: job.phase,
                            percent: Number(job.percent) || 0,
                            message: job.message || '',
                        });
                        if (job.phase === 'done') {
                            await finish(true, `${label} 安装完成`);
                            return;
                        }
                        if (job.phase === 'error') {
                            await finish(false, job.error || job.message || `${label} 安装失败`);
                            return;
                        }
                    } else if (!['done', 'error'].includes(job.phase)) {
                        setInstallJob({
                            phase: job.phase,
                            percent: Number(job.percent) || 0,
                            message: job.message || '',
                        });
                    }
                }
                installTimerRef.current = setTimeout(() => { void poll(); }, 900);
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                if (msg.includes('401') || msg.includes('Unauthorized')) {
                    await finish(false, '未登录或登录已失效，请从咔咔珂控制台打开本页面');
                    return;
                }
                // 网络抖动等临时失败：继续轮询
                installTimerRef.current = setTimeout(() => { void poll(); }, 1500);
            }
        };

        installTimerRef.current = setTimeout(() => { void poll(); }, 500);
    }

    const renderToolsLink = env?.renderToolsPath || '/render-tools'
    const systemBrowsers = (env?.systemBrowsers || []).filter((b) => !b.managed)

    return (
        <div className="mx-auto max-w-[960px] space-y-4 pb-4 md:space-y-6">
            {/* 浏览器环境 */}
            <section className="card card-pad">
                <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                            <Monitor size={18} />
                        </span>
                        <div>
                            <h3 className="text-[15px] font-semibold text-ink">浏览器环境</h3>
                            <p className="mt-0.5 text-[12px] text-ink-3">
                                {platformLabel(env)}{env?.arch ? ` (${env.arch})` : ''} · 浏览器由咔咔珂统一安装与管理
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            onClick={() => { void loadEnvironment(); showToast('已重新检测浏览器环境', 'info') }}
                            className="btn btn-secondary btn-sm"
                        >
                            <RefreshCw size={13} />
                            重新检测
                        </button>
                        {!env?.isAndroid && (
                            <a
                                href={renderToolsLink}
                                target="_top"
                                className="btn btn-soft-primary btn-sm no-underline"
                            >
                                <ExternalLink size={13} />
                                咔咔珂渲染工具
                            </a>
                        )}
                    </div>
                </header>

                {/* 当前连接状态 */}
                <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-control border border-line bg-muted px-4 py-3 text-[12px] text-ink-2">
                    <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${env?.active?.connected ? 'bg-success' : 'bg-danger'}`} />
                        <span className="font-medium text-ink">{env?.active?.connected ? '浏览器已连接' : '浏览器未连接'}</span>
                    </span>
                    <span>提供方：{env?.active?.providerLabel || env?.active?.provider || '—（首次渲染时自动连接）'}</span>
                    {env?.active?.cdpUrl && <span className="font-mono">CDP：{env.active.cdpUrl}</span>}
                    {env?.active?.version && <span>版本：{env.active.version}</span>}
                </div>

                {/* 说明 */}
                <div className="mb-5 flex gap-2.5 rounded-control border border-info/20 bg-info-soft px-4 py-3 text-[12.5px] leading-relaxed text-info">
                    <Info size={15} className="mt-0.5 flex-shrink-0" />
                    <div className="space-y-1">
                        {env?.isAndroid ? (
                            <p>
                                当前为 Android 环境：使用咔咔珂内置的系统 WebView（CDP 桥接）作为渲染引擎，不需要安装桌面 Chrome。
                                渲染时共用控制台 WebView 并串行执行，结束后恢复页面；频繁渲染建议在下方填写远程浏览器地址。
                            </p>
                        ) : (
                            <>
                                <p>
                                    本插件<strong>内置浏览器安装器</strong>：点「立即安装」会下载 Chrome for Testing 官方包，
                                    解压到与咔咔珂相同的托管目录（不依赖系统 unzip / PowerShell，旧版咔咔珂同样可用）。
                                    Chrome / Chromium 也可继续在咔咔珂控制台「渲染工具 → 浏览器环境」中管理，插件会自动复用。
                                </p>
                                <p>
                                    <strong>Edge 不在咔咔珂托管范围</strong>（微软官方只提供需管理员权限的系统安装包，咔咔珂无法托管下载）：
                                    本插件只使用系统已安装的 Edge，可在下方系统浏览器列表中直接填入。
                                </p>
                            </>
                        )}
                    </div>
                </div>

                {env?.isAndroid ? (
                    <div className="flex items-start gap-3 rounded-control border border-line bg-muted px-4 py-4">
                        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control border border-line bg-surface text-primary">
                            <Smartphone size={16} />
                        </span>
                        <div>
                            <div className="text-[13px] font-medium text-ink">Android 系统 WebView（CDP 桥接）</div>
                            <p className="mt-1 text-[12px] leading-relaxed text-ink-3">
                                咔咔珂 Android 版不提供渲染工具，也不下载桌面 Chrome；应用启动时会自动把系统 WebView 的 CDP 桥接到 127.0.0.1:9333，
                                本插件直接复用系统 WebView 渲染，无需安装浏览器。若需要更高并发或独立实例，请在下方填写远程浏览器地址。
                            </p>
                        </div>
                    </div>
                ) : (
                    <>
                {/* 托管浏览器 */}
                <div className="mb-5">
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
                        <h4 className="text-[13px] font-semibold text-ink">咔咔珂托管浏览器</h4>
                        <span className="text-[12px] text-ink-3">仅 Chrome / Chromium 支持托管下载</span>
                    </div>
                    <div className="space-y-2">
                        {(env?.kakakeBrowsers || []).map((b) => (
                            <div
                                key={b.id}
                                className="flex flex-col gap-3 rounded-control border border-line bg-muted px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                                <div className="flex min-w-0 items-center gap-3">
                                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control border border-line bg-surface text-[12px] font-semibold text-ink">
                                        {browserBadgeText(b.id)}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-[13.5px] font-medium text-ink">{b.label}</span>
                                            {b.installed ? (
                                                <span className="badge badge-success">已安装</span>
                                            ) : (
                                                <span className="badge badge-neutral">未安装</span>
                                            )}
                                            <span className="text-[12px] text-ink-3">
                                                {b.setting.mode === 'always' ? '常驻' : b.setting.mode === 'plugin' ? '插件模式' : '用完即停'} · 端口 {b.setting.port}
                                            </span>
                                        </div>
                                        <div className="mt-1 truncate font-mono text-[12px] text-ink-3" title={b.executablePath || undefined}>
                                            {b.installed && b.executablePath
                                                ? b.executablePath
                                                : env?.isAndroid
                                                    ? 'Android 使用系统 WebView，无需安装'
                                                    : '未安装 · 可点「立即安装」或前往咔咔珂「渲染工具」'}
                                        </div>
                                        {installingId === b.id && installJob && (
                                            <div className="mt-2">
                                                <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px] text-primary">
                                                    <span className="truncate">
                                                        {installPhaseLabel(installJob.phase)}
                                                        {installJob.message ? ` · ${installJob.message}` : ''}
                                                    </span>
                                                    <span className="tabular flex-shrink-0 font-mono">{Math.round(installJob.percent)}%</span>
                                                </div>
                                                <div className="h-1.5 overflow-hidden rounded-pill bg-line">
                                                    <div
                                                        className="h-full rounded-pill bg-primary transition-all duration-300"
                                                        style={{ width: `${Math.max(3, Math.min(100, installJob.percent))}%` }}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
                                    {b.installed ? (
                                        <button
                                            onClick={() => useKakakeBrowser(b.id)}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            设为优先
                                        </button>
                                    ) : env?.isAndroid ? (
                                        <span className="text-[12px] text-ink-3">使用系统 WebView</span>
                                    ) : (
                                        <>
                                            <button
                                                onClick={() => { void installManaged(b.id) }}
                                                disabled={!!installingId}
                                                className="btn btn-primary btn-sm"
                                            >
                                                {installingId === b.id ? '安装中…' : '立即安装'}
                                            </button>
                                            <a
                                                href={renderToolsLink}
                                                target="_top"
                                                className="btn btn-secondary btn-sm no-underline"
                                            >
                                                咔咔珂安装
                                            </a>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                        {!env && (
                            <div className="rounded-control border border-dashed border-line px-4 py-4 text-center text-[12px] text-ink-3">
                                正在检测浏览器环境…
                            </div>
                        )}
                    </div>
                </div>

                {/* 系统浏览器 */}
                <div>
                    <div className="mb-2 flex items-center gap-2">
                        <Server size={14} className="text-ink-3" />
                        <h4 className="text-[13px] font-semibold text-ink">系统已安装浏览器</h4>
                        <span className="text-[12px] text-ink-3">自动探测</span>
                    </div>
                    {systemBrowsers.length > 0 ? (
                        <div className="space-y-2">
                            {systemBrowsers.map((b, index) => (
                                <BrowserRow
                                    key={`${b.executablePath}-${index}`}
                                    browser={b}
                                    actionLabel="填入路径"
                                    onAction={() => useSystemBrowserPath(b.executablePath)}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="rounded-control border border-dashed border-line px-4 py-4 text-center text-[12px] text-ink-3">
                            未探测到系统浏览器。请到咔咔珂「渲染工具」安装托管浏览器，或在下方手动填写浏览器路径 / 远程浏览器地址。
                        </div>
                    )}
                </div>
                    </>
                )}
            </section>

            {/* 浏览器设置 */}
            <section className="card card-pad">
                <header className="mb-5 flex items-start gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                        <Globe size={18} />
                    </span>
                    <div>
                        <h3 className="text-[15px] font-semibold text-ink">浏览器设置</h3>
                        <p className="mt-0.5 text-[12px] text-ink-3">Puppeteer 实例与连接配置</p>
                    </div>
                </header>

                <div className="space-y-5">
                    <div>
                        <label className="label">优先浏览器</label>
                        <select
                            value={config.browserId}
                            onChange={(e) => updateConfig('browserId', e.target.value as typeof config.browserId)}
                            className="input-field"
                        >
                            <option value="auto">自动（咔咔珂托管 Chrome / Chromium → 系统 Chrome / Edge / Chromium）</option>
                            <option value="chrome">Chrome（咔咔珂托管优先，其次系统 Chrome）</option>
                            <option value="chromium">Chromium（咔咔珂托管优先，其次系统 Chromium）</option>
                            <option value="edge">Edge（仅系统已安装）</option>
                        </select>
                        <p className="hint">仅在未填写自定义路径与远程地址时生效；Edge 无法由咔咔珂托管安装，只能使用系统已安装版本</p>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                        <div>
                            <label className="label">最大页面数</label>
                            <input
                                type="number"
                                value={config.maxPages}
                                onChange={(e) => updateConfig('maxPages', parseInt(e.target.value) || 1)}
                                className="input-field"
                                placeholder="10"
                                min={1}
                                max={50}
                            />
                            <p className="hint">同时打开的页面上限，超过将排队等待</p>
                        </div>
                        <div>
                            <label className="label">超时时间 (ms)</label>
                            <input
                                type="number"
                                value={config.lockTimeout}
                                onChange={(e) => updateConfig('lockTimeout', parseInt(e.target.value) || 5000)}
                                className="input-field"
                                placeholder="30000"
                                step={1000}
                            />
                            <p className="hint">截图任务最大执行时间</p>
                        </div>
                    </div>

                    <div>
                        <label className="label">自定义浏览器路径</label>
                        <input
                            type="text"
                            value={config.executablePath}
                            onChange={(e) => updateConfig('executablePath', e.target.value)}
                            className="input-field font-mono text-[12.5px]"
                            placeholder="留空自动探测咔咔珂托管浏览器 / 系统浏览器"
                        />
                        <p className="hint">优先级高于自动探测；点击上方系统浏览器的「填入路径」可快速选择</p>
                    </div>

                    <div>
                        <label className="label">远程浏览器地址 (WebSocket)</label>
                        <input
                            type="text"
                            value={config.browserWSEndpoint}
                            onChange={(e) => updateConfig('browserWSEndpoint', e.target.value)}
                            className="input-field font-mono text-[12.5px]"
                            placeholder="ws://chrome:3000 或 ws://localhost:9222/devtools/browser/..."
                        />
                        <p className="hint">优先级最高；设置后将忽略本地浏览器（适合 Docker / 远程浏览器 / Android 设备）</p>
                    </div>

                    <div>
                        <label className="label">启动参数</label>
                        <input
                            type="text"
                            value={config.browserArgs}
                            onChange={(e) => updateConfig('browserArgs', e.target.value)}
                            className="input-field font-mono text-[12.5px]"
                            placeholder="--no-sandbox,--disable-setuid-sandbox"
                        />
                        <p className="hint">多个参数用逗号分隔（只在下一个 -- 前分逗号，不会拆坏 --window-size=800,600）；留空使用默认参数。咔咔珂托管浏览器的额外参数由咔咔珂渲染工具管理</p>
                    </div>

                    {/* 代理 */}
                    <div className="mt-6 border-t border-line pt-5">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                            <Lock size={14} className="text-ink-3" />
                            <h4 className="text-[13px] font-semibold text-ink">代理服务器</h4>
                            <span className="badge badge-neutral">仅插件自行拉起浏览器时生效</span>
                        </div>
                        <p className="mb-4 text-[12px] leading-relaxed text-ink-3">
                            适用于自定义路径、系统浏览器，以及本插件自动拉起托管浏览器的场景。
                            咔咔珂托管浏览器已在运行时（CDP 复用）、远程浏览器和 Android WebView 无法注入代理参数；
                            需要给托管实例配代理时，请在代理软件中按端口 / 进程接管。
                        </p>
                        <div className="space-y-4">
                            <div>
                                <label className="label">代理服务器地址</label>
                                <input
                                    type="text"
                                    value={config.proxyServer}
                                    onChange={(e) => updateConfig('proxyServer', e.target.value)}
                                    className="input-field font-mono text-[12.5px]"
                                    placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div>
                                    <label className="label">代理用户名</label>
                                    <input
                                        type="text"
                                        value={config.proxyUsername}
                                        onChange={(e) => updateConfig('proxyUsername', e.target.value)}
                                        className="input-field font-mono text-[12.5px]"
                                        placeholder="可选"
                                    />
                                </div>
                                <div>
                                    <label className="label">代理密码</label>
                                    <input
                                        type="password"
                                        value={config.proxyPassword}
                                        onChange={(e) => updateConfig('proxyPassword', e.target.value)}
                                        className="input-field font-mono text-[12.5px]"
                                        placeholder="可选"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="label">Bypass 列表</label>
                                <input
                                    type="text"
                                    value={config.proxyBypassList}
                                    onChange={(e) => updateConfig('proxyBypassList', e.target.value)}
                                    className="input-field font-mono text-[12.5px]"
                                    placeholder="localhost;127.0.0.1;*.local"
                                />
                                <p className="hint">多个规则用分号或逗号分隔，支持 *.local 这类通配；留空表示全部走代理</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-start justify-between gap-4 rounded-control border border-line bg-muted px-4 py-3">
                        <div>
                            <div className="text-[13px] font-medium text-ink">无头模式</div>
                            <div className="mt-0.5 text-[12px] leading-relaxed text-ink-3">自定义路径 / 系统浏览器启动时隐藏窗口；咔咔珂托管浏览器遵循渲染工具设置</div>
                        </div>
                        <label className="toggle-switch mt-0.5 flex-shrink-0">
                            <input
                                type="checkbox"
                                checked={config.headless}
                                onChange={(e) => updateConfig('headless', e.target.checked)}
                            />
                            <div className="slider"></div>
                        </label>
                    </div>
                </div>
            </section>

            {/* 渲染默认值 */}
            <section className="card card-pad">
                <header className="mb-5 flex items-start gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                        <Image size={18} />
                    </span>
                    <div>
                        <h3 className="text-[15px] font-semibold text-ink">渲染默认值</h3>
                        <p className="mt-0.5 text-[12px] text-ink-3">截图渲染的默认参数</p>
                    </div>
                </header>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
                    <div>
                        <label className="label">默认宽度</label>
                        <input
                            type="number"
                            value={config.defaultWidth}
                            onChange={(e) => updateConfig('defaultWidth', parseInt(e.target.value) || 800)}
                            className="input-field"
                            placeholder="800"
                            min={100}
                        />
                    </div>
                    <div>
                        <label className="label">默认高度</label>
                        <input
                            type="number"
                            value={config.defaultHeight}
                            onChange={(e) => updateConfig('defaultHeight', parseInt(e.target.value) || 600)}
                            className="input-field"
                            placeholder="600"
                            min={100}
                        />
                    </div>
                    <div>
                        <label className="label">设备缩放</label>
                        <input
                            type="number"
                            value={config.defaultScale}
                            onChange={(e) => updateConfig('defaultScale', parseFloat(e.target.value) || 1)}
                            className="input-field"
                            placeholder="1"
                            min={0.5}
                            max={4}
                            step={0.5}
                        />
                    </div>
                </div>
            </section>

            {/* 其他设置 */}
            <section className="card card-pad">
                <header className="mb-5 flex items-start gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                        <SettingsIcon size={18} />
                    </span>
                    <div>
                        <h3 className="text-[15px] font-semibold text-ink">其他设置</h3>
                        <p className="mt-0.5 text-[12px] text-ink-3">调试与高级选项</p>
                    </div>
                </header>
                <div className="space-y-2">
                    <div className="flex items-start justify-between gap-4 rounded-control border border-line bg-muted px-4 py-3">
                        <div>
                            <div className="text-[13px] font-medium text-ink">调试模式</div>
                            <div className="mt-0.5 text-[12px] text-ink-3">启用后输出详细日志到咔咔珂「日志」页</div>
                        </div>
                        <label className="toggle-switch mt-0.5 flex-shrink-0">
                            <input
                                type="checkbox"
                                checked={config.debug}
                                onChange={(e) => updateConfig('debug', e.target.checked)}
                            />
                            <div className="slider"></div>
                        </label>
                    </div>
                    <div className="flex items-start justify-between gap-4 rounded-control border border-line bg-muted px-4 py-3">
                        <div>
                            <div className="text-[13px] font-medium text-ink">启用渲染服务</div>
                            <div className="mt-0.5 text-[12px] text-ink-3">插件加载时自动尝试连接浏览器；关闭后渲染接口不可用</div>
                        </div>
                        <label className="toggle-switch mt-0.5 flex-shrink-0">
                            <input
                                type="checkbox"
                                checked={config.autoStart}
                                onChange={(e) => updateConfig('autoStart', e.target.checked)}
                            />
                            <div className="slider"></div>
                        </label>
                    </div>
                    <div className="flex items-start justify-between gap-4 rounded-control border border-line bg-muted px-4 py-3">
                        <div>
                            <div className="text-[13px] font-medium text-ink">重置配置</div>
                            <div className="mt-0.5 text-[12px] text-ink-3">恢复所有设置为默认值</div>
                        </div>
                        <button
                            onClick={handleResetClick}
                            className={`btn btn-sm flex-shrink-0 ${showResetConfirm
                                ? 'bg-danger text-surface hover:bg-danger/90'
                                : 'btn-soft-danger'
                            }`}
                            title="恢复所有设置为默认值"
                        >
                            <AlertCircle size={13} />
                            {showResetConfirm ? '再次点击确认' : '重置配置'}
                        </button>
                    </div>
                </div>
            </section>
        </div>
    )
}
