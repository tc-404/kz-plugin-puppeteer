/**
 * 插件配置模块
 * 定义默认配置和咔咔珂控制台的配置 Schema
 */

import type { PluginContext } from './types';
import type { PluginConfig, BrowserConfig } from './types';

/** 默认浏览器配置 */
export const DEFAULT_BROWSER_CONFIG: BrowserConfig = {
    browserId: 'auto',
    executablePath: '',
    browserWSEndpoint: '',
    headless: true,
    args: [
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
    ],
    proxy: undefined,
    maxPages: 10,
    timeout: 30000,
    defaultViewportWidth: 800,
    defaultViewportHeight: 600,
    deviceScaleFactor: 1,
};

/** 默认配置 */
export const DEFAULT_CONFIG: PluginConfig = {
    enabled: true,
    browser: { ...DEFAULT_BROWSER_CONFIG },
    debug: false,
};

/**
 * 初始化配置 Schema（咔咔珂控制台「插件配置」弹窗里的表单）
 *
 * 只暴露顶层开关类配置；浏览器路径、视口、代理、并发等高级项在插件后台页面管理。
 * 注意：咔咔珂控制台只渲染 string / multi-select 的 description，其余类型只显示 label。
 */
export function initConfigUI(ctx: PluginContext) {
    const C = ctx.NapCatConfig;
    return C.combine(
        C.boolean('enabled', '启用渲染服务', DEFAULT_CONFIG.enabled, '关闭后不再提供截图/渲染接口；浏览器管理仍可在后台页面使用'),
        C.boolean('debug', '调试日志', DEFAULT_CONFIG.debug ?? false, '开启后在咔咔珂「日志」页输出详细渲染参数与耗时'),
    );
}

export function getDefaultConfig(): PluginConfig {
    return {
        ...DEFAULT_CONFIG,
        browser: { ...DEFAULT_BROWSER_CONFIG, args: [...(DEFAULT_BROWSER_CONFIG.args || [])] },
    };
}
