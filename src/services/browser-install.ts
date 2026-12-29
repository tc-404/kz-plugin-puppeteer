/**
 * 插件内置浏览器安装器（纯 Node 实现，不依赖系统 unzip / PowerShell / tar）
 *
 * 作用：不依赖咔咔珂宿主的 /api/browser/install，直接下载 Chrome for Testing 官方包并解压到
 * 咔咔珂托管目录 data/runtime-deps/browsers/<id>/，与咔咔珂「渲染工具」使用同一份官方包、
 * 同一个安装目录。旧版咔咔珂在缺少 unzip 的 Linux / Docker / macOS 环境会报
 * `spawn unzip ENOENT`，插件后台的「立即安装」改走本模块后不受该问题影响。
 *
 * Android：咔咔珂 Android 版不提供渲染工具、不下载桌面 Chrome，渲染走系统 WebView CDP 桥接
 * （127.0.0.1:9333），因此本模块在 Android 环境直接拒绝安装。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import AdmZip from 'adm-zip';
import { pluginState } from '../core/state';
import {
    BROWSER_LABELS,
    findKakakeManagedExecutable,
    isAndroidRuntime,
    resolveKakakeDataDir,
} from './browser-env';
import type { BrowserId } from '../types';

export type InstallPhase =
    | 'idle'
    | 'resolving'
    | 'downloading'
    | 'extracting'
    | 'deps'
    | 'verifying'
    | 'done'
    | 'error';

export interface InstallJob {
    phase: InstallPhase;
    percent: number;
    browserId: BrowserId | '';
    message: string;
    error: string;
    startedAt: string;
    finishedAt: string;
}

const CFT_META_URL = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';
const MAX_ENTRIES = 30000;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024 * 1024;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

function idleJob(): InstallJob {
    return { phase: 'idle', percent: 0, browserId: '', message: '', error: '', startedAt: '', finishedAt: '' };
}

let job: InstallJob = idleJob();
let activeAbort: AbortController | null = null;

export function getInstallJob(): InstallJob {
    return { ...job };
}

function isActivePhase(phase: InstallPhase): boolean {
    return phase === 'resolving' || phase === 'downloading' || phase === 'extracting' || phase === 'deps' || phase === 'verifying';
}

function setJob(patch: Partial<InstallJob>): void {
    job = { ...job, ...patch };
}

/**
 * Chrome for Testing JSON 的 platform 值，必须与咔咔珂 browser-install.service.ts 的 cftPlatform() 一致：
 * win32 → win64；darwin → mac-arm64 / mac-x64；linux → linux-arm64（arm64）/ linux64（x64）。
 * 旧实现 Linux arm64 错下 linux64（x64 二进制），导致咔咔珂按 chrome-linux-arm64/chrome 检测不到、
 * 且浏览器无法启动，表现为「安装成功但检测不到 / 渲染超时」。
 */
export function cftPlatformFor(platform: NodeJS.Platform, arch: string): string | null {
    if (platform === 'win32') return 'win64';
    if (platform === 'darwin') return arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
    if (platform === 'linux') return arch === 'arm64' ? 'linux-arm64' : 'linux64';
    return null;
}

function platformKey(): string | null {
    return cftPlatformFor(process.platform, process.arch);
}

async function resolveDownload(signal: AbortSignal): Promise<{ url: string; version: string }> {
    const res = await fetch(CFT_META_URL, { signal, headers: { 'User-Agent': 'kakake-kz-plugin-puppeteer' } });
    if (!res.ok) throw new Error(`解析下载地址失败：HTTP ${res.status}`);
    const data = await res.json() as {
        channels?: { Stable?: { version?: string; downloads?: Record<string, Array<{ platform?: string; url?: string }>> } };
    };
    const stable = data.channels?.Stable;
    const key = platformKey();
    if (!key) throw new Error(`当前平台（${process.platform}/${process.arch}）没有可用的 Chrome for Testing 官方包`);
    const list = stable?.downloads?.chrome || [];
    const hit = list.find((x) => x?.platform === key && typeof x?.url === 'string' && x.url);
    if (!hit?.url) throw new Error(`Chrome for Testing 当前平台没有可用压缩包（${key}）`);
    return { url: hit.url, version: String(stable?.version || '') };
}

