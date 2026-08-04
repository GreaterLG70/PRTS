import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useAppStore } from '../store'
import { LogOut, Sun, Moon, UserCircle, Settings as SettingsIcon, Sparkles, Info, Minus, Square, X } from 'lucide-react'
import { runAiAnalysis } from '../lib/aiAnalyze'

export function Topbar({
  title,
  onNavigate,
}: {
  title: string
  onNavigate: (page: string) => void
}) {
  const user = useAppStore((s) => s.user)
  const avatar = useAppStore((s) => s.avatar)
  const theme = useAppStore((s) => s.theme)
  const toggleTheme = useAppStore((s) => s.toggleTheme)
  const logout = useAppStore((s) => s.logout)
  const aiEnabled = useAppStore((s) => s.aiEnabled)
  const setAiEnabled = useAppStore((s) => s.setAiEnabled)
  const analysisBusy = useAppStore((s) => s.analysisBusy)

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const avatarBtnRef = useRef<HTMLButtonElement>(null)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 })

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const openMenu = () => {
    if (avatarBtnRef.current) {
      const r = avatarBtnRef.current.getBoundingClientRect()
      setMenuPos({ top: r.bottom + 8, right: window.innerWidth - r.right })
    }
    setMenuOpen((o) => !o)
  }

  const go = (page: string) => {
    setMenuOpen(false)
    onNavigate(page)
  }

  const toggleAi = () => {
    const next = !aiEnabled
    setAiEnabled(next)
    if (next) runAiAnalysis() // 开启时基于已有数据立即分析一次
  }

  return (
    <header className="h-16 px-6 flex items-center justify-between border-b border-border-subtle glass shrink-0 select-none">
      {/* 标题区作为拖拽区（无边框窗口靠它移动） */}
      <div className="flex items-center gap-3" data-tauri-drag-region>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        <span className="text-content-faint text-xs px-2 py-0.5 rounded-full bg-white/5 border border-border-subtle">
          online
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={toggleTheme}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-white/5 hover:text-content transition-colors"
          title="切换主题"
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <span className="text-content-dim text-sm">{user}</span>

        {/* 头像按钮：菜单通过 Portal 渲染到 body，避免被 header 毛玻璃裁剪 */}
        <button
          ref={avatarBtnRef}
          onClick={openMenu}
          onMouseDown={(e) => e.stopPropagation()}
          title="菜单"
          className={`rounded-full transition-all ${
            menuOpen ? 'ring-2 ring-accent/50' : 'hover:ring-2 hover:ring-accent/40'
          }`}
        >
          {avatar ? (
            <img
              src={avatar}
              alt={user ?? ''}
              className="w-9 h-9 rounded-full object-cover border border-border-subtle"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-accent-2 to-accent flex items-center justify-center text-white text-sm font-bold">
              {user?.slice(0, 1).toUpperCase()}
            </div>
          )}
        </button>

        <button
          onClick={logout}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-danger/10 hover:text-danger transition-colors"
          title="退出登录"
        >
          <LogOut size={17} />
        </button>

        <span className="w-px h-6 bg-border-subtle mx-1" />

        {/* 自定义窗口控制（替代原生标题栏） */}
        <WindowControls />
      </div>

      {/* 下拉菜单：Portal 到 body，fixed 定位，z 最高，不被任何祖先裁剪 */}
      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }}
            className="w-56 rounded-xl border border-border-subtle glass p-1.5 z-[1000] shadow-2xl shadow-black/40"
          >
            <MenuRow
              icon={<UserCircle size={16} />}
              label="个人中心"
              onClick={() => go('profile')}
            />
            <MenuRow
              icon={<SettingsIcon size={16} />}
              label="设置"
              onClick={() => go('settings')}
            />

            <div className="my-1 border-t border-border-subtle/60" />

            <div
              className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-white/5 cursor-pointer"
              onClick={toggleAi}
            >
              <span className="flex items-center gap-2 text-sm text-content">
                <Sparkles size={15} className={aiEnabled ? 'text-accent-2' : 'text-content-dim'} />
                AI 分析
              </span>
              <span
                className={`relative w-9 h-5 rounded-full transition-colors ${
                  aiEnabled ? 'bg-accent' : 'bg-white/15'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    aiEnabled ? 'translate-x-4' : ''
                  }`}
                />
              </span>
            </div>
            {analysisBusy && (
              <div className="px-3 pb-1 text-[11px] text-content-faint">分析中…</div>
            )}

            <div className="my-1 border-t border-border-subtle/60" />

            <MenuRow icon={<Info size={16} />} label="关于" onClick={() => go('about')} />
          </div>,
          document.body,
        )}
    </header>
  )
}

function MenuRow({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-content hover:bg-white/5 transition-colors"
    >
      <span className="text-content-dim">{icon}</span>
      {label}
    </button>
  )
}

/** 自定义窗口按钮：最小化 / 最大化 / 关闭（替代难看的原生标题栏） */
function WindowControls() {
  const win = getCurrentWindow()
  const guard = (fn: () => Promise<unknown>) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn().catch(() => {})
  }
  return (
    <div className="flex items-center gap-1">
      <button
        onClick={guard(() => win.minimize())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-white/10 hover:text-content transition-colors"
        title="最小化"
      >
        <Minus size={16} />
      </button>
      <button
        onClick={guard(() => win.toggleMaximize())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-white/10 hover:text-content transition-colors"
        title="最大化"
      >
        <Square size={13} />
      </button>
      <button
        onClick={guard(() => win.close())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-danger/15 hover:text-danger transition-colors"
        title="关闭（最小化到托盘）"
      >
        <X size={16} />
      </button>
    </div>
  )
}
