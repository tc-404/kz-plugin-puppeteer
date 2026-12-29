/**
 * 浏览器环境探测
 *
 * 咔咔珂「渲染工具」把浏览器统一安装在 <数据目录>/data/runtime-deps/browsers/<id>/ 下，
 * 运行配置（模式 / 调试端口 / 无头 / 额外参数）保存在 data/browsers.json。
 * 本插件不再自带下载器：只负责探测咔咔珂托管浏览器与系统浏览器，并按其配置启动/连接。
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'node:child_process';
import type {
    BrowserId,
    BrowserEnvironment,
    InstalledBrowser,
    KakakeBrowserInfo,
    KakakeBrowserSetting,
} from '../types';

export const BROWSER_IDS: readonly BrowserId[] = ['chrome', 'edge', 'chromium'];

/**
 * 咔咔珂「渲染工具」真正能够下载/托管安装的浏览器：
 * 仅 Chrome 与 Chromium（两者都是 Chrome for Testing 官方包）。
 * Edge 官方只提供 msi 安装包、需要管理员权限，咔咔珂不做托管安装，
 * 只能探测并使用系统已安装的 Edge（只读，不接管进程/目录）。
 */
export const KAKAKE_MANAGED_IDS: readonly BrowserId[] = ['chrome', 'chromium'];

export const BROWSER_LABELS: Record<BrowserId, string> = {
    chrome: 'Chrome',
    edge: 'Edge',
    chromium: 'Chromium',
};

export const DEFAULT_BROWSER_PORTS: Record<BrowserId, number> = {
    chrome: 9333,
    edge: 9334,
    chromium: 9335,
};

/** 与咔咔珂 browser.service.ts 的默认配置保持一致 */
export function defaultKakakeSetting(id: BrowserId): KakakeBrowserSetting {
    return {
        mode: 'idle',
        port: DEFAULT_BROWSER_PORTS[id],
        idleGraceSec: 180,
        idleActiveSec: 30,
        headless: true,
        extraArgs: '',
    };
}

/** 是否运行在安卓（含 Termux）环境 */
export function isAndroidRuntime(): boolean {
    if (process.platform === 'android') return true;
    const prefix = process.env.PREFIX || '';
    return Boolean(process.env.TERMUX_VERSION) || prefix.includes('com.termux');
}

/** 咔咔珂数据目录：ctx.dataPath 是 data/<插件ID>，其父目录就是 data/ */
export function resolveKakakeDataDir(dataPath: string): string {
    return path.resolve(path.dirname(dataPath || '.'));
}

