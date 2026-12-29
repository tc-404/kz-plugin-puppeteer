/**
 * Kakake 扩展插件（kz-plugin-*）：Puppeteer 渲染服务
 *
 * 不绑定任何连接、不接收消息事件，只提供本机渲染 API 与网页后台：
 * - 提供 HTML / 模板 / URL 截图渲染 API（/plugin/<ID>/api/* 免登录，供其它插件 / 外部调用）
 * - 后台管理接口（/api/Plugin/ext/<ID>/*，需登录）
 * - 浏览器由咔咔珂「渲染工具」统一安装与管理，本插件不再自带下载器
 *
 * @author AQiaoYo（原 napcat-plugin-puppeteer）· kakake 扩展适配
 * @license MIT
 */

import { initConfigUI } from './config';
import { pluginState } from './core/state';
import {
    initBrowser,
    closeBrowser,
    restartBrowser,
    getBrowserStatus,
    getBrowserEnvironment,
    screenshot,
    renderHtml,
    screenshotUrl,
} from './services/puppeteer-service';
import { startBrowserInstall, getInstallJob, cancelBrowserInstall } from './services/browser-install';
import type { PluginContext, ScreenshotOptions } from './types';

export const PLUGIN_VERSION = '1.1.0';

/** 框架配置 UI Schema：咔咔珂控制台会读取此导出来展示配置弹窗 */
export const plugin_config_ui: any[] = [];

/** 解析请求体（咔咔珂已解析 JSON；这里兼容原始流 / 字符串 body 的旧调用方式） */
async function parseRequestBody(req: any): Promise<any> {
    let body = req?.body;
    if (typeof body === 'string') {
        try { return JSON.parse(body); } catch { return {}; }
    }
    if (body && typeof body === 'object' && Object.keys(body).length > 0) {
        return body;
    }
    if (req && typeof req.on === 'function') {
        try {
            const raw = await new Promise<string>((resolve) => {
                let data = '';
                req.on('data', (chunk: any) => { data += chunk; });
                req.on('end', () => resolve(data));
                req.on('error', () => resolve(data));
            });
            if (raw) return JSON.parse(raw);
        } catch (e) {
            pluginState.log('error', '解析请求体失败:', e);
        }
    }
    return body && typeof body === 'object' ? body : {};
}

/** 统一错误响应 */
function fail(res: any, status: number, message: string): void {
    res.status(status).json({ code: -1, message });
}

/**
 * 插件初始化：加载配置、生成配置 Schema、注册路由与网页后台
 */
