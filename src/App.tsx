import { useEffect, useState, useMemo, useRef } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { useAppStore } from './store'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'
import { WindowFrame } from './components/WindowFrame'
import { rust, type UpdateInfo } from './lib/rust'
import { loginByToken, getProfile, initServerUrl } from './lib/ws'
import { fetchDsBalance, formatMoney } from './lib/dsBalance'
import { ToastHost, showToast } from './lib/toast'
import { getCurrentWindow } from '@tauri-apps/api/window'
import PetFish from './components/PetFish'

function fmtSpeed(bps: number): string {
  if (bps <= 0) return ''
  const kb = bps / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB/s`
  return `${(kb / 1024).toFixed(2)} MB/s`
}
function fmtEta(bps: number, remain: number): string {
  if (bps <= 0 || remain <= 0) return ''
  const s = Math.ceil(remain / bps)
  if (s < 60) return `约 ${s} 秒`
  const m = Math.floor(s / 60)
  const r = s % 60
  return `约 ${m} 分 ${r} 秒`
}

export default function App() {
  // 鲸鱼桌宠窗口：跳过登录与主界面框架，直接渲染宠物
  if (getCurrentWindow().label === 'pet') {
    return <PetFish />
  }

  const authed = useAppStore((s) => s.authed)
  const theme = useAppStore((s) => s.theme)
  const login = useAppStore((s) => s.login)
  const setProfile = useAppStore((s) => s.setProfile)
  const setMachineId = useAppStore((s) => s.setMachineId)

  // 更新弹窗状态
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [updating, setUpdating] = useState(false)
  const [dlPct, setDlPct] = useState(0)
  const [dlSpeed, setDlSpeed] = useState(0) // bytes/s，用于显示下载速度
  const [dlTotal, setDlTotal] = useState(0) // 总字节数，用于估算剩余时间
  const [updateError, setUpdateError] = useState<string | null>(null)
  // 自动更新开关：来自安装目录 config.ini 的 auto_update（保留读取，但更新需用户手动点「立即更新」）
  const [autoUpdate, setAutoUpdate] = useState(false)

  // 下载源选择：用户可切换「国内服务器 / GitHub」。偏好持久化到 localStorage。
  const [dlSourceIdx, setDlSourceIdx] = useState<number>(() => {
    const saved = Number(localStorage.getItem('prts_dl_source'))
    return Number.isFinite(saved) && saved >= 0 ? saved : 0
  })
  // 由后端下发的镜像源构建可选下载源列表（国内服务器 + 各镜像）
  const updateSources = useMemo<{ name: string; url: string }[]>(() => {
    if (!update) return []
    const list: { name: string; url: string }[] = []
    if (update.installerUrl) list.push({ name: '国内服务器', url: update.installerUrl })
    for (const m of update.mirrors ?? []) {
      if (m.url && !list.some((x) => x.url === m.url)) {
        list.push({ name: m.name || m.url, url: m.url })
      }
    }
    return list
  }, [update])

  // 把主题写到 <html data-theme>，并持久化，切换即时生效
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('prts_theme', theme)
  }, [theme])

  // 启动初始化服务器地址：从安装目录 config.ini 读取（get_config）覆盖默认地址
  useEffect(() => {
    initServerUrl()
  }, [])

  // 读取更新相关配置（auto_update 等），供自动更新判断
  useEffect(() => {
    rust.getConfig().then((c) => setAutoUpdate(c.auto_update)).catch(() => {})
  }, [])

  // 启动静默检查更新：无网络/无新版时静默返回，界面不显示任何东西；
  // 仅当远端版本更高时才弹窗询问。已对「稍后」的本版本做本地记忆，避免重复打扰。
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const info = await rust.checkUpdate()
        if (cancelled || !info) return
        if (localStorage.getItem('prts_skip_update') === info.version) return
        setUpdate(info)
      } catch {}
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 监听后端下载进度（含瞬时速度 speed，单位 bytes/s），驱动进度条与速度显示
  useEffect(() => {
    let un: UnlistenFn | undefined
    listen<{ phase: string; downloaded: number; total: number; speed: number; attempt?: number; source?: number }>(
      'update_progress',
      (e) => {
        const { phase, downloaded, total, speed, attempt, source } = e.payload
        setDlTotal(total)
        if (total > 0) setDlPct(Math.min(1, downloaded / total))
        else setDlPct(0)
        setDlSpeed(speed || 0)
        if (phase === 'install') setDlPct(1)
        if (phase === 'retry') {
          const srcHint =
            source && source > 1 ? `，正自动切换到备用下载源（${source}）` : ''
          setUpdateError(
            `网络中断，正在自动重试（第 ${attempt ?? 0}/3 次）${srcHint}，将从断点继续下载…`,
          )
        }
      },
    )
      .then((u) => {
        un = u
      })
      .catch(() => {})
    return () => {
      un?.()
    }
  }, [])

  const startUpdate = async () => {
    if (!update) return
    const list = updateSources
    if (list.length === 0) return
    const sel = Math.min(Math.max(dlSourceIdx, 0), list.length - 1)
    // 把用户选中的源排到最前，其余作为自动回退备用源
    const ordered = [list[sel].url, ...list.filter((_, i) => i !== sel).map((s) => s.url)]
    localStorage.setItem('prts_dl_source', String(sel))
    setUpdating(true)
    setDlPct(0)
    setUpdateError(null)
    try {
      // 正常情况：安装程序接管并关闭本进程，此 await 不会再返回
      await rust.downloadAndUpdate(ordered, update.sha256)
    } catch (e) {
      setUpdating(false)
      setUpdate(null)
      console.error('更新失败', e)
    }
  }

  const skipUpdate = () => {
    if (update) localStorage.setItem('prts_skip_update', update.version)
    setUpdate(null)
  }

  // 更新一律由用户点击「立即更新」触发（不再自动开始，避免未经确认就占用带宽/重启）。
  // auto_update / mandatory 仅控制是否显示「稍后」按钮，不自动触发下载。

  // 启动时自动登录：仅当用户开启「自动登录」且存在有效 token 时，才跳过登录页直进主界面。
  // 若未开启自动登录，即便有 token 也显示登录页（由 Login 页按「记住密码」预填账号密码）。
  useEffect(() => {
    const autoLogin =
      typeof localStorage !== 'undefined' && localStorage.getItem('prts_auto') === '1'
    const token =
      typeof localStorage !== 'undefined' ? localStorage.getItem('prts_token') : null
    if (!token || !autoLogin) return
    let cancelled = false
    ;(async () => {
      try {
        await initServerUrl() // 先确保用 config.ini 的地址（IP）再发起连接
        const res = await loginByToken(token)
        if (cancelled || !res.ok) return
        login(res.username ?? '')
        try {
          const mid = await rust.getMachineId()
          setMachineId(mid)
        } catch {}
        try {
          const p = await getProfile()
          setProfile({ avatar: p.avatar || null, nickname: p.nickname || null })
        } catch {}
      } catch {}
    })()
    return () => {
      cancelled = true
    }
  }, [login, setProfile, setMachineId])

  // 启动自动查询 DeepSeek 余额（若已配置 Key）：仅首个实例弹一次提示；
  // 之后每 5 分钟静默刷新一次（与 token-usage-viewer 桌宠版行为一致），让总览卡片保持最新。
  const firstBalanceRun = useRef(true)
  useEffect(() => {
    let alive = true
    const run = async () => {
      const key = useAppStore.getState().dsKey.trim()
      if (!key) return
      const r = await fetchDsBalance(true)
      if (!alive) return
      if (firstBalanceRun.current) {
        firstBalanceRun.current = false
        if (r.ok) {
          const warn = useAppStore.getState().dsWarn
          if (warn > 0 && r.totalBalance < warn) {
            showToast(`DeepSeek 余额偏低：${formatMoney(r.totalBalance, r.currency)}（低于预警）`, 'warn')
          } else {
            showToast(`DeepSeek 余额 ${formatMoney(r.totalBalance, r.currency)}`, 'info')
          }
        } else if (r.code && r.code !== 'NO_KEY') {
          showToast('DeepSeek 余额查询失败：' + (r.error ?? r.code), 'warn')
        }
      }
    }
    run()
    const timer = window.setInterval(run, 5 * 60 * 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  return (
    <>
      <WindowFrame />
      {authed ? <Dashboard /> : <Login />}

      {update && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative w-full max-w-md glass rounded-2xl p-6 shadow-2xl">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs px-2 py-0.5 rounded-full bg-accent/15 text-accent">
                发现新版本
              </span>
              <span className="text-sm text-content-dim">v{update.version}</span>
              {update.mandatory && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-danger/15 text-danger">
                  重要更新
                </span>
              )}
            </div>
            <h2 className="text-lg font-semibold text-content mt-2">PRTS 更新可用</h2>
            {update.pubDate && (
              <div className="text-xs text-content-faint mt-1">发布于 {update.pubDate}</div>
            )}
            <div className="mt-4 max-h-40 overflow-y-auto text-sm text-content-dim leading-relaxed whitespace-pre-line rounded-xl bg-white/5 p-3 border border-border-subtle">
              {update.notes || '本次更新包含若干改进与修复。'}
            </div>

            {!updating && updateSources.length > 1 && (
              <div className="mt-4">
                <div className="text-xs text-content-faint mb-2">选择下载源</div>
                <div className="flex gap-2">
                  {updateSources.map((s, i) => (
                    <button
                      key={s.url}
                      onClick={() => setDlSourceIdx(i)}
                      className={`flex-1 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                        dlSourceIdx === i
                          ? 'bg-accent/15 border-accent text-accent'
                          : 'bg-white/5 border-border-subtle text-content-dim hover:bg-white/10'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
                <div className="mt-2 text-xs text-content-faint leading-relaxed">
                  {updateSources[Math.min(Math.max(dlSourceIdx, 0), updateSources.length - 1)]?.url.includes(
                    'github.com',
                  )
                    ? 'GitHub 完整版安装包（自含 WebView2 运行时，适用性最广，但体积较大）'
                    : '国内服务器（小更新包，下载速度最快，需本机已安装 WebView2）'}
                </div>
              </div>
            )}

            {updating ? (
              <div className="mt-5">
                <div className="flex justify-between text-xs text-content-faint mb-1.5">
                  <span>{dlPct >= 1 ? '正在安装更新…' : '正在下载更新…'}</span>
                  <span className="tabular">{Math.round(dlPct * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-accent to-accent-2 transition-all duration-200"
                    style={{ width: `${Math.round(dlPct * 100)}%` }}
                  />
                </div>
                {dlPct < 1 && (
                  <div className="mt-2 flex items-center justify-between text-xs text-content-faint">
                    <span className="tabular text-accent font-medium">{fmtSpeed(dlSpeed)}</span>
                    <span className="tabular">
                      {fmtEta(dlSpeed, dlTotal * (1 - dlPct))}
                      {dlTotal > 0 && (
                        <span className="text-content-faint/70">
                          {' '}· {(dlTotal / 1024 / 1024).toFixed(0)} MB
                        </span>
                      )}
                    </span>
                  </div>
                )}
                {dlPct < 1 && updateError && (
                  <div className="mt-2 text-xs text-danger bg-danger/10 border border-danger/20 rounded-lg px-3 py-2">
                    {updateError}
                  </div>
                )}
                {dlPct >= 1 && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-content-faint">
                    <span className="inline-block h-3 w-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                    正在后台静默安装，完成后会自动重启进入新版本…
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-6 flex gap-3">
                <button
                  onClick={startUpdate}
                  className="flex-1 px-4 py-2.5 rounded-xl font-medium text-sm bg-gradient-to-r from-accent to-accent-2 text-white hover:shadow-lg hover:shadow-accent/25 transition-all active:scale-[0.98]"
                >
                  立即更新
                </button>
                {!update.mandatory && !autoUpdate && (
                  <button
                    onClick={skipUpdate}
                    className="px-4 py-2.5 rounded-xl font-medium text-sm bg-white/5 text-content border border-border-subtle hover:bg-white/10 transition-colors"
                  >
                    稍后
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ToastHost />
    </>
  )
}
