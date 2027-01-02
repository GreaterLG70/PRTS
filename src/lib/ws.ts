import { invoke } from '@tauri-apps/api/core'
import { loadPassword } from './credential'

// SVRD 3.0 WebSocket 客户端
// 兼容 2.2 服务端协议：登录/注册用一次性请求-响应；远程控制用持久连接接收关机指令。
// 服务端地址读取自安装目录 config.ini（经 Rust get_config 命令），默认 ws://8.153.36.132:8765（IP 直连）。
// 说明：ws 连接目标使用 IP 直连是允许的；界面展示用 displayServerUrl() 对 IP 脱敏（见下），不会明文暴露完整 IP。
// 2.2 兼容说明：重构版 server.py 失败返回 error 字段，旧版返回 result 字段；
// 这里统一优先取 error，再取 result。

// 注意：这里是 `let` 而非 `const`，因为 initServerUrl() 会在启动时用 config.ini 的值覆盖它。
// ES module 的 live binding 保证所有 import 此变量的页面（设置/工具/个人中心）同步显示最新地址。
export let SERVER_URL = 'ws://8.153.36.132:8765'

// 启动初始化：从安装目录 config.ini 读取 server_url 覆盖默认地址。幂等（只跑一次）。
let serverUrlLoaded = false
export async function initServerUrl(): Promise<void> {
  if (serverUrlLoaded) return
  serverUrlLoaded = true
  try {
    const cfg = await invoke<{ server_url?: string }>('get_config')
    if (cfg?.server_url) SERVER_URL = cfg.server_url
  } catch {
    // 读不到则保持默认常量，程序仍然可用
  }
}

// 界面展示用的服务器地址：对 IPv4 做脱敏（隐藏后两段），域名原样返回。
// 满足「界面不明文显示完整 IP」的要求；连接本身仍使用完整地址 SERVER_URL。
export function displayServerUrl(url: string = SERVER_URL): string {
  try {
    const u = new URL(url)
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) {
      const p = u.hostname.split('.')
      return `${u.protocol}//${p[0]}.${p[1]}.*.*${u.port ? ':' + u.port : ''}`
    }
    return url
  } catch {
    return url
  }
}

export interface WsAuthResult {
  ok: boolean
  message: string
  username?: string
  boundClientId?: string
  token?: string
}

export interface UserProfile {
  username: string
  nickname: string
  qq: string
  phone: string
  email?: string | null
  avatar: string
  message: string
  role: string
  bound_client_id: string | null
  bemfa_topic: string
}

function extractMessage(data: any): string {
  if (!data || typeof data !== 'object') return '未知错误'
  return data.error || data.result || '操作失败'
}

/** 建立一次性连接，发送一条请求并等待单条响应（带超时） */
function requestOnce(payload: object, timeoutMs = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket
    try {
      ws = new WebSocket(SERVER_URL)
    } catch (e) {
      reject(e)
      return
    }
    const timer = setTimeout(() => {
      try { ws.close() } catch {}
      reject(new Error('服务器响应超时，请稍后重试'))
    }, timeoutMs)

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify(payload))
      } catch (e) {
        clearTimeout(timer)
        reject(e)
      }
    }
    ws.onmessage = (ev) => {
      clearTimeout(timer)
      try {
        resolve(JSON.parse(ev.data))
      } catch {
        reject(new Error('响应解析失败'))
      } finally {
        try { ws.close() } catch {}
      }
    }
    ws.onerror = () => {
      clearTimeout(timer)
      reject(new Error('无法连接到服务器'))
    }
  })
}

/** 读取本地保存的登录 token（登录成功时由 Login 页写入 localStorage['prts_token']） */
function getStoredToken(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem('prts_token') : null
  } catch {
    return null
  }
}

