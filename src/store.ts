import { create } from 'zustand'

export type Theme = 'dark' | 'light'

interface AppState {
  authed: boolean
  user: string | null
  theme: Theme
  avatar: string | null
  nickname: string | null
  machineId: string | null

  // AI 网络分析（DeepSeek 可选项）
  aiEnabled: boolean
  dsKey: string
  dsModel: string
  analysis: string | null
  analysisBusy: boolean

  // 开机自启（状态由 Rust 从注册表读取）
  autostart: boolean

  // 登录偏好：记住密码（存系统凭据保险库）/ 自动登录（启动用 token 直进主界面）
  rememberPassword: boolean
  autoLogin: boolean

  login: (u: string) => void
  logout: () => void
  toggleTheme: () => void
  setProfile: (p: { avatar?: string | null; nickname?: string | null }) => void
  setMachineId: (id: string) => void
  setAiEnabled: (v: boolean) => void
  setDsKey: (k: string) => void
  setDsModel: (m: string) => void
  setAnalysis: (t: string | null) => void
  setAnalysisBusy: (b: boolean) => void
  setAutostart: (v: boolean) => void
  setRememberPassword: (v: boolean) => void
  setAutoLogin: (v: boolean) => void
}

// 轻量全局状态——auth/theme/资料集中管理，避免 2.2 里状态散落各窗口类的写法
const savedTheme: Theme =
  (typeof localStorage !== 'undefined' && (localStorage.getItem('prts_theme') as Theme)) || 'dark'
const savedAvatar =
  typeof localStorage !== 'undefined' ? localStorage.getItem('prts_avatar') : null
const savedNick =
  typeof localStorage !== 'undefined' ? localStorage.getItem('prts_nick') : null
const savedAi =
  typeof localStorage !== 'undefined' && localStorage.getItem('prts_ai') === '1'
const savedDsKey =
  typeof localStorage !== 'undefined' ? localStorage.getItem('prts_dskey') || '' : ''
const savedDsModel =
  typeof localStorage !== 'undefined' ? localStorage.getItem('prts_dsmodel') || 'deepseek-chat' : 'deepseek-chat'
const savedRemember =
  typeof localStorage !== 'undefined' && localStorage.getItem('prts_remember') === '1'
const savedAuto =
  typeof localStorage !== 'undefined' && localStorage.getItem('prts_auto') === '1'

export const useAppStore = create<AppState>((set) => ({
  authed: false,
  user: null,
  theme: savedTheme,
  avatar: savedAvatar,
  nickname: savedNick,
  machineId: null,

  aiEnabled: savedAi,
  dsKey: savedDsKey,
  dsModel: savedDsModel,
  analysis: null,
  analysisBusy: false,

  autostart: false,

  rememberPassword: savedRemember,
  autoLogin: savedAuto,

  login: (u) => set({ authed: true, user: u }),
  logout: () => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem('prts_token')
    set({ authed: false, user: null, avatar: null, nickname: null })
  },
  toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
  setProfile: (p) =>
    set((s) => {
      const avatar = p.avatar !== undefined ? p.avatar : s.avatar
      const nickname = p.nickname !== undefined ? p.nickname : s.nickname
      if (typeof localStorage !== 'undefined') {
        if (p.avatar !== undefined) localStorage.setItem('prts_avatar', p.avatar || '')
        if (p.nickname !== undefined) localStorage.setItem('prts_nick', p.nickname || '')
      }
      return { avatar, nickname }
    }),
  setMachineId: (id) => set({ machineId: id }),

  setAiEnabled: (v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_ai', v ? '1' : '0')
    set({ aiEnabled: v })
  },
  setDsKey: (k) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_dskey', k)
    set({ dsKey: k })
  },
  setDsModel: (m) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_dsmodel', m)
    set({ dsModel: m })
  },
  setAnalysis: (t) => set({ analysis: t }),
  setAnalysisBusy: (b) => set({ analysisBusy: b }),
  setAutostart: (v) => set({ autostart: v }),
  setRememberPassword: (v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_remember', v ? '1' : '0')
    set({ rememberPassword: v })
  },
  setAutoLogin: (v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_auto', v ? '1' : '0')
    set({ autoLogin: v })
  },
}))