const plugin_init = async (ctx: PluginContext) => {
    try {
        pluginState.initFromContext(ctx);
        pluginState.loadConfig(ctx);
        pluginState.log('info', `初始化完成 | id=${ctx.pluginName} | 数据目录=${ctx.dataPath}`);

        // 生成配置 schema（控制台配置弹窗）
        try {
            const schema = initConfigUI(ctx);
            plugin_config_ui.length = 0;
            plugin_config_ui.push(...(schema || []));
        } catch (e) {
            pluginState.logDebug('initConfigUI 失败，已跳过', e);
        }

        // 注册 WebUI 路由
        const router = ctx.router;

        // 静态资源：plugins/<ID>/webui → /plugin/<ID>/files/static/...
        if (router?.static) router.static('/static', 'webui');

        // ==================== 免登录 API（供其它插件 / 外部调用）====================
        // 实际地址：/plugin/<插件ID>/api/...

        router.getNoAuth?.('/info', (_req: any, res: any) => {
            res.json({
                code: 0,
                data: {
                    pluginName: ctx.pluginName,
                    version: PLUGIN_VERSION,
                    type: 'kz-plugin',
                    runtime: 'kakake',
                },
            });
        });

        router.getNoAuth?.('/status', async (_req: any, res: any) => {
            pluginState.logDebug('API 请求: GET /status (NoAuth)');
            try {
                const browserStatus = await getBrowserStatus();
                res.json({
                    code: 0,
                    data: {
                        pluginName: pluginState.pluginName,
                        version: PLUGIN_VERSION,
                        uptime: pluginState.getUptime(),
                        uptimeFormatted: pluginState.getUptimeFormatted(),
                        enabled: pluginState.config.enabled,
                        browser: browserStatus,
                    },
                });
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        router.getNoAuth?.('/browser/status', async (_req: any, res: any) => {
            pluginState.logDebug('API 请求: GET /browser/status (NoAuth)');
            try {
                res.json({ code: 0, data: await getBrowserStatus() });
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        // 截图接口 GET（免登录）：快速 URL 截图；raw=true 直接返回图片流
        router.getNoAuth?.('/screenshot', async (req: any, res: any) => {
            const url = req.query?.url as string;
            pluginState.logDebug('API 请求: GET /screenshot (NoAuth)', { url, query: req.query });
            try {
                if (!url) return fail(res, 400, '缺少 url 参数');

                const options: ScreenshotOptions = {
                    file: url,
                    file_type: 'auto',
                    encoding: (req.query?.encoding as any) || 'base64',
                    selector: req.query?.selector as string,
                    fullPage: req.query?.fullPage === 'true',
                    type: (req.query?.type as any) || 'png',
                };

                const result = await screenshot(options);
                if (!result.status) return fail(res, 500, result.message || '截图失败');

                if (req.query?.raw === 'true') {
                    const contentType = options.type === 'jpeg' ? 'image/jpeg'
                        : options.type === 'webp' ? 'image/webp' : 'image/png';
                    res.type(contentType);
                    if (options.encoding === 'base64') {
                        res.send(Buffer.from(result.data as string, 'base64'));
                    } else {
                        res.send(result.data);
                    }
                } else {
                    res.json({ code: 0, data: result.data, time: result.time });
                }
            } catch (e) {
                pluginState.log('error', '截图失败:', e);
                fail(res, 500, String(e));
            }
        });

        // 截图接口 POST（免登录）：URL / HTML / file://，支持分页、视口、编码
        router.postNoAuth?.('/screenshot', async (req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /screenshot (NoAuth)');
            try {
                const body = await parseRequestBody(req);
                if (!body.file) return fail(res, 400, '缺少 file 参数');

                const options: ScreenshotOptions = {
                    file: body.file,
                    file_type: body.file_type || 'auto',
                    data: body.data,
                    selector: body.selector,
                    type: body.type || 'png',
                    quality: body.quality,
                    encoding: body.encoding || 'base64',
                    fullPage: body.fullPage,
                    omitBackground: body.omitBackground,
                    multiPage: body.multiPage,
                    setViewport: body.setViewport,
                    pageGotoParams: body.pageGotoParams,
                    headers: body.headers,
                    retry: body.retry,
                    waitForTimeout: body.waitForTimeout,
                    waitForSelector: body.waitForSelector,
                };

                const result = await screenshot(options);
                if (result.status) {
                    res.json({ code: 0, data: result.data, time: result.time });
                } else {
                    fail(res, 500, result.message || '截图失败');
                }
            } catch (e) {
                pluginState.log('error', '截图失败:', e);
                fail(res, 500, String(e));
            }
        });

        // 渲染 HTML 接口 POST（免登录）：html 或 file 二选一，html 优先
        router.postNoAuth?.('/render', async (req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /render (NoAuth)');
            try {
                const body = await parseRequestBody(req);
                if (!body.html && !body.file) return fail(res, 400, '缺少 html 或 file 参数');

                const options: ScreenshotOptions = {
                    file: body.html || body.file,
                    file_type: body.html ? 'htmlString' : (body.file_type || 'auto'),
                    data: body.data,
                    selector: body.selector || 'body',
                    type: body.type || 'png',
                    quality: body.quality,
                    encoding: body.encoding || 'base64',
                    fullPage: body.fullPage,
                    omitBackground: body.omitBackground,
                    multiPage: body.multiPage,
                    setViewport: body.setViewport,
                    pageGotoParams: body.pageGotoParams,
                    waitForTimeout: body.waitForTimeout,
                    waitForSelector: body.waitForSelector,
                };

                const result = await screenshot(options);
                if (result.status) {
                    res.json({ code: 0, data: result.data, time: result.time });
                } else {
                    fail(res, 500, result.message || '渲染失败');
                }
            } catch (e) {
                pluginState.log('error', '渲染失败:', e);
                fail(res, 500, String(e));
            }
        });

        // ==================== 需登录 API（后台管理）====================
        // 实际地址：/api/Plugin/ext/<插件ID>/...

        router.get?.('/config', (_req: any, res: any) => {
            res.json({ code: 0, data: pluginState.getConfig() });
        });

        router.post?.('/config', async (req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /config');
            try {
                const body = await parseRequestBody(req);
                pluginState.setConfig(ctx, body);
                pluginState.log('info', '配置已保存');
                res.json({ code: 0, message: 'ok', data: pluginState.getConfig() });
            } catch (err) {
                pluginState.log('error', '保存配置失败:', err);
                fail(res, 500, String(err));
            }
        });

        // 浏览器环境信息：咔咔珂托管浏览器 / 系统浏览器 / 当前连接状态
        router.get?.('/environment', async (_req: any, res: any) => {
            try {
                res.json({ code: 0, data: await getBrowserEnvironment() });
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        router.post?.('/browser/start', async (_req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /browser/start');
            try {
                const success = await initBrowser();
                if (success) res.json({ code: 0, message: '浏览器已启动' });
                else fail(res, 500, '启动浏览器失败（未找到可用浏览器，请在咔咔珂渲染工具中安装或配置路径）');
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        router.post?.('/browser/stop', async (_req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /browser/stop');
            try {
                await closeBrowser();
                res.json({ code: 0, message: '浏览器已关闭' });
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        // 插件内置浏览器安装：不依赖宿主 /api/browser/install（旧版咔咔珂缺 unzip 会报 spawn unzip ENOENT）
        // 下载 Chrome for Testing 官方包并解压到咔咔珂托管目录 data/runtime-deps/browsers/<id>/
        router.post?.('/browser/install', async (req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /browser/install');
            try {
                const body = await parseRequestBody(req);
                const browserId = body?.browserId;
                if (browserId !== 'chrome' && browserId !== 'chromium') {
                    return fail(res, 400, '仅支持安装 Chrome / Chromium（Edge 只能使用系统已安装版本）');
                }
                const result = await startBrowserInstall(browserId);
                if (!result.ok) return fail(res, 400, result.message || '启动安装失败');
                res.json({ code: 0, message: '已开始安装', data: getInstallJob() });
            } catch (e) {
                pluginState.log('error', '启动浏览器安装失败:', e);
                fail(res, 500, e instanceof Error ? e.message : String(e));
            }
        });

        router.get?.('/browser/install/status', (_req: any, res: any) => {
            res.json({ code: 0, data: getInstallJob() });
        });

        router.post?.('/browser/restart', async (_req: any, res: any) => {
            pluginState.logDebug('API 请求: POST /browser/restart');
            try {
                const success = await restartBrowser();
                if (success) res.json({ code: 0, message: '浏览器已重启' });
                else fail(res, 500, '重启浏览器失败');
            } catch (e) {
                fail(res, 500, String(e));
            }
        });

        // 网页后台页面
        router.page?.({
            path: 'admin',
            title: 'Puppeteer 渲染服务',
            icon: '🎨',
            htmlFile: 'webui/index.html',
            description: '管理 Puppeteer 渲染服务',
        });
        // 旧路径兼容（老书签 / 外部链接）
        router.page?.({
            path: 'puppeteer-dashboard',
            title: 'Puppeteer 渲染服务',
            icon: '🎨',
            htmlFile: 'webui/index.html',
            description: '管理 Puppeteer 渲染服务',
        });

        pluginState.log('info', 'WebUI 路由已注册:');
        pluginState.log('info', `  - 免登录 API: /plugin/${ctx.pluginName}/api/`);
        pluginState.log('info', `  - 需登录 API: /api/Plugin/ext/${ctx.pluginName}/`);
        pluginState.log('info', `  - 插件后台: /plugin/${ctx.pluginName}/page/admin`);

        // 初始化浏览器（失败不阻止插件加载：控制台仍可查看环境/改配置，首次渲染时会再次尝试）
        if (pluginState.config.enabled) {
            const success = await initBrowser();
            if (!success) {
                pluginState.log('warn', '浏览器初始化失败，请检查咔咔珂「渲染工具 → 浏览器环境」或插件设置');
            }
        }

        pluginState.log('info', '插件初始化完成');
    } catch (error) {
        pluginState.log('error', '插件初始化失败:', error);
    }
};

/** 插件卸载：关闭/断开浏览器、清理定时器 */
const plugin_cleanup = async (ctx?: PluginContext) => {
    try {
        cancelBrowserInstall();
        await closeBrowser();
        pluginState.log('info', '插件已卸载');
    } catch (e) {
        pluginState.log('warn', '插件卸载时出错:', e);
    }
};

/** 获取当前配置 */
export const plugin_get_config = async (_ctx?: PluginContext) => {
    return pluginState.getConfig();
};

/** 设置配置（深合并 + 类型清洗并落盘） */
export const plugin_set_config = async (ctx: PluginContext, config: any) => {
    pluginState.setConfig(ctx, config || {});
    pluginState.log('info', '配置已通过控制台更新');
};

// 导出服务函数，供其它扩展插件通过 ctx.getPluginExports('kz-plugin-puppeteer') 直接调用
export {
    screenshot,
    renderHtml,
    screenshotUrl,
    initBrowser,
    closeBrowser,
    restartBrowser,
    getBrowserStatus,
    getBrowserEnvironment,
};

export {
    plugin_init,
    plugin_cleanup,
};
