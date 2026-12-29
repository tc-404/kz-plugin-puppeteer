import { useState, useEffect } from 'react'
import { Play, RotateCcw, Square, CheckCircle, XCircle, Globe, Laptop, Lock } from 'lucide-react'
import type { PluginStatus } from '../types'
import { authFetch } from '../utils/api'
import { showToast } from '../hooks/useToast'

interface StatusPageProps {
    status: PluginStatus | null
    onRefresh: () => void
}

// 格式化运行时长
function formatUptime(uptimeMs: number): string {
    const seconds = Math.floor(uptimeMs / 1000)
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const secs = seconds % 60

    if (days > 0) {
        return `${days}天 ${hours}小时 ${minutes}分 ${secs}秒`
    } else if (hours > 0) {
        return `${hours}小时 ${minutes}分 ${secs}秒`
    } else if (minutes > 0) {
        return `${minutes}分 ${secs}秒`
    } else {
        return `${secs}秒`
    }
}

export default function StatusPage({ status, onRefresh }: StatusPageProps) {
    const browser = status?.browser
    const [displayUptime, setDisplayUptime] = useState<string>('-')
    // 记录上次同步时的基准信息
    const [syncInfo, setSyncInfo] = useState<{ baseUptime: number; syncTime: number } | null>(null)

    // 当 status.uptime 变化时同步基准值
    useEffect(() => {
        if (status?.uptime !== undefined && status.uptime > 0) {
            setSyncInfo({
                baseUptime: status.uptime,
                syncTime: Date.now()
            })
        }
    }, [status?.uptime])

    // 每秒更新显示
    useEffect(() => {
        if (!syncInfo) {
            setDisplayUptime('-')
            return
        }

        const updateUptime = () => {
            const elapsed = Date.now() - syncInfo.syncTime
            setDisplayUptime(formatUptime(syncInfo.baseUptime + elapsed))
        }

        updateUptime()
        const interval = setInterval(updateUptime, 1000)
        return () => clearInterval(interval)
    }, [syncInfo])

    const browserAction = async (action: string, name: string) => {
        showToast(`正在${name}浏览器...`, 'info')
        try {
            const data = await authFetch('/browser/' + action, { method: 'POST' })
            const success = data.code === 0
            showToast(data.message || (success ? `${name}成功` : `${name}失败`), success ? 'success' : 'error')
            setTimeout(onRefresh, 1000)
        } catch (e) {
            showToast(`${name}失败: ` + (e as Error).message, 'error')
        }
    }

    const stats: { label: string; value: string; small?: boolean }[] = [
        { label: '总渲染次数', value: String(browser?.totalRenders || 0) },
        { label: '失败次数', value: String(browser?.failedRenders || 0) },
        { label: '当前页面数', value: String(browser?.pageCount || 0) },
        { label: '运行时长', value: displayUptime, small: true },
    ]

    const address = browser?.mode === 'remote'
        ? browser?.browserWSEndpoint || '-'
        : (browser?.cdpUrl || browser?.executablePath || '-')

    return (
        <div className="space-y-6">
            {/* Stats */}
            <section className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4">
                {stats.map((item) => (
                    <div key={item.label} className="card p-4 md:p-6">
                        <div className="text-[12px] font-medium text-ink-3">{item.label}</div>
                        <div
                            className={`tabular mt-2 break-words text-right font-semibold leading-tight text-ink ${
                                item.small ? 'text-[16px] md:text-[20px]' : 'text-[24px] md:text-[28px]'
                            }`}
                        >
                            {item.value}
                        </div>
                    </div>
                ))}
            </section>

            {/* Browser Control */}
            <section className="card card-pad">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h3 className="text-[15px] font-semibold text-ink">浏览器控制</h3>
                        <p className="mt-1 text-[13px] text-ink-2">启动、重启或停止 Puppeteer 浏览器实例</p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <button onClick={() => browserAction('start', '启动')} className="btn btn-secondary">
                            <Play size={15} className="text-success" />
                            启动
                        </button>
                        <button onClick={() => browserAction('restart', '重启')} className="btn btn-secondary">
                            <RotateCcw size={15} className="text-warning" />
                            重启
                        </button>
                        <button onClick={() => browserAction('stop', '停止')} className="btn btn-soft-danger">
                            <Square size={14} />
                            停止
                        </button>
                    </div>
                </div>
            </section>

            {/* System Info */}
            <section className="card card-pad">
                <div className="mb-4">
                    <h3 className="text-[15px] font-semibold text-ink">系统信息</h3>
                    <p className="mt-1 text-[13px] text-ink-2">当前实例连接状态与运行参数</p>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="kv-item">
                        <span className="kv-label">连接状态</span>
                        <span className={`kv-value inline-flex items-center gap-1.5 ${browser?.connected ? 'text-success' : 'text-danger'}`}>
                            {browser?.connected ? <CheckCircle size={14} /> : <XCircle size={14} />}
                            {browser?.connected ? '已连接' : '未连接'}
                        </span>
                    </div>
                    <div className="kv-item">
                        <span className="kv-label">连接模式</span>
                        <span className="kv-value inline-flex items-center gap-1.5">
                            {browser?.mode === 'remote' ? <Globe size={14} className="text-info" /> : <Laptop size={14} className="text-ink-2" />}
                            {browser?.mode === 'remote' ? '远程连接' : '本地启动'}
                        </span>
                    </div>
                    <div className="kv-item">
                        <span className="kv-label">浏览器来源</span>
                        <span className="kv-value truncate" title={browser?.providerLabel || browser?.provider}>
                            {browser?.providerLabel || browser?.provider || '—'}
                        </span>
                    </div>
                    <div className="kv-item">
                        <span className="kv-label">浏览器版本</span>
                        <span className="kv-value truncate" title={browser?.version}>{browser?.version || '-'}</span>
                    </div>
                    <div className="kv-item md:col-span-2">
                        <span className="kv-label">浏览器地址</span>
                        <span className="kv-value truncate font-mono text-[12px]" title={address}>{address}</span>
                    </div>
                    <div className="kv-item">
                        <span className="kv-label">
                            <Lock size={13} />
                            代理服务器
                        </span>
                        <span
                            className={`kv-value truncate font-mono text-[12px] ${browser?.proxy?.server ? '' : 'font-normal text-ink-3'}`}
                            title={browser?.proxy?.server}
                        >
                            {browser?.proxy?.server || '未配置'}
                        </span>
                    </div>
                    {browser?.proxy?.server && (
                        <div className="kv-item">
                            <span className="kv-label">
                                <Globe size={13} />
                                Bypass 列表
                            </span>
                            <span className="kv-value truncate font-mono text-[12px]" title={browser?.proxy?.bypassList}>
                                {browser?.proxy?.bypassList || '-'}
                            </span>
                        </div>
                    )}
                </div>
            </section>
        </div>
    )
}
