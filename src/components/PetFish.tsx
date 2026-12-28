/**
 * 桌面宠物：右下角悬浮的「大肥鱼」
 * 移植自 F:\output\token-usage-viewer\pet.py（PySide6 桌宠版）：
 *   - 透明 / 无边框 / 置顶 / 不在任务栏（窗口属性由 Rust 端 setup 创建时设定）
 *   - 轻微浮动动画、可拖动、左键点击切换余额气泡、低余额时鲸鱼变红
 *   - 启动查询一次余额，之后每 5 分钟自动刷新（与桌宠版 AUTO_REFRESH_MS 一致）
 * 余额数据复用 src/lib/dsBalance.ts（直接调 api.deepseek.com/user/balance，Key 取自 store.dsKey）
 */
import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import whaleSrc from '../assets/whale.png'
import { fetchDsBalance, formatMoney } from '../lib/dsBalance'
import { useAppStore } from '../store'

export default function PetFish() {
  const bal = useAppStore((s) => s.dsBalance)
  const warn = useAppStore((s) => s.dsWarn ?? 0)
  const win = getCurrentWindow()
  const [bubble, setBubble] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  // 透明模式：覆盖全局 #root/body 的背景与边框，让宠物窗口真正悬浮
  // （右下角定位由 Rust 端创建 pet 窗口时一次性完成，前端无需 monitor 权限）
  useEffect(() => {
    document.documentElement.classList.add('pet-mode')
    return () => {
      document.documentElement.classList.remove('pet-mode')
    }
  }, [])

  // 启动查询一次 + 每 5 分钟自动刷新（与 pet.py 的 AUTO_REFRESH_MS 对齐）
  useEffect(() => {
    fetchDsBalance(true)
    const timer = window.setInterval(() => fetchDsBalance(true), 5 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [])

  const low = !!bal?.ok && warn > 0 && bal.totalBalance < warn

  function refresh() {
    fetchDsBalance(true)
    setBubble(true)
  }

  // 全局点击关闭右键菜单
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(null)
    window.addEventListener('mousedown', off)
    return () => window.removeEventListener('mousedown', off)
  }, [menu])

  return (
    <div
      className="pet-root"
      onMouseDown={() => void win.startDragging()}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {bubble && (
        <div className="pet-bubble glass">
          {!bal ? (
            <span className="pet-muted">查询中…</span>
          ) : !bal.ok ? (
            <span className="pet-err">⚠️ {bal.error || '查询失败'}</span>
          ) : (
            <>
              <div className="pet-row">
                <span>余额</span>
                <b className="tabular">{formatMoney(bal.totalBalance, bal.currency)}</b>
              </div>
              <div className="pet-row">
                <span>今日已用</span>
                <b className="tabular">{formatMoney(bal.todayUsed, bal.currency)}</b>
              </div>
              <div className="pet-row">
                <span>累计已用</span>
                <b className="tabular">{formatMoney(bal.totalUsed, bal.currency)}</b>
              </div>
              {low && <div className="pet-warn">⚠️ 低于预警 {formatMoney(warn, bal.currency)}</div>}
            </>
          )}
        </div>
      )}

      <img
        className={'pet-whale' + (low ? ' is-low' : '')}
        src={whaleSrc}
        alt="PRTS 鲸鱼"
        draggable={false}
        onClick={() => setBubble((v) => !v)}
        onDoubleClick={refresh}
      />

      {/* 右键菜单：关闭鲸鱼（替代原右上角 × 按钮） */}
      {menu && (
        <div
          className="pet-ctx glass"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            className="pet-ctx-item"
            onClick={() => void win.close()}
          >
            关闭
          </button>
        </div>
      )}
    </div>
  )
}
