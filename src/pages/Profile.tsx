import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { User, Upload, Save, Cpu, Server, Copy, Globe, Check } from 'lucide-react'
import { GlassCard, Button } from '../components/ui'
import { useAppStore } from '../store'
import { getProfile, updateProfile, updateAvatar, displayServerUrl, type UserProfile } from '../lib/ws'
import { openExternal } from '../lib/openExternal'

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
  const [phone, setPhone] = useState('')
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
        setPhone(p.phone || '')
        setMessage(p.message || '')
      })
      .catch(() => {})
  }, [])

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
      await updateProfile({ nickname, qq, phone, message })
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
            <Field label="手机号" value={phone} onChange={setPhone} placeholder="手机号" />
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
          <div className="mt-5 flex items-center gap-2 text-content-faint text-xs">
            <Server size={13} /> 远程服务器：{displayServerUrl()} · 运行模式：本地桌面应用 (Tauri)
          </div>
        </GlassCard>
      </div>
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