function isDirectory(p: string): boolean {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function isFile(p: string): boolean {
    try { return fs.statSync(p).isFile(); } catch { return false; }
}

/** 可执行文件是否真的可用 */
export function isExecutable(filePath: string): boolean {
    if (!filePath) return false;
    try {
        if (!isFile(filePath)) return false;
        if (process.platform === 'win32') return true;
        fs.accessSync(filePath, fs.constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

/* ────────────────────────── 咔咔珂托管浏览器 ────────────────────────── */

/** 咔咔珂托管目录下，各平台可能出现的可执行文件相对路径（按优先级） */
function managedExecutableCandidates(id: BrowserId): string[] {
    const isArm = process.arch === 'arm64';
    const p = process.platform;

    if (p === 'win32') {
        if (id === 'edge') {
            return [
                'msedge-win64/msedge.exe',
                'msedge-win32/msedge.exe',
                'msedge.exe',
            ];
        }
        // Chrome / Chromium 都由 Chrome for Testing 官方包解压而来
        return [
            'chrome-win64/chrome.exe',
            'chrome-win32/chrome.exe',
            'chrome.exe',
        ];
    }

    if (p === 'darwin') {
        if (id === 'edge') {
            return [
                'msedge-mac-arm64/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
                'msedge-mac-x64/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
                'msedge-mac64/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            ];
        }
        const chromeApp = 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
        const arm = [`chrome-mac-arm64/${chromeApp}`, `chrome-mac_arm64/${chromeApp}`];
        const x64 = [`chrome-mac-x64/${chromeApp}`, `chrome-mac/${chromeApp}`];
        // 与咔咔珂 BROWSER_DEFS.managedExecutable 严格按架构对齐：
        // arm64 只认 chrome-mac-arm64，x64 只认 chrome-mac-x64，避免把跨架构残留误判为已安装
        return isArm ? arm : x64;
    }

    // Linux / Android（原生 Chrome 无法在 Android 运行，但保留探测逻辑）
    if (id === 'edge') {
        return [
            'msedge-linux64/msedge',
            'msedge-linux-arm64/msedge',
            'msedge-linux/msedge',
        ];
    }
    const linux64 = ['chrome-linux64/chrome', 'chrome-linux/chrome'];
    const linuxArm = ['chrome-linux-arm64/chrome'];
    // 与咔咔珂 BROWSER_DEFS.managedExecutable 严格按架构对齐：
    // Linux arm64 只认 chrome-linux-arm64/chrome（CFT 的 linux-arm64 包），
    // Linux x64 只认 chrome-linux64/chrome（CFT 的 linux64 包）。
    // 若混用跨架构目录，咔咔珂检测不认可，且二进制可能根本无法执行。
    return isArm ? linuxArm : linux64;
}

/** 读取咔咔珂托管浏览器配置 data/browsers.json（缺失时返回默认设置） */
export function readKakakeSettings(dataDir: string): Record<BrowserId, KakakeBrowserSetting> {
    const out = {
        chrome: defaultKakakeSetting('chrome'),
        edge: defaultKakakeSetting('edge'),
        chromium: defaultKakakeSetting('chromium'),
    } as Record<BrowserId, KakakeBrowserSetting>;

    try {
        const file = path.join(dataDir, 'browsers.json');
        if (!fs.existsSync(file)) return out;
        const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
        if (!raw || typeof raw !== 'object') return out;
        for (const id of BROWSER_IDS) {
            const item = raw[id];
            if (!item || typeof item !== 'object') continue;
            const r = item as Record<string, unknown>;
            const s = out[id];
            if (r.mode === 'always' || r.mode === 'plugin' || r.mode === 'idle') s.mode = r.mode;
            const port = Number(r.port);
            if (Number.isInteger(port) && port > 1024 && port < 65535) s.port = port;
            const grace = Number(r.idleGraceSec);
            if (Number.isFinite(grace) && grace >= 5 && grace <= 86400) s.idleGraceSec = grace;
            const active = Number(r.idleActiveSec);
            if (Number.isFinite(active) && active >= 3 && active <= 86400) s.idleActiveSec = active;
            if (typeof r.headless === 'boolean') s.headless = r.headless;
            if (typeof r.extraArgs === 'string') s.extraArgs = r.extraArgs.slice(0, 2000);
        }
    } catch {
        // 配置损坏时使用默认值，不阻断插件加载
    }
    return out;
}

/** 找到咔咔珂托管目录里某个浏览器的可执行文件（没有返回 undefined） */
export function findKakakeManagedExecutable(id: BrowserId, dataDir: string): string | undefined {
    // 咔咔珂不托管安装 Edge（只使用系统已安装版本）
    if (id === 'edge') return undefined;
    const base = path.join(dataDir, 'runtime-deps', 'browsers', id);
    for (const rel of managedExecutableCandidates(id)) {
        const abs = path.join(base, rel);
        if (isExecutable(abs)) return abs;
    }
    return undefined;
}

/** 探测咔咔珂托管的浏览器（仅 Chrome / Chromium；Edge 只走系统浏览器探测） */
export function detectKakakeBrowsers(dataDir: string): KakakeBrowserInfo[] {
    const settings = readKakakeSettings(dataDir);
    return KAKAKE_MANAGED_IDS.map((id) => {
        const executablePath = findKakakeManagedExecutable(id, dataDir);
        return {
            id,
            label: BROWSER_LABELS[id],
            installed: Boolean(executablePath),
            executablePath,
            setting: settings[id],
        };
    });
}

/* ────────────────────────── 系统浏览器探测 ────────────────────────── */

/** Windows 注册表查询 App Paths（失败/耗时都静默） */
function queryWindowsAppPath(exeName: string): string[] {
    if (process.platform !== 'win32') return [];
    try {
        const out = execFileSync(
            'reg',
            ['query', `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`, '/ve'],
            { encoding: 'utf8', timeout: 1500, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        const m = out.match(/REG_SZ\s+(.*)$/m);
        const p = m?.[1]?.trim().replace(/^"|"$/g, '');
        return p && isExecutable(p) ? [p] : [];
    } catch {
        return [];
    }
}

function systemChromePaths(): string[] {
    const home = os.homedir();
    const p = process.platform;
    if (p === 'win32') {
        const prog = process.env.ProgramFiles || 'C:\\Program Files';
        const prog86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        return [
            path.join(prog, 'Google/Chrome/Application/chrome.exe'),
            path.join(prog86, 'Google/Chrome/Application/chrome.exe'),
            path.join(local, 'Google/Chrome/Application/chrome.exe'),
            path.join(prog, 'Google/Chrome Beta/Application/chrome.exe'),
            path.join(prog, 'Google/Chrome Dev/Application/chrome.exe'),
            path.join(prog, 'Google/Chrome SxS/Application/chrome.exe'),
        ];
    }
    if (p === 'darwin') {
        return [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta',
            '/Applications/Google Chrome Dev.app/Contents/MacOS/Google Chrome Dev',
            '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
            path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
        ];
    }
    return [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome-beta',
        '/usr/bin/google-chrome-unstable',
        '/opt/google/chrome/chrome',
        '/usr/local/bin/google-chrome',
        path.join(home, '.local/bin/google-chrome'),
    ];
}

function systemEdgePaths(): string[] {
    const home = os.homedir();
    const p = process.platform;
    if (p === 'win32') {
        const prog = process.env.ProgramFiles || 'C:\\Program Files';
        const prog86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        return [
            path.join(prog, 'Microsoft/Edge/Application/msedge.exe'),
            path.join(prog86, 'Microsoft/Edge/Application/msedge.exe'),
            path.join(local, 'Microsoft/Edge/Application/msedge.exe'),
            path.join(prog, 'Microsoft/Edge Beta/Application/msedge.exe'),
            path.join(prog, 'Microsoft/Edge Dev/Application/msedge.exe'),
            path.join(prog, 'Microsoft/Edge SxS/Application/msedge.exe'),
        ];
    }
    if (p === 'darwin') {
        return [
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Microsoft Edge Beta.app/Contents/MacOS/Microsoft Edge Beta',
            '/Applications/Microsoft Edge Dev.app/Contents/MacOS/Microsoft Edge Dev',
            '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary',
            path.join(home, 'Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'),
        ];
    }
    return [
        '/usr/bin/microsoft-edge',
        '/usr/bin/microsoft-edge-stable',
        '/opt/microsoft/msedge/msedge',
        '/opt/microsoft/msedge-beta/msedge',
        '/opt/microsoft/msedge-dev/msedge',
        '/usr/local/bin/microsoft-edge',
    ];
}

function systemChromiumPaths(): string[] {
    const home = os.homedir();
    const p = process.platform;
    if (p === 'win32') {
        const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        const prog = process.env.ProgramFiles || 'C:\\Program Files';
        return [
            path.join(local, 'Chromium/Application/chrome.exe'),
            path.join(prog, 'Chromium/Application/chrome.exe'),
        ];
    }
    if (p === 'darwin') {
        return [
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
            path.join(home, 'Applications/Chromium.app/Contents/MacOS/Chromium'),
        ];
    }
    return [
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/snap/bin/chromium',
        '/usr/local/bin/chromium',
        path.join(home, '.local/bin/chromium'),
    ];
}

function systemBravePaths(): string[] {
    const p = process.platform;
    if (p === 'win32') {
        const prog = process.env.ProgramFiles || 'C:\\Program Files';
        const prog86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        return [
            path.join(prog, 'BraveSoftware/Brave-Browser/Application/brave.exe'),
            path.join(prog86, 'BraveSoftware/Brave-Browser/Application/brave.exe'),
            path.join(local, 'BraveSoftware/Brave-Browser/Application/brave.exe'),
        ];
    }
    if (p === 'darwin') return ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'];
    return ['/usr/bin/brave', '/usr/bin/brave-browser', '/opt/brave.com/brave/brave', '/snap/bin/brave'];
}

function scanPathEnv(): Array<{ type: InstalledBrowser['type']; executablePath: string }> {
    const out: Array<{ type: InstalledBrowser['type']; executablePath: string }> = [];
    const envPath = process.env.PATH || '';
    const dirs = envPath.split(path.delimiter).filter(Boolean);
    const names: Array<{ name: string; type: InstalledBrowser['type'] }> = process.platform === 'win32'
        ? [
            { name: 'chrome.exe', type: 'chrome' },
            { name: 'chromium.exe', type: 'chromium' },
            { name: 'msedge.exe', type: 'edge' },
            { name: 'brave.exe', type: 'brave' },
        ]
        : [
            { name: 'google-chrome', type: 'chrome' },
            { name: 'google-chrome-stable', type: 'chrome' },
            { name: 'chromium', type: 'chromium' },
            { name: 'chromium-browser', type: 'chromium' },
            { name: 'microsoft-edge', type: 'edge' },
            { name: 'brave-browser', type: 'brave' },
        ];
    for (const dir of dirs) {
        for (const { name, type } of names) {
            const abs = path.join(dir, name);
            if (isExecutable(abs)) out.push({ type, executablePath: abs });
        }
    }
    return out;
}

function scanPuppeteerCache(): string[] {
    const out: string[] = [];
    try {
        const home = os.homedir();
        const roots = process.platform === 'win32'
            ? [path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'puppeteer', 'chrome')]
            : [path.join(home, '.cache', 'puppeteer', 'chrome')];
        const rel = process.platform === 'win32'
            ? 'chrome.exe'
            : process.platform === 'darwin'
                ? 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
                : 'chrome';
        for (const root of roots) {
            if (!isDirectory(root)) continue;
            for (const sub of fs.readdirSync(root)) {
                const dir = path.join(root, sub);
                if (!isDirectory(dir)) continue;
                const exe = path.join(dir, rel);
                if (isExecutable(exe)) out.push(exe);
                // Windows 上 CFT 目录名为 chrome-win64/chrome.exe，补一层子目录
                if (process.platform === 'win32') {
                    for (const inner of ['chrome-win64', 'chrome-win32']) {
                        const p2 = path.join(dir, inner, 'chrome.exe');
                        if (isExecutable(p2)) out.push(p2);
                    }
                }
            }
        }
    } catch { /* ignore */ }
    return out;
}

let systemCache: { at: number; list: InstalledBrowser[] } | null = null;
const SYSTEM_CACHE_TTL = 10_000;

/** 探测系统安装的浏览器（结果缓存 10 秒，避免状态轮询频繁扫盘） */
export function detectSystemBrowsers(force = false): InstalledBrowser[] {
    if (!force && systemCache && Date.now() - systemCache.at < SYSTEM_CACHE_TTL) {
        return systemCache.list;
    }
    const results: InstalledBrowser[] = [];
    const seen = new Set<string>();
    const push = (b: InstalledBrowser) => {
        const key = process.platform === 'win32' ? b.executablePath.toLowerCase() : b.executablePath;
        if (seen.has(key)) return;
        seen.add(key);
        results.push(b);
    };
    const channelOf = (p: string): string => {
        if (/Beta/i.test(p)) return 'beta';
        if (/Dev|unstable/i.test(p)) return 'dev';
        if (/SxS|Canary/i.test(p)) return 'canary';
        return 'stable';
    };

    const scanGroup = (type: InstalledBrowser['type'], paths: string[], source: string) => {
        for (const p of paths) {
            if (p && isExecutable(p)) {
                push({ type, executablePath: p, source, channel: channelOf(p) });
            }
        }
    };

    scanGroup('chrome', systemChromePaths(), 'default-path');
    scanGroup('edge', systemEdgePaths(), 'default-path');
    scanGroup('chromium', systemChromiumPaths(), 'default-path');
    scanGroup('brave', systemBravePaths(), 'default-path');

    if (process.platform === 'win32') {
        for (const p of [...queryWindowsAppPath('chrome.exe'), ...queryWindowsAppPath('msedge.exe')]) {
            const type: InstalledBrowser['type'] = p.toLowerCase().includes('msedge') ? 'edge' : 'chrome';
            push({ type, executablePath: p, source: 'registry', channel: channelOf(p) });
        }
    }

    for (const hit of scanPathEnv()) {
        push({ ...hit, source: 'path-env', channel: 'stable' });
    }
    for (const p of scanPuppeteerCache()) {
        push({ type: 'chromium', executablePath: p, source: 'puppeteer-cache', channel: 'stable' });
    }

    const priority: Record<string, number> = { chrome: 0, edge: 1, chromium: 2, brave: 3, other: 4 };
    results.sort((a, b) => (priority[a.type] ?? 9) - (priority[b.type] ?? 9));

    systemCache = { at: Date.now(), list: results };
    return results;
}

/* ────────────────────────── 聚合环境信息 ────────────────────────── */

export function detectKakakeEnvironment(dataDir: string, hasKakakeApi: boolean): Omit<BrowserEnvironment, 'active' | 'renderToolsPath'> {
    const kakakeBrowsers = detectKakakeBrowsers(dataDir);
    const systemBrowsers = detectSystemBrowsers();

    // 把咔咔珂托管浏览器也以 managed 形式列进系统列表，方便 UI 统一展示
    const merged: InstalledBrowser[] = [
        ...kakakeBrowsers.filter((b) => b.installed && b.executablePath).map((b) => ({
            type: b.id === 'chromium' ? 'chromium' as const : 'chrome' as const,
            executablePath: b.executablePath as string,
            source: 'kakake',
            channel: 'stable',
            managed: true,
            managedId: b.id,
        })),
        ...systemBrowsers,
    ];

    return {
        platform: process.platform,
        arch: process.arch,
        isAndroid: isAndroidRuntime(),
        dataDir,
        browsersDir: path.join(dataDir, 'runtime-deps', 'browsers'),
        kakakeApiAvailable: hasKakakeApi,
        kakakeBrowsers,
        systemBrowsers: merged,
        settings: readKakakeSettings(dataDir),
    };
}
