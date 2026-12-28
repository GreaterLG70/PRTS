import { useEffect, useRef, useState } from 'react'
import {
  Power, RotateCw, Moon, Lock, Clock, XCircle, Wifi, WifiOff, Send,
  Wrench, CalendarDays, ChevronRight, ArrowLeft,
} from 'lucide-react'
import { GlassCard, Button } from '../components/ui'
import { rust } from '../lib/rust'
import { RemoteSession, displayServerUrl } from '../lib/ws'

type PowerKey = 'shutdown' | 'restart' | 'hibernate' | 'lock'

/** 工具列表（hub）：所有工具以小卡片呈现，点进去才是具体工具界面 */
const TOOL_CARDS: {
  id: string
  label: string
  desc: string
  icon: typeof Wrench
}[] = [
  { id: 'tools-system', label: '系统工具', desc: '电源管理 · 定时关机 · 远程控制', icon: Wrench },
  { id: 'tools-shift', label: '排班表', desc: '上传排班 · 家庭共享 · 休息日一屏看清', icon: CalendarDays },
]

export function ToolsHub({ onSelect }: { onSelect: (id: string) => void }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {TOOL_CARDS.map((t) => {
        const Icon = t.icon
        return (
          <button
            key={t.id}
            onClick={() => onSelect(t.id)}
            className="glass rounded-2xl p-5 flex items-center gap-4 text-left border border-border-subtle hover:border-accent/40 hover:bg-white/10 transition-all duration-200 active:scale-[0.99] group"
          >
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center text-white shadow-lg shadow-accent/20 shrink-0">
              <Icon size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-content">{t.label}</div>
              <div className="text-xs text-content-faint mt-1 truncate">{t.desc}</div>
            </div>
            <ChevronRight
              size={18}
              className="text-content-faint group-hover:text-accent-2 group-hover:translate-x-0.5 transition-all shrink-0"
            />
          </button>
        )
      })}
    </div>
  )
}

const POWER_ACTIONS: {
  key: PowerKey
  label: string
  desc: string
  icon: typeof Power
  danger?: boolean
}[] = [
  { key: 'shutdown', label: '关机', desc: '立即关闭本机', icon: Power, danger: true },
  { key: 'restart', label: '重启', desc: '立即重启本机', icon: RotateCw },
  { key: 'hibernate', label: '休眠', desc: '进入休眠状态', icon: Moon },
  { key: 'lock', label: '锁定屏幕', desc: '锁定当前会话', icon: Lock },
]

export function ToolsPage({ onBack }: { onBack?: () => void }) {
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState<PowerKey | null>(null)
  const confirmRef = useRef<PowerKey | null>(null)
  const [confirming, setConfirming] = useState<PowerKey | null>(null)

  const run = async (key: PowerKey) => {
    setBusy(key)
    setResult(null)
    try {
      const msg =
        key === 'shutdown'
          ? await rust.shutdownNow()
          : key === 'restart'
            ? await rust.restartNow()
            : key === 'hibernate'
              ? await rust.hibernate()
              : await rust.lockScreen()
      setResult(msg)
    } catch (e) {
      setResult('执行失败：' + String(e))
    } finally {
      setBusy(null)
      setConfirming(null)
      confirmRef.current = null
    }
  }

  const onClickPower = (key: PowerKey) => {
    if (confirming === key) {
      run(key)
    } else {
      setConfirming(key)
      confirmRef.current = key
      setTimeout(() => {
        if (confirmRef.current === key) {
          setConfirming(null)
          confirmRef.current = null
        }
      }, 3000)
    }
  }

  return (
    <>
      <button
        onClick={() => onBack?.()}
        className="flex items-center gap-1.5 text-xs text-content-faint hover:text-accent-2 transition-colors -mb-2 w-fit"
      >
        <ArrowLeft size={14} /> 返回工具列表
      </button>
      <GlassCard>
        <h3 className="text-sm text-content-dim flex items-center gap-2 mb-1">
          <Power size={15} /> 本机电源管理
        </h3>
        <p className="text-xs text-content-faint mb-4">
          这些命令直接调用本机 Windows 电源接口，等价于系统的关机/重启操作。
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {POWER_ACTIONS.map((a) => {
            const Icon = a.icon
            const isConfirm = confirming === a.key
            return (
              <button
                key={a.key}
                onClick={() => onClickPower(a.key)}
                disabled={busy !== null}
                className={`flex flex-col items-start gap-2 p-4 rounded-xl border text-left transition-all duration-200 disabled:opacity-50 ${
                  isConfirm
                    ? 'border-danger bg-danger/15'
                    : 'border-border-subtle bg-white/5 hover:bg-white/10'
                }`}
              >
                <Icon size={20} className={isConfirm ? 'text-danger' : 'text-accent'} />
                <span className="text-sm font-medium text-content">
                  {isConfirm ? '再次点击确认' : a.label}
                </span>
                <span className="text-xs text-content-faint">{a.desc}</span>
              </button>
            )
          })}
        </div>
        {result && (
          <div className="mt-4 text-sm px-3 py-2.5 rounded-xl bg-white/5 text-content-dim whitespace-pre-wrap">
            {result}
          </div>
        )}
      </GlassCard>

      <div className="grid grid-cols-2 gap-4">
        <ScheduledShutdown />
        <RemotePanel />
      </div>
    </>
  )
}

