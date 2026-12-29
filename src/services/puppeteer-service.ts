/**
 * Puppeteer 渲染服务
 * 浏览器管理、截图核心逻辑
 *
 * 与咔咔珂「渲染工具」的关系：
 * - 浏览器由咔咔珂统一安装（data/runtime-deps/browsers/<id>）并配置（data/browsers.json）；
 * - 若宿主向扩展插件注入了 kakake_api，则优先走 browser_acquire / browser_start 等框架动作；
 * - 否则直接按咔咔珂的托管目录与配置探测、复用（已启动则 CDP 连接）或本地拉起；
 * - 最后回退到系统已安装的 Chrome / Edge / Chromium；Android 上使用系统 WebView CDP 桥接。
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';
import type { Browser, Page } from 'puppeteer-core';
import { pluginState } from '../core/state';
import { DEFAULT_BROWSER_CONFIG } from '../config';
import {
    BROWSER_IDS,
    BROWSER_LABELS,
    isExecutable,
    isAndroidRuntime,
    resolveKakakeDataDir,
    readKakakeSettings,
    detectKakakeBrowsers,
    detectKakakeEnvironment,
    detectSystemBrowsers,
} from './browser-env';
import type {
    ScreenshotOptions,
    RenderResult,
    BrowserStatus,
    BrowserConfig,
    BrowserId,
    BrowserEnvironment,
    Encoding,
    MultiPage,
} from '../types';

/** 浏览器实例 */
let browser: Browser | null = null;

/** 当前打开的页面数（信号量占用数） */
let activeSlots = 0;
/** 等待页面槽位的任务（关闭浏览器时统一 reject，避免渲染请求永久挂起） */
let slotWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

/** 当前浏览器提供方与来源信息 */
let activeProvider: BrowserStatus['provider'] | undefined;
let activeProviderLabel = '';
let activeBrowserId: BrowserId | null = null;
let activeExecutablePath: string | undefined;
let activeCdpUrl: string | undefined;
let activeOwned = false;
/** 当前浏览器实例是否由本插件拉起并实际带上了代理参数（CDP 复用 / 远程连接时无法注入代理） */
let activeProxyApplied = false;
/** 是否通过 kakake_api 调用了 browser_acquire / browser_start（卸载时需归还） */
let usedKakakeApi = false;

/** 单页模式：Android WebView / 不支持新建标签页的浏览器复用已有页面并串行化 */
let sharedPageMode = false;
/** 共享页面的原始地址（用完恢复，避免把宿主的 Android WebView 页面留在截图页） */
let sharedPageOriginalUrl: string | null = null;

/** 重连相关状态（远程浏览器） */
let isReconnecting = false;
let isClosing = false;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY_BASE = 3000;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

/** 健康检查定时器 */
let healthCheckTimer: ReturnType<typeof setInterval> | null = null;
const HEALTH_CHECK_INTERVAL = 30000;

/** 断连防抖 */
let disconnectDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const DISCONNECT_DEBOUNCE_MS = 2000;

/** 统计信息 */
const stats = {
    totalRenders: 0,
    failedRenders: 0,
    startTime: 0,
};

/**
 * 默认加载策略：load（解析完成 + 静态资源就绪）。
 * 不用 networkidle0：实测 Chromium/Edge 对 setContent 首次等待约 2s、之后每次仍要等 500ms 网络静默；
 * HTML 模板 / 本地文件没有任何异步请求时纯属白等。需要等异步请求的调用方显式传
 * pageGotoParams.waitUntil: 'networkidle0'（或配合 waitForSelector / waitForTimeout）。
 */
const DEFAULT_WAIT_UNTIL: NonNullable<NonNullable<ScreenshotOptions['pageGotoParams']>['waitUntil']> = 'load';

/** 获取默认视口配置 */
function getDefaultViewport(config: BrowserConfig, overrides?: { width?: number; height?: number; deviceScaleFactor?: number }) {
    return {
        width: overrides?.width ?? config.defaultViewportWidth ?? DEFAULT_BROWSER_CONFIG.defaultViewportWidth!,
        height: overrides?.height ?? config.defaultViewportHeight ?? DEFAULT_BROWSER_CONFIG.defaultViewportHeight!,
        deviceScaleFactor: overrides?.deviceScaleFactor ?? config.deviceScaleFactor ?? DEFAULT_BROWSER_CONFIG.deviceScaleFactor!,
    };
}

function resetActiveState(): void {
    activeProvider = undefined;
    activeProviderLabel = '';
    activeBrowserId = null;
    activeExecutablePath = undefined;
    activeCdpUrl = undefined;
    activeOwned = false;
    activeProxyApplied = false;
    usedKakakeApi = false;
    sharedPageMode = false;
    sharedPageOriginalUrl = null;
}

function clearReconnectState(): void {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    if (disconnectDebounceTimer) {
        clearTimeout(disconnectDebounceTimer);
        disconnectDebounceTimer = null;
    }
    isReconnecting = false;
    reconnectAttempts = 0;
}

function startHealthCheck(): void {
    stopHealthCheck();
    healthCheckTimer = setInterval(async () => {
        if (!browser || isClosing || isReconnecting) return;
        try {
            await browser.version();
        } catch {
            pluginState.logDebug('健康检查失败，连接可能已断开');
        }
    }, HEALTH_CHECK_INTERVAL);
    healthCheckTimer.unref?.();
}

function stopHealthCheck(): void {
    if (healthCheckTimer) {
        clearInterval(healthCheckTimer);
        healthCheckTimer = null;
    }
}

