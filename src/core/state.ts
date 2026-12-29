/**
 * 状态管理模块
 * 插件全局状态类，封装配置、日志、上下文等
 */

import fs from 'fs';
import path from 'path';
import { getDefaultConfig, DEFAULT_BROWSER_CONFIG } from '../config';
import type {
    PluginContext,
    PluginLogger,
    PluginConfig,
    BrowserConfig,
    BrowserIdChoice,
} from '../types';

/** 日志前缀 */
const LOG_TAG = '[Puppeteer]';

/** 类型守卫：判断是否为对象 */
function isObject(v: unknown): v is Record<string, unknown> {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function normalizeBrowserId(v: unknown): BrowserIdChoice | undefined {
    if (v === 'auto' || v === 'chrome' || v === 'edge' || v === 'chromium') return v;
    return undefined;
}

/**
 * 配置清洗函数
 * 确保从文件读取 / 接口提交的配置符合预期类型；未知字段丢弃，非法值保留 base 当前值
 */
export function sanitizeConfig(raw: unknown, baseConfig?: PluginConfig): PluginConfig {
    const base = baseConfig
        ? {
            ...baseConfig,
            browser: { ...DEFAULT_BROWSER_CONFIG, ...(baseConfig.browser || {}) },
        }
        : getDefaultConfig();
    if (!isObject(raw)) return base;
    const out: PluginConfig = {
        ...base,
        browser: { ...base.browser },
    };

    // enabled
    if (typeof raw['enabled'] === 'boolean') {
        out.enabled = raw['enabled'];
    }

    // debug
    if (typeof raw['debug'] === 'boolean') {
        out.debug = raw['debug'];
    }

    // browser config
    const rawBrowser = raw['browser'];
    if (isObject(rawBrowser)) {
        const b = rawBrowser;
        const browserConfig: BrowserConfig = { ...base.browser };

        const browserId = normalizeBrowserId(b['browserId']);
        if (browserId) browserConfig.browserId = browserId;

        if (typeof b['executablePath'] === 'string') {
            browserConfig.executablePath = b['executablePath'].trim();
        }
        if (typeof b['browserWSEndpoint'] === 'string') {
            browserConfig.browserWSEndpoint = b['browserWSEndpoint'].trim();
        }
        if (typeof b['headless'] === 'boolean') {
            browserConfig.headless = b['headless'];
        }
        if (Array.isArray(b['args'])) {
            browserConfig.args = b['args']
                .filter((x): x is string => typeof x === 'string')
                .map((s) => s.trim())
                .filter(Boolean);
        }
        if (typeof b['maxPages'] === 'number' && Number.isFinite(b['maxPages']) && b['maxPages'] > 0) {
            browserConfig.maxPages = Math.min(64, Math.max(1, Math.round(b['maxPages'])));
        }
        if (typeof b['timeout'] === 'number' && Number.isFinite(b['timeout']) && b['timeout'] > 0) {
            browserConfig.timeout = Math.min(10 * 60 * 1000, Math.max(1000, Math.round(b['timeout'])));
        }
        if (typeof b['defaultViewportWidth'] === 'number' && Number.isFinite(b['defaultViewportWidth']) && b['defaultViewportWidth'] > 0) {
            browserConfig.defaultViewportWidth = Math.min(10000, Math.max(50, Math.round(b['defaultViewportWidth'])));
        }
        if (typeof b['defaultViewportHeight'] === 'number' && Number.isFinite(b['defaultViewportHeight']) && b['defaultViewportHeight'] > 0) {
            browserConfig.defaultViewportHeight = Math.min(20000, Math.max(50, Math.round(b['defaultViewportHeight'])));
        }
        if (typeof b['deviceScaleFactor'] === 'number' && Number.isFinite(b['deviceScaleFactor']) && b['deviceScaleFactor'] > 0) {
            browserConfig.deviceScaleFactor = Math.min(8, Math.max(0.25, b['deviceScaleFactor']));
        }

        // proxy config
        const rawProxy = b['proxy'];
        if (isObject(rawProxy)) {
            const proxy = rawProxy;
            browserConfig.proxy = {
                server: typeof proxy['server'] === 'string' ? proxy['server'].trim() : undefined,
                username: typeof proxy['username'] === 'string' ? proxy['username'] : undefined,
                password: typeof proxy['password'] === 'string' ? proxy['password'] : undefined,
                bypassList: typeof proxy['bypassList'] === 'string' ? proxy['bypassList'] : undefined,
            };
        }

        out.browser = browserConfig;
    }

    return out;
}

/**
 * 插件全局状态类
 * 封装配置、日志、上下文等，提供统一的状态管理接口
 */
class PluginState {
    /** 日志器 */
    logger: PluginLogger | null = null;
    /** 插件上下文（供浏览器适配层使用） */
    ctx: PluginContext | null = null;
    /** 插件配置 */
    config: PluginConfig = getDefaultConfig();
    /** 配置文件路径 */
    configPath: string = '';
    /** 数据目录路径（data/<插件ID>） */
    dataPath: string = '';
    /** 插件名称 */
    pluginName: string = '';
    /** 插件启动时间戳 */
    startTime: number = 0;
    /** 是否已初始化 */
    initialized: boolean = false;

    /**
     * 通用日志方法
     */
    log(level: 'info' | 'warn' | 'error', msg: string, ...args: unknown[]): void {
        if (!this.logger) return;
        try {
            this.logger[level](`${LOG_TAG} ${msg}`, ...args);
        } catch {
            /* 日志失败不影响业务 */
        }
    }

    /**
     * 调试日志
     */
    logDebug(msg: string, ...args: unknown[]): void {
        if (!this.config.debug) return;
        if (this.logger?.debug) {
            this.logger.debug(`${LOG_TAG} ${msg}`, ...args);
        } else if (this.logger?.info) {
            this.logger.info(`${LOG_TAG} [DEBUG] ${msg}`, ...args);
        }
    }

    /**
     * 从 ctx 初始化状态
     */
    initFromContext(ctx: PluginContext): void {
        this.ctx = ctx;
        this.logger = ctx.logger;
        this.configPath = ctx.configPath || '';
        this.pluginName = ctx.pluginName || '';
        this.dataPath = ctx.dataPath
            || (ctx.configPath ? path.dirname(ctx.configPath) : path.join(process.cwd(), 'data', 'kz-plugin-puppeteer'));
        this.startTime = Date.now();
    }

    /**
     * 获取运行时长（毫秒）
     */
    getUptime(): number {
        return Date.now() - this.startTime;
    }

    /**
     * 获取格式化的运行时长
     */
    getUptimeFormatted(): string {
        const uptime = this.getUptime();
        const seconds = Math.floor(uptime / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        const days = Math.floor(hours / 24);

        if (days > 0) return `${days}天${hours % 24}小时`;
        if (hours > 0) return `${hours}小时${minutes % 60}分钟`;
        if (minutes > 0) return `${minutes}分钟${seconds % 60}秒`;
        return `${seconds}秒`;
    }

    /**
     * 加载配置
     */
    loadConfig(ctx?: PluginContext): void {
        const configPath = ctx?.configPath || this.configPath;
        try {
            if (typeof configPath === 'string' && configPath && fs.existsSync(configPath)) {
                const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                this.config = sanitizeConfig(raw);
                this.logDebug('已加载本地配置', { path: configPath });
            } else {
                this.config = getDefaultConfig();
                if (configPath) this.saveConfig(ctx, this.config);
                this.logDebug('配置文件不存在，已创建默认配置', { path: configPath });
            }
        } catch (error) {
            this.log('error', '加载配置失败，使用默认配置:', error);
            this.config = getDefaultConfig();
        }
        this.initialized = true;
    }

    /**
     * 保存配置（原子写：先写临时文件再 rename，避免断电/并发留下半截 JSON）
     */
    saveConfig(ctx: PluginContext | undefined, config?: PluginConfig): void {
        const configPath = ctx?.configPath || this.configPath;
        if (!configPath) return;
        const configToSave = config || this.config;
        try {
            const configDir = path.dirname(String(configPath));
            if (!fs.existsSync(configDir)) {
                fs.mkdirSync(configDir, { recursive: true });
            }
            const tmp = `${configPath}.tmp-${process.pid}`;
            fs.writeFileSync(tmp, JSON.stringify(configToSave, null, 2), 'utf-8');
            try {
                fs.renameSync(tmp, configPath);
            } catch {
                // Windows 杀软/同步盘偶发锁文件导致 rename 失败：退回直接覆盖写
                fs.writeFileSync(configPath, JSON.stringify(configToSave, null, 2), 'utf-8');
                try { fs.unlinkSync(tmp); } catch { /* ignore */ }
            }
            this.config = configToSave;
            this.logDebug('配置已保存', { path: configPath });
        } catch (error) {
            this.log('error', '保存配置失败:', error);
        }
    }

    /**
     * 获取当前配置的副本
     */
    getConfig(): PluginConfig {
        return JSON.parse(JSON.stringify(this.config));
    }

    /**
     * 获取当前配置的只读引用（内部使用）
     */
    get current(): PluginConfig {
        return this.config;
    }

    /**
     * 合并并设置配置（深合并一层 browser；保存前做类型清洗）
     */
    setConfig(ctx: PluginContext | undefined, partialConfig: Partial<PluginConfig> & Record<string, any>): PluginConfig {
        const partial = isObject(partialConfig) ? partialConfig : {};
        const mergedRaw: Record<string, unknown> = { ...this.config, ...partial };
        if (isObject(partial['browser'])) {
            mergedRaw['browser'] = { ...this.config.browser, ...(partial['browser'] as Record<string, unknown>) };
        }
        const next = sanitizeConfig(mergedRaw, this.config);
        this.config = next;
        if (ctx) this.saveConfig(ctx);
        return next;
    }
}

/** 导出单例状态对象 */
export const pluginState = new PluginState();