/** 需要登录的请求。
 * 服务端认证是基于「连接」的（handle_login 用 registry.bind_session(ws_id) 把会话绑到当前连接，
 * @require_login 的接口由 dispatcher 用 registry.require_login(ws_id) 检查本连接是否登录过）。
 * 而 requestOnce 每条请求都是新建连接、用完即关，新连接从未登录过 → 服务端回「请先登录」。
 * 因此这里在同一条连接上：第一步先 login_by_token（绑定会话到本连接），第二步再发真正的业务请求，
 * 业务请求即可通过登录校验。无需改动服务端。
 *
 * token 失效兜底：若 login_by_token 被服务端拒绝（如「无效token」——token 过期/服务端重启清空），
 * 自动改用系统凭据保险库里保存的密码在同一连接上重新 login（成功后顺手把新 token 写回本地），
 * 再发业务请求；密码也不可用时才向界面抛「登录已失效，请重新登录」。 */
function requestAuthed(action: string, extra: Record<string, unknown> = {}, timeoutMs = 8000): Promise<any> {
  const token = getStoredToken()
  return new Promise((resolve, reject) => {
    let ws: WebSocket
    try {
      ws = new WebSocket(SERVER_URL)
    } catch (e) {
      reject(e)
      return
    }
    // phase：先 token 登录 → 失败则转密码登录 → 任一成功后发业务请求
    let phase: 'token' | 'password' | 'biz' = 'token'
    const timer = setTimeout(() => {
      try { ws.close() } catch {}
      reject(new Error('服务器响应超时，请稍后重试'))
    }, timeoutMs)

    const send = (payload: object) => {
      try {
        ws.send(JSON.stringify(payload))
      } catch (e) {
        clearTimeout(timer)
        reject(e)
      }
    }
    const fail = (msg: string) => {
      clearTimeout(timer)
      try { ws.close() } catch {}
      reject(new Error(msg))
    }

    ws.onopen = () => {
      // 第一步：用已存 token 重新登录，把会话绑定到这条连接
      send({ action: 'login_by_token', token })
    }
    ws.onmessage = (ev) => {
      let data
      try {
        data = JSON.parse(ev.data)
      } catch {
        fail('响应解析失败')
        return
      }
      if (phase === 'token') {
        if (data.success) {
          phase = 'biz'
          send({ action, ...extra })
          return
        }
        // token 无效 → 尝试凭据保险库里的密码静默重登
        const uid =
          typeof localStorage !== 'undefined' ? localStorage.getItem('prts_uid') : null
        if (!uid) return fail('登录已失效，请重新登录')
        loadPassword(uid)
          .then((pass) => {
            if (!pass) return fail('登录已失效，请重新登录')
            phase = 'password'
            send({ action: 'login', username: uid, password: pass })
          })
          .catch(() => fail('登录已失效，请重新登录'))
        return
      }
      if (phase === 'password') {
        if (!data.success) return fail(data.error || '登录已失效，请重新登录')
        // 密码重登成功：更新本地 token（服务端可能下发新 token）
        if (data.token) {
          try { localStorage.setItem('prts_token', String(data.token)) } catch {}
        }
        phase = 'biz'
        send({ action, ...extra })
        return
      }
      // 业务响应
      clearTimeout(timer)
      try { ws.close() } catch {}
      resolve(data)
    }
    ws.onerror = () => {
      clearTimeout(timer)
      reject(new Error('无法连接到服务器'))
    }
  })
}

export async function login(username: string, password: string): Promise<WsAuthResult> {
  const data = await requestOnce({ action: 'login', username, password })
  const ok = !!data.success
  return {
    ok,
    message: ok ? '登录成功' : extractMessage(data),
    username,
    boundClientId: data.bound_client_id || undefined,
    token: data.token || undefined,
  }
}

export interface AuthOptions {
  sms: boolean
  email: boolean
  email_from?: string
}

/** 查询服务端已配置的验证通道（不含密钥） */
export async function authConfig(): Promise<AuthOptions> {
  const data = await requestOnce({ action: 'auth_config' })
  return { sms: !!data.options?.sms, email: !!data.options?.email, email_from: data.options?.email_from }
}

export async function register(
  username: string,
  password: string,
  channel: 'sms' | 'email',
  target: string,
  code: string,
): Promise<WsAuthResult> {
  const data = await requestOnce({
    action: 'register_user', username, password, channel, target, code,
  })
  const ok = !!data.success
  return { ok, message: ok ? '注册成功' : extractMessage(data) }
}