/** 把挂起的页面等待者全部释放（错误收尾，避免死锁） */
function rejectAllWaiters(message: string): void {
    const waiters = slotWaiters;
    slotWaiters = [];
    for (const w of waiters) {
        try { w.reject(new Error(message)); } catch { /* ignore */ }
    }
}

/** 尝试重连远程浏览器 */
async function attemptReconnect(): Promise<boolean> {
    const config = pluginState.config.browser;

    if (!config.browserWSEndpoint) return false;
    if (isReconnecting) return false;
    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        pluginState.log('error', `远程浏览器重连失败，已达到最大重试次数 (${MAX_RECONNECT_ATTEMPTS})`);
        clearReconnectState();
        return false;
    }

    isReconnecting = true;
    reconnectAttempts += 1;

    const delay = Math.min(RECONNECT_DELAY_BASE * Math.pow(2, reconnectAttempts - 1), 30000);
    pluginState.log('info', `将在 ${delay}ms 后尝试第 ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} 次重连...`);

    await new Promise((resolve) => setTimeout(resolve, delay));

    try {
        pluginState.logDebug(`正在重连远程浏览器: ${config.browserWSEndpoint}`);
        browser = await puppeteer.connect({
            browserWSEndpoint: config.browserWSEndpoint,
            defaultViewport: getDefaultViewport(config),
        });
        resetActiveState();
        activeProvider = 'remote';
        activeProviderLabel = '远程浏览器';
        setupDisconnectHandler();
        startHealthCheck();
        stats.startTime = Date.now();
        pluginState.log('info', '远程浏览器重连成功');
        clearReconnectState();
        return true;
    } catch (error) {
        pluginState.logDebug(`重连失败 (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}):`, error);
        browser = null;
        isReconnecting = false;
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
            return attemptReconnect();
        }
        pluginState.log('error', `远程浏览器重连失败，已达到最大重试次数 (${MAX_RECONNECT_ATTEMPTS})`);
        clearReconnectState();
        return false;
    }
}

/** 设置浏览器断开连接处理器 */
function setupDisconnectHandler(): void {
    if (!browser) return;
    const target = browser;
    const isRemoteMode = !!pluginState.config.browser.browserWSEndpoint;

    target.on('disconnected', () => {
        // 只有当前实例才处理（旧实例关闭时不应误清状态）
        if (browser !== target && browser !== null) return;

        if (isClosing) {
            pluginState.logDebug('浏览器已主动关闭/断开，跳过重连');
            return;
        }

        stopHealthCheck();
        browser = null;
        activeSlots = 0;
        rejectAllWaiters('浏览器连接已断开');
        resetActiveState();

        if (!isRemoteMode) {
            pluginState.log('warn', '本地浏览器已断开连接');
            return;
        }
        if (isReconnecting) {
            pluginState.logDebug('已在重连中，跳过重复的断连事件');
            return;
        }
        if (disconnectDebounceTimer) clearTimeout(disconnectDebounceTimer);
        pluginState.logDebug('远程浏览器连接断开，等待防抖后重连...');
        disconnectDebounceTimer = setTimeout(() => {
            disconnectDebounceTimer = null;
            if (!isClosing && !isReconnecting && !browser) {
                pluginState.log('warn', '远程浏览器连接已断开，准备自动重连...');
                void attemptReconnect();
            }
        }, DISCONNECT_DEBOUNCE_MS);
    });
}

/** 浏览器启动参数（本地拉起时使用） */
function getBrowserArgs(config: BrowserConfig, extraArgs = ''): string[] {
    let args: string[];
    if (config.args?.length) {
        args = [...config.args];
    } else {
        const width = config.defaultViewportWidth ?? DEFAULT_BROWSER_CONFIG.defaultViewportWidth;
        const height = config.defaultViewportHeight ?? DEFAULT_BROWSER_CONFIG.defaultViewportHeight;
        args = [...(DEFAULT_BROWSER_CONFIG.args || [])];
        // 避免与默认参数里的 --window-size 重复
        args = args.filter((a) => !a.startsWith('--window-size='));
        args.push(`--window-size=${width},${height}`);
    }
    if (extraArgs && extraArgs.trim()) {
        args.push(...extraArgs.trim().split(/\s+/));
    }
    return args;
}

/** Chromium 的 --proxy-bypass-list 只认分号分隔，这里把用户习惯输入的逗号 / 换行统一转成 ; */
function normalizeBypassList(raw?: string): string | undefined {
    if (!raw) return undefined;
    const items = raw.split(/[\s,;，；]+/).map((x) => x.trim()).filter(Boolean);
    return items.length ? items.join(';') : undefined;
}

function applyProxyArgs(args: string[], config: BrowserConfig): string[] {
    const server = config.proxy?.server?.trim();
    if (!server) return args;
    const filtered = args.filter((a) => !a.startsWith('--proxy-server=') && !a.startsWith('--proxy-bypass-list='));
    const next = [`--proxy-server=${server}`, ...filtered];
    const bypass = normalizeBypassList(config.proxy?.bypassList);
    if (bypass) next.push(`--proxy-bypass-list=${bypass}`);
    return next;
}

/** 代理用户名 / 密码通过 CDP page.authenticate 注入（--proxy-server 不接受内联凭据） */
async function applyProxyAuth(page: Page): Promise<void> {
    const proxy = pluginState.config.browser.proxy;
    if (!activeProxyApplied || !proxy?.server || !proxy.username) return;
    try {
        await page.authenticate({ username: proxy.username, password: proxy.password || '' });
    } catch (e) {
        pluginState.logDebug('代理认证设置失败:', e);
    }
}

