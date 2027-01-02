import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { User, Lock, ArrowRight, WifiOff } from 'lucide-react'
import { useAppStore } from '../store'
import { Button } from '../components/ui'
import { WindowControls } from '../components/WindowControls'
import { rust } from '../lib/rust'
import { login as wsLogin, register as wsRegister, getProfile, bindClient } from '../lib/ws'
import { savePassword, loadPassword, clearPassword } from '../lib/credential'

type Mode = 'login' | 'register'
type Status = { kind: 'idle' | 'busy' | 'ok' | 'err' | 'offline'; text: string }

export function Login() {
  const [mode, setMode] = useState<Mode>('login')
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' })
  const doLogin = useAppStore((s) => s.login)
  const setProfile = useAppStore((s) => s.setProfile)
  const setMachineId = useAppStore((s) => s.setMachineId)
  const rememberPassword = useAppStore((s) => s.rememberPassword)
  const autoLogin = useAppStore((s) => s.autoLogin)
  const setRememberPassword = useAppStore((s) => s.setRememberPassword)
  const setAutoLogin = useAppStore((s) => s.setAutoLogin)

  // 记住密码：打开登录页时，若已保存用户名且开关开启，则自动预填账号与密码
  useEffect(() => {
    const savedUid = typeof localStorage !== 'undefined' ? localStorage.getItem('prts_uid') : null
    if (savedUid) setUser(savedUid)
    if (savedUid && rememberPassword) {
      loadPassword(savedUid)
        .then((p) => {
          if (p) setPass(p)
        })
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rememberPassword])

  /** 登录成功后：生成本机唯一 ID、绑定本机、拉取资料（头像/昵称） */
  const finalize = async (username: string) => {
    // 本机唯一 ID（本地生成，离线也可用）
    try {
      const mid = await rust.getMachineId()
      setMachineId(mid)
    } catch {}
    // 在线时：拉取资料 + 绑定本机（旧用户迁移到新客户端也会在此重新绑定）
    try {
      const p = await getProfile()
      setProfile({ avatar: p.avatar || null, nickname: p.nickname || null })
      const mid = useAppStore.getState().machineId
      if (mid) bindClient(username, mid).catch(() => {})
    } catch {}
    doLogin(username)
  }

  const submit = async () => {
    if (!user.trim() || !pass) {
      setStatus({ kind: 'err', text: '请输入用户名和密码' })
      return
    }
    setStatus({ kind: 'busy', text: mode === 'login' ? '正在登录…' : '正在注册…' })

    try {
      const res = mode === 'login' ? await wsLogin(user.trim(), pass) : await wsRegister(user.trim(), pass)
      if (res.ok) {
        if (res.token) localStorage.setItem('prts_token', res.token)
        localStorage.setItem('prts_uid', user.trim())
        // 记住密码：勾选 → 存入系统凭据保险库；取消 → 清除已存密码
        if (rememberPassword) await savePassword(user.trim(), pass)
        else await clearPassword(user.trim())
        setStatus({ kind: 'ok', text: res.message })
        await finalize(user.trim())
        return
      }
      // 服务端明确拒绝（如用户名已存在 / 密码错误）
      setStatus({ kind: 'err', text: res.message })
    } catch {
      // 连接失败 → 离线模式：本地功能仍可用，远程控制不可用
      localStorage.setItem('prts_uid', user.trim())
      // 离线也照样按偏好保存密码，下次本机登录免输
      if (rememberPassword) await savePassword(user.trim(), pass).catch(() => {})
      rust.getMachineId().then(setMachineId).catch(() => {})
      setStatus({ kind: 'offline', text: '无法连接服务器，已进入离线模式（本地功能可用）' })
      setTimeout(() => doLogin(user.trim()), 900)
    }
  }

  const statusColor =
    status.kind === 'err'
      ? 'text-danger'
      : status.kind === 'ok' || status.kind === 'offline'
        ? 'text-warning'
        : status.kind === 'busy'
          ? 'text-accent'
          : 'text-content-faint'

  const checkboxClass =
    'w-4 h-4 cursor-pointer border border-border-subtle bg-white/5'

  return (
    <div className="relative h-full w-full flex overflow-hidden bg-shell">
      {/* 左：品牌面板（深炭外壳，恒定极性）——同时是窗口拖拽区 */}
      <div
        className="hidden sm:flex w-[46%] shrink-0 flex-col justify-between px-10 py-9 ef-contour-lb text-shell-ink relative"
        data-tauri-drag-region
      >
        <div className="ef-eyebrow text-shell-dim">// Protocol Identity / S.V.R.D.</div>
        <div>
          <img src="/svrd-emblem-dark.svg" alt="SVRD" draggable={false} className="w-[128px] h-[128px]" />
          <div className="ef-wordmark text-[56px] text-white mt-7">S.V.R.D.</div>
          <div className="ef-eyebrow text-[#fffa00] mt-5">Survival Void Resistance Directive</div>
          <div className="text-shell-dim text-[15px] mt-2">生存虚空抵抗指令 · 远程管理与系统监控</div>
          <div className="ef-tricolor w-[220px] mt-6">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="ef-eyebrow text-shell-dim">Directive 001 · Local Console</div>
      </div>

      {/* 右：认证表单（白天混凝土 / 深炭随主题） */}
      <div className="flex-1 grid-bg flex items-center justify-center p-8 relative">
        {/* 顶部拖拽条：右端为自定义窗口控制 */}
        <div
          className="absolute top-0 left-0 right-0 h-11 flex items-center justify-end px-4 z-20 select-none text-content-dim"
          data-tauri-drag-region
        >
          <WindowControls />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="glass w-[400px] p-8 relative z-10"
        >
          <div className="flex flex-col items-start mb-6">
            <span className="ef-eyebrow text-accent">// Authentication</span>
            <h1 className="text-xl font-semibold tracking-wide mt-2">SVRD 控制台</h1>
            <p className="text-content-dim text-sm mt-1">登录以同步远程控制与个人资料</p>
          </div>

          {/* 登录 / 注册 分段开关 */}
          <div className="flex p-0.5 mb-6 bg-white/5 border border-border-subtle rounded-sm">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                onClick={() => {
                  setMode(m)
                  setStatus({ kind: 'idle', text: '' })
                }}
                className={`flex-1 py-2 rounded-sm text-sm font-medium transition-colors duration-200 ${
                  mode === m ? 'bg-accent-soft text-accent shadow-[inset_0_-2px_0_0_var(--color-accent)]' : 'text-content-dim hover:text-content'
                }`}
              >
                {m === 'login' ? '登录' : '注册'}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 px-3 py-2.5 svrd-input">
              <User size={16} className="text-content-dim" />
              <input
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder="用户名"
                className="bg-transparent outline-none text-sm flex-1 text-content placeholder:text-content-faint"
              />
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5 svrd-input">
              <Lock size={16} className="text-content-dim" />
              <input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder="密码"
                className="bg-transparent outline-none text-sm flex-1 text-content placeholder:text-content-faint"
              />
            </div>

            {/* 两个独立开关：记住密码 / 自动登录 */}
            <div className="flex items-center justify-between px-0.5 mt-0.5">
              <label className="flex items-center gap-2 text-sm text-content-dim cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberPassword}
                  onChange={(e) => setRememberPassword(e.target.checked)}
                  style={{ accentColor: '#f2e200' }}
                  className={checkboxClass}
                />
                记住密码
              </label>
              <label className="flex items-center gap-2 text-sm text-content-dim cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoLogin}
                  onChange={(e) => {
                    const v = e.target.checked
                    setAutoLogin(v)
                    // 自动登录必然需要凭据，勾选时一并勾上记住密码
                    if (v) setRememberPassword(true)
                  }}
                  style={{ accentColor: '#f2e200' }}
                  className={checkboxClass}
                />
                自动登录
              </label>
            </div>

            {status.text && (
              <div className={`text-xs flex items-center gap-1.5 ${statusColor}`}>
                {status.kind === 'offline' && <WifiOff size={13} />}
                {status.text}
              </div>
            )}

            <Button onClick={submit} disabled={status.kind === 'busy'} className="mt-1 w-full">
              {status.kind === 'busy' ? '处理中…' : mode === 'login' ? '登录' : '创建账号'} <ArrowRight size={16} />
            </Button>
          </div>

          <div className="flex items-center justify-between mt-6">
            <span className="ef-eyebrow text-content-faint">// Version 3.2.0</span>
            <span className="text-content-faint text-xs">本地运行</span>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