async function downloadToFile(url: string, dest: string, label: string, version: string, signal: AbortSignal): Promise<void> {
    const res = await fetch(url, { signal, redirect: 'follow', headers: { 'User-Agent': 'kakake-kz-plugin-puppeteer' } });
    if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length') || 0);
    let received = 0;
    let lastReport = 0;
    const nodeStream = Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    nodeStream.on('data', (chunk: Buffer) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastReport < 150) return;
        lastReport = now;
        const percent = total > 0
            ? 5 + Math.min(65, Math.floor((received / total) * 65))
            : Math.min(65, 5 + Math.floor(received / (1024 * 1024)));
        setJob({ phase: 'downloading', percent, message: `正在下载 ${label} ${version}（${(received / 1024 / 1024).toFixed(1)} MB）…` });
    });
    await pipeline(nodeStream, fs.createWriteStream(dest));
}

function safeJoin(baseDir: string, entryName: string): string {
    const cleaned = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    const target = path.resolve(baseDir, cleaned);
    const baseResolved = path.resolve(baseDir);
    if (target !== baseResolved && !target.startsWith(baseResolved + path.sep)) {
        throw new Error(`安装包内存在非法路径：${entryName}`);
    }
    return target;
}

function readEntryData(entry: AdmZip.IZipEntry): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const e = entry as unknown as {
            getDataAsync?: (cb: (buf: Buffer, err?: Error) => void) => void;
            getData: () => Buffer;
        };
        if (typeof e.getDataAsync === 'function') {
            e.getDataAsync((buf, err) => (err ? reject(err) : resolve(buf)));
            return;
        }
        try { resolve(e.getData()); } catch (err) { reject(err); }
    });
}

/** 逐条目安全解压（保留 Unix 权限位与包内安全符号链接，兼容 macOS .app 结构） */
async function extractZip(archive: string, targetDir: string, signal: AbortSignal): Promise<void> {
    const zip = new AdmZip(archive);
    const entries = zip.getEntries();
    if (entries.length > MAX_ENTRIES) throw new Error(`安装包条目过多（${entries.length} 个），已中止解压`);

    let declaredTotal = 0;
    for (const entry of entries) {
        if (entry.isDirectory) continue;
        const declared = Number((entry.header as unknown as { size?: number } | undefined)?.size ?? 0);
        if (!Number.isFinite(declared) || declared <= 0) continue;
        if (declared > MAX_ENTRY_BYTES) throw new Error('安装包解压体积超限，已中止解压');
        declaredTotal += declared;
        if (declaredTotal > MAX_TOTAL_BYTES) throw new Error('安装包解压体积超限，已中止解压');
    }

    const total = entries.length;
    const isWin = process.platform === 'win32';
    let done = 0;
    let writtenBytes = 0;

    for (const entry of entries) {
        if (signal.aborted) throw new Error('安装已取消');
        done += 1;

        const rawName = String(entry.entryName ?? '').replace(/\\/g, '/');
        if (!rawName || rawName.includes('\0')) throw new Error('安装包内存在非法条目名，已中止解压');
        if (rawName.startsWith('/') || /^[a-zA-Z]:/.test(rawName)) {
            throw new Error(`安装包内含绝对路径条目：${rawName}`);
        }
        const target = safeJoin(targetDir, rawName);

        const mode = (Number(entry.attr) >>> 16) & 0xffff;
        const kind = mode & 0xf000;
        const isDir = rawName.endsWith('/') || entry.isDirectory || kind === 0x4000;
        const isRegular = kind === 0x8000 || kind === 0;
        const isSymlink = kind === 0xa000;

        if (isDir) {
            fs.mkdirSync(target, { recursive: true });
            continue;
        }

        if (isSymlink) {
            const data = await readEntryData(entry);
            const linkTarget = data.toString('utf8').trim();
            const baseResolved = path.resolve(targetDir);
            const resolved = path.resolve(path.dirname(target), linkTarget);
            const safe = !!linkTarget && !path.isAbsolute(linkTarget)
                && (resolved === baseResolved || resolved.startsWith(baseResolved + path.sep));
            if (!isWin && safe) {
                fs.mkdirSync(path.dirname(target), { recursive: true });
                try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
                fs.symlinkSync(linkTarget, target);
            } else if (!isWin) {
                throw new Error(`安装包内含非法符号链接：${rawName} -> ${linkTarget}`);
            }
        } else if (isRegular) {
            const data = await readEntryData(entry);
            writtenBytes += data.length;
            if (data.length > MAX_ENTRY_BYTES || writtenBytes > MAX_TOTAL_BYTES) {
                throw new Error('安装包解压体积超限，已中止解压');
            }
            fs.mkdirSync(path.dirname(target), { recursive: true });
            await fs.promises.writeFile(target, data);
            const perm = mode & 0o777;
            if (!isWin && perm) {
                try { fs.chmodSync(target, perm | 0o600); } catch { /* ignore */ }
            }
        } else {
            throw new Error(`安装包内含不支持的文件类型：${rawName}`);
        }

        if (done % 10 === 0 || done === total) {
            setJob({
                phase: 'extracting',
                percent: 70 + Math.floor((done / total) * 25),
                message: `正在解压…（${done}/${total}）`,
            });
            await new Promise<void>((resolve) => setImmediate(resolve));
        }
    }
}

