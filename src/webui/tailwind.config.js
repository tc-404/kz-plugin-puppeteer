/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    darkMode: 'class',
    theme: {
        extend: {
            colors: {
                canvas: 'rgb(var(--c-bg) / <alpha-value>)',
                surface: 'rgb(var(--c-surface) / <alpha-value>)',
                muted: 'rgb(var(--c-muted) / <alpha-value>)',
                line: {
                    DEFAULT: 'rgb(var(--c-border) / <alpha-value>)',
                    strong: 'rgb(var(--c-border-strong) / <alpha-value>)',
                },
                ink: {
                    DEFAULT: 'rgb(var(--c-text) / <alpha-value>)',
                    2: 'rgb(var(--c-text-2) / <alpha-value>)',
                    3: 'rgb(var(--c-text-3) / <alpha-value>)',
                },
                primary: {
                    DEFAULT: 'rgb(var(--c-primary) / <alpha-value>)',
                    hover: 'rgb(var(--c-primary-hover) / <alpha-value>)',
                    soft: 'rgb(var(--c-primary-soft) / <alpha-value>)',
                    fg: 'rgb(var(--c-primary-fg) / <alpha-value>)',
                },
                success: {
                    DEFAULT: 'rgb(var(--c-success) / <alpha-value>)',
                    soft: 'rgb(var(--c-success-soft) / <alpha-value>)',
                },
                warning: {
                    DEFAULT: 'rgb(var(--c-warning) / <alpha-value>)',
                    soft: 'rgb(var(--c-warning-soft) / <alpha-value>)',
                },
                danger: {
                    DEFAULT: 'rgb(var(--c-danger) / <alpha-value>)',
                    soft: 'rgb(var(--c-danger-soft) / <alpha-value>)',
                },
                info: {
                    DEFAULT: 'rgb(var(--c-info) / <alpha-value>)',
                    soft: 'rgb(var(--c-info-soft) / <alpha-value>)',
                },
            },
            fontFamily: {
                sans: ['Inter', 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', 'system-ui', 'sans-serif'],
                mono: ['JetBrains Mono', 'SFMono-Regular', 'Consolas', 'Menlo', 'monospace'],
            },
            borderRadius: {
                card: '12px',
                control: '8px',
                pill: '999px',
            },
            boxShadow: {
                card: 'var(--shadow-card)',
                pop: 'var(--shadow-pop)',
            },
            transitionDuration: {
                DEFAULT: '120ms',
            },
        },
    },
    plugins: [],
}
