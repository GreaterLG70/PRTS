// DeepSeek 余额 / 用量查询（前端直连 api.deepseek.com）
// 移植自 F:\output\token-usage-viewer\core.py（桌宠版的逻辑核心），改为浏览器实现：
//   - 余额：GET https://api.deepseek.com/user/balance （Bearer Key，复用 aiAnalyze 的 fetch 模式）
//   - 用量：DeepSeek 不提供 token 用量接口，按「余额差额」在本地记账推算（与 pet 一致）
// Key 来自 store.dsKey（即「设置」里填的 DeepSeek API Key），不外传、不落库。
import { useAppStore, type DsBalance } from '../store'

const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const CACHE_TTL = 30_000 // ms：同一份结果 30s 内复用，避免频繁打 DeepSeek

// ----------------------------- 本地用量记账（localStorage） -----------------------------

interface LedgerDay {
  opening: number
  last: number
  firstAt: number
  lastAt: number
}
interface Ledger {
  days: Record<string, LedgerDay>
  firstAt: number | null
  firstBalance: number | null
}

const LEDGER_KEY = 'prts_ds_ledger'

function bjDay(ts = Date.now()): string {
  const d = new Date(ts + 8 * 3600 * 1000)
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${m}-${day}`
}

function loadLedger(): Ledger {
  try {
    const raw = localStorage.getItem(LEDGER_KEY)
    if (raw) return JSON.parse(raw) as Ledger
  } catch {
    /* ignore */
  }
  return { days: {}, firstAt: null, firstBalance: null }
}

function saveLedger(l: Ledger) {
  try {
    localStorage.setItem(LEDGER_KEY, JSON.stringify(l))
  } catch {
    /* ignore */
  }
}

function recordSnapshot(bal: number): Ledger {
  const now = Date.now()
  const day = bjDay(now)
  const ledger = loadLedger()
  if (ledger.firstAt == null) {
    ledger.firstAt = now
    ledger.firstBalance = bal
  }
  const d = ledger.days[day]
  if (!d) {
    ledger.days[day] = { opening: bal, last: bal, firstAt: now, lastAt: now }
  } else {
    d.last = bal
    d.lastAt = now
  }
  saveLedger(ledger)
  return ledger
}

function computeUsage(bal: number, ledger: Ledger): { todayUsed: number; totalUsed: number } {
  const today = ledger.days[bjDay()]
  const todayUsed = today ? Math.max(0, today.opening - today.last) : 0
  const first = ledger.firstBalance
  const totalUsed = first == null ? 0 : Math.max(0, first - bal)
  return { todayUsed, totalUsed }
}

// ----------------------------- 缓存 -----------------------------

let cache: { ts: number; data: DsBalance | null } = { ts: 0, data: null }

function fail(code: string, error: string): DsBalance {
  const r: DsBalance = {
    ok: false,
    currency: 'CNY',
    totalBalance: 0,
    grantedBalance: 0,
    toppedUpBalance: 0,
    isAvailable: false,
    todayUsed: 0,
    totalUsed: 0,
    lastUpdate: Date.now(),
    code,
    error,
  }
  useAppStore.getState().setDsBalance(r)
  cache = { ts: Date.now(), data: r }
  return r
}

// ----------------------------- 业务入口 -----------------------------

/**
 * 查询 DeepSeek 余额（带 30s 缓存、本地用量记账）。
 * - force=true 时忽略缓存强制刷新（手动点「刷新」/ 启动时首次查询用）。
 * - 结果写入 store.dsBalance，Overview / Settings 等处订阅展示；
 *   启动自动查询与卡片刷新共用此函数，缓存可去重避免重复请求。
 */
export async function fetchDsBalance(force = false): Promise<DsBalance> {
  const store = useAppStore.getState()
  const key = store.dsKey.trim()

  if (!key) {
    return fail('NO_KEY', '尚未配置 DeepSeek API Key（设置 → AI 网络分析）')
  }

  if (!force) {
    const age = Date.now() - cache.ts
    if (cache.data && age < CACHE_TTL) {
      store.setDsBalance(cache.data)
      return cache.data
    }
  }

  store.setDsBalanceBusy(true)
  try {
    const resp = await fetch(BALANCE_URL, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    })
    if (!resp.ok) {
      return fail(`HTTP_${resp.status}`, `DeepSeek 返回 HTTP ${resp.status}（Key 无效或接口不可达）`)
    }
    const data = await resp.json().catch(() => null)
    const infos: any[] = (data && data.balance_infos) || []
    if (!infos.length) {
      return fail('SHAPE', '余额接口返回为空（无 balance_infos）')
    }
    const info = infos[0]
    const total = parseFloat(info.total_balance) || 0
    const granted = parseFloat(info.granted_balance) || 0
    const topped = parseFloat(info.topped_up_balance) || 0

    const ledger = recordSnapshot(total)
    const usage = computeUsage(total, ledger)

    const r: DsBalance = {
      ok: true,
      currency: (info.currency || 'CNY').toUpperCase(),
      totalBalance: total,
      grantedBalance: granted,
      toppedUpBalance: topped,
      isAvailable: !!data.is_available,
      todayUsed: usage.todayUsed,
      totalUsed: usage.totalUsed,
      lastUpdate: Date.now(),
    }
    store.setDsBalance(r)
    cache = { ts: Date.now(), data: r }
    return r
  } catch (e) {
    return fail('NET', '网络错误：' + String(e))
  } finally {
    useAppStore.getState().setDsBalanceBusy(false)
  }
}

/** 人民币/美元格式化（如 ¥94.6781 / $12.30） */
export function formatMoney(n: number, currency: string): string {
  const sym = currency === 'USD' ? '$' : '¥'
  return sym + Number(n).toFixed(4)
}
