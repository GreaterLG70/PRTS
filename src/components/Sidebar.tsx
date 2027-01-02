import { clsx } from 'clsx'
import { LayoutDashboard, Cpu, Activity, Wrench, Trash2 } from 'lucide-react'
import { displayServerUrl } from '../lib/ws'

export interface NavItem {
  id: string
  label: string
  icon: typeof LayoutDashboard
  /** 英文眉标（全大写，显示在导航项右侧） */
  code: string
}

// 个人中心/设置合并到点头像进入的「我的」页，故侧栏只保留 5 项主功能
const items: NavItem[] = [
  { id: 'dashboard', label: '总览', code: 'Overview', icon: LayoutDashboard },
  { id: 'process', label: '进程', code: 'Process', icon: Cpu },
  { id: 'network', label: '网络', code: 'Network', icon: Activity },
  { id: 'tools', label: '工具', code: 'Tools', icon: Wrench },
  { id: 'clean', label: '清理', code: 'Clean', icon: Trash2 },
]

/**
 * 深炭外壳侧栏（双极下恒为深炭）：徽记 + S.V.R.D. 字标 + 三色对位条 + 导航。
 * 激活项以信号黄左侧竖条与黄字标记，保持 2px 微圆角的工业质感。
 */
export function Sidebar({
  active,
  onSelect,
  omegaUnlocked = false,
}: {
  active: string
  onSelect: (id: string) => void
  /** Ω 模式解锁后：字标旁显示 Ω 标识（仅视觉提示，无任何功能入口变化） */
  omegaUnlocked?: boolean
}) {
  return (
    <aside className="w-[236px] h-full shrink-0 flex flex-col bg-shell text-shell-ink border-r border-white/10">
      {/* 品牌区（同时是窗口拖拽区） */}
      <div className="px-5 pt-5 pb-4" data-tauri-drag-region>
        <div className="flex items-center gap-3" data-tauri-drag-region>
          <img src="/svrd-emblem-dark.svg" alt="SVRD" draggable={false} className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="ef-wordmark text-[20px] text-white">S.V.R.D.</span>
              {omegaUnlocked && (
                <span className="ef-eyebrow text-[#fffa00] border border-[#fffa00]/60 px-1.5 py-px">Ω</span>
              )}
            </div>
            <div className="ef-eyebrow text-shell-dim mt-1 truncate">Survival Void Resistance Directive</div>
          </div>
        </div>
        <div className="ef-tricolor mt-4">
          <i />
          <i />
          <i />
        </div>
      </div>

      {/* 导航 */}
      <div className="px-5 mt-2 mb-2">
        <span className="ef-eyebrow text-shell-dim">// Navigation</span>
      </div>
      <nav className="flex flex-col gap-0.5 px-3">
        {items.map((it) => {
          const Icon = it.icon
          // 工具子页（tools-system / tools-shift …）也让侧栏「工具」保持高亮
          const isActive =
            active === it.id ||
            (it.id === 'tools' && (active.startsWith('tools-') || active.startsWith('omega-')))
          return (
            <button
              key={it.id}
              onClick={() => onSelect(it.id)}
              className={clsx(
                'relative flex items-center gap-3 pl-4 pr-3 py-2.5 rounded-sm text-sm transition-colors duration-200',
                isActive ? 'bg-white/[0.07] text-[#fffa00]' : 'text-shell-dim hover:bg-white/[0.04] hover:text-white',
              )}
            >
              {/* 激活：左侧信号黄竖条 */}
              <span
                className={clsx(
                  'absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-[17px] bg-[#fffa00] transition-opacity',
                  isActive ? 'opacity-100' : 'opacity-0',
                )}
              />
              <Icon size={17} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
              <span className="font-medium flex-1 text-left">{it.label}</span>
              <span className="ef-eyebrow text-[9px] opacity-60">{it.code}</span>
            </button>
          )
        })}
      </nav>

      <div className="mt-auto px-5 py-4 border-t border-white/10">
        <div className="ef-eyebrow text-shell-dim">// Link</div>
        <div className="text-xs text-shell-ink/80 mt-1 truncate">{displayServerUrl()}</div>
      </div>
    </aside>
  )
}
