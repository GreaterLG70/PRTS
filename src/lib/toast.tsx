import { useEffect, useState } from 'react'

export type ToastType = 'info' | 'success' | 'warn' | 'error'

interface Toast {
  msg: string
  type: ToastType
  id: number
}

// 极简全局消息总线：任何模块 import { showToast } 即可弹提示，<ToastHost /> 在 App 根渲染。
let listeners: ((t: Toast) => void)[] = []
let idc = 0

export function showToast(msg: string, type: ToastType = 'info') {
  const t: Toast = { msg, type, id: ++idc }
  listeners.slice().forEach((l) => l(t))
}

function subscribe(l: (t: Toast) => void) {
  listeners.push(l)
  return () => {
    listeners = listeners.filter((x) => x !== l)
  }
}

const STYLE: Record<ToastType, string> = {
  info: 'border-accent/30',
  success: 'border-success/40',
  warn: 'border-warning/50',
  error: 'border-danger/50',
}
const DOT: Record<ToastType, string> = {
  info: 'bg-accent',
  success: 'bg-success',
  warn: 'bg-warning',
  error: 'bg-danger',
}

export function ToastHost() {
  const [items, setItems] = useState<Toast[]>([])

  useEffect(
    () =>
      subscribe((t) => {
        setItems((xs) => [...xs, t])
        // 4.2s 后自动消失
        window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), 4200)
      }),
    [],
  )

  if (!items.length) return null

  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
      {items.map((t) => (
        <div
          key={t.id}
          className={`rounded-sm px-4 py-3 text-sm border-l-2 ${STYLE[t.type]} text-content max-w-xs bg-[#1f1f1f] text-[#eeeeee]`}
        >
          <span className="flex items-center gap-2.5">
            <span className={`inline-block w-2 h-2 shrink-0 rotate-45 ${DOT[t.type]}`} />
            <span className="leading-snug">{t.msg}</span>
          </span>
        </div>
      ))}
    </div>
  )
}
