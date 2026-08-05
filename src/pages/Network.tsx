import { useEffect, useRef, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { Network, Globe, Trash2, Activity, Sparkles, Wifi } from 'lucide-react'
import { GlassCard, Button, StatCard } from '../components/ui'
import { rust, type NetworkStats, type PingResult } from '../lib/rust'
import { usePoll } from '../lib/usePoll'
import { formatBytes } from '../lib/format'
import { useAppStore } from '../store'
import { runAiAnalysis } from '../lib/aiAnalyze'

const MAX_POINTS = 40
// 旧版 v2.2 的多节点延迟检测目标
const NODES = ['survoid.top', 'www.baidu.com', 'github.com', 'cloud.tencent.com', 'www.aliyun.com']

export function NetworkPage() {
  const net = usePoll<NetworkStats>(() => rust.getNetworkStats(), 2000)

  // 活动网卡：取累计流量最大的那一个——你真正在用的就这一个，避免空闲网卡噪声
  const active = net.data?.interfaces.length
    ? net.data.interfaces.reduce((a, b) => (b.received + b.transmitted > a.received + a.transmitted ? b : a))
    : null

  // 仅统计活动网卡的吞吐增量，曲线不再因所有网卡混合而一直抖
  const [hist, setHist] = useState<number[]>([])
  const prev = useRef<{ name: string; r: number; t: number; ts: number } | null>(null)
  useEffect(() => {
    if (net.data && active) {
      const now = Date.now()
      const p = prev.current
      if (p && p.name === active.name) {
        const dt = (now - p.ts) / 1000
        if (dt > 0) {
          const total = Math.max(0, (active.received - p.r + (active.transmitted - p.t)) / dt)
          setHist((h) => [...h, total].slice(-MAX_POINTS))
        }
      }
      prev.current = { name: active.name, r: active.received, t: active.transmitted, ts: now }
    }
  }, [net.data, active])

  const last = hist.length ? hist[hist.length - 1] : 0
  const mbps = (last * 8) / 1_000_000

  // ===== 多节点延迟检测（仿 v2.2）：survoid.top/百度/GitHub/腾讯云/阿里云 =====
  const [lat, setLat] = useState<number[]>([]) // 各节点当前延迟
  const [latHist, setLatHist] = useState<number[]>([]) // 平均延迟曲线
  const [loss, setLoss] = useState(0) // 丢包率 0~1
  const [jitter, setJitter] = useState(0) // 抖动（延迟标准差）
  const sampling = useRef(false)
  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (sampling.current) return
      sampling.current = true
      try {
        const res = await Promise.all(
          NODES.map((h) => rust.pingHost(h).catch(() => ({ host: h, ms: -1, ok: false } as PingResult))),
        )
        if (!alive) return
        const ok = res.filter((r) => r.ok && r.ms >= 0)
        setLat(res.map((r) => (r.ok && r.ms >= 0 ? r.ms : NaN)))
        const mean = ok.length ? ok.reduce((a, b) => a + b.ms, 0) / ok.length : 0
        const jit = ok.length
          ? Math.sqrt(ok.reduce((a, b) => a + (b.ms - mean) ** 2, 0) / ok.length)
          : 0
        setJitter(jit)
        setLoss(1 - res.filter((r) => r.ok).length / NODES.length)
        if (ok.length) setLatHist((h) => [...h, mean].slice(-MAX_POINTS))
      } finally {
        sampling.current = false
      }
    }
    tick()
    const id = setInterval(tick, 3000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  const avgLat = latHist.length ? latHist[latHist.length - 1] : NaN
  const lastLat = lat.filter((x) => !Number.isNaN(x))
  const minLat = lastLat.length ? Math.min(...lastLat) : NaN
  const maxLat = lastLat.length ? Math.max(...lastLat) : NaN

  // AI 分析：优先展示「开启 AI 分析」后生成的诊断结果，否则回退到本地实时结论
  const aiText = useAppStore((s) => s.analysis)
  const aiEnabled = useAppStore((s) => s.aiEnabled)
  const analysisBusy = useAppStore((s) => s.analysisBusy)

  // ===== 波动检测：基于延迟抖动 + 丢包（与 v2.2 一致）=====
  const fluctuation = (() => {
    if (latHist.length < 3) return null
    if (loss >= 0.2)
      return { level: 'danger' as const, title: '丢包严重', desc: `丢包率 ${(loss * 100).toFixed(0)}%，网络不稳定` }
    if (jitter > 30)
      return { level: 'warning' as const, title: '抖动偏高', desc: `延迟抖动约 ${jitter.toFixed(0)} ms` }
    if (avgLat > 150)
      return { level: 'warning' as const, title: '延迟偏高', desc: `平均延迟 ${avgLat.toFixed(0)} ms` }
    return { level: 'success' as const, title: '网络平稳', desc: '延迟与抖动均在正常区间' }
  })()

  // ===== AI 分析：基于真实指标生成可读结论 =====
  const analysis = (() => {
    if (latHist.length < 3) return '正在采集网络质量数据…'
    const parts: string[] = []
    if (active) parts.push(`当前活动网卡「${active.name}」实时吞吐约 ${mbps.toFixed(1)} Mbps。`)
    if (loss > 0) parts.push(`多节点探测丢包率 ${(loss * 100).toFixed(0)}%。`)
    if (fluctuation?.level === 'danger')
      parts.push('存在明显丢包，建议检查路由器、网线或切换网络。')
    else if (jitter > 30)
      parts.push('延迟抖动较大，游戏或视频通话可能偶发卡顿，建议优先连接有线网络。')
    else if (avgLat > 150)
      parts.push('整体延迟偏高，可能离骨干网较远或出口拥塞。')
    else parts.push('网络质量良好，延迟稳定、无丢包，可放心下载、游戏与视频。')
    if (!Number.isNaN(avgLat))
      parts.push(`平均延迟 ${avgLat.toFixed(0)} ms，抖动 ${jitter.toFixed(0)} ms。`)
    parts.push('（分析基于实时指标生成；可在设置中接入 DeepSeek 获得更深诊断。）')
    return parts.join('')
  })()

  // ===== Ping 测试 =====
  const [host, setHost] = useState('8.8.8.8')
  const [pinging, setPinging] = useState(false)
  const [ping, setPing] = useState<PingResult | null>(null)
  const doPing = async () => {
    if (!host.trim() || pinging) return
    setPinging(true)
    setPing(null)
    try {
      setPing(await rust.pingHost(host.trim()))
    } catch {
      setPing({ host: host.trim(), ms: -1, ok: false })
    } finally {
      setPinging(false)
    }
  }

  // ===== DNS 刷新 =====
  const [dnsMsg, setDnsMsg] = useState<string | null>(null)
  const [dnsBusy, setDnsBusy] = useState(false)
  const doDns = async () => {
    if (dnsBusy) return
    setDnsBusy(true)
    setDnsMsg(null)
    try {
      setDnsMsg(await rust.clearDns())
    } catch (e) {
      setDnsMsg('刷新失败：' + String(e))
    } finally {
      setDnsBusy(false)
    }
  }

  const chartData = hist.map((v, i) => ({ i, v }))
  const latChartData = latHist.map((v, i) => ({ i, v }))
  const levelColor: Record<string, string> = {
    danger: 'text-danger',
    warning: 'text-warning',
    success: 'text-success',
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="实时吞吐" value={mbps.toFixed(1)} unit="Mbps" accent />
        <StatCard
          label="活动网卡累计接收"
          value={active ? formatBytes(active.received) : '--'}
        />
        <StatCard
          label="活动网卡累计发送"
          value={active ? formatBytes(active.transmitted) : '--'}
        />
      </div>

      <GlassCard>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm text-content-dim flex items-center gap-2">
            <Activity size={15} /> 网络吞吐速率（活动网卡）
          </h3>
          <span className="tabular text-sm text-accent-2">{mbps.toFixed(1)} Mbps</span>
        </div>
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="gNet2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#7c3aed" stopOpacity={0.45} />
                <stop offset="100%" stopColor="#7c3aed" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis hide domain={[0, 'dataMax']} />
            <Tooltip
              contentStyle={{
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: 12,
                fontSize: 12,
              }}
              labelFormatter={() => ''}
              formatter={(v) => [`${(Number(v) * 8 / 1_000_000).toFixed(2)} Mbps`, '']}
            />
            <Area
              type="monotone"
              dataKey="v"
              stroke="#7c3aed"
              strokeWidth={2}
              fill="url(#gNet2)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </GlassCard>

      {/* 波动检测 + AI 分析 */}
      <div className="grid grid-cols-2 gap-4">
        <GlassCard>
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-3">
            <Activity size={15} /> 波动检测
          </h3>
          {fluctuation ? (
            <div>
              <div className={`text-lg font-semibold ${levelColor[fluctuation.level]}`}>
                {fluctuation.title}
              </div>
              <p className="text-xs text-content-faint mt-1">{fluctuation.desc}</p>
              <div className="flex gap-4 mt-3 text-xs text-content-faint tabular">
                <span>抖动 {Number.isNaN(jitter) ? '—' : jitter.toFixed(0) + ' ms'}</span>
                <span>丢包 {(loss * 100).toFixed(0)}%</span>
                <span>均延迟 {Number.isNaN(avgLat) ? '—' : avgLat.toFixed(0) + ' ms'}</span>
              </div>
            </div>
          ) : (
            <p className="text-content-faint text-sm">采样中（多节点延迟检测需累积数秒）…</p>
          )}
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm text-content-dim flex items-center gap-2">
              <Sparkles size={15} /> AI 分析
            </h3>
            {aiEnabled && (
              <button
                onClick={() => runAiAnalysis()}
                disabled={analysisBusy}
                className="text-xs px-2.5 py-1 rounded-lg bg-white/5 border border-border-subtle hover:bg-white/10 text-content-dim transition-colors disabled:opacity-50"
              >
                {analysisBusy ? '分析中…' : '重新分析'}
              </button>
            )}
          </div>
          <p className="text-sm text-content-dim leading-relaxed">{aiText ?? analysis}</p>
          {!aiEnabled && (
            <p className="text-xs text-content-faint mt-2">
              在头像下拉菜单开启「AI 分析」可基于当前网络数据生成一次诊断。
            </p>
          )}
        </GlassCard>
      </div>

      {/* 多节点延迟曲线 */}
      <GlassCard>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm text-content-dim flex items-center gap-2">
            <Wifi size={15} /> 多节点延迟（survoid.top / 百度 / GitHub / 腾讯云 / 阿里云）
          </h3>
          <span className="text-xs text-content-faint tabular">
            {Number.isNaN(minLat) ? '—' : `最低 ${minLat.toFixed(0)}`} ·{' '}
            {Number.isNaN(maxLat) ? '—' : `最高 ${maxLat.toFixed(0)}`} ms
          </span>
        </div>
        <ResponsiveContainer width="100%" height={150}>
          <AreaChart data={latChartData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="gLat" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.4} />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis hide domain={[0, 'dataMax']} />
            <Tooltip
              contentStyle={{
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: 12,
                fontSize: 12,
              }}
              labelFormatter={() => ''}
              formatter={(v) => [`${Number(v).toFixed(0)} ms`, '平均延迟']}
            />
            <Area
              type="monotone"
              dataKey="v"
              stroke="#22d3ee"
              strokeWidth={2}
              fill="url(#gLat)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </GlassCard>

      <div className="grid grid-cols-2 gap-4">
        {/* Ping 测试 */}
        <GlassCard>
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
            <Globe size={15} /> Ping 测试
          </h3>
          <div className="flex gap-2 mb-3">
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doPing()}
              placeholder="主机 / IP"
              className="flex-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
            />
            <Button onClick={doPing} disabled={pinging}>
              {pinging ? '测试中…' : 'Ping'}
            </Button>
          </div>
          {ping && (
            <div
              className={`text-sm px-3 py-2.5 rounded-xl ${
                ping.ok ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
              }`}
            >
              {ping.ok ? `${ping.host} 可达 · 延迟 ${ping.ms.toFixed(1)} ms` : `${ping.host} 不可达`}
            </div>
          )}
        </GlassCard>

        {/* DNS 刷新 */}
        <GlassCard>
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
            <Network size={15} /> DNS 缓存
          </h3>
          <p className="text-sm text-content-dim mb-3">清理系统 DNS 解析缓存，解决域名解析异常。</p>
          <Button variant="ghost" onClick={doDns} disabled={dnsBusy} className="flex items-center gap-2">
            <Trash2 size={15} /> {dnsBusy ? '刷新中…' : '刷新 DNS 缓存'}
          </Button>
          {dnsMsg && <div className="text-xs text-content-faint mt-3 whitespace-pre-wrap">{dnsMsg}</div>}
        </GlassCard>
      </div>

      {/* 网络接口列表（高亮活动网卡）*/}
      <GlassCard>
        <h3 className="text-sm text-content-dim mb-3">网络接口</h3>
        <div className="flex flex-col gap-1.5">
          {(net.data?.interfaces ?? []).map((it) => {
            const isActive = active && it.name === active.name
            return (
              <div
                key={it.name}
                className={`flex items-center gap-3 text-sm border-b border-border-subtle/40 pb-1.5 ${
                  isActive ? 'text-accent-2 font-medium' : 'text-content'
                }`}
              >
                <span className="flex-1 truncate">{it.name}</span>
                {isActive && <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent-soft">活动</span>}
                <span className="tabular text-content-dim">↓ {formatBytes(it.received)}</span>
                <span className="tabular text-content-dim">↑ {formatBytes(it.transmitted)}</span>
              </div>
            )
          })}
          {!net.data && <span className="text-content-faint text-sm">加载中…</span>}
        </div>
      </GlassCard>
    </>
  )
}
