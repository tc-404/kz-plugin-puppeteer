export interface BrowserStatus {
    connected: boolean
    version?: string
    pageCount: number
    pid?: number
    executablePath?: string
    browserWSEndpoint?: string
    mode?: 'local' | 'remote'
    provider?: 'remote' | 'android-webview' | 'custom' | 'kakake-managed' | 'system'
    providerLabel?: string
    cdpUrl?: string
    browserId?: string
    owned?: boolean
    proxy?: {
        server?: string
        bypassList?: string
    }
    totalRenders: number
    failedRenders: number
}

export interface PluginStatus {
    browser: BrowserStatus
    uptime: number
    uptimeFormatted: string
    enabled?: boolean
    version?: string
}

export interface ApiResponse<T = unknown> {
    code: number
    data?: T
    message?: string
    time?: number
}

export interface BrowserProxyConfig {
    server?: string
    username?: string
    password?: string
    bypassList?: string
}

export interface PluginConfig {
    enabled: boolean
    debug: boolean
    browser: {
        browserId?: 'auto' | 'chrome' | 'edge' | 'chromium'
        maxPages: number
        timeout: number
        headless: boolean
        executablePath?: string
        browserWSEndpoint?: string
        args?: string[]
        defaultViewportWidth: number
        defaultViewportHeight: number
        deviceScaleFactor: number
        proxy?: BrowserProxyConfig
    }
}

export interface KakakeBrowserSetting {
    mode: 'always' | 'plugin' | 'idle'
    port: number
    idleGraceSec: number
    idleActiveSec: number
    headless: boolean
    extraArgs: string
}

export interface KakakeBrowserInfo {
    id: 'chrome' | 'edge' | 'chromium'
    label: string
    installed: boolean
    executablePath?: string
    setting: KakakeBrowserSetting
}

export interface InstalledBrowser {
    type: 'chrome' | 'chromium' | 'edge' | 'brave' | 'other'
    executablePath: string
    source: string
    channel: string
    version?: string
    managed?: boolean
    managedId?: 'chrome' | 'edge' | 'chromium'
}

export interface BrowserEnvironment {
    platform: string
    arch: string
    isAndroid: boolean
    dataDir: string
    browsersDir: string
    kakakeApiAvailable: boolean
    kakakeBrowsers: KakakeBrowserInfo[]
    systemBrowsers: InstalledBrowser[]
    settings: Record<'chrome' | 'edge' | 'chromium', KakakeBrowserSetting>
    active: BrowserStatus
    renderToolsPath: string
}

export interface RenderOptions {
    html?: string
    file?: string
    file_type?: 'url' | 'htmlString' | 'file' | 'auto'
    encoding?: 'base64' | 'binary'
    data?: Record<string, unknown>
    selector?: string
    waitForSelector?: string
    omitBackground?: boolean
    waitForTimeout?: number
    setViewport?: {
        width?: number
        height?: number
        deviceScaleFactor?: number
    }
}

export interface RenderResult {
    code: number
    data?: string | string[]
    message?: string
    time?: number
}
