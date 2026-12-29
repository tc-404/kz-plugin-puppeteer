import type { PageId } from '../App'
import {
    LayoutGrid,
    Zap,
    FileText,
    Settings,
    Github,
    Sun,
    X
} from 'lucide-react'

interface SidebarProps {
    currentPage: PageId
    onPageChange: (page: PageId) => void
    mobileOpen: boolean
    onClose: () => void
}

const menuItems: { id: PageId; label: string; icon: React.ReactNode }[] = [
    { id: 'status', label: '仪表盘', icon: <LayoutGrid size={18} /> },
    { id: 'test', label: '截图调试', icon: <Zap size={18} /> },
    { id: 'settings', label: '系统设置', icon: <Settings size={18} /> },
    { id: 'api', label: '接口文档', icon: <FileText size={18} /> },
]

export default function Sidebar({ currentPage, onPageChange, mobileOpen, onClose }: SidebarProps) {
    return (
        <aside
            className={`
                fixed inset-y-0 left-0 z-50 flex w-60 flex-shrink-0 flex-col border-r border-line bg-surface
                transition-transform duration-150 ease-out
                md:static md:z-10 md:translate-x-0
                ${mobileOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full'}
            `}
        >
            {/* Brand */}
            <div className="flex h-14 items-center justify-between gap-2 border-b border-line px-4">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-control bg-ink text-surface">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                            <polyline points="2 17 12 22 22 17"></polyline>
                            <polyline points="2 12 12 17 22 12"></polyline>
                        </svg>
                    </div>
                    <div className="leading-tight">
                        <h1 className="text-[15px] font-semibold text-ink">Puppeteer</h1>
                        <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-ink-3">Render Service</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭菜单"
                    className="flex h-8 w-8 items-center justify-center rounded-control text-ink-2 hover:bg-muted md:hidden"
                >
                    <X size={18} />
                </button>
            </div>

            {/* Navigation */}
            <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4">
                {menuItems.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        className={`sidebar-item w-full text-left ${currentPage === item.id ? 'active' : ''}`}
                        onClick={() => {
                            onPageChange(item.id)
                            onClose()
                        }}
                    >
                        {item.icon}
                        <span>{item.label}</span>
                    </button>
                ))}
            </nav>

            {/* Footer Links */}
            <div className="space-y-1 px-2 pb-2">
                <a
                    href="https://github.com/AQiaoYo/napcat-plugin-puppeteer"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sidebar-item h-9 no-underline"
                >
                    <Github size={16} />
                    <span>原作者</span>
                </a>
                <a
                    href="https://github.com/tc-404/kz-plugin-puppeteer"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sidebar-item h-9 no-underline"
                >
                    <Github size={16} />
                    <span>修改者</span>
                </a>
            </div>

            {/* Theme hint：只读提示，不是按钮 */}
            <div className="border-t border-line px-4 py-3">
                <div className="flex items-center gap-2 text-[12px] text-ink-3">
                    <Sun size={14} />
                    <span>主题跟随系统</span>
                </div>
            </div>
        </aside>
    )
}