/** 发送短信 / 邮箱验证码；purpose=register（未登录）或 bind（已登录） */
export async function sendVerifyCode(
  channel: 'sms' | 'email',
  target: string,
  purpose: 'register' | 'bind' = 'register',
): Promise<void> {
  const data =
    purpose === 'bind'
      ? await requestAuthed('send_verify_code', { channel, target, purpose })
      : await requestOnce({ action: 'send_verify_code', channel, target, purpose })
  if (!data.success) throw new Error(data.error || '验证码发送失败')
}

/** 已登录用户凭验证码绑定 / 更换手机号或邮箱 */
export async function bindContact(
  channel: 'sms' | 'email',
  target: string,
  code: string,
): Promise<void> {
  const data = await requestAuthed('bind_contact', { channel, target, code })
  if (!data.success) throw new Error(data.error || '绑定失败')
}



/** 用服务端下发的 token 自动登录（记住登录态） */
export async function loginByToken(token: string): Promise<WsAuthResult> {
  const data = await requestOnce({ action: 'login_by_token', token })
  const ok = !!data.success
  return {
    ok,
    message: ok ? '已自动登录' : extractMessage(data),
    username: data.username || undefined,
    boundClientId: data.bound_client_id || undefined,
    token,
  }
}

/** 拉取个人资料（头像/昵称/QQ/手机/简介等） */
export async function getProfile(): Promise<UserProfile> {
  const data = await requestAuthed('get_profile')
  if (!data.success || !data.profile) throw new Error(data.error || '获取资料失败')
  return data.profile as UserProfile
}

/** 更新个人资料 */
export async function updateProfile(p: {
  nickname?: string
  qq?: string
  phone?: string
  message?: string
}): Promise<void> {
  const data = await requestAuthed('update_profile', {
    nickname: p.nickname ?? '',
    qq: p.qq ?? '',
    phone: p.phone ?? '',
    message: p.message ?? '',
  })
  if (!data.success) throw new Error(data.error || '更新失败')
}

/** 更新头像（avatar 为 data-URL 或图片地址） */
export async function updateAvatar(avatar: string): Promise<void> {
  const data = await requestAuthed('update_avatar', { avatar })
  if (!data.success) throw new Error(data.error || '头像更新失败')
}

// ===================== 排班表 / 家庭共享 =====================

export interface ShiftScheduleRow {
  username: string
  month: string
  days: Record<string, { type: 'day' | 'night' | 'rest' | 'leave'; note?: string }>
  source: 'manual' | 'ocr'
  updated_at: number
}

export interface FamilyMember {
  username: string
  role: 'owner' | 'admin' | 'member'
  joined_at: number
  color: string | null
  nickname: string | null
}

export interface FamilyInfo {
  id: number
  name: string
  invite_code: string
  creator: string
  my_role: 'owner' | 'admin' | 'member'
  members: FamilyMember[]
}

/** 保存自己某月的排班（days: {日期: {type, note}}） */
export async function shiftSaveSchedule(
  month: string,
  days: Record<string, { type: string; note?: string }>,
  source: 'manual' | 'ocr' = 'manual',
): Promise<void> {
  const data = await requestAuthed('shift_save_schedule', { month, days, source })
  if (!data.success) throw new Error(data.error || '排班保存失败')
}

/** 获取排班：不传 username 为自己；传则须同家庭成员 */
export async function shiftGetSchedule(month: string, username?: string): Promise<ShiftScheduleRow | null> {
  const data = await requestAuthed('shift_get_schedule', { month, username: username || '' })
  if (!data.success) throw new Error(data.error || '排班获取失败')
  return (data.schedule as ShiftScheduleRow) ?? null
}

export async function shiftCreateFamily(name: string): Promise<{ invite_code: string }> {
  const data = await requestAuthed('shift_create_family', { name })
  if (!data.success) throw new Error(data.error || '创建失败')
  return { invite_code: data.invite_code }
}

export async function shiftJoinFamily(inviteCode: string): Promise<void> {
  const data = await requestAuthed('shift_join_family', { invite_code: inviteCode })
  if (!data.success) throw new Error(data.error || '加入失败')
}

