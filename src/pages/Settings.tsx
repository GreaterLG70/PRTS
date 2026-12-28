import { useEffect, useState } from 'react'
import { Moon, Sun, Server, Palette, KeyRound, Power } from 'lucide-react'
import { GlassCard } from '../components/ui'
import { useAppStore } from '../store'
import { rust } from '../lib/rust'
import { displayServerUrl } from '../lib/ws'
import { fetchDsBalance, formatMoney } from '../lib/dsBalance'

export function SettingsPage() {
  const theme = useAppStore((s) => s.theme)
  const toggleTheme = useAppStore((s) => s.toggleTheme)
  const user = useAppStore((s) => s.user)
  const machineId = useAppStore((s) => s.machineId)

  const dsKey = useAppStore((s) => s.dsKey)
  const dsModel = useAppStore((s) => s.dsModel)
  const setDsKey = useAppStore((s) => s.setDsKey)
  const setDsModel = useAppStore((s) => s.setDsModel)
  const dsBalance = useAppStore((s) => s.dsBalance)
  const dsBalanceBusy = useAppStore((s) => s.dsBalanceBusy)
  const dsWarn = useAppStore((s) => s.dsWarn)
  const setDsWarn = useAppStore((s) => s.setDsWarn)

  const autostart = useAppStore((s) => s.autostart)
  const setAutostart = useAppStore((s) => s.setAutostart)
  const [autoBusy, setAutoBusy] = useState(false)
  const [autoMsg, setAutoMsg] = useState<string | null>(null)

  // 启动时从注册表读取开机自启状态
  useEffect(() => {
    rust
      .getAutostart()
      .then(setAutostart)
      .catch(() => {})
  }, [setAutostart])

  const toggleAutostart = async () => {
    const next = !autostart
    setAutoBusy(true)
    setAutoMsg(null)
    try {
      const msg = await rust.setAutostart(next)
      setAutostart(next)
      setAutoMsg(msg)
    } catch (e) {
      setAutoMsg('设置失败：' + String(e))
    } finally {
      setAutoBusy(false)
    }
  }

  return (
    <div className="grid grid-cols-2 gap-4">
      {/* 外观 */}
      <GlassCard>
        <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
          <Palette size={15} /> 外观
        </h3>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm text-content">主题</div>
            <div className="text-xs text-content-faint mt-0.5">当前：{theme === 'dark' ? '暗色' : '亮色'}</div>
          </div>
          <button
            onClick={toggleTheme}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-border-subtle hover:bg-white/10 transition-colors text-sm"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            {theme === 'dark' ? '切换亮色' : '切换暗色'}
          </button>
        </div>
      </GlassCard>

      {/* 连接 */}
      <GlassCard>
        <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
          <Server size={15} /> 连接
        </h3>
        <Row k="远程服务器" v={displayServerUrl()} />
        <Row k="当前账户" v={user ?? '—'} />
        <Row k="本机唯一 ID" v={machineId ?? '加载中…'} />
        <Row k="运行模式" v="本地桌面应用 (Tauri)" />
      </GlassCard>

      {/* AI 网络分析（DeepSeek） */}
      <GlassCard className="col-span-2">
        <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
          <KeyRound size={15} /> AI 网络分析（DeepSeek）
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="text-content-faint text-xs">DeepSeek API Key</label>
            <input
              type="password"
              value={dsKey}
              onChange={(e) => setDsKey(e.target.value)}
              placeholder="sk-...（留空则用本地规则分析）"
              className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
            />
          </div>
          <div>
            <label className="text-content-faint text-xs">模型</label>
            <input
              value={dsModel}
              onChange={(e) => setDsModel(e.target.value)}
              placeholder="deepseek-chat"
              className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
            />
          </div>
        </div>
        <p className="text-content-faint text-xs mt-3 leading-relaxed">
          在头像下拉菜单开启「AI 分析」后，软件会基于当前网络数据进行分析。填入 Key
          时从本机直接调用 DeepSeek 生成诊断；未填则使用本地规则分析。Key 仅保存在本机，不会上传到 PRTS 服务器。
        </p>

        {/* 余额查询（PRTS 启动自动查询一次，这里可手动刷新） */}
        <div className="mt-4 pt-4 border-t border-border-subtle/40">
          <div className="flex items-center justify-between mb-3">
            <span className="text-content-faint text-xs">DeepSeek 余额（启动自动查询）</span>
            <button
              onClick={() => fetchDsBalance(true).catch(() => {})}
              disabled={dsBalanceBusy}
              className="text-xs text-content-faint hover:text-accent transition-colors disabled:opacity-50"
            >
              {dsBalanceBusy ? '查询中…' : '刷新'}
            </button>
          </div>

          {!dsKey.trim() ? (
            <p className="text-content-faint text-xs">填入 Key 后自动查询</p>
          ) : dsBalance && dsBalance.ok ? (
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <span className="tabular font-semibold text-content">
                {formatMoney(dsBalance.totalBalance, dsBalance.currency)}
              </span>
              <span className="text-content-dim text-xs">{dsBalance.currency}</span>
              <span className="text-content-faint text-xs">
                今日已用 {formatMoney(dsBalance.todayUsed, dsBalance.currency)} · 累计{' '}
                {formatMoney(dsBalance.totalUsed, dsBalance.currency)}
              </span>
            </div>
          ) : dsBalance ? (
            <p className="text-danger text-xs">
              {dsBalance.code === 'NO_KEY' ? '未配置 Key' : '查询失败：' + (dsBalance.error ?? dsBalance.code)}
            </p>
          ) : (
            <p className="text-content-faint text-xs">查询中…</p>
          )}

          <div className="flex items-center gap-3 mt-3">
            <label className="text-content-faint text-xs shrink-0">余额预警阈值（元，0 = 关闭）</label>
            <input
              type="number"
              min={0}
              step={1}
              value={dsWarn || ''}
              onChange={(e) => setDsWarn(parseFloat(e.target.value) || 0)}
              placeholder="0"
              className="w-28 px-2.5 py-1.5 rounded-lg bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
            />
          </div>
        </div>
      </GlassCard>

      {/* 开机自动运行 */}
      <GlassCard className="col-span-2">
        <div className="flex items-center justify-between">
          <div className="flex items-start gap-2">
            <Power size={15} className="text-content-dim mt-0.5" />
            <div>
              <div className="text-sm text-content">开机自动运行</div>
              <div className="text-xs text-content-faint mt-0.5">
                登录 Windows 后自动启动 PRTS（后台驻留，关闭窗口最小化到托盘）
              </div>
            </div>
          </div>
          <button
            disabled={autoBusy}
            onClick={toggleAutostart}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
              autostart ? 'bg-accent' : 'bg-white/15'
            } ${autoBusy ? 'opacity-50' : ''}`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                autostart ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>
        {autoMsg && <div className="text-xs text-content-faint mt-3">{autoMsg}</div>}
      </GlassCard>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border-subtle/40 last:border-0">
      <span className="text-content-faint text-sm shrink-0">{k}</span>
      <span className="text-content text-sm text-right truncate">{v}</span>
    </div>
  )
}
