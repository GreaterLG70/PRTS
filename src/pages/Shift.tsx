import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, CalendarDays, PenLine, ChevronLeft, ChevronRight,
  Sun, MoonStar, Coffee, FileHeart, X, Upload, ImageIcon, Users,
  UserPlus, LogOut, Copy, Eye, Crown, Shield, Check, Loader2, XCircle,
} from 'lucide-react'
import { GlassCard, Button } from '../components/ui'
import { useAppStore } from '../store'
import { showToast } from '../lib/toast'
import { invoke } from '@tauri-apps/api/core'
import {
  shiftGetSchedule, shiftSaveSchedule, shiftFamilyInfo, shiftCreateFamily,
  shiftJoinFamily, shiftLeaveFamily, shiftFamilySchedules, shiftSetColor,
  type FamilyInfo, type FamilyMember,
} from '../lib/ws'

/** 单日排班项：type 决定显示样式，note 为备注（请假/临时调整原因等） */
export type ShiftType = 'day' | 'night' | 'rest' | 'leave'
export interface DayEntry {
  type: ShiftType
  note?: string
}

type EntryMap = Record<string, DayEntry> // key: 'YYYY-MM-DD'

const SHIFT_META: Record<ShiftType, { label: string; icon: typeof Sun; cls: string }> = {
  day: { label: '白班', icon: Sun, cls: 'bg-warning/15 text-warning border-warning/40' },
  night: { label: '夜班', icon: MoonStar, cls: 'bg-accent/15 text-accent border-accent/40' },
  rest: { label: '休息', icon: Coffee, cls: 'bg-success/15 text-success border-success/40' },
  leave: { label: '请假', icon: FileHeart, cls: 'bg-danger/15 text-danger border-danger/40' },
}

/** 本地缓存按用户名分键：服务端不可用时兜底，恢复后自动以上端为准 */
function storageKey(uid: string, month: string) {
  return `prts_shift:${uid}:${month}`
}

function loadLocal(uid: string, month: string): EntryMap {
  try {
    return JSON.parse(localStorage.getItem(storageKey(uid, month)) || '{}') as EntryMap
  } catch {
    return {}
  }
}

function saveLocal(uid: string, month: string, data: EntryMap) {
  localStorage.setItem(storageKey(uid, month), JSON.stringify(data))
}

/** 当月日历格子：返回整周对齐（含前后月补位），周一起始 */
function monthGrid(year: number, month: number): { date: string; day: number; inMonth: boolean }[] {
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7 // 周一=0
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells: { date: string; day: number; inMonth: boolean }[] = []
  const pad = (n: number) => String(n).padStart(2, '0')
  for (let i = offset; i > 0; i--) {
    const d = new Date(year, month - 1, 1 - i)
    cells.push({ date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, day: d.getDate(), inMonth: false })
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: `${year}-${pad(month)}-${pad(d)}`, day: d, inMonth: true })
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1]
    const d = new Date(last.date + 'T00:00:00')
    d.setDate(d.getDate() + 1)
    cells.push({ date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, day: d.getDate(), inMonth: false })
  }
  return cells
}

const ROLE_META: Record<string, { label: string; icon: typeof Crown; cls: string }> = {
  owner: { label: '创建者', icon: Crown, cls: 'text-warning' },
  admin: { label: '管理员', icon: Shield, cls: 'text-accent-2' },
  member: { label: '成员', icon: Users, cls: 'text-content-faint' },
}

// ===== OCR 排班表识别 =====

/** PaddleOCR-json 返回的单行结果 */
type OcrLine = { text: string; x: number; y: number; w: number; h: number }