export async function shiftLeaveFamily(): Promise<void> {
  const data = await requestAuthed('shift_leave_family', {})
  if (!data.success) throw new Error(data.error || '退出失败')
}

export async function shiftFamilyInfo(): Promise<FamilyInfo | null> {
  const data = await requestAuthed('shift_family_info', {})
  if (!data.success) throw new Error(data.error || '家庭信息获取失败')
  return (data.family as FamilyInfo) ?? null
}

/** 家庭共享视图：所有成员某月的排班 */
export async function shiftFamilySchedules(
  month: string,
): Promise<ShiftScheduleRow[]> {
  const data = await requestAuthed('shift_family_schedules', { month })
  if (!data.success) throw new Error(data.error || '家庭排班获取失败')
  return (data.schedules as ShiftScheduleRow[]) ?? []
}

export async function shiftRemoveMember(target: string): Promise<void> {
  const data = await requestAuthed('shift_family_remove_member', { target_username: target })
  if (!data.success) throw new Error(data.error || '移除失败')
}

export async function shiftSetMemberRole(target: string, role: 'admin' | 'member'): Promise<void> {
  const data = await requestAuthed('shift_set_member_role', { target_username: target, role })
  if (!data.success) throw new Error(data.error || '设置失败')
}

/** 修改自己在家庭内的标记颜色（#RRGGBB，家庭拼盘显示用） */
export async function shiftSetColor(color: string): Promise<void> {
  const data = await requestAuthed('shift_set_color', { color })
  if (!data.success) throw new Error(data.error || '颜色设置失败')
}

/** 记录 OCR 识别日志（服务端保留 30 天后自动清理） */
export async function shiftLogOcr(rawText: string, result: object): Promise<void> {
  const data = await requestAuthed('shift_log_ocr', { raw_text: rawText, result })
  if (!data.success) throw new Error(data.error || '日志记录失败')
}

/** 把当前账号绑定到本机（远程控制 / 旧用户迁移到新客户端） */
export async function bindClient(username: string, clientId: string): Promise<void> {
  const data = await requestOnce({ action: 'bind_client', username, client_id: clientId })
  if (!data.success) throw new Error(data.error || '绑定失败')
}

/**
 * 持久远程会话：连接服务端并注册 client_id，接收远程关机指令。
 * 这是 SVRD 的核心「远程控制」能力——本地点击关机由 Rust 直接执行，
 * 而来自服务端的 shutdown / delayed_shutdown 指令通过此会话下发到本机执行。
 */
export class RemoteSession {
  private ws: WebSocket | null = null
  private hb: ReturnType<typeof setInterval> | null = null
  onShutdown: ((delay: number, message: string) => void) | null = null
  onStatus: ((connected: boolean) => void) | null = null
  private clientId = ''

  connect(clientId: string) {
    this.clientId = clientId
    this.open()
  }

  private open() {
    let ws: WebSocket
    try {
      ws = new WebSocket(SERVER_URL)
    } catch {
      this.onStatus?.(false)
      setTimeout(() => this.open(), 5000)
      return
    }
    this.ws = ws

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'register', client_id: this.clientId }))
      this.onStatus?.(true)
      this.hb = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }))
      }, 30000)
    }
    ws.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data)
        if (d.action === 'shutdown') this.onShutdown?.(0, d.message || '远程关机指令')
        else if (d.action === 'delayed_shutdown')
          this.onShutdown?.(Number(d.delay) || 30, d.message || '远程关机指令')
      } catch {}
    }
    ws.onclose = () => {
      if (this.hb) clearInterval(this.hb)
      this.hb = null
      this.onStatus?.(false)
      if (this.clientId) setTimeout(() => this.open(), 5000)
    }
    ws.onerror = () => {
      try { ws.close() } catch {}
    }
  }

  /** 向服务端发送控制指令（例如转发给被控端） */
  send(payload: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload))
  }

  disconnect() {
    if (this.hb) clearInterval(this.hb)
    this.hb = null
    this.clientId = ''
    try { this.ws?.close() } catch {}
    this.ws = null
  }
}
