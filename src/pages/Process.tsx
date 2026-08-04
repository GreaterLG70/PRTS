import { useMemo, useState } from 'react'
import { Search, Cpu } from 'lucide-react'
import { GlassCard } from '../components/ui'
import { rust, type ProcessInfo } from '../lib/rust'
import { usePoll } from '../lib/usePoll'
import { formatBytes } from '../lib/format'

export function ProcessPage() {
  const { data, error } = usePoll<ProcessInfo[]>(() => rust.getProcesses(), 2000)
  const [q, setQ] = useState('')

  const list = useMemo(() => {
    const all = data ?? []
    if (!q.trim()) return all
    const kw = q.toLowerCase()
    return all.filter((p) => p.name.toLowerCase().includes(kw) || String(p.pid).includes(kw))
  }, [data, q])

  const maxCpu = useMemo(() => Math.max(1, ...(data ?? []).map((p) => p.cpu)), [data])

  return (
    <GlassCard className="p-0 overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
        <h3 className="text-sm text-content-dim flex items-center gap-2">
          <Cpu size={16} /> 实时进程（Top {data?.length ?? 0}）
        </h3>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-border-subtle w-60">
          <Search size={15} className="text-content-dim" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="筛选进程名 / PID"
            className="bg-transparent outline-none text-sm flex-1 text-content placeholder:text-content-faint"
          />
        </div>
      </div>

      {error && (
        <div className="px-5 py-6 text-sm text-danger">读取进程失败：{error}</div>
      )}

      <div className="max-h-[calc(100vh-220px)] overflow-auto">
        {/* 表头 */}
        <div className="grid grid-cols-[80px_1fr_120px_140px] gap-3 px-5 py-2.5 text-xs uppercase tracking-wider text-content-faint border-b border-border-subtle sticky top-0 bg-surface z-10">
          <span>PID</span>
          <span>进程名</span>
          <span className="text-right">内存</span>
          <span className="text-right">CPU</span>
        </div>

        {list.map((p) => (
          <div
            key={p.pid}
            className="grid grid-cols-[80px_1fr_120px_140px] gap-3 px-5 py-3 text-sm items-center border-b border-border-subtle/50 hover:bg-white/5 transition-colors"
          >
            <span className="text-content-faint tabular">{p.pid}</span>
            <span className="truncate text-content">{p.name}</span>
            <span className="text-right tabular text-content-dim">{formatBytes(p.memory)}</span>
            <div className="flex items-center gap-2 justify-end">
              <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2"
                  style={{ width: `${(p.cpu / maxCpu) * 100}%` }}
                />
              </div>
              <span className="tabular w-12 text-right text-accent">{p.cpu.toFixed(1)}%</span>
            </div>
          </div>
        ))}

        {!error && list.length === 0 && (
          <div className="px-5 py-10 text-center text-content-faint text-sm">无匹配进程</div>
        )}
      </div>
    </GlassCard>
  )
}