/** 聚类后的一「人」（表格一行）：name 为行首姓名，entries 为映射好的当月排班 */
interface OcrRow {
  name: string
  cells: string[]
  entries: EntryMap
  dayCount: number
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const isDayNum = (t: string) => /^\d{1,2}$/.test(t) && +t >= 1 && +t <= 31

/** 班次文本 → 类型（休/夜/白/请假；认不出返回 null 跳过该格） */
function mapCell(t: string): ShiftType | null {
  const s = t.trim()
  if (!s) return 'rest' // 排班表里空格通常默认是休
  if (/请/.test(s)) return 'leave'
  if (/休|假/.test(s)) return 'rest'
  if (/夜|晚|N/i.test(s)) return 'night'
  if (/中班|M(?![a-z])/i.test(s)) return 'day'
  if (/白|早|日|D(?![a-z])/i.test(s)) return 'day'
  if (/^\d{1,2}[:：.\-]\d{1,2}$/.test(s)) {
    // 「8-16」式时间段：起始小时 <14 算白班，否则夜班
    const h = parseInt(s, 10)
    return h < 14 ? 'day' : 'night'
  }
  return null
}

/** 按纵向中心聚类成表格行，行内按横向排序 */
function clusterRows(lines: OcrLine[]): OcrLine[][] {
  const items = [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))
  const rows: OcrLine[][] = []
  for (const l of items) {
    const cy = l.y + l.h / 2
    const row = rows[rows.length - 1]
    if (row) {
      const rowCy = row.reduce((s, r) => s + r.y + r.h / 2, 0) / row.length
      const rowH = Math.max(...row.map((r) => r.h), l.h)
      if (Math.abs(cy - rowCy) < rowH * 0.65) {
        row.push(l)
        continue
      }
    }
    rows.push([l])
  }
  rows.forEach((r) => r.sort((a, b) => a.x - b.x))
  return rows
}

/** OCR 行 → 可选人员行（识别日期表头 + 按 x 坐标对齐列） */
function buildOcrRows(lines: OcrLine[], month: string): OcrRow[] {
  const rows = clusterRows(lines)
  if (!rows.length) return []

  // 找表头行：≥60% 单元格是 1..31 的纯数字
  let header: OcrLine[] | null = null
  for (const r of rows) {
    const nums = r.filter((c) => isDayNum(c.text))
    if (nums.length >= 4 && nums.length >= r.length * 0.6) {
      header = r
      break
    }
  }

  // 表头数字的横向中心 → 日期号
  const headerX: { x: number; day: number }[] = []
  if (header) {
    for (const c of header) {
      if (isDayNum(c.text)) headerX.push({ x: c.x + c.w / 2, day: +c.text })
    }
    headerX.sort((a, b) => a.x - b.x)
  }
  // 列距中位数 × 0.6 = x 匹配容差
  let colGap = 50
  if (headerX.length >= 2) {
    const gaps = headerX.slice(1).map((h, i) => h.x - headerX[i].x).filter((g) => g > 5).sort((a, b) => a - b)
    if (gaps.length) colGap = Math.max(25, gaps[Math.floor(gaps.length / 2)] * 0.6)
  }

  const out: OcrRow[] = []
  rows.forEach((r) => {
    if (header && r === header) return
    const first = r[0]?.text?.trim() ?? ''
    if (!first) return
    // 行首姓名：第一个非纯日期数字的单元格（纯数字可能是工号列，保留为名字）
    const nameEnd = isDayNum(first) ? 0 : 1
    const cells = r.slice(nameEnd)
    const entries: EntryMap = {}
    // 格子级识别占比：短文本格子越多越适合按 x 坐标对齐
    const shortCells = cells.filter((c) => c.text.trim().length <= 3 && !isDayNum(c.text))
    if (headerX.length >= 2 && shortCells.length >= cells.length * 0.5) {
      // 策略 A：按表头 x 坐标把每个格子对齐到日期
      for (const c of cells) {
        const cx = c.x + c.w / 2
        let bestDay: number | null = null
        let bestDist = Infinity
        for (const h of headerX) {
          const d = Math.abs(h.x - cx)
          if (d < bestDist) {
            bestDist = d
            bestDay = h.day
          }
        }
        if (bestDay == null || bestDist > colGap) continue
        const t = mapCell(c.text)
        if (t) entries[`${month}-${pad2(bestDay)}`] = { type: t }
      }
    } else {
      // 策略 B：整行字符流按顺序映射 1..N 日（OCR 常把多个格子合并成一串）
      const full = r.map((c) => c.text).join('').replace(/\s+/g, '')
      let name = ''
      let day = 1
      let started = false
      for (const ch of full) {
        const t = mapCell(ch)
        if (!t) {
          if (!started && !isDayNum(ch)) name += ch
          continue
        }
        started = true
        if (day <= 31) entries[`${month}-${pad2(day)}`] = { type: t }
        day++
      }
      if (name && started) {
        out.push({ name, cells: r.map((c) => c.text), entries, dayCount: Object.keys(entries).length })
        return
      }
    }
    const dayCount = Object.keys(entries).length
    if (dayCount >= 3) {
      out.push({ name: first, cells: cells.map((c) => c.text), entries, dayCount })
    }
  })
  return out
}