/** 解析 CDP HTTP 地址或 ws 地址，拿到 webSocketDebuggerUrl */
async function resolveWsEndpoint(cdpUrl: string): Promise<string | null> {
    const trimmed = String(cdpUrl || '').trim();
    if (!trimmed) return null;
    if (/^wss?:\/\//i.test(trimmed)) return trimmed;
    try {
        const res = await fetch(`${trimmed.replace(/\/+$/, '')}/json/version`, {
            signal: AbortSignal.timeout(1500),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { webSocketDebuggerUrl?: unknown };
        return typeof json?.webSocketDebuggerUrl === 'string' && json.webSocketDebuggerUrl
            ? json.webSocketDebuggerUrl
            : null;
    } catch {
        return null;
    }
}

async function connectToCdp(cdpUrl: string, config: BrowserConfig): Promise<Browser> {
    const ws = await resolveWsEndpoint(cdpUrl);
    if (!ws) throw new Error(`CDP 地址不可用: ${cdpUrl}`);
    return puppeteer.connect({
        browserWSEndpoint: ws,
        defaultViewport: getDefaultViewport(config),
    });
}

/** 调用咔咔珂框架本地动作（browser_acquire / browser_start / browser_touch / browser_release） */
async function kakakeFrameworkCall(
    name: string,
    params: Record<string, unknown>,
): Promise<{ ok: boolean; data?: any; message?: string } | null> {
    const api = pluginState.ctx?.kakake_api;
    if (typeof api !== 'function') return null;
    try {
        const res = await api(name, 'POST', params, { timeoutMs: 20000 });
        if (res && res.status === 'ok') {
            return { ok: true, data: res.data, message: res.message || '' };
        }
        return { ok: false, message: res?.message || '调用失败' };
    } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
}

/** 让用到的候选浏览器 ID 有序：指定了 browserId 就只用它，否则按 chrome → edge → chromium */
function orderedIds(choice: BrowserConfig['browserId'], available?: BrowserId[]): BrowserId[] {
    if (choice && choice !== 'auto') return [choice];
    if (available && available.length) {
        const ordered = [...available].sort((a, b) => BROWSER_IDS.indexOf(a) - BROWSER_IDS.indexOf(b));
        return ordered;
    }
    return [...BROWSER_IDS];
}

/**
 * 通过咔咔珂接口代理使用托管浏览器（宿主注入 kakake_api 时走这里）：
 * plugin 模式调用 browser_acquire 登记持有；其它模式调用 browser_start 拉起；已运行则复用。
 */
async function tryManagedViaKakakeApi(): Promise<boolean> {
    const ctx = pluginState.ctx;
    if (!ctx?.kakake_api || isAndroidRuntime()) return false;
    const config = pluginState.config.browser;
    const dataDir = resolveKakakeDataDir(pluginState.dataPath);
    const installed = detectKakakeBrowsers(dataDir).filter((b) => b.installed).map((b) => b.id);
    if (!installed.length) return false;

    for (const id of orderedIds(config.browserId, installed)) {
        if (!installed.includes(id)) continue;
        const pluginId = ctx.pluginName || 'kz-plugin-puppeteer';

        let cdpUrl = '';
        let message = '';
        const acq = await kakakeFrameworkCall('browser_acquire', { browserId: id, pluginId });
        if (acq?.ok && acq.data?.cdpUrl) {
            cdpUrl = String(acq.data.cdpUrl);
        } else {
            message = acq?.message || '';
            const started = await kakakeFrameworkCall('browser_start', { browserId: id, pluginId });
            if (started?.ok && started.data?.cdpUrl) {
                cdpUrl = String(started.data.cdpUrl);
            } else {
                message = started?.message || message;
            }
        }
        if (!cdpUrl) {
            pluginState.logDebug(`咔咔珂浏览器 ${id} 未就绪: ${message}`);
            continue;
        }
        try {
            browser = await connectToCdp(cdpUrl, config);
            resetActiveState();
            activeProvider = 'kakake-managed';
            activeProviderLabel = `咔咔珂托管 ${BROWSER_LABELS[id]}（CDP）`;
            activeBrowserId = id;
            activeCdpUrl = cdpUrl;
            activeOwned = false;
            usedKakakeApi = true;
            setupDisconnectHandler();
            stats.startTime = Date.now();
            pluginState.log('info', `已通过咔咔珂接口代理连接托管浏览器 ${id}: ${cdpUrl}`);
            return true;
        } catch (e) {
            pluginState.log('warn', `连接咔咔珂托管浏览器 ${id} 失败:`, e);
            // 已登记持有但连接失败：立刻归还，避免占用宿主浏览器
            await kakakeFrameworkCall('browser_release', { browserId: id, pluginId });
        }
    }
    return false;
}

/**
 * 直接使用咔咔珂托管的浏览器安装（不依赖宿主注入 kakake_api）：
 * 1) 优先连接已在咔咔珂配置端口上运行的实例（CDP）；
 * 2) 否则用托管可执行文件 + 插件专属 profile 拉起（避免与咔咔珂 browserService 抢同一 profile/端口）。
 */
async function tryManagedDirect(): Promise<boolean> {
    const config = pluginState.config.browser;
    const dataDir = resolveKakakeDataDir(pluginState.dataPath);
    const settings = readKakakeSettings(dataDir);
    const managed = detectKakakeBrowsers(dataDir).filter((b) => b.installed && b.executablePath);

    for (const id of orderedIds(config.browserId, managed.map((b) => b.id))) {
        const info = managed.find((b) => b.id === id);
        if (!info?.executablePath) continue;
        const s = settings[id];

        // 1) 已有同端口运行的实例（可能就是咔咔珂 browserService 拉起的）→ 直接连接
        const existingUrl = `http://127.0.0.1:${s.port}`;
        if (await resolveWsEndpoint(existingUrl)) {
            try {
                browser = await connectToCdp(existingUrl, config);
                resetActiveState();
                activeProvider = 'kakake-managed';
                activeProviderLabel = `咔咔珂托管 ${BROWSER_LABELS[id]}（复用运行中实例）`;
                activeBrowserId = id;
                activeExecutablePath = info.executablePath;
                activeCdpUrl = existingUrl;
                activeOwned = false;
                setupDisconnectHandler();
                stats.startTime = Date.now();
                pluginState.log('info', `已连接咔咔珂托管浏览器 ${id} 的 CDP: ${existingUrl}`);
                return true;
            } catch (e) {
                pluginState.log('warn', `连接运行中的托管浏览器 ${id} 失败:`, e);
            }
        }

        // 2) 本地拉起托管浏览器（跟随咔咔珂渲染工具的无头配置与额外参数）
        try {
            const args = applyProxyArgs(
                getBrowserArgs(config, s.extraArgs || ''),
                config,
            );
            const userDataDir = path.join(pluginState.dataPath, 'browser-profile', id);
            fs.mkdirSync(userDataDir, { recursive: true });
            browser = await puppeteer.launch({
                executablePath: info.executablePath,
                headless: s.headless !== false,
                args,
                defaultViewport: getDefaultViewport(config),
                userDataDir,
            });
            resetActiveState();
            // reset 会清掉 activeOwned 等，这里重新赋值
            activeProvider = 'kakake-managed';
            activeProviderLabel = `咔咔珂托管 ${BROWSER_LABELS[id]}（插件拉起）`;
            activeBrowserId = id;
            activeExecutablePath = info.executablePath;
            activeOwned = true;
            activeProxyApplied = !!config.proxy?.server?.trim();
            setupDisconnectHandler();
            stats.startTime = Date.now();
            pluginState.log('info', `已拉起咔咔珂托管浏览器 ${id}: ${info.executablePath}`);
            return true;
        } catch (e) {
            pluginState.log('warn', `拉起咔咔珂托管浏览器 ${id} 失败:`, e);
            browser = null;
        }
    }
    return false;
}

/** 自定义路径 / 系统浏览器启动 */
async function launchExecutable(
    executablePath: string,
    provider: 'custom' | 'system',
    label: string,
    browserId?: BrowserId,
): Promise<boolean> {
    const config = pluginState.config.browser;
    try {
        const args = applyProxyArgs(getBrowserArgs(config), config);
        browser = await puppeteer.launch({
            executablePath,
            headless: config.headless !== false,
            args,
            defaultViewport: getDefaultViewport(config),
        });
        resetActiveState();
        activeProvider = provider;
        activeProviderLabel = label;
        activeExecutablePath = executablePath;
        activeBrowserId = browserId ?? null;
        activeOwned = true;
        activeProxyApplied = !!config.proxy?.server?.trim();
        setupDisconnectHandler();
        stats.startTime = Date.now();
        pluginState.log('info', `已启动${label}浏览器: ${executablePath}`);
        return true;
    } catch (e) {
        pluginState.log('warn', `${label}浏览器启动失败 (${executablePath}):`, e);
        browser = null;
        return false;
    }
}

/** Android：连接系统 WebView 的 CDP 桥接（咔咔珂 Android 应用固定暴露 127.0.0.1:9333） */
async function tryAndroidWebView(): Promise<boolean> {
    const dataDir = resolveKakakeDataDir(pluginState.dataPath);
    const settings = readKakakeSettings(dataDir);
    const ports = Array.from(new Set([settings.chrome.port || 9333, 9333, 9334, 9335]));
    const config = pluginState.config.browser;

    for (const port of ports) {
        const cdpUrl = `http://127.0.0.1:${port}`;
        if (!(await resolveWsEndpoint(cdpUrl))) continue;
        try {
            browser = await connectToCdp(cdpUrl, config);
            resetActiveState();
            activeProvider = 'android-webview';
            activeProviderLabel = 'Android 系统 WebView（CDP 桥接）';
            activeBrowserId = 'chrome';
            activeCdpUrl = cdpUrl;
            activeOwned = false;
            // WebView 通常只有一个页面，复用并串行渲染
            sharedPageMode = true;
            setupDisconnectHandler();
            stats.startTime = Date.now();
            pluginState.log('info', `已连接 Android WebView CDP: ${cdpUrl}`);
            return true;
        } catch (e) {
            pluginState.log('warn', `连接 Android WebView CDP 失败 (${cdpUrl}):`, e);
        }
    }
    return false;
}

/** 系统浏览器回退 */
async function trySystemBrowser(): Promise<boolean> {
    const config = pluginState.config.browser;
    const all = detectSystemBrowsers().filter((b) => b.source !== 'kakake');
    let candidates = all;
    if (config.browserId && config.browserId !== 'auto') {
        const wanted = config.browserId;
        candidates = all.filter((b) => b.type === wanted);
    }
    const priority: Record<string, number> = { chrome: 0, edge: 1, chromium: 2, brave: 3, other: 4 };
    candidates = [...candidates].sort((a, b) => (priority[a.type] ?? 9) - (priority[b.type] ?? 9));

    for (const candidate of candidates) {
        const label = candidate.type === 'edge' ? '系统 Edge'
            : candidate.type === 'brave' ? '系统 Brave'
                : candidate.type === 'chromium' ? '系统 Chromium' : '系统 Chrome';
        if (await launchExecutable(candidate.executablePath, 'system', label)) return true;
    }
    return false;
}

/**
 * 初始化浏览器
 */
export async function initBrowser(): Promise<boolean> {
    pluginState.logDebug('initBrowser() 被调用');

    if (browser) {
        pluginState.logDebug('浏览器已初始化，跳过');
        return true;
    }

    const config = pluginState.config.browser;
    pluginState.logDebug('浏览器配置:', JSON.stringify(config));

    try {
        // 1) 远程浏览器（WebSocket）
        if (config.browserWSEndpoint) {
            pluginState.log('info', `正在连接远程浏览器: ${config.browserWSEndpoint}`);
            browser = await puppeteer.connect({
                browserWSEndpoint: config.browserWSEndpoint,
                defaultViewport: getDefaultViewport(config),
            });
            resetActiveState();
            activeProvider = 'remote';
            activeProviderLabel = '远程浏览器';
            setupDisconnectHandler();
            clearReconnectState();
            startHealthCheck();
            stats.startTime = Date.now();
            pluginState.log('info', '远程浏览器连接成功');
            pluginState.logDebug('浏览器版本:', await browser.version().catch(() => 'unknown'));
            return true;
        }

        // 2) Android：系统 WebView CDP
        if (isAndroidRuntime()) {
            if (await tryAndroidWebView()) return true;
            pluginState.log('warn', 'Android WebView CDP 未就绪；可配置远程浏览器地址，或继续尝试其它可用浏览器');
        }

        // 3) 自定义浏览器路径
        if (config.executablePath) {
            if (isExecutable(config.executablePath)) {
                if (await launchExecutable(config.executablePath, 'custom', '自定义路径')) return true;
            } else {
                pluginState.log('warn', `配置的浏览器路径不存在或不可执行: ${config.executablePath}，继续尝试自动探测`);
            }
        }

        // 4) 咔咔珂托管浏览器（宿主注入 kakake_api 时优先走框架动作）
        if (await tryManagedViaKakakeApi()) return true;
        if (await tryManagedDirect()) return true;

        // 5) 系统浏览器回退
        if (await trySystemBrowser()) return true;

        // 6) 全部不可用：给出可执行的排查提示
        const env = detectKakakeEnvironment(resolveKakakeDataDir(pluginState.dataPath), false);
        pluginState.log(
            'error',
            '未找到可用的浏览器。请在咔咔珂控制台「渲染工具 → 浏览器环境」安装 Chrome / Edge / Chromium，'
            + '或在插件设置中指定本地浏览器路径 / 远程浏览器 WebSocket 地址。'
            + `\n  咔咔珂托管目录: ${env.browsersDir}`
            + `\n  已探测到系统浏览器: ${detectSystemBrowsers().map((b) => b.executablePath).join(', ') || '无'}`,
        );
        return false;
    } catch (error) {
        pluginState.log('error', '启动/连接浏览器失败:', error);
        browser = null;
        resetActiveState();
        return false;
    }
}

/**
 * 关闭浏览器
 */
export async function closeBrowser(): Promise<void> {
    pluginState.logDebug('closeBrowser() 被调用');

    isClosing = true;
    clearReconnectState();
    stopHealthCheck();

    const current = browser;
    const owned = activeOwned;
    const provider = activeProvider;
    const browserId = activeBrowserId;
    const viaApi = usedKakakeApi;
    const pluginId = pluginState.ctx?.pluginName || 'kz-plugin-puppeteer';

    browser = null;
    activeSlots = 0;
    rejectAllWaiters('浏览器已关闭');

    if (current) {
        try {
            if (provider === 'remote' || !owned) {
                // 远程 / 共享实例：只断开 CDP 连接，不杀别人的浏览器进程
                try { current.disconnect(); } catch { /* ignore */ }
                pluginState.log('info', provider === 'remote' ? '已断开远程浏览器连接' : '已断开共享浏览器连接');
            } else {
                // 本插件拉起的进程：关闭浏览器
                await Promise.race([
                    current.close().catch(() => { /* ignore */ }),
                    new Promise((resolve) => setTimeout(resolve, 5000)),
                ]);
                try {
                    const proc = (current as any).process?.();
                    if (proc && !proc.killed) proc.kill();
                } catch { /* ignore */ }
                pluginState.log('info', '浏览器已关闭');
            }
        } catch (error) {
            pluginState.log('error', '关闭/断开浏览器失败:', error);
        }
    }

    // 通过咔咔珂 frame action 登记过持有者 → 归还（plugin 模式最后一个持有者归还后宿主自动关浏览器）
    if (viaApi && browserId) {
        await kakakeFrameworkCall('browser_release', { browserId, pluginId });
    }

    currentPageCountReset();
    resetActiveState();
    isClosing = false;
}

function currentPageCountReset(): void {
    activeSlots = 0;
    sharedPageMode = false;
    sharedPageOriginalUrl = null;
}

/** 重启浏览器 */
export async function restartBrowser(): Promise<boolean> {
    pluginState.logDebug('restartBrowser() 被调用');
    await closeBrowser();
    return initBrowser();
}

/** 构建代理状态对象（不暴露账号密码） */
function buildProxyStatus(proxyConfig?: { server?: string; bypassList?: string }): { server: string; bypassList?: string } | undefined {
    if (!proxyConfig?.server) return undefined;
    return {
        server: proxyConfig.server.trim(),
        bypassList: normalizeBypassList(proxyConfig.bypassList),
    };
}

/**
 * 获取浏览器状态
 */
export async function getBrowserStatus(): Promise<BrowserStatus> {
    const config = pluginState.config.browser;
    const isRemoteMode = !!config.browserWSEndpoint;
    // 只有本插件自己拉起并带上 --proxy-server 的实例才真正走代理；
    // 远程浏览器 / 咔咔珂已运行的托管实例（CDP 复用）无法注入代理参数，状态里不虚报。
    const proxyStatus = browser && activeProxyApplied ? buildProxyStatus(config.proxy) : undefined;

    if (!browser) {
        return {
            connected: false,
            mode: isRemoteMode ? 'remote' : 'local',
            pageCount: 0,
            executablePath: isRemoteMode ? undefined : (config.executablePath || undefined),
            browserWSEndpoint: isRemoteMode ? config.browserWSEndpoint : undefined,
            provider: undefined,
            providerLabel: undefined,
            proxy: proxyStatus,
            totalRenders: stats.totalRenders,
            failedRenders: stats.failedRenders,
        };
    }

    try {
        const version = await browser.version();
        const pages = await browser.pages();
        return {
            connected: true,
            mode: isRemoteMode ? 'remote' : 'local',
            version,
            pageCount: pages.length,
            executablePath: isRemoteMode ? undefined : (activeExecutablePath || config.executablePath || undefined),
            browserWSEndpoint: isRemoteMode ? config.browserWSEndpoint : undefined,
            provider: activeProvider,
            providerLabel: activeProviderLabel || undefined,
            cdpUrl: activeCdpUrl,
            browserId: activeBrowserId || undefined,
            owned: activeOwned,
            proxy: proxyStatus,
            startTime: stats.startTime,
            totalRenders: stats.totalRenders,
            failedRenders: stats.failedRenders,
        };
    } catch {
        return {
            connected: false,
            mode: isRemoteMode ? 'remote' : 'local',
            pageCount: 0,
            proxy: proxyStatus,
            totalRenders: stats.totalRenders,
            failedRenders: stats.failedRenders,
        };
    }
}

/** 聚合浏览器环境信息（供插件后台展示咔咔珂托管浏览器 / 系统浏览器） */
export async function getBrowserEnvironment(): Promise<BrowserEnvironment> {
    const dataDir = resolveKakakeDataDir(pluginState.dataPath);
    const hasApi = typeof pluginState.ctx?.kakake_api === 'function';
    const env = detectKakakeEnvironment(dataDir, hasApi);
    return {
        ...env,
        active: await getBrowserStatus(),
        renderToolsPath: '/render-tools',
    };
}

/* ────────────────────────── 页面调度 ────────────────────────── */

async function acquireSlot(): Promise<void> {
    const maxPages = Math.max(1, Number(pluginState.config.browser.maxPages) || 5);
    const limit = sharedPageMode ? 1 : maxPages;
    if (activeSlots < limit) {
        activeSlots += 1;
        return;
    }
    await new Promise<void>((resolve, reject) => {
        slotWaiters.push({ resolve, reject });
    });
}

function releaseSlot(): void {
    const next = slotWaiters.shift();
    if (next) {
        next.resolve();
    } else {
        activeSlots = Math.max(0, activeSlots - 1);
    }
}

interface AcquiredPage {
    page: Page;
    shared: boolean;
}

/** 共享页面（Android 控制台 WebView）的原始地址：排除启动页 / about:blank，优先回到控制台首页 */
function resolveSharedOriginalUrl(currentUrl: string): string {
    const port = pluginState.ctx?.frameworkEnv?.adminPort;
    const fallback = port ? `http://127.0.0.1:${port}/` : '';
    if (!currentUrl || currentUrl === 'about:blank' || currentUrl.includes('/android_asset/splash.html')) {
        return fallback || 'about:blank';
    }
    return currentUrl;
}

async function acquirePage(): Promise<AcquiredPage> {
    await acquireSlot();
    try {
        if (!browser) {
            const success = await initBrowser();
            if (!success || !browser) {
                throw new Error('浏览器未就绪');
            }
        }

        if (sharedPageMode) {
            const pages = await browser.pages();
            const page = pages[0] ?? await browser.newPage();
            await applyProxyAuth(page);
            if (sharedPageOriginalUrl === null) {
                try { sharedPageOriginalUrl = resolveSharedOriginalUrl(page.url()); } catch { sharedPageOriginalUrl = resolveSharedOriginalUrl(''); }
            }
            // Android WebView 退到后台后不产帧，CDP 导航/截图会一直挂起到超时；
            // 提前识别并给出明确错误，避免用户只看到「超时」而不知道要回到 App 前台。
            try {
                const visibility = await page.evaluate(() => document.visibilityState);
                if (visibility === 'hidden') {
                    throw new Error('咔咔珂 Android 已切到后台，系统 WebView 暂停绘制，无法截图；请回到咔咔珂 App 前台重试，或在插件设置里填写远程浏览器地址');
                }
            } catch (e) {
                if (e instanceof Error && e.message.includes('咔咔珂 Android 已切到后台')) throw e;
            }
            return { page, shared: true };
        }

        try {
            const page = await browser.newPage();
            await applyProxyAuth(page);
            return { page, shared: false };
        } catch (e) {
            // 单页环境回退（不支持 Target.createTarget 的浏览器 / WebView）
            const pages = await browser.pages();
            if (!pages[0]) throw e;
            sharedPageMode = true;
            if (sharedPageOriginalUrl === null) {
                try { sharedPageOriginalUrl = resolveSharedOriginalUrl(pages[0].url()); } catch { sharedPageOriginalUrl = resolveSharedOriginalUrl(''); }
            }
            pluginState.logDebug('新建标签页失败，回退为复用共享页面并串行渲染');
            return { page: pages[0], shared: true };
        }
    } catch (e) {
        releaseSlot();
        throw e;
    }
}

async function releasePage(acquired: AcquiredPage): Promise<void> {
    const { page, shared } = acquired;
    try {
        if (shared) {
            // 共享页面（Android 控制台 WebView / 单页浏览器）：
            // 1) 清除 Emulation 设备指标覆盖，否则宿主 WebView 的显示分辨率会被永久改掉；
            // 2) 恢复原控制台地址；
            // 3) 清空导航历史，否则系统返回键会退回刚才的渲染结果页；
            // 4) 清掉渲染时附加的 HTTP 头。
            let client: Awaited<ReturnType<Page['createCDPSession']>> | null = null;
            try { client = await page.createCDPSession(); } catch { /* ignore */ }
            try { await client?.send('Emulation.clearDeviceMetricsOverride'); } catch { /* ignore */ }
            if (sharedPageOriginalUrl && sharedPageOriginalUrl !== 'about:blank' && page.url() !== sharedPageOriginalUrl) {
                await Promise.race([
                    page.goto(sharedPageOriginalUrl, { waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => { /* ignore */ }),
                    new Promise((resolve) => setTimeout(resolve, 11000)),
                ]);
            }
            try { await client?.send('Page.resetNavigationHistory'); } catch { /* ignore */ }
            try { await client?.detach(); } catch { /* ignore */ }
            try { await page.setExtraHTTPHeaders({}); } catch { /* ignore */ }
        } else {
            try { await page.close(); } catch { /* ignore */ }
        }
    } finally {
        releaseSlot();
    }
}

/** 简单模板渲染（支持 {{key}} 语法） */
function renderTemplate(html: string, data?: Record<string, any>): string {
    if (!data) return html;
    return html.replace(/\{\{(\w+)\}\}/g, (match, key) => {
        return data[key] !== undefined ? String(data[key]) : match;
    });
}

/** 查找截图目标元素 */
async function findTargetElement(page: Page, selector?: string) {
    const findDefault = async () => {
        const container = await page.$('#container');
        if (container) return container;
        const body = await page.$('body');
        return body!;
    };

    try {
        if (selector) {
            const element = await page.$(selector);
            if (element) return element;
        }
        return await findDefault();
    } catch (error) {
        pluginState.logDebug('查找元素失败:', error);
        return await findDefault();
    }
}

/** 计算分页尺寸 */
function calculatePageDimensions(
    pageIndex: number,
    pageHeight: number,
    totalHeight: number,
): { y: number; height: number } {
    let y = pageIndex * pageHeight;
    let height = Math.min(pageHeight, totalHeight - pageIndex * pageHeight);

    if (pageIndex !== 0) {
        y -= 100;
        height += 100;
    }

    return { y, height };
}

/** 核心截图函数 */
export async function screenshot<
    T extends Encoding = 'base64',
    M extends MultiPage = false,
>(options: ScreenshotOptions): Promise<RenderResult<T, M>> {
    const startTime = Date.now();
    stats.totalRenders += 1;

    pluginState.logDebug('screenshot() 被调用, 参数:', JSON.stringify({
        file_type: options.file_type,
        file: typeof options.file === 'string'
            ? options.file.substring(0, 100) + (options.file.length > 100 ? '...' : '')
            : typeof options.file,
        encoding: options.encoding,
        selector: options.selector,
        fullPage: options.fullPage,
        multiPage: options.multiPage,
        setViewport: options.setViewport,
    }));

    let acquired: AcquiredPage | null = null;

    try {
        if (typeof options.file !== 'string') {
            throw new Error('缺少 file 参数');
        }

        // 用完即停 / plugin 模式：每次渲染前告诉咔咔珂有活动
        if (usedKakakeApi && activeBrowserId) {
            void kakakeFrameworkCall('browser_touch', { browserId: activeBrowserId });
        }

        pluginState.logDebug('正在获取页面...');
        acquired = await acquirePage();
        const page = acquired.page;
        pluginState.logDebug('页面获取成功, 当前槽位数:', activeSlots);

        const config = pluginState.config.browser;
        const timeout = options.pageGotoParams?.timeout || config.timeout || 30000;

        // 设置视口：共享页面（Android 控制台 WebView）绝不调用 setViewport，
        // 否则 Emulation.setDeviceMetricsOverride 会改写宿主 WebView 的显示分辨率。
        if (!acquired.shared && options.setViewport) {
            const viewport = getDefaultViewport(config, options.setViewport);
            pluginState.logDebug('设置视口:', viewport);
            await page.setViewport(viewport);
        }

        // 额外的 HTTP 头
        if (options.headers) {
            pluginState.logDebug('设置 HTTP 头:', options.headers);
            await page.setExtraHTTPHeaders(options.headers);
        }

        // 确定导航目标
        let targetUrl: string;
        if (options.file_type === 'htmlString' ||
            (!options.file.startsWith('http://') &&
                !options.file.startsWith('https://') &&
                !options.file.startsWith('file://'))) {
            // HTML 字符串，先应用模板渲染
            pluginState.logDebug('渲染 HTML 字符串, 长度:', options.file.length);
            let html = options.file;
            if (options.data) {
                pluginState.logDebug('应用模板数据:', Object.keys(options.data));
                html = renderTemplate(html, options.data);
            }
            await page.setContent(html, {
                waitUntil: (options.pageGotoParams?.waitUntil || DEFAULT_WAIT_UNTIL) as any,
                timeout,
            });
            pluginState.logDebug('HTML 内容已设置');
        } else {
            targetUrl = options.file;
            if (targetUrl.startsWith('file://')) {
                let filePath: string;
                try {
                    filePath = fileURLToPath(targetUrl);
                } catch {
                    filePath = targetUrl.replace('file://', '');
                }
                pluginState.logDebug('读取本地文件:', filePath);
                if (!fs.existsSync(filePath)) throw new Error(`文件不存在: ${filePath}`);
                let html = fs.readFileSync(filePath, 'utf-8');
                if (options.data) {
                    pluginState.logDebug('应用模板数据:', Object.keys(options.data));
                    html = renderTemplate(html, options.data);
                }
                await page.setContent(html, {
                    waitUntil: (options.pageGotoParams?.waitUntil || DEFAULT_WAIT_UNTIL) as any,
                    timeout,
                });
                pluginState.logDebug('本地文件内容已设置');
            } else {
                pluginState.logDebug('导航到 URL:', targetUrl);
                await page.goto(targetUrl, {
                    waitUntil: (options.pageGotoParams?.waitUntil || DEFAULT_WAIT_UNTIL) as any,
                    timeout,
                });
                pluginState.logDebug('页面导航完成');
            }
        }

        // 等待指定选择器 / 时间
        if (options.waitForSelector) {
            await page.waitForSelector(options.waitForSelector, { timeout });
        }
        if (options.waitForTimeout) {
            await new Promise((resolve) => setTimeout(resolve, options.waitForTimeout));
        }

        // 截图选项
        const screenshotOptions: any = {
            type: options.type || 'png',
            encoding: options.encoding || 'base64',
            omitBackground: options.omitBackground || false,
        };
        if (options.type !== 'png' && options.quality) {
            screenshotOptions.quality = options.quality;
        }

        // 全页面截图
        if (options.fullPage) {
            pluginState.logDebug('执行全页面截图');
            screenshotOptions.fullPage = true;
            screenshotOptions.captureBeyondViewport = true;
            const result = await page.screenshot(screenshotOptions);
            pluginState.logDebug('全页面截图完成');
            return {
                status: true,
                data: result as any,
                time: Date.now() - startTime,
            };
        }

        // 获取目标元素
        pluginState.logDebug('查找目标元素, selector:', options.selector || '默认');
        const element = await findTargetElement(page, options.selector);
        const box = await element.boundingBox();
        pluginState.logDebug('元素边界:', box);

        // 更新视口以适应元素（共享 WebView 除外，只用 clip 截图，不改宿主视口）
        if (box && !acquired.shared) {
            await page.setViewport(getDefaultViewport(config, {
                width: Math.ceil(box.width) || undefined,
                height: Math.ceil(box.height) || undefined,
                deviceScaleFactor: options.setViewport?.deviceScaleFactor,
            }));
        }

        // 分页截图
        if (options.multiPage && box) {
            const pageHeight = typeof options.multiPage === 'number'
                ? options.multiPage
                : (box.height >= 2000 ? 2000 : box.height);
            const totalPages = Math.ceil(box.height / pageHeight);
            pluginState.logDebug(`执行分页截图, 每页高度: ${pageHeight}, 总页数: ${totalPages}`);
            const results: any[] = [];
            for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
                const { y, height } = calculatePageDimensions(pageIndex, pageHeight, box.height);
                const clipOptions = {
                    ...screenshotOptions,
                    clip: { x: 0, y, width: box.width, height },
                };
                const shot = await element.screenshot(clipOptions);
                results.push(shot);
            }
            return {
                status: true,
                data: results as any,
                time: Date.now() - startTime,
            };
        }

        // 单页截图
        pluginState.logDebug('执行单页截图');
        const result = await element.screenshot(screenshotOptions);
        const elapsed = Date.now() - startTime;
        pluginState.logDebug(`截图完成, 耗时: ${elapsed}ms`);
        return {
            status: true,
            data: result as any,
            time: elapsed,
        };
    } catch (error) {
        stats.failedRenders += 1;
        const message = error instanceof Error ? error.message : String(error);
        pluginState.log('error', '截图失败:', message);
        pluginState.logDebug('截图失败详情:', error);
        return {
            status: false,
            data: '' as any,
            message,
            time: Date.now() - startTime,
        };
    } finally {
        if (acquired) {
            pluginState.logDebug('释放页面');
            await releasePage(acquired);
        }
    }
}

/** 渲染 HTML 并截图（便捷方法） */
export async function renderHtml(
    html: string,
    options?: Partial<ScreenshotOptions>,
): Promise<RenderResult<'base64', false>> {
    pluginState.logDebug('renderHtml() 被调用, HTML 长度:', html.length);
    return screenshot({
        file: html,
        file_type: 'htmlString',
        encoding: 'base64',
        ...options,
    });
}

/** 截图 URL（便捷方法） */
export async function screenshotUrl(
    url: string,
    options?: Partial<ScreenshotOptions>,
): Promise<RenderResult<'base64', false>> {
    pluginState.logDebug('screenshotUrl() 被调用, URL:', url);
    return screenshot({
        file: url,
        file_type: 'auto',
        encoding: 'base64',
        ...options,
    });
}
