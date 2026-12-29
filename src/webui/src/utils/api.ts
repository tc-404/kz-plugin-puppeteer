import type { ApiResponse } from '../types'

declare global {
    interface Window {
        __KAKAKE_PLUGIN_ID__?: string
        __KAKAKE_PLUGIN_ACCOUNT__?: string
        __PLUGIN_NAME__?: string
    }
}

// 解析插件 ID（咔咔珂宿主会注入 window.__KAKAKE_PLUGIN_ID__）
function resolvePluginName(): string {
    if (window.__KAKAKE_PLUGIN_ID__) return window.__KAKAKE_PLUGIN_ID__
    if (window.__PLUGIN_NAME__) return window.__PLUGIN_NAME__
    try {
        if (window.parent && (window.parent as Window).__KAKAKE_PLUGIN_ID__) {
            return (window.parent as Window).__KAKAKE_PLUGIN_ID__ as string
        }
    } catch {
        // 跨域 iframe 读取父窗口会抛错，忽略
    }
    const extMatch = location.pathname.match(/\/ext\/([^/]+)/)
    if (extMatch) return decodeURIComponent(extMatch[1])
    const pluginMatch = location.pathname.match(/\/plugin\/([^/]+)/)
    if (pluginMatch) return decodeURIComponent(pluginMatch[1])
    return 'kz-plugin-puppeteer'
}

const PLUGIN_NAME = resolvePluginName()

// 咔咔珂扩展插件（kz-plugin-*）没有账号层：路径不带 /a/<账号>
const API_BASE_NO_AUTH = `/plugin/${encodeURIComponent(PLUGIN_NAME)}/api`
const API_BASE_AUTH = `/api/Plugin/ext/${encodeURIComponent(PLUGIN_NAME)}`

function buildUrl(base: string, path: string): string {
    const url = new URL(base + path, window.location.origin)
    return url.toString()
}

// 免登录 API（渲染、状态查询等）
export async function noAuthFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const res = await fetch(buildUrl(API_BASE_NO_AUTH, path), {
        ...options,
        headers: { 'Content-Type': 'application/json', ...options.headers },
    })
    if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `HTTP ${res.status}`)
    }
    return res.json()
}

// 需登录 API（配置管理、浏览器控制、环境信息——依赖同源控制台登录 Cookie）
export async function authFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const res = await fetch(buildUrl(API_BASE_AUTH, path), {
        ...options,
        headers: { 'Content-Type': 'application/json', ...options.headers },
    })
    if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `HTTP ${res.status}`)
    }
    return res.json()
}

// 咔咔珂宿主控制台接口（如 /api/browser/install、/api/browser/status）
// 与插件后台同源，直接带控制台登录 Cookie；用于触发与咔咔珂「渲染工具」完全相同的内置安装
export async function hostFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
    const res = await fetch(new URL(path, window.location.origin).toString(), {
        credentials: 'same-origin',
        ...options,
        headers: { 'Content-Type': 'application/json', ...options.headers },
    })
    const text = await res.text()
    let data: any = null
    try { data = text ? JSON.parse(text) : null } catch { data = null }
    if (!res.ok) {
        throw new Error(data?.message || text || `HTTP ${res.status}`)
    }
    return data as T
}
