import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { User, Upload, Save, Cpu, Server, Copy, Globe, Check, KeyRound, Loader2, Smartphone, Mail, Send } from 'lucide-react'
import { GlassCard, Button } from '../components/ui'
import { useAppStore } from '../store'
import { getProfile, updateProfile, updateAvatar, displayServerUrl, sendVerifyCode, bindContact, type UserProfile } from '../lib/ws'
import { openExternal } from '../lib/openExternal'
import { showToast } from '../lib/toast'

/** 把所选图片压成小尺寸 data-URL（存进服务端 avatar 字段，跨设备同步） */
function fileToDataUrl(file: File, max = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取失败'))
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(max / img.width, max / img.height, 1)
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('canvas 不可用'))
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.7))
      }
      img.onerror = () => reject(new Error('图片解析失败'))
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

// 开发者（牧歌）信息已移至「关于」页（头像下拉 → 关于）

export function ProfilePage() {
  const avatar = useAppStore((s) => s.avatar)
  const nickname0 = useAppStore((s) => s.nickname)
  const machineId = useAppStore((s) => s.machineId)
  const user = useAppStore((s) => s.user)
  const setProfile = useAppStore((s) => s.setProfile)

  const [nickname, setNickname] = useState(nickname0 ?? '')
  const [qq, setQq] = useState('')
  const [boundPhone, setBoundPhone] = useState('')
  const [boundEmail, setBoundEmail] = useState('')
  const [bindOpen, setBindOpen] = useState(false)
  const [bindChannel, setBindChannel] = useState<'sms' | 'email'>('sms')
  const [bindTarget, setBindTarget] = useState('')
  const [bindCode, setBindCode] = useState('')
  const [bindCooldown, setBindCooldown] = useState(0)
  const [bindBusy, setBindBusy] = useState(false)
  const [bindMsg, setBindMsg] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getProfile()
      .then((p: UserProfile) => {
        setNickname(p.nickname || '')
        setQq(p.qq || '')
        setBoundPhone(p.phone || '')
        setBoundEmail(p.email || '')
        setMessage(p.message || '')
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (bindCooldown <= 0) return
    const t = window.setTimeout(() => setBindCooldown((n) => n - 1), 1000)
    return () => window.clearTimeout(t)
  }, [bindCooldown])

  const openBind = (ch: 'sms' | 'email') => {
    setBindChannel(ch)
    setBindTarget('')
    setBindCode('')
    setBindCooldown(0)
    setBindMsg(null)
    setBindOpen(true)
  }

  const sendBindCode = async () => {
    const target = bindTarget.trim()
    if (bindChannel === 'sms' && !/^1[3-9]\d{9}$/.test(target)) {
      setBindMsg('请输入正确的 11 位手机号')
      return
    }
    if (bindChannel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) {
      setBindMsg('请输入正确的邮箱地址')
      return
    }
    setBindBusy(true)
    setBindMsg(null)
    try {
      await sendVerifyCode(bindChannel, target, 'bind')
      setBindCooldown(60)
      setBindMsg('验证码已发送')
    } catch (e) {
      setBindMsg(String(e).replace(/^Error:\s*/, ''))
    } finally {
      setBindBusy(false)
    }
  }

  const submitBind = async (ev: FormEvent) => {
    ev.preventDefault()
    setBindBusy(true)
    setBindMsg(null)
    try {
      await bindContact(bindChannel, bindTarget.trim(), bindCode.trim())
      if (bindChannel === 'sms') setBoundPhone(bindTarget.trim())
      else setBoundEmail(bindTarget.trim())
      setBindOpen(false)
      showToast(bindChannel === 'sms' ? '手机号绑定成功' : '邮箱绑定成功', 'success')
    } catch (e) {
      setBindMsg(String(e).replace(/^Error:\s*/, ''))
    } finally {
      setBindBusy(false)
    }
  }

  const onCopy = async () => {
    if (!machineId) return
    try {
      await navigator.clipboard.writeText(machineId)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    setMsg(null)
    try {
      const url = await fileToDataUrl(f, 128)
      setSaving(true)
      await updateAvatar(url)
      const p = await getProfile()
      if (!p.avatar || p.avatar.length < url.length) {
        setProfile({ avatar: p.avatar || null })
        setMsg('头像已上传，但服务端字段可能截断了图片（字段长度限制）。若显示异常，请换更小的图片。')
      } else {
        setProfile({ avatar: url })
        setMsg('头像已更新（所有设备自动同步）')
      }
    } catch (err) {
      setMsg('头像更新失败：' + String(err))
    } finally {
      setSaving(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const onSave = async () => {
    setSaving(true)
    setMsg(null)
    try {
      await updateProfile({ nickname, qq, message })
      setProfile({ nickname })
      setMsg('资料已保存（跨设备同步）')
    } catch (err) {
      setMsg('保存失败：' + String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* 头像 + 机器唯一 ID + 网页控制端 */}
      <div className="flex flex-col gap-4">
        <GlassCard className="flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full overflow-hidden bg-gradient-to-br from-accent-2 to-accent flex items-center justify-center text-white text-3xl font-bold mb-4">
            {avatar ? (
              <img src={avatar} alt="avatar" className="w-full h-full object-cover" />
            ) : (
              (user?.slice(0, 1).toUpperCase() ?? 'U')
            )}
          </div>
          <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={saving}>
            <Upload size={15} /> 设置头像
          </Button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPick} />
          <p className="text-content-faint text-xs mt-3">头像保存在服务端，换设备自动同步</p>

          <div className="w-full mt-6 text-left">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-content-dim text-sm">
                <Cpu size={15} /> 本机唯一 ID
              </div>
              <button
                onClick={onCopy}
                disabled={!machineId}
                title="复制本机 ID"
                className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-white/5 border border-border-subtle hover:bg-white/10 transition-colors text-content-dim"
              >
                {copied ? <Check size={13} className="text-accent-2" /> : <Copy size={13} />}
                {copied ? '已复制' : '复制'}
              </button>
            </div>
            <div className="text-xs text-content-faint break-all bg-white/5 rounded-lg px-3 py-2 border border-border-subtle">
              {machineId ?? '加载中…'}
            </div>
            <p className="text-content-faint text-[11px] mt-2">本机绑定标识，用于远程控制与多设备识别</p>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-3">
            <Globe size={15} /> 网页控制端
          </h3>
          <button
            onClick={() => openExternal('https://survoid.top/prts-web/index.html')}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle hover:bg-white/10 transition-colors text-left"
          >
            <span className="text-sm text-content">在浏览器中远程控制本机</span>
            <Globe size={15} className="text-accent-2 shrink-0" />
          </button>
          <p className="text-content-faint text-[11px] mt-2">
            需本机 SVRD 在线，用同一账号登录网页端即可控制。链接：survoid.top/prts-web
          </p>
        </GlassCard>
      </div>

      {/* 个人资料 + 连接 */}
      <div className="lg:col-span-2 flex flex-col gap-4">
        <GlassCard>
          <h3 className="text-sm text-content-dim flex items-center gap-2 mb-4">
            <User size={15} /> 个人资料（你的账户）
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="昵称" value={nickname} onChange={setNickname} placeholder="显示名称" />
            <Field label="QQ" value={qq} onChange={setQq} placeholder="QQ 号" />
            <div>
              <label className="text-content-faint text-xs">手机号（已验证）</label>
              <div className="mt-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle text-sm text-content-faint">
                {boundPhone || '未绑定'}
              </div>
            </div>
            <div className="col-span-2">
              <label className="text-content-faint text-xs">个人简介</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                placeholder="一句话介绍自己"
                className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50 resize-none"
              />
            </div>
          </div>
          <div className="flex items-center gap-3 mt-4">
            <Button onClick={onSave} disabled={saving}>
              <Save size={15} /> {saving ? '保存中…' : '保存资料'}
            </Button>
            {msg && <span className="text-xs text-content-faint">{msg}</span>}
          </div>
          <div className="mt-5 pt-4 border-t border-border-subtle">
            <div className="ef-eyebrow text-content-faint mb-2.5">// Verified Logins</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                { ch: 'sms' as const, label: '手机号', value: boundPhone, icon: <Smartphone size={14} /> },
                { ch: 'email' as const, label: '邮箱', value: boundEmail, icon: <Mail size={14} /> },
              ]).map((row) => (
                <div key={row.ch} className="rounded-xl bg-white/5 border border-border-subtle px-3 py-2.5 flex items-center gap-3">
                  <span className="text-content-dim shrink-0">{row.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-content-faint">{row.label}</div>
                    <div className="text-sm text-content truncate">{row.value || '未绑定'}</div>
                  </div>
                  <button onClick={() => openBind(row.ch)} className="shrink-0 px-2.5 py-1 rounded-md border border-border-subtle bg-white/5 text-xs text-content-dim hover:text-accent hover:border-accent/50 transition-colors">
                    {row.value ? '更换' : '绑定'}
                  </button>
                </div>
              ))}
            </div>
            <p className="text-content-faint text-[11px] mt-2">绑定需短信 / 邮箱验证码；之后可直接使用手机号或邮箱登录</p>
          </div>

          <div className="mt-5 flex items-center gap-2 text-content-faint text-xs">
            <Server size={13} /> 远程服务器：{displayServerUrl()} · 运行模式：本地桌面应用 (Tauri)
          </div>
        </GlassCard>
      </div>
      {/* 手机号 / 邮箱绑定弹窗 */}
      {bindOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setBindOpen(false)} />
          <form
            onSubmit={submitBind}
            className="relative w-full max-w-sm glass rounded-sm p-6 shadow-2xl"
          >
            <div className="ef-eyebrow text-accent">// Verified Binding</div>
            <h3 className="text-base font-semibold text-content mt-2">
              绑定{bindChannel === 'sms' ? '手机号' : '邮箱'}
            </h3>
            <p className="text-xs text-content-faint mt-1 mb-4 leading-relaxed">
              通过验证码确认后写入个人资料，之后可以直接用{bindChannel === 'sms' ? '该手机号' : '该邮箱'}登录
            </p>

            <div className="flex gap-2 mb-3">
              {(['sms', 'email'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setBindChannel(ch)
                    setBindTarget('')
                    setBindCode('')
                    setBindCooldown(0)
                    setBindMsg(null)
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-sm text-xs border ${
                    bindChannel === ch
                      ? 'border-accent/60 bg-accent-soft text-accent'
                      : 'border-border-subtle text-content-dim'
                  }`}
                >
                  {ch === 'sms' ? <Smartphone size={13} /> : <Mail size={13} />}
                  {ch === 'sms' ? '手机号' : '邮箱'}
                </button>
              ))}
            </div>

            <div className="flex gap-2 mb-2">
              <div className="flex items-center gap-2 px-3 py-2.5 svrd-input flex-1 min-w-0">
                {bindChannel === 'sms' ? <Smartphone size={15} className="text-content-dim shrink-0" /> : <Mail size={15} className="text-content-dim shrink-0" />}
                <input
                  value={bindTarget}
                  onChange={(e) => setBindTarget(e.target.value)}
                  placeholder={bindChannel === 'sms' ? '11 位手机号' : '邮箱地址'}
                  className="bg-transparent outline-none text-sm flex-1 min-w-0 text-content placeholder:text-content-faint"
                />
              </div>
              <button
                type="button"
                disabled={bindBusy || bindCooldown > 0}
                onClick={sendBindCode}
                className="shrink-0 px-3 rounded-sm border border-border-subtle bg-white/5 text-xs text-content-dim hover:text-content disabled:opacity-45 flex items-center gap-1"
              >
                <Send size={12} />
                {bindCooldown > 0 ? `${bindCooldown}s` : '验证码'}
              </button>
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5 svrd-input mb-3">
              <KeyRound size={15} className="text-content-dim" />
              <input
                value={bindCode}
                onChange={(e) => setBindCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6 位验证码"
                inputMode="numeric"
                className="bg-transparent outline-none text-sm flex-1 text-content placeholder:text-content-faint tabular"
              />
            </div>

            {bindMsg && <p className="text-xs text-warning mb-3">{bindMsg}</p>}

            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setBindOpen(false)} className="flex-1">
                取消
              </Button>
              <Button type="submit" disabled={bindBusy || !bindTarget.trim() || !bindCode} className="flex-1 flex items-center justify-center gap-1.5">
                {bindBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                确认绑定
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <div>
      <label className="text-content-faint text-xs">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white/5 border border-border-subtle outline-none text-sm text-content placeholder:text-content-faint focus:border-accent/50"
      />
    </div>
  )
}