function ScheduledShutdown() {
  const [mins, setMins] = useState(30)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (fn: () => Promise<string>, label: string) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await fn())
    } catch (e) {
      setMsg(label + '失败：' + String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <GlassCard>
      <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
        <Clock size={15} /> 定时关机
      </h3>
      <div className="flex items-center gap-2 mb-3">
        <input
          type="number"
          min={1}
          value={mins}
          onChange={(e) => setMins(Math.max(1, Number(e.target.value) || 1))}
          className="w-20 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content focus:border-accent/50"
        />
        <span className="text-sm text-content-dim">分钟后关机</span>
        <Button
          className="ml-auto"
          disabled={busy}
          onClick={() => act(() => rust.scheduleShutdown(mins), '定时关机')}
        >
          计划关机
        </Button>
      </div>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() => act(() => rust.cancelShutdown(), '取消')}
        className="flex items-center gap-2"
      >
        <XCircle size={15} /> 取消已计划的关机
      </Button>
      {msg && <div className="mt-3 text-sm text-content-faint whitespace-pre-wrap">{msg}</div>}
    </GlassCard>
  )
}

function RemotePanel() {
  const [connected, setConnected] = useState(false)
  const [target, setTarget] = useState('')
  const sessionRef = useRef<RemoteSession | null>(null)

  useEffect(() => {
    const s = new RemoteSession()
    s.onStatus = setConnected
    s.onShutdown = (delay, message) => {
      // 收到远程关机指令：本地执行（与 2.2 行为一致）
      if (delay > 0) rust.scheduleShutdown(Math.ceil(delay / 60))
      else rust.shutdownNow()
      setResult2(`收到远程指令：${message}`)
    }
    sessionRef.current = s
    s.connect('prts-' + (window.localStorage.getItem('prts_uid') || 'local'))
    return () => s.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [result2, setResult2] = useState<string | null>(null)

  const sendCmd = (action: string) => {
    if (!target.trim()) return
    sessionRef.current?.send({ action, target: target.trim() })
    setResult2(`已向 ${target.trim()} 发送 ${action} 指令`)
  }

  return (
    <GlassCard>
      <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
        {connected ? <Wifi size={15} className="text-success" /> : <WifiOff size={15} className="text-content-faint" />}
        远程控制
      </h3>
      <div className="flex items-center gap-2 mb-3">
        <span
          className={`w-2 h-2 rounded-full ${connected ? 'bg-success' : 'bg-content-faint'}`}
        />
        <span className="text-sm text-content-dim">
          {connected ? `已连接 ${displayServerUrl()}` : '离线（本地功能不受影响）'}
        </span>
      </div>
      <div className="flex gap-2 mb-3">
        <input
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="被控端 client_id"
          className="flex-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
        />
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" disabled={!connected || !target.trim()} onClick={() => sendCmd('shutdown')} className="flex-1 flex items-center justify-center gap-2">
          <Send size={14} /> 远程关机
        </Button>
        <Button variant="ghost" disabled={!connected || !target.trim()} onClick={() => sendCmd('restart')} className="flex-1 flex items-center justify-center gap-2">
          <Send size={14} /> 远程重启
        </Button>
      </div>
      {result2 && <div className="mt-3 text-sm text-content-faint">{result2}</div>}
    </GlassCard>
  )
}
