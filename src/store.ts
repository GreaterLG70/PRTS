import { create } from 'zustand'

export type Theme = 'dark' | 'light'

/** DeepSeek 余额查询结果（前端直连 api.deepseek.com/user/balance，移植自 token-usage-viewer） */
export interface DsBalance {
  ok: boolean
  currency: string // CNY / USD
  totalBalance: number // 账户总余额（含赠金）
  grantedBalance: number // 赠金余额
  toppedUpBalance: number // 充值余额
  isAvailable: boolean // 账户是否可用
  todayUsed: number // 今日已用（本地用量记账差额推算，人民币）
  totalUsed: number // 累计已用（自首次记录起）
  lastUpdate: number // 本次查询时间戳(ms)
  error?: string // 失败原因
  code?: string // 失败码：NO_KEY / HTTP_xxx / NET / SHAPE
}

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

  // DeepSeek 余额（启动自动查询，token-usage-viewer 移植）
  dsBalance: DsBalance | null
  dsBalanceBusy: boolean
  dsWarn: number // 余额低于此值(元)时预警为 0 关闭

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
  setDsBalance: (b: DsBalance | null) => void
  setDsBalanceBusy: (b: boolean) => void
  setDsWarn: (v: number) => void
  setAutostart: (v: boolean) => void
  setRememberPassword: (v: boolean) => void
  setAutoLogin: (v: boolean) => void
}

// 轻量全局状态——auth/theme/资料集中管理，避免 2.2 里状态散落各窗口类的写法
const savedTheme: Theme =
  (typeof localStorage !== 'undefined' && (localStorage.getItem('prts_theme') as Theme)) || 'dark'

// 头像/昵称缓存按「用户名」分键（prts_avatar:<uid>），换账号不会串头像；
// 但服务端始终是唯一事实源——登录/自动登录后一律以 getProfile 的结果覆盖缓存。
const uid0 = typeof localStorage !== 'undefined' ? localStorage.getItem('prts_uid') : null
const savedAvatar =
  uid0 && typeof localStorage !== 'undefined'
    ? localStorage.getItem(`prts_avatar:${uid0}`)
    : null
const savedNick =
  uid0 && typeof localStorage !== 'undefined'
    ? localStorage.getItem(`prts_nick:${uid0}`)
    : null
// 清理旧版全局键（不分区账号的头像缓存），避免遗留脏数据
if (typeof localStorage !== 'undefined') {
  localStorage.removeItem('prts_avatar')
  localStorage.removeItem('prts_nick')
}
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
const savedDsWarn =
  typeof localStorage !== 'undefined'
    ? parseFloat(localStorage.getItem('prts_ds_warn') || '') || 0
    : 0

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

  dsBalance: null,
  dsBalanceBusy: false,
  dsWarn: savedDsWarn,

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
        // 按「当前用户名」分键持久化，切账号互不干扰
        const uid = s.user || localStorage.getItem('prts_uid')
        if (uid) {
          if (p.avatar !== undefined) {
            if (p.avatar) localStorage.setItem(`prts_avatar:${uid}`, p.avatar)
            else localStorage.removeItem(`prts_avatar:${uid}`)
          }
          if (p.nickname !== undefined) {
            if (p.nickname) localStorage.setItem(`prts_nick:${uid}`, p.nickname)
            else localStorage.removeItem(`prts_nick:${uid}`)
          }
        }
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
  setDsBalance: (b) => set({ dsBalance: b }),
  setDsBalanceBusy: (b) => set({ dsBalanceBusy: b }),
  setDsWarn: (v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem('prts_ds_warn', String(v))
    set({ dsWarn: v })
  },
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