export function ShiftPage({ onBack }: { onBack?: () => void }) {
  const uid = useAppStore((s) => s.user || localStorage.getItem('prts_uid') || '')
  const now = new Date()
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const [entries, setEntries] = useState<EntryMap>({})
  const [chooser, setChooser] = useState(false) // 「开始排班」弹窗：手动 / 图片识别
  const [batchOpen, setBatchOpen] = useState(false) // 批量手动排班弹窗
  const [brush, setBrush] = useState<ShiftType | 'erase'>('rest') // 批量排班笔刷
  const [batchDraft, setBatchDraft] = useState<EntryMap>({}) // 批量排班草稿
  const painting = useRef(false) // 批量排班拖拽刷格状态
  const colorTimer = useRef<ReturnType<typeof setTimeout> | null>(null) // 颜色修改防抖
  const [editing, setEditing] = useState<string | null>(null) // 正在编辑的日期
  const [editType, setEditType] = useState<ShiftType>('rest')
  const [editNote, setEditNote] = useState('')
  const [ocrImg, setOcrImg] = useState<string | null>(null)
  const [ocrState, setOcrState] = useState<'running' | 'done' | 'error'>('running')
  const [ocrErr, setOcrErr] = useState('')
  const [ocrRows, setOcrRows] = useState<OcrRow[]>([])
  const [ocrSel, setOcrSel] = useState<number | null>(null)

  // 服务端同步
  const [viewUser, setViewUser] = useState<string | null>(null) // 正在查看的家庭成员（null=自己）
  const [family, setFamily] = useState<FamilyInfo | null>(null)
  const [familyLoaded, setFamilyLoaded] = useState(false)
  const [famName, setFamName] = useState('')
  const [famCode, setFamCode] = useState('')
  const [famBusy, setFamBusy] = useState(false)
  const [famSched, setFamSched] = useState<Record<string, EntryMap>>({}) // 家庭全员当月排班（拼盘用）

  // 数据加载：优先服务端，失败回退本地缓存
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const row = await shiftGetSchedule(month, viewUser || undefined)
        if (!alive) return
        if (row?.days && Object.keys(row.days).length) {
          setEntries(row.days as EntryMap)
        } else if (!viewUser) {
          setEntries(loadLocal(uid, month))
        } else {
          setEntries({})
        }
      } catch {
        if (!alive) return
        if (!viewUser) setEntries(loadLocal(uid, month))
        else setEntries({})
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [uid, month, viewUser])

  // 家庭信息加载
  const reloadFamily = async () => {
    try {
      const f = await shiftFamilyInfo()
      setFamily(f)
    } catch {
      setFamily(null)
    } finally {
      setFamilyLoaded(true)
    }
  }
  useEffect(() => {
    void reloadFamily()
  }, [])

  // 家庭全员排班（拼盘视图数据源）：家庭/月份变化时刷新
  const loadFamSched = useCallback(
    (mon: string) => {
      if (!family) {
        setFamSched({})
        return
      }
      shiftFamilySchedules(mon)
        .then((rows) => {
          const map: Record<string, EntryMap> = {}
          rows.forEach((r) => {
            map[r.username] = (r.days as EntryMap) ?? {}
          })
          setFamSched(map)
        })
        .catch(() => setFamSched({}))
    },
    [family],
  )
  useEffect(() => {
    loadFamSched(month)
  }, [family, month, loadFamSched])

  const [y, m] = month.split('-').map(Number)
  const cells = useMemo(() => monthGrid(y, m), [y, m])
  const restCount = Object.entries(entries).filter(
    ([date, e]) => date.startsWith(month) && (e.type === 'rest' || e.type === 'leave'),
  ).length

  // 拼盘模式：有家庭且未在看单人时，日格显示「当天上班成员」的颜色拼盘
  const isFamilyPie = !!family && !viewUser
  const dayPie = (date: string) => {
    const working: FamilyMember[] = []
    const leaving: FamilyMember[] = []
    if (family) {
      for (const mb of family.members) {
        const d = famSched[mb.username]?.[date]
        if (d?.type === 'day' || d?.type === 'night') working.push(mb)
        else if (d?.type === 'leave') leaving.push(mb)
      }
    }
    return { working, leaving }
  }
  const pieStyle = (working: FamilyMember[]): React.CSSProperties | undefined => {
    const cols = working.map((mb) => mb.color || '#64748B')
    if (!cols.length) return undefined
    const n = cols.length
    const segs = cols.map((col, i) => `${col} ${(i * 100) / n}% ${((i + 1) * 100) / n}%`)
    return { background: `conic-gradient(${segs.join(',')})` }
  }

  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const persist = (next: EntryMap, source: 'manual' | 'ocr' = 'manual') => {
    setEntries(next)
    if (!viewUser) {
      saveLocal(uid, month, next)
      // 拼盘模式：立即把自己写进家庭拼盘数据源，否则月历要等重进页面才会刷新，
      // 看起来就像「排完班还是只有自己的单色」
      if (family) setFamSched((prev) => ({ ...prev, [uid]: next }))
    }
    // 服务端同步：失败不阻塞本地，提示一次；成功后回拉一次全员排班，保证拼盘与其他端一致
    shiftSaveSchedule(month, next, source)
      .then(() => {
        if (family && !viewUser) loadFamSched(month)
      })
      .catch((e) => {
        showToast('排班同步到服务器失败（本地已暂存）：' + String(e), 'warn')
      })
  }

  const openEdit = (date: string) => {
    if (viewUser) return // 只读查看家庭成员排班
    const cur = entries[date]
    setEditType(cur?.type ?? 'rest')
    setEditNote(cur?.note ?? '')
    setEditing(date)
  }

  const saveEdit = () => {
    if (!editing) return
    const next = { ...entries }
    next[editing] = { type: editType, note: editNote.trim() || undefined }
    persist(next)
    setEditing(null)
  }

  const clearEdit = () => {
    if (!editing) return
    const next = { ...entries }
    delete next[editing]
    persist(next)
    setEditing(null)
  }

  // ===== OCR 图片识别排班 =====
  const onPickImage = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => void runOcr(String(reader.result))
    reader.readAsDataURL(file)
  }

  const runOcr = async (dataUrl: string) => {
    setOcrImg(dataUrl)
    setOcrState('running')
    setOcrErr('')
    setOcrRows([])
    setOcrSel(null)
    try {
      const lines = await invoke<OcrLine[]>('ocr_image', { base64Img: dataUrl })
      setOcrRows(buildOcrRows(lines, month))
      setOcrState('done')
    } catch (e) {
      setOcrErr(String(e).replace(/^Error:\s*/, ''))
      setOcrState('error')
    }
  }

  const doImport = () => {
    if (ocrSel == null) return
    const mapped = ocrRows[ocrSel].entries
    const next = { ...entries, ...mapped }
    persist(next, 'ocr')
    setOcrImg(null)
    showToast(`已导入「${ocrRows[ocrSel].name}」的 ${Object.keys(mapped).length} 天排班`, 'success')
  }

  // ===== 批量手动排班 =====
  const openBatch = () => {
    setBatchDraft({ ...entries })
    setBrush('rest')
    setBatchOpen(true)
  }

  const applyBrush = (date: string) => {
    if (!date.startsWith(month)) return
    setBatchDraft((prev) => {
      const next = { ...prev }
      if (brush === 'erase') delete next[date]
      else next[date] = { type: brush }
      return next
    })
  }

  const saveBatch = () => {
    persist(batchDraft)
    setBatchOpen(false)
    showToast('本月排班已保存', 'success')
  }

  const paintedCount = Object.keys(batchDraft).filter((d) => d.startsWith(month)).length

  // ===== 成员颜色修改（防抖 500ms 后同步服务端） =====
  const doSetColor = (username: string, color: string) => {
    setFamily((f) =>
      f ? { ...f, members: f.members.map((mb) => (mb.username === username ? { ...mb, color } : mb)) } : f,
    )
    if (username !== uid) return
    if (colorTimer.current) clearTimeout(colorTimer.current)
    colorTimer.current = setTimeout(() => {
      shiftSetColor(color)
        .then(() => showToast('颜色已更新', 'success'))
        .catch((e) => showToast('颜色保存失败：' + String(e), 'error'))
    }, 500)
  }

  // ===== 家庭操作 =====
  const doCreate = async () => {
    if (!famName.trim() || famBusy) return
    setFamBusy(true)
    try {
      await shiftCreateFamily(famName.trim())
      showToast('家庭创建成功，把邀请码发给朋友吧', 'success')
      await reloadFamily()
    } catch (e) {
      showToast('创建失败：' + String(e), 'error')
    } finally {
      setFamBusy(false)
    }
  }
  const doJoin = async () => {
    if (!famCode.trim() || famBusy) return
    setFamBusy(true)
    try {
      await shiftJoinFamily(famCode.trim())
      showToast('加入家庭成功', 'success')
      await reloadFamily()
    } catch (e) {
      showToast('加入失败：' + String(e), 'error')
    } finally {
      setFamBusy(false)
    }
  }
  const doLeave = async () => {
    if (famBusy) return
    setFamBusy(true)
    try {
      await shiftLeaveFamily()
      showToast('已退出家庭', 'success')
      setViewUser(null)
      await reloadFamily()
    } catch (e) {
      showToast('退出失败：' + String(e), 'error')
    } finally {
      setFamBusy(false)
    }
  }
  const viewMember = async (member: FamilyMember) => {
    if (member.username === uid) {
      setViewUser(null)
      return
    }
    try {
      const rows = await shiftFamilySchedules(month)
      const row = rows.find((r) => r.username === member.username)
      setEntries((row?.days as EntryMap) ?? {})
      setViewUser(member.username)
    } catch (e) {
      showToast('查看失败：' + String(e), 'error')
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

      {/* 顶部：入口 */}
      <GlassCard>
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center text-white shadow-lg shadow-accent/20 shrink-0">
            <CalendarDays size={22} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-content">排班表</h2>
            <p className="text-xs text-content-faint mt-0.5">
              排班保存在服务器、换设备自动同步；加入家庭后可查看成员的休息时间
            </p>
          </div>
          <Button onClick={() => setChooser(true)} disabled={!!viewUser}>
            <PenLine size={15} /> 开始排班
          </Button>
        </div>
      </GlassCard>

      {/* 月历视图 */}
      <GlassCard>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <button onClick={() => shiftMonth(-1)} className="p-1.5 rounded-lg hover:bg-white/10 text-content-dim" title="上个月">
              <ChevronLeft size={18} />
            </button>
            <span className="text-sm font-semibold text-content tabular w-20 text-center">{month}</span>
            <button onClick={() => shiftMonth(1)} className="p-1.5 rounded-lg hover:bg-white/10 text-content-dim" title="下个月">
              <ChevronRight size={18} />
            </button>
          </div>
          {viewUser ? (
            <button
              onClick={() => {
                setViewUser(null)
                loadFamSched(month) // 回拼盘时拉一次全员最新排班，防期间他人改动看不到
              }}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-accent/15 border border-accent/40 text-accent hover:bg-accent/25 transition-colors"
            >
              <Eye size={13} /> 正在查看 {viewUser} 的排班 · 点击返回拼盘
            </button>
          ) : isFamilyPie ? (
            <div className="text-xs text-content-faint">
              家庭拼盘：每格显示当天上班成员的颜色 · 点成员「看排班」看单人
            </div>
          ) : (
            <div className="text-xs text-content-faint">
              本月休息/请假 <span className="text-success font-semibold tabular">{restCount}</span> 天 · 点击日期标注
            </div>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-content-faint mb-1.5">
          {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5 select-none">
          {cells.map((c) => {
            const e = entries[c.date]
            const meta = e ? SHIFT_META[e.type] : null
            const pie = isFamilyPie ? dayPie(c.date) : null
            const pieNames = pie?.working.map((mb) => mb.nickname || mb.username) ?? []
            return (
              <button
                key={c.date}
                onClick={() => c.inMonth && !isFamilyPie && openEdit(c.date)}
                onMouseDown={(ev) => ev.preventDefault()} // 防止拖动触发文本选择/自动滚动
                title={pie ? `${c.day}日上班：${pieNames.join('、') || '无人'}` : undefined}
                className={`relative h-16 rounded-xl border text-left px-2 py-1 transition-colors ${
                  !c.inMonth
                    ? 'opacity-30 border-border-subtle/40'
                    : pie && pie.working.length
                      ? 'border-border-subtle hover:brightness-110'
                      : meta
                        ? `${meta.cls} hover:brightness-125`
                        : 'border-border-subtle bg-white/5 hover:bg-white/10'
                }`}
                style={pie && pie.working.length ? pieStyle(pie.working) : undefined}
              >
                {/* 拼盘模式：日期号加个深色小底，保证彩色背景上可读 */}
                {pie && pie.working.length ? (
                  <div className="text-xs font-medium tabular inline-block px-1.5 py-0.5 rounded-md bg-black/45 text-white">
                    {c.day}
                  </div>
                ) : (
                  <div className="text-xs font-medium tabular">{c.day}</div>
                )}
                {meta && !pie?.working.length && (
                  <div className="mt-0.5 flex items-center gap-1 text-[10px]">
                    <meta.icon size={10} /> {meta.label}
                  </div>
                )}
                {pie && pie.leaving.length > 0 && (
                  <div className="absolute bottom-1 right-1.5 flex items-center gap-0.5 text-[10px] text-danger">
                    <FileHeart size={10} /> {pie.leaving.length}
                  </div>
                )}
                {e?.note && !pie && (
                  <div className="absolute bottom-1 left-2 right-2 truncate text-[10px] text-content-faint" title={e.note}>
                    {e.note}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </GlassCard>

      {/* 家庭共享 */}
      <GlassCard>
        <h3 className="text-sm text-content-dim flex items-center gap-2 mb-3">
          <Users size={15} /> 家庭共享
        </h3>

        {!familyLoaded ? (
          <p className="text-xs text-content-faint">加载中…</p>
        ) : !family ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-border-subtle bg-white/5 p-3">
              <div className="text-xs text-content-dim mb-2 flex items-center gap-1.5"><UserPlus size={13} /> 创建家庭（最多 4 人）</div>
              <div className="flex gap-2">
                <input
                  value={famName}
                  onChange={(e) => setFamName(e.target.value)}
                  placeholder="家庭名称，如「五人小队」"
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
                />
                <Button onClick={doCreate} disabled={famBusy || !famName.trim()}>创建</Button>
              </div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-white/5 p-3">
              <div className="text-xs text-content-dim mb-2">加入朋友的家庭</div>
              <div className="flex gap-2">
                <input
                  value={famCode}
                  onChange={(e) => setFamCode(e.target.value.toUpperCase())}
                  placeholder="输入 6 位邀请码"
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50 tracking-widest"
                />
                <Button onClick={doJoin} disabled={famBusy || !famCode.trim()}>加入</Button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-sm font-semibold text-content">{family.name}</span>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(family.invite_code).catch(() => {})
                  showToast('邀请码已复制', 'success')
                }}
                className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-white/5 border border-border-subtle text-content-dim hover:bg-white/10 transition-colors"
                title="复制邀请码"
              >
                邀请码 {family.invite_code} <Copy size={12} />
              </button>
              <Button variant="ghost" onClick={doLeave} disabled={famBusy} className="ml-auto flex items-center gap-1.5 text-xs">
                <LogOut size={13} /> 退出家庭
              </Button>
            </div>
            <div className="flex flex-col gap-1.5">
              {family.members.map((mb) => {
                const rm = ROLE_META[mb.role] ?? ROLE_META.member
                const RIcon = rm.icon
                const isSelf = mb.username === uid
                return (
                  <div
                    key={mb.username}
                    className={`flex items-center gap-3 text-sm rounded-xl px-3 py-2 border transition-colors ${
                      viewUser === mb.username ? 'border-accent/40 bg-accent/10' : 'border-border-subtle/60 bg-white/5'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                      style={{ background: mb.color || '#64748B' }}
                      title={isSelf ? '点「改色」换颜色' : 'TA 的拼盘颜色'}
                    />
                    <span className="flex-1 truncate text-content">
                      {mb.nickname || mb.username}
                      {isSelf && <span className="text-content-faint text-xs">（我）</span>}
                    </span>
                    {isSelf && (
                      <label className="text-xs px-2 py-1 rounded-lg bg-white/5 border border-border-subtle text-content-dim hover:bg-white/10 transition-colors flex items-center gap-1 cursor-pointer">
                        <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: mb.color || '#64748B' }} />
                        改色
                        <input
                          type="color"
                          value={mb.color || '#64748B'}
                          onChange={(ev) => doSetColor(mb.username, ev.target.value)}
                          className="sr-only"
                        />
                      </label>
                    )}
                    <span className={`flex items-center gap-1 text-xs ${rm.cls}`}>
                      <RIcon size={12} /> {rm.label}
                    </span>
                    <button
                      onClick={() => void viewMember(mb)}
                      className="text-xs px-2 py-1 rounded-lg bg-white/5 border border-border-subtle text-content-dim hover:bg-white/10 transition-colors flex items-center gap-1"
                    >
                      <Eye size={12} /> {isSelf ? '查看' : '看排班'}
                    </button>
                  </div>
                )
              })}
            </div>
            <p className="text-content-faint text-[11px] mt-2">
              家庭最多 4 人，每人自动分配一种颜色（点自己右侧「改色」可换）；月历拼盘显示每天上班成员的颜色；排班数据仅同家庭成员可见
            </p>
          </div>
        )}
      </GlassCard>

      {/* 「开始排班」方式选择弹窗 */}
      {chooser && (
        <Modal title="选择排班方式" onClose={() => setChooser(false)}>
          <div className="grid grid-cols-2 gap-3">
            <ChoiceCard
              icon={PenLine}
              title="批量手动排班"
              desc="选好班次笔刷，在月历上拖拽刷格，一次排完整个月"
              onClick={() => {
                setChooser(false)
                openBatch()
              }}
            />
            <ChoiceCard
              icon={ImageIcon}
              title="图片识别排班"
              desc="导入排班表图片，本地 OCR 自动识别后勾选自己的行"
              onClick={() => {
                setChooser(false)
                document.getElementById('shift-ocr-file')?.click()
              }}
            />
          </div>
        </Modal>
      )}

      {/* 批量手动排班弹窗：笔刷 + 拖拽刷格 */}
      {batchOpen && (
        <Modal title={`批量排班 · ${month}`} onClose={() => setBatchOpen(false)}>
          <div className="flex items-center gap-1.5 mb-3 flex-wrap">
            {(Object.keys(SHIFT_META) as ShiftType[]).map((t) => {
              const meta = SHIFT_META[t]
              const Icon = meta.icon
              return (
                <button
                  key={t}
                  onMouseDown={() => setBrush(t)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition-colors ${
                    brush === t ? meta.cls : 'border-border-subtle bg-white/5 text-content-dim hover:bg-white/10'
                  }`}
                >
                  <Icon size={13} /> {meta.label}
                </button>
              )
            })}
            <button
              onMouseDown={() => setBrush('erase')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition-colors ${
                brush === 'erase'
                  ? 'border-danger/50 bg-danger/15 text-danger'
                  : 'border-border-subtle bg-white/5 text-content-dim hover:bg-white/10'
              }`}
            >
              <X size={13} /> 擦除
            </button>
            <span className="text-[11px] text-content-faint ml-auto">
              已刷 <span className="text-accent-2 font-semibold tabular">{paintedCount}</span> 天
            </span>
          </div>
          <div
            className="grid grid-cols-7 gap-1 select-none"
            onMouseLeave={() => (painting.current = false)}
            onMouseUp={() => (painting.current = false)}
          >
            {monthGrid(y, m)
              .filter((c) => c.inMonth)
              .map((c) => {
                const d = batchDraft[c.date]
                const meta = d ? SHIFT_META[d.type] : null
                return (
                  <button
                    key={c.date}
                    onMouseDown={(ev) => {
                      ev.preventDefault() // 防止刷格拖动触发文本选择/自动滚动
                      painting.current = true
                      applyBrush(c.date)
                    }}
                    onMouseEnter={() => painting.current && applyBrush(c.date)}
                    className={`h-10 rounded-lg border text-xs tabular transition-colors ${
                      meta ? meta.cls : 'border-border-subtle bg-white/5 hover:bg-white/10 text-content-dim'
                    }`}
                  >
                    {c.day}
                  </button>
                )
              })}
          </div>
          <div className="flex gap-2 mt-4">
            <Button variant="ghost" onClick={() => setBatchDraft({})} className="flex-1">
              清空本月
            </Button>
            <Button onClick={saveBatch} className="flex-1">
              保存排班
            </Button>
          </div>
          <p className="text-[11px] text-content-faint mt-2">
            按住鼠标左键在日格上拖动即可连续刷班次；「擦除」用于清掉标错的日子
          </p>
        </Modal>
      )}

      {/* 单日编辑弹窗 */}
      {editing && (
        <Modal title={editing} onClose={() => setEditing(null)}>
          <div className="grid grid-cols-4 gap-2 mb-3">
            {(Object.keys(SHIFT_META) as ShiftType[]).map((t) => {
              const meta = SHIFT_META[t]
              const Icon = meta.icon
              return (
                <button
                  key={t}
                  onClick={() => setEditType(t)}
                  className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border text-xs transition-colors ${
                    editType === t ? meta.cls : 'border-border-subtle bg-white/5 text-content-dim hover:bg-white/10'
                  }`}
                >
                  <Icon size={16} /> {meta.label}
                </button>
              )
            })}
          </div>
          <input
            value={editNote}
            onChange={(e) => setEditNote(e.target.value)}
            placeholder="备注（可选）：如「请假回家」「临时换班」"
            className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
          />
          <div className="flex gap-2 mt-4">
            <Button onClick={saveEdit} className="flex-1 flex items-center justify-center gap-1.5">
              <Check size={14} /> 保存
            </Button>
            <Button variant="ghost" onClick={clearEdit}>清除该日</Button>
          </div>
        </Modal>
      )}

      {/* 图片选择框：必须常驻页面根节点，不能放进会卸载的弹窗里，
          否则选完图片 change 事件无法冒泡到 React（元素已脱离 DOM）→「没反应」 */}
      <input
        id="shift-ocr-file"
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onPickImage(f)
          e.target.value = ''
        }}
      />

      {/* 图片识别弹窗：本地 PaddleOCR-json 识别 → 勾选自己的行 → 导入 */}
      {ocrImg && (
        <Modal title="图片识别排班" onClose={() => setOcrImg(null)}>
          {ocrState === 'running' && (
            <div className="flex flex-col items-center gap-3 py-8">
              <Loader2 className="animate-spin text-accent-2" size={28} />
              <p className="text-sm text-content-dim">正在识别图片…首次运行需初始化引擎，请稍候</p>
              <img src={ocrImg} alt="排班表" className="max-h-40 rounded-xl border border-border-subtle opacity-60" />
            </div>
          )}
          {ocrState === 'error' && (
            <div className="flex flex-col items-center gap-3 py-4">
              <XCircle className="text-danger" size={28} />
              <p className="text-sm text-content-dim text-center leading-relaxed">{ocrErr}</p>
              <Button variant="ghost" onClick={() => setOcrImg(null)}>关闭</Button>
            </div>
          )}
          {ocrState === 'done' && (
            <>
              <img src={ocrImg} alt="排班表" className="max-h-28 rounded-xl border border-border-subtle mx-auto mb-3" />
              {ocrRows.length === 0 ? (
                <p className="text-sm text-content-dim text-center py-4 leading-relaxed">
                  没有识别出可导入的排班行。
                  <br />请确认图片里是「姓名 + 日期表头 + 班次」的表格，也可以改用手动排班。
                </p>
              ) : (
                <>
                  <p className="text-xs text-content-faint mb-2">
                    识别到 {ocrRows.length} 行，点击选择你的那一行：
                  </p>
                  <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5 pr-1">
                    {ocrRows.map((row, i) => (
                      <button
                        key={i}
                        onClick={() => setOcrSel(i)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                          ocrSel === i
                            ? 'border-accent/60 bg-accent/10'
                            : 'border-border-subtle bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        <span className="w-5 flex justify-center">
                          {ocrSel === i ? <Check size={14} className="text-accent-2" /> : null}
                        </span>
                        <span className="text-sm text-content font-medium truncate max-w-[40%]">{row.name}</span>
                        <span className="text-xs text-content-faint flex-1 truncate">
                          {row.cells.slice(0, 10).join(' ')}
                        </span>
                        <span className="text-xs text-accent-2 whitespace-nowrap">{row.dayCount} 天</span>
                      </button>
                    ))}
                  </div>
                  <Button
                    className="mt-3 w-full"
                    disabled={ocrSel == null}
                    onClick={doImport}
                  >
                    导入所选行到 {month}
                  </Button>
                </>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  )
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onMouseDown={onClose} />
      <div className="relative w-full max-w-lg glass rounded-2xl p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-content">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 text-content-faint">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function ChoiceCard({
  icon: Icon,
  title,
  desc,
  onClick,
}: {
  icon: typeof Upload
  title: string
  desc: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border border-border-subtle bg-white/5 hover:border-accent/40 hover:bg-white/10 p-4 text-left transition-all active:scale-[0.98]"
    >
      <Icon size={20} className="text-accent-2" />
      <div className="text-sm font-medium text-content mt-2">{title}</div>
      <div className="text-xs text-content-faint mt-1 leading-relaxed">{desc}</div>
    </button>
  )
}
