import { useState, useEffect } from 'react'
import { Trash2, ScanLine, Check, RotateCcw } from 'lucide-react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { GlassCard, Button, StatCard } from '../components/ui'
import { rust, type JunkScanResult } from '../lib/rust'
import { formatBytes } from '../lib/format'

// Rust 端 emit 的进度事件载荷（与 src-tauri/src/main.rs 的 JunkProgress 对应）
type JunkProgress = {
  phase: 'scan' | 'clean'
  current: number
  total: number
  label: string
  removed: number
  failed: number
}

export function CleanPage() {
  const [scan, setScan] = useState<JunkScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<string | null>(null)
  const [progress, setProgress] = useState<JunkProgress | null>(null)

  // 监听 Rust 端推来的扫描/清理进度事件，驱动真实进度条（按目录粒度）
  useEffect(() => {
    let unlisten: UnlistenFn | undefined
    listen<JunkProgress>('junk_progress', (e) => {
      setProgress(e.payload)
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      unlisten?.()
    }
  }, [])

  const doScan = async () => {
    setScanning(true)
    setScan(null)
    setResult(null)
    setProgress(null)
    try {
      const r = await rust.scanJunk()
      setScan(r)
      setSelected(new Set(r.categories.map((c) => c.path)))
    } catch (e) {
      setResult('扫描失败：' + String(e))
    } finally {
      setScanning(false)
    }
  }

  const toggle = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const doClean = async (paths: string[]) => {
    if (paths.length === 0) return
    setCleaning(true)
    setResult(null)
    setProgress(null)
    try {
      setResult(await rust.cleanJunk(paths))
      // 清理后重新扫描以更新数值
      const r = await rust.scanJunk()
      setScan(r)
    } catch (e) {
      setResult('清理失败：' + String(e))
    } finally {
      setCleaning(false)
    }
  }

  const doCleanTemp = async () => {
    setCleaning(true)
    setResult(null)
    setProgress(null)
    try {
      setResult(await rust.cleanTemp())
    } catch (e) {
      setResult('清理失败：' + String(e))
    } finally {
      setCleaning(false)
    }
  }

  const selSize = (scan?.categories ?? [])
    .filter((c) => selected.has(c.path))
    .reduce((a, c) => a + c.size, 0)
  const selFiles = (scan?.categories ?? [])
    .filter((c) => selected.has(c.path))
    .reduce((a, c) => a + c.files, 0)

  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="可回收文件" value={scan ? scan.total_files : '--'} accent />
        <StatCard label="可清理体积" value={scan ? formatBytes(scan.total_size) : '--'} />
        <StatCard label="已选体积" value={scan ? formatBytes(selSize) : '--'} />
      </div>

      <GlassCard>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm text-content-dim flex items-center gap-2">
            <Trash2 size={15} /> 垃圾文件扫描
          </h3>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={doScan} disabled={scanning} className="flex items-center gap-2">
              <ScanLine size={15} /> {scanning ? '扫描中…' : '扫描'}
            </Button>
            <Button
              onClick={() => doClean([...selected])}
              disabled={cleaning || selected.size === 0}
              className="flex items-center gap-2"
            >
              <Trash2 size={15} /> 清理选中 ({selFiles} 项)
            </Button>
          </div>
        </div>

        {/* 真实进度条：扫描/清理进行中时显示当前目录名 + 第几个/共几个 + 百分比 */}
        {(scanning || cleaning) && progress && (
          <div className="mb-4 px-1">
            <div className="flex items-center justify-between text-xs text-content-dim mb-1.5">
              <span className="truncate max-w-[78%]">{progress.label}</span>
              <span className="tabular shrink-0">
                {progress.current}/{progress.total}
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-all duration-300 ease-out"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((progress.current / Math.max(progress.total, 1)) * 100),
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          {(scan?.categories ?? []).map((c) => {
            const isSel = selected.has(c.path)
            return (
              <button
                key={c.path}
                onClick={() => toggle(c.path)}
                className="flex items-center gap-3 text-sm px-3 py-3 rounded-xl border border-border-subtle/60 hover:bg-white/5 transition-colors text-left"
              >
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                    isSel ? 'bg-accent border-accent text-white' : 'border-border-strong'
                  }`}
                >
                  {isSel && <Check size={13} />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-content truncate">{c.name}</span>
                  <span className="block text-xs text-content-faint truncate">{c.path}</span>
                </span>
                <span className="tabular text-content-dim text-right shrink-0">
                  {c.files} 项<br />
                  {formatBytes(c.size)}
                </span>
              </button>
            )
          })}
          {!scanning && !scan && (
            <div className="text-center text-content-faint text-sm py-8">
              点击「扫描」分析本机临时文件与缓存
            </div>
          )}
        </div>

        {result && (
          <div className="mt-4 text-sm px-3 py-2.5 rounded-xl bg-white/5 text-content-dim whitespace-pre-wrap">
            {result}
          </div>
        )}
      </GlassCard>

      <GlassCard className="flex items-center justify-between">
        <div>
          <h3 className="text-sm text-content flex items-center gap-2">
            <RotateCcw size={15} /> 一键清理临时文件
          </h3>
          <p className="text-xs text-content-faint mt-1">清理 TEMP / TMP 及系统临时目录</p>
        </div>
        <Button variant="ghost" onClick={doCleanTemp} disabled={cleaning} className="flex items-center gap-2">
          <Trash2 size={15} /> 立即清理
        </Button>
      </GlassCard>
    </>
  )
}
