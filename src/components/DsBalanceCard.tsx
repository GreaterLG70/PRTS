import { useEffect } from 'react'
import { Wallet, RefreshCw, AlertTriangle } from 'lucide-react'
import { GlassCard } from './ui'
import { useAppStore } from '../store'
import { fetchDsBalance } from '../lib/dsBalance'

/**
 * DeepSeek 余额 / 用量卡片（token-usage-viewer 桌面版的 SVRD 移植）。
 * 余额来自 api.deepseek.com/user/balance；用量按本地记账的余额差额推算。
 * 启动自动查询由 App 触发，这里仅在挂载时按需补查一次，并提供手动刷新。
 */
export function DsBalanceCard() {
  const dsKey = useAppStore((s) => s.dsKey)
  const balance = useAppStore((s) => s.dsBalance)
  const busy = useAppStore((s) => s.dsBalanceBusy)
  const warn = useAppStore((s) => s.dsWarn)

  useEffect(() => {
    if (dsKey.trim() && !balance) {
      fetchDsBalance(true).catch(() => {})
    }
  }, [dsKey, balance])

  const low = balance?.ok === true && warn > 0 && balance.totalBalance < warn
  const sym = (balance?.currency ?? 'CNY') === 'USD' ? '$' : '¥'

  return (
    <GlassCard className="col-span-full">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm text-content-dim flex items-center gap-2">
          <Wallet size={15} /> DeepSeek 余额 / 用量
        </h3>
        <button
          onClick={() => fetchDsBalance(true).catch(() => {})}
          disabled={busy}
          className="flex items-center gap-1.5 text-xs text-content-faint hover:text-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
          {busy ? '查询中…' : '刷新'}
        </button>
      </div>

      {!dsKey.trim() ? (
        <p className="text-content-faint text-sm leading-relaxed">
          未配置 DeepSeek API Key。在「设置 → AI 网络分析」填入 Key 后，SVRD 启动时会自动查询你的账户余额并展示在此。
        </p>
      ) : balance && balance.ok ? (
        <>
          <div className="flex items-end gap-3 flex-wrap">
            <span
              className={`tabular text-3xl font-semibold ${low ? 'text-warning' : 'text-content'}`}
            >
              {sym}
              {balance.totalBalance.toFixed(4)}
            </span>
            <span className="text-content-dim text-sm mb-1">{balance.currency}</span>
            {low && (
              <span className="flex items-center gap-1 text-warning text-xs mb-1.5">
                <AlertTriangle size={13} /> 低于预警 {sym}
                {warn.toFixed(2)}
              </span>
            )}
            {!balance.isAvailable && (
              <span className="text-danger text-xs mb-1.5">账户不可用</span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <Mini label="赠金余额" value={`${sym}${balance.grantedBalance.toFixed(4)}`} />
            <Mini label="充值余额" value={`${sym}${balance.toppedUpBalance.toFixed(4)}`} />
            <Mini label="今日已用" value={`${sym}${balance.todayUsed.toFixed(4)}`} danger />
            <Mini label="累计已用" value={`${sym}${balance.totalUsed.toFixed(4)}`} danger />
          </div>

          <p className="text-content-faint text-xs mt-3">
            查询于 {new Date(balance.lastUpdate).toLocaleTimeString('zh-CN')} · 用量为本地按余额差额推算（DeepSeek 不提供 token 用量接口）
          </p>
        </>
      ) : balance ? (
        <p className="text-danger text-sm">
          {balance.code === 'NO_KEY' ? '尚未配置 Key' : `查询失败：${balance.error ?? balance.code}`}
        </p>
      ) : (
        <p className="text-content-faint text-sm">查询中…</p>
      )}
    </GlassCard>
  )
}

function Mini({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="bg-white/5 rounded-xl px-3 py-2.5">
      <div className="text-content-faint text-xs">{label}</div>
      <div className={`tabular text-sm font-medium mt-0.5 ${danger ? 'text-danger' : 'text-content'}`}>
        {value}
      </div>
    </div>
  )
}
