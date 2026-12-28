import { useEffect, useRef, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { Cpu, MemoryStick, Network, ListTree } from 'lucide-react'
import { GlassCard, StatCard } from '../components/ui'
import { DsBalanceCard } from '../components/DsBalanceCard'
import { rust, type SystemInfo, type ProcessInfo, type NetworkStats } from '../lib/rust'
import { usePoll } from '../lib/usePoll'
import { formatGb, formatBytes } from '../lib/format'

const MAX_POINTS = 32

function Sparkline({ data, color }: { data: number[]; color: string }) {
  const chartData = data.map((v, i) => ({ i, v }))
  return (
    <ResponsiveContainer width="100%" height={170}>
      <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
        <defs>
          <linearGradient id={`g-${color}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.45} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Tooltip
          contentStyle={{
            background: 'var(--color-surface-2)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 12,
            fontSize: 12,
          }}
          labelFormatter={() => ''}
          formatter={(v) => [Number(v).toFixed(1), '']}
        />
        <Area
          type="monotone"
          dataKey="v"
          stroke={color}
          strokeWidth={2}
          fill={`url(#g-${color})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function Overview() {
  const sys = usePoll<SystemInfo>(() => rust.getSystemInfo(), 3000)
  const procs = usePoll<ProcessInfo[]>(() => rust.getProcesses(), 3000)
  const net = usePoll<NetworkStats>(() => rust.getNetworkStats(), 2000)

  const [cpuHist, setCpuHist] = useState<number[]>([])
  const [netHist, setNetHist] = useState<number[]>([])
  const prevNet = useRef<{ r: number; t: number; ts: number } | null>(null)

  useEffect(() => {
    if (sys.data) setCpuHist((h) => [...h, sys.data!.cpu_usage].slice(-MAX_POINTS))
  }, [sys.data])

  useEffect(() => {
    if (net.data) {
      const now = Date.now()
      const prev = prevNet.current
      if (prev) {
        const dt = (now - prev.ts) / 1000
        if (dt > 0) {
          const total = Math.max(0, (net.data.total_received - prev.r + (net.data.total_transmitted - prev.t)) / dt)
          setNetHist((h) => [...h, total].slice(-MAX_POINTS))
        }
      }
      prevNet.current = { r: net.data.total_received, t: net.data.total_transmitted, ts: now }
    }
  }, [net.data])

  const s = sys.data
  const memPct = s && s.total_memory > 0 ? (s.used_memory / s.total_memory) * 100 : 0
  const lastNet = netHist.length ? netHist[netHist.length - 1] : 0
  const netMbps = (lastNet * 8) / 1_000_000

  return (
    <>
      {/* 指标卡网格 */}
      <div className="grid grid-cols-4 gap-4">
        <StatCard label="CPU 占用" value={s ? s.cpu_usage.toFixed(1) : '--'} unit="%" accent />
        <StatCard
          label="内存使用"
          value={s ? formatGb(s.used_memory) : '--'}
          unit={s ? `/ ${formatGb(s.total_memory)}` : ''}
        />
        <StatCard label="网络吞吐" value={netMbps.toFixed(1)} unit="Mbps" />
        <StatCard label="进程数" value={procs.data ? procs.data.length : '--'} />
      </div>

      {/* DeepSeek 余额 / 用量（启动自动查询，token-usage-viewer 移植） */}
      <DsBalanceCard />

      {/* 图表化监控 */}
      <div className="grid grid-cols-2 gap-4">
        <GlassCard>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm text-content-dim flex items-center gap-2">
              <Cpu size={15} /> CPU 占用率
            </h3>
            <span className="tabular text-sm text-accent">{s ? `${s.cpu_usage.toFixed(1)}%` : '—'}</span>
          </div>
          <Sparkline data={cpuHist} color="#00d4ff" />
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm text-content-dim flex items-center gap-2">
              <Network size={15} /> 网络吞吐
            </h3>
            <span className="tabular text-sm text-accent-2">
              {netMbps.toFixed(1)} Mbps
            </span>
          </div>
          <Sparkline data={netHist} color="#7c3aed" />
        </GlassCard>
      </div>

      {/* 系统信息 + 进程速览 */}
      <div className="grid grid-cols-3 gap-4">
        <GlassCard className="col-span-1">
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
            <MemoryStick size={15} /> 系统信息
          </h3>
          <dl className="flex flex-col gap-2.5 text-sm">
            <Row k="操作系统" v={s?.os ?? '加载中…'} />
            <Row k="内核版本" v={s?.kernel ?? '—'} />
            <Row k="处理器" v={s?.cpu_model ?? '—'} />
            <Row k="逻辑核心" v={s ? `${s.cpu_cores}` : '—'} />
            <Row k="主机名" v={s?.hostname ?? '—'} />
            <Row k="当前用户" v={s?.username ?? '—'} />
            <Row k="内存占用" v={s ? `${memPct.toFixed(1)}%` : '—'} />
          </dl>
        </GlassCard>

        <GlassCard className="col-span-2">
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
            <ListTree size={15} /> 占用最高的进程
          </h3>
          <div className="flex flex-col gap-1.5">
            {(procs.data ?? []).slice(0, 6).map((p) => (
              <div key={p.pid} className="flex items-center gap-3 text-sm">
                <span className="w-8 text-content-faint tabular">{p.pid}</span>
                <span className="flex-1 truncate text-content">{p.name}</span>
                <span className="tabular text-content-dim">{formatBytes(p.memory)}</span>
                <span className="tabular w-14 text-right text-accent">{p.cpu.toFixed(1)}%</span>
              </div>
            ))}
            {!procs.data && <span className="text-content-faint text-sm">加载中…</span>}
          </div>
        </GlassCard>
      </div>
    </>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-content-faint shrink-0">{k}</dt>
      <dd className="text-content text-right truncate">{v}</dd>
    </div>
  )
}
