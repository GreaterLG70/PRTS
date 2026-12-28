import { clsx } from 'clsx'
import { LayoutDashboard, Cpu, Activity, Wrench, Trash2 } from 'lucide-react'
import { displayServerUrl } from '../lib/ws'

export interface NavItem {
  id: string
  label: string
  icon: typeof LayoutDashboard
}

// 个人中心/设置合并到点头像进入的「我的」页，故侧栏只保留 5 项主功能
const items: NavItem[] = [
  { id: 'dashboard', label: '总览', icon: LayoutDashboard },
  { id: 'process', label: '进程', icon: Cpu },
  { id: 'network', label: '网络', icon: Activity },
  { id: 'tools', label: '工具', icon: Wrench },
  { id: 'clean', label: '清理', icon: Trash2 },
]

export function Sidebar({
  active,
  onSelect,
}: {
  active: string
  onSelect: (id: string) => void
}) {
  return (
    <aside className="w-60 h-full glass border-r border-border-subtle flex flex-col py-6 px-3 gap-1 shrink-0">
      <div className="flex items-center gap-2.5 px-3 mb-7" data-tauri-drag-region>
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center font-bold text-white shadow-lg shadow-accent/20">
          P
        </div>
        <span className="font-semibold text-lg tracking-tight">PRTS</span>
      </div>

      <nav className="flex flex-col gap-1">
        {items.map((it) => {
          const Icon = it.icon
          // 工具子页（tools-system / tools-shift …）也让侧栏「工具」保持高亮
          const isActive = active === it.id || (it.id === 'tools' && active.startsWith('tools-'))
          return (
            <button
              key={it.id}
              onClick={() => onSelect(it.id)}
              className={clsx(
                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200',
                isActive
                  ? 'bg-accent-soft text-accent'
                  : 'text-content-dim hover:bg-white/5 hover:text-content',
              )}
            >
              <Icon size={18} strokeWidth={isActive ? 2.4 : 2} />
              {it.label}
            </button>
          )
        })}
      </nav>

      <div className="mt-auto px-3 py-3 text-content-faint text-xs">
        服务器 · {displayServerUrl()}
      </div>
    </aside>
  )
}