/** Linux 运行依赖：best-effort，失败不阻断（与咔咔珂渲染工具同一份依赖列表） */
function installLinuxDeps(): Promise<void> {
    return new Promise((resolve) => {
        if (process.platform !== 'linux' || isAndroidRuntime()) { resolve(); return; }
        const pkgs = [
            'libnss3', 'libatk1.0-0', 'libatk-bridge2.0-0', 'libcups2', 'libdrm2',
            'libxkbcommon0', 'libxcomposite1', 'libxdamage1', 'libxfixes3', 'libxrandr2',
            'libgbm1', 'libasound2', 'libpango-1.0-0', 'libcairo2',
        ];
        let settled = false;
        const finish = (warn?: string) => {
            if (settled) return;
            settled = true;
            if (warn) pluginState.log('warn', warn);
            resolve();
        };
        try {
            const child = spawn('sh', ['-c', `apt-get update -qq && apt-get install -y -qq ${pkgs.join(' ')}`], { stdio: 'ignore' });
            const timer = setTimeout(() => {
                try { child.kill('SIGKILL'); } catch { /* ignore */ }
                finish('系统依赖安装超时，已跳过；如启动失败请手动安装 Chrome 运行库');
            }, 180_000);
            timer.unref?.();
            child.on('error', () => { clearTimeout(timer); finish('未找到 sh，跳过系统依赖安装'); });
            child.on('close', (code) => {
                clearTimeout(timer);
                finish(code === 0 ? undefined : '系统依赖自动安装未成功，如浏览器无法启动请手动安装运行库');
            });
        } catch {
            finish('系统依赖安装启动失败，已跳过');
        }
    });
}

