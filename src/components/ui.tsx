import { clsx } from 'clsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** 毛玻璃卡片基类 */
export function GlassCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={clsx('glass p-5', className)}>{children}</div>
}

type ButtonVariant = 'primary' | 'ghost' | 'danger'

/** 统一按钮——渐变主按钮 / 幽灵按钮，杜绝 2.2 里 _btn_style 散落复制 */
export function Button({
  children,
  variant = 'primary',
  className,
  ...props
}: { variant?: ButtonVariant; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const base = 'px-4 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]'
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-gradient-to-r from-accent to-accent-2 text-white hover:shadow-lg hover:shadow-accent/25',
    ghost: 'bg-white/5 text-content border border-border-subtle hover:bg-white/10',
    danger: 'bg-danger/15 text-danger border border-danger/30 hover:bg-danger/25',
  }
  return (
    <button className={clsx(base, variants[variant], className)} {...props}>
      {children}
    </button>
  )
}

/** 指标卡片——监控数值用等宽数字，不跳动 */
export function StatCard({
  label,
  value,
  unit,
  trend,
  accent,
}: {
  label: string
  value: string | number
  unit?: string
  trend?: number
  accent?: boolean
}) {
  return (
    <GlassCard className="flex flex-col gap-1.5">
      <span className="text-content-dim text-xs uppercase tracking-wider">{label}</span>
      <span className={clsx('tabular text-2xl font-semibold', accent ? 'text-accent' : 'text-content')}>
        {value}
        {unit && <span className="text-content-dim text-sm ml-1 font-normal">{unit}</span>}
      </span>
      {trend !== undefined && (
        <span className={clsx('text-xs tabular', trend > 0 ? 'text-danger' : 'text-success')}>
          {trend > 0 ? '▲' : '▼'} {Math.abs(trend)}%
        </span>
      )}
    </GlassCard>
  )
}
