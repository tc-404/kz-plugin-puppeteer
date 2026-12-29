import { CheckCircle2, Info, AlertTriangle, XCircle } from 'lucide-react'
import { useToasts, type Toast, type ToastType } from '../hooks/useToast'

const typeMeta: Record<ToastType, { icon: React.ReactNode; tone: string }> = {
    success: { icon: <CheckCircle2 size={16} />, tone: 'text-success' },
    error: { icon: <XCircle size={16} />, tone: 'text-danger' },
    warning: { icon: <AlertTriangle size={16} />, tone: 'text-warning' },
    info: { icon: <Info size={16} />, tone: 'text-info' },
}

export default function ToastContainer() {
    const toasts = useToasts()

    return (
        <div className="pointer-events-none fixed left-4 right-4 top-3 z-[100] flex flex-col items-stretch gap-2 sm:left-auto sm:right-5 sm:top-4 sm:items-end">
            {toasts.map((toast: Toast) => (
                <div
                    key={toast.id}
                    className={`
                        pointer-events-auto flex w-full items-center gap-2 rounded-card border border-line bg-surface px-3.5 py-2.5
                        text-[13px] font-medium text-ink shadow-pop sm:w-auto sm:min-w-[220px] sm:max-w-[400px]
                        ${toast.hiding ? 'toast-exit' : 'toast-enter'}
                    `}
                >
                    <span className={`flex-shrink-0 ${typeMeta[toast.type].tone}`}>{typeMeta[toast.type].icon}</span>
                    <span className="min-w-0">{toast.message}</span>
                </div>
            ))}
        </div>
    )
}
