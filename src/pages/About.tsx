import { useState, useEffect } from 'react'
import { Globe, MessageCircle, Code2, Heart, Image } from 'lucide-react'
import { GlassCard } from '../components/ui'
import { openExternal } from '../lib/openExternal'
import { rust } from '../lib/rust'

// 开发者（牧歌）信息——固定展示，不取自登录者
const DEV = {
  name: '牧歌',
  blog: 'https://survoid.top',
  bilibili: 'https://space.bilibili.com/406215067',
  qq: '2315562507',
  gitee: 'https://gitee.com/smooge/prts',
}

export function AboutPage() {
  const [logo, setLogo] = useState<string | null>(null)
  const [assets, setAssets] = useState<{ name: string; src: string }[]>([])

  useEffect(() => {
    // 头像用安装目录 resources/images/logo.svg（用户可替换自定义）
    rust.readAsset('logo.svg').then(setLogo).catch(() => {})
    // 品牌资源预览：程序真实读取安装目录图片文件夹
    Promise.all(
      ['logo.svg', 'background.svg', 'icon.svg'].map((n) =>
        rust
          .readAsset(n)
          .then((src) => ({ name: n, src }))
          .catch(() => null)
      )
    ).then((r) => setAssets(r.filter(Boolean) as { name: string; src: string }[]))
  }, [])

  return (
    <div className="max-w-3xl mx-auto flex flex-col items-center text-center">
      {/* 开发者头像 / 名称 / 简介（头像来自安装目录品牌图，读取失败回退首字母） */}
      <div className="w-24 h-24 rounded-2xl overflow-hidden bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center text-3xl font-bold text-white shadow-lg shadow-accent/30 mb-4">
        {logo ? (
          <img src={logo} alt="SVRD" className="w-full h-full object-cover" />
        ) : (
          DEV.name.slice(0, 1)
        )}
      </div>
      <div className="text-2xl font-semibold text-content tracking-tight">{DEV.name}</div>
      <div className="text-sm text-content-faint mt-1">SVRD 作者 · 版本 3.1.2</div>
      <p className="text-content-dim text-sm mt-4 leading-relaxed max-w-xl">
        一个喜欢折腾系统工具与远程控制的开发者，SVRD 是我把日常运维需求做成的小工具。
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full mt-8">
        {/* 关于开发者：链接居中 */}
        <GlassCard className="flex flex-col items-center text-center">
          <h3 className="text-sm text-content-dim flex items-center justify-center gap-2 mb-4">
            <Heart size={15} /> 关于开发者
          </h3>
          <div className="flex flex-col gap-2 w-full">
            <LinkRow label="个人博客" href={DEV.blog} text="survoid.top" icon={<Globe size={15} />} />
            <LinkRow label="哔哩哔哩" href={DEV.bilibili} text="space.bilibili.com/406215067" icon={<MessageCircle size={15} />} />
            <LinkRow label="Gitee" href={DEV.gitee} text="gitee.com/smooge/prts" icon={<Code2 size={15} />} />
            <div className="flex flex-col items-center gap-0.5 py-2.5 px-3 rounded-xl bg-white/5 border border-border-subtle">
              <span className="text-content-faint text-xs">QQ</span>
              <span className="text-content">{DEV.qq}</span>
            </div>
          </div>
        </GlassCard>

        {/* 软件信息 */}
        <GlassCard className="flex flex-col items-center text-center">
          <h3 className="text-sm text-content-dim mb-3">软件信息</h3>
          <div className="flex flex-col gap-1.5 text-sm w-full">
            <Row k="名称" v="SVRD" />
            <Row k="版本" v="3.1.2" />
            <Row k="架构" v="Tauri v2 / Rust / React 19" />
            <Row k="运行模式" v="本地桌面应用" />
          </div>
        </GlassCard>

        {/* 品牌资源（来自安装目录 resources\images\，程序真实读取并展示） */}
        <GlassCard className="flex flex-col items-center text-center sm:col-span-2">
          <h3 className="text-sm text-content-dim flex items-center justify-center gap-2 mb-4">
            <Image size={15} /> 品牌资源
          </h3>
          <div className="flex flex-wrap justify-center gap-4">
            {assets.map((a) => (
              <div key={a.name} className="flex flex-col items-center gap-1">
                <img
                  src={a.src}
                  alt={a.name}
                  className="w-16 h-16 rounded-lg border border-border-subtle object-cover bg-white/5"
                />
                <span className="text-xs text-content-faint">{a.name}</span>
              </div>
            ))}
            {assets.length === 0 && (
              <span className="text-xs text-content-faint">资源加载中…</span>
            )}
          </div>
          <p className="text-xs text-content-faint mt-3 leading-relaxed max-w-md">
            以上图片来自安装目录 <code className="text-accent-2">resources\images\</code>，
            可自行替换以定制 Logo 与背景风格。配置文件{' '}
            <code className="text-accent-2">config.ini</code> 可修改服务器地址等设置，重启生效。
          </p>
        </GlassCard>
      </div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-content w-full px-1">
      <span className="text-content-faint">{k}</span>
      <span className="text-right truncate">{v}</span>
    </div>
  )
}

function LinkRow({
  label,
  href,
  text,
  icon,
}: {
  label: string
  href: string
  text: string
  icon: React.ReactNode
}) {
  return (
    <button
      onClick={() => openExternal(href)}
      className="flex flex-col items-center gap-0.5 py-2.5 px-3 rounded-xl bg-white/5 border border-border-subtle hover:bg-white/10 transition-colors w-full"
    >
      <span className="flex items-center gap-2 text-sm text-content">
        <span className="text-content-dim">{icon}</span>
        {label}
      </span>
      <span className="text-accent-2 text-xs break-all">{text}</span>
    </button>
  )
}