/** 开始安装（后台执行，立即返回） */
export async function startBrowserInstall(browserId: BrowserId): Promise<{ ok: boolean; message?: string }> {
    if (isAndroidRuntime()) {
        return { ok: false, message: 'Android 版使用系统 WebView 渲染引擎（无需下载桌面浏览器）' };
    }
    if (browserId !== 'chrome' && browserId !== 'chromium') {
        return { ok: false, message: '仅支持安装 Chrome / Chromium（Edge 只能使用系统已安装版本）' };
    }
    if (isActivePhase(job.phase) || activeAbort) {
        return { ok: false, message: '已有安装任务进行中' };
    }
    if (!platformKey()) {
        return { ok: false, message: `当前平台（${process.platform}/${process.arch}）不支持自动安装` };
    }

    const dataDir = resolveKakakeDataDir(pluginState.dataPath);
    const targetDir = path.join(dataDir, 'runtime-deps', 'browsers', browserId);
    const tmpDir = path.join(pluginState.dataPath, '.tmp-install', `${browserId}-${Date.now()}`);
    const controller = new AbortController();
    activeAbort = controller;
    const label = BROWSER_LABELS[browserId] || browserId;

    setJob({
        phase: 'resolving', percent: 2, browserId, message: '正在解析下载地址…',
        error: '', startedAt: new Date().toISOString(), finishedAt: '',
    });
    pluginState.log('info', `开始安装 ${label} | 平台=${process.platform}/${process.arch} | CFT=${platformKey()} | 目标目录=${targetDir}`);

    const finishError = (message: string) => {
        setJob({ phase: 'error', percent: job.percent, message: '安装失败', error: message, finishedAt: new Date().toISOString() });
        pluginState.log('error', `${label} 安装失败: ${message}`);
    };

    void (async () => {
        const guard = setTimeout(() => { try { controller.abort(new Error('安装超时')); } catch { /* ignore */ } }, INSTALL_TIMEOUT_MS);
        guard.unref?.();
        try {
            fs.mkdirSync(tmpDir, { recursive: true });
            const archive = path.join(tmpDir, 'browser.zip');

            const info = await resolveDownload(controller.signal);
            if (controller.signal.aborted) throw new Error('安装已取消');
            setJob({ phase: 'downloading', percent: 5, message: `正在下载 ${label} ${info.version}…` });
            pluginState.log('info', `${label} 开始下载: ${info.url.slice(0, 120)}…`);
            await downloadToFile(info.url, archive, label, info.version, controller.signal);
            if (controller.signal.aborted) throw new Error('安装已取消');

            setJob({ phase: 'extracting', percent: 70, message: '正在解压…' });
            // 清掉旧安装，避免新旧文件混在一起
            try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch { /* ignore */ }
            fs.mkdirSync(targetDir, { recursive: true });
            await extractZip(archive, targetDir, controller.signal);
            if (controller.signal.aborted) throw new Error('安装已取消');

            setJob({ phase: 'deps', percent: 96, message: '正在检查运行依赖…' });
            await installLinuxDeps();
            if (controller.signal.aborted) throw new Error('安装已取消');

            setJob({ phase: 'verifying', percent: 98, message: '正在校验…' });
            const exe = findKakakeManagedExecutable(browserId, dataDir);
            if (!exe) throw new Error(`解压完成但未找到匹配 ${process.platform}/${process.arch} 的可执行文件（${path.join(targetDir, '...')}），安装包结构或平台可能不匹配`);
            if (process.platform !== 'win32') {
                try { fs.chmodSync(exe, 0o755); } catch { /* ignore */ }
            }
            setJob({ phase: 'done', percent: 100, message: `${label} 安装完成`, error: '', finishedAt: new Date().toISOString() });
            pluginState.log('info', `${label} 安装完成: ${exe}`);
        } catch (e) {
            const reason = controller.signal.reason;
            const reasonMsg = reason instanceof Error ? reason.message : '';
            const msg = reasonMsg || (e instanceof Error ? e.message : String(e));
            finishError(msg === '安装超时' ? '安装超时（超过 10 分钟）' : msg);
        } finally {
            clearTimeout(guard);
            if (activeAbort === controller) activeAbort = null;
            try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
        }
    })();

    return { ok: true };
}

/** 取消正在进行的安装（插件卸载时调用） */
export function cancelBrowserInstall(): void {
    if (activeAbort) {
        try { activeAbort.abort(new Error('插件卸载，安装已取消')); } catch { /* ignore */ }
        activeAbort = null;
    }
    if (isActivePhase(job.phase)) {
        setJob({ phase: 'error', message: '安装已取消', error: '安装已取消', finishedAt: new Date().toISOString() });
    }
}
