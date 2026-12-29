import type { PageId } from '../App'
import type { PluginStatus } from '../types'
import { Save, Menu } from 'lucide-react'

interface HeaderProps {
    title: string
    description: string
    isScrolled: boolean
    status: PluginStatus | null
    currentPage: PageId
    onOpenMenu: () => void
}

export default function Header({
    title,
    description,
    isScrolled,
    status,
    currentPage,
    onOpenMenu,
}: HeaderProps) {
    const isConnected = status?.browser?.connected ?? false

    return (
        <header
            className={`
                sticky top-0 z-20 border-b bg-canvas transition-colors duration-100
                ${isScrolled ? 'border-line' : 'border-transparent'}
            `}
        >
            <div className="mx-auto flex h-12 w-full max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={onOpenMenu}
                        aria-label="打开菜单"
                        className="-ml-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-muted md:hidden"
                    >
                        <Menu size={20} />
                    </button>
                    <div className="flex min-w-0 items-baseline gap-2.5">
                        <h2 className="whitespace-nowrap text-[15px] font-semibold text-ink md:text-base">{title}</h2>
                        <p className="hidden truncate text-[12px] text-ink-3 lg:block">{description}</p>
                    </div>
                </div>

                {currentPage === 'settings' ? (
                    <div className="inline-flex h-7 flex-shrink-0 items-center gap-1.5 rounded-pill border border-line bg-surface px-2.5">
                        <Save size={13} className="text-success" />
                        <span className="text-[12px] font-medium text-ink-2">自动保存</span>
                    </div>
                ) : (
                    <div className="inline-flex h-7 flex-shrink-0 items-center gap-1.5 rounded-pill border border-line bg-surface px-2.5">
                        <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-success' : 'bg-danger'}`}></span>
                        <span className="whitespace-nowrap text-[12px] font-medium text-ink-2">
                            {status ? (isConnected ? '服务正常' : '浏览器未连接') : '检查中…'}
                        </span>
                    </div>
                )}
            </div>
        </header>
    )
}
