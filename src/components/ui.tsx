import { clsx } from 'clsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** 面板卡片基类：混凝土面板 + 1px 细线 + 4px 微圆角 */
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

/** 统一按钮——SVRD 式「变形主按钮」：2px→6px，左侧竖条悬停变三角
 *  primary：信号黄实心；ghost：深炭（浅色极性下为白底）；danger：红描边 */
export function Button({
  children,
  variant = 'primary',
  className,
  ...props
}: { variant?: ButtonVariant; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const variants: Record<ButtonVariant, string> = {
    primary: 'svrd-btn svrd-btn--yellow',
    ghost: 'svrd-btn svrd-btn--dark',
    danger: 'svrd-btn svrd-btn--danger',
  }
  return (
    <button className={clsx(variants[variant], className)} {...props}>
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
      <span className="ef-eyebrow text-content-dim">// {label}</span>
      <span className={clsx('tabular text-3xl font-bold', accent ? 'text-accent' : 'text-content')}>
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
