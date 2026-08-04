import { useEffect, useState } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { useAppStore } from './store'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'
import { WindowFrame } from './components/WindowFrame'
import { rust, type UpdateInfo } from './lib/rust'
import { loginByToken, getProfile, initServerUrl } from './lib/ws'

export default function App() {
  const authed = useAppStore((s) => s.authed)
  const theme = useAppStore((s) => s.theme)
  const login = useAppStore((s) => s.login)
  const setProfile = useAppStore((s) => s.setProfile)
  const setMachineId = useAppStore((s) => s.setMachineId)

  // 更新弹窗状态
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [updating, setUpdating] = useState(false)
  const [dlPct, setDlPct] = useState(0)

  // 把主题写到 <html data-theme>，并持久化，切换即时生效
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('prts_theme', theme)
  }, [theme])

  // 启动初始化服务器地址：从安装目录 config.ini 读取（get_config）覆盖默认地址
  useEffect(() => {
    initServerUrl()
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

  // 监听后端下载进度，驱动更新弹窗里的进度条
  useEffect(() => {
    let un: UnlistenFn | undefined
    listen<{ downloaded: number; total: number }>('update_progress', (e) => {
      const { downloaded, total } = e.payload
      if (total > 0) setDlPct(Math.min(1, downloaded / total))
    })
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
    setUpdating(true)
    setDlPct(0)
    try {
      // 正常情况：安装程序接管并关闭本进程，此 await 不会再返回
      await rust.downloadAndUpdate(update.installerUrl)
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
              </div>
            ) : (
              <div className="mt-6 flex gap-3">
                <button
                  onClick={startUpdate}
                  className="flex-1 px-4 py-2.5 rounded-xl font-medium text-sm bg-gradient-to-r from-accent to-accent-2 text-white hover:shadow-lg hover:shadow-accent/25 transition-all active:scale-[0.98]"
                >
                  立即更新
                </button>
                {!update.mandatory && (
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
    </>
  )
}
