import { useState, useEffect, useRef } from 'react'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import StatusPage from './pages/StatusPage'
import TestPage from './pages/TestPage'
import ApiPage from './pages/ApiPage'
import SettingsPage from './pages/SettingsPage'
import ToastContainer from './components/ToastContainer'
import { useStatus } from './hooks/useStatus'
import { useTheme } from './hooks/useTheme'

export type PageId = 'status' | 'test' | 'api' | 'settings'

const pageConfig: Record<PageId, { title: string; desc: string }> = {
    status: { title: '仪表盘', desc: '查看插件和服务概览' },
    test: { title: '截图调试', desc: '测试 HTML 渲染效果' },
    api: { title: '接口文档', desc: '开发者调用参考' },
    settings: { title: '系统设置', desc: '插件配置与环境管理' },
}

function App() {
    const [currentPage, setCurrentPage] = useState<PageId>('status')
    const [isScrolled, setIsScrolled] = useState(false)
    const [mobileNavOpen, setMobileNavOpen] = useState(false)
    const mainRef = useRef<HTMLElement>(null)
    const { status, fetchStatus } = useStatus()

    // 初始化主题
    useTheme()

    // 定时刷新状态
    useEffect(() => {
        fetchStatus()
        const interval = setInterval(fetchStatus, 5000)
        return () => clearInterval(interval)
    }, [fetchStatus])

    const handleScroll = (e: React.UIEvent<HTMLElement>) => {
        setIsScrolled(e.currentTarget.scrollTop > 8)
    }

    const handlePageChange = (page: PageId) => {
        setCurrentPage(page)
        setMobileNavOpen(false)
        mainRef.current?.scrollTo({ top: 0 })
    }

    const renderPage = () => {
        switch (currentPage) {
            case 'status':
                return <StatusPage status={status} onRefresh={fetchStatus} />
            case 'test':
                return <TestPage />
            case 'api':
                return <ApiPage />
            case 'settings':
                return <SettingsPage />
            default:
                return <StatusPage status={status} onRefresh={fetchStatus} />
        }
    }

    return (
        <div className="flex h-screen overflow-hidden bg-canvas text-ink">
            <ToastContainer />

            <Sidebar
                currentPage={currentPage}
                onPageChange={handlePageChange}
                mobileOpen={mobileNavOpen}
                onClose={() => setMobileNavOpen(false)}
            />

            {mobileNavOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/40 md:hidden"
                    onClick={() => setMobileNavOpen(false)}
                />
            )}

            <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
                <main
                    ref={mainRef}
                    className="relative h-full flex-1 overflow-y-auto overflow-x-hidden"
                    onScroll={handleScroll}
                >
                    <Header
                        title={pageConfig[currentPage].title}
                        description={pageConfig[currentPage].desc}
                        isScrolled={isScrolled}
                        status={status}
                        currentPage={currentPage}
                        onOpenMenu={() => setMobileNavOpen(true)}
                    />

                    <div className="mx-auto w-full max-w-[1120px] px-4 pb-12 pt-4 sm:px-6 md:pt-6">
                        <div className="page-enter">
                            {renderPage()}
                        </div>
                    </div>
                </main>
            </div>
        </div>
    )
}

export default App
