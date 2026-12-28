import { invoke } from '@tauri-apps/api/core'

// ===================== 类型（与 src-tauri/src/main.rs 一一对应） =====================

export interface ProcessInfo {
  pid: number
  name: string
  cpu: number // %
  memory: number // bytes
}

export interface SystemInfo {
  os: string
  kernel: string
  cpu_model: string
  cpu_cores: number
  cpu_usage: number // 整体 CPU 占用 %
  total_memory: number // bytes
  used_memory: number // bytes
  hostname: string
  username: string
}

export interface JunkCategory {
  name: string
  path: string
  files: number
  size: number // bytes
}

export interface JunkScanResult {
  categories: JunkCategory[]
  total_files: number
  total_size: number
}

export interface PingResult {
  host: string
  ms: number
  ok: boolean
}

export interface NetworkInterface {
  name: string
  received: number // 累计接收字节
  transmitted: number // 累计发送字节
}

export interface NetworkStats {
  interfaces: NetworkInterface[]
  total_received: number
  total_transmitted: number
}

/** 可选的下载镜像源（与 src-tauri/src/main.rs 的 Mirror 对应） */
export interface Mirror {
  name: string
  url: string
}

/** 远端版本清单解析结果（与 src-tauri/src/main.rs 的 UpdateInfo 对应） */
export interface UpdateInfo {
  version: string
  notes: string
  pubDate: string
  installerUrl: string
  mandatory: boolean
  mirrors: Mirror[]
  /** 安装包 SHA256（清单提供时后端下载完自动校验，空则跳过） */
  sha256?: string
}

// ===================== 封装：所有本地功能命令 =====================

export const rust = {
  getProcesses: () => invoke<ProcessInfo[]>('get_processes'),
  getSystemInfo: () => invoke<SystemInfo>('get_system_info'),
  scheduleShutdown: (minutes: number) => invoke<string>('schedule_shutdown', { minutes }),
  shutdownNow: () => invoke<string>('shutdown_now'),
  restartNow: () => invoke<string>('restart_now'),
  cancelShutdown: () => invoke<string>('cancel_shutdown'),
  hibernate: () => invoke<string>('hibernate'),
  lockScreen: () => invoke<string>('lock_screen'),
  clearDns: () => invoke<string>('clear_dns'),
  getNetworkStats: () => invoke<NetworkStats>('get_network_stats'),
  getMachineId: () => invoke<string>('get_machine_id'),
  pingHost: (host: string) => invoke<PingResult>('ping_host', { host }),
  scanJunk: () => invoke<JunkScanResult>('scan_junk'),
  cleanJunk: (paths: string[]) => invoke<string>('clean_junk', { paths }),
  cleanTemp: () => invoke<string>('clean_temp'),
  setAutostart: (enabled: boolean) => invoke<string>('set_autostart', { enabled }),
  getAutostart: () => invoke<boolean>('get_autostart'),
  getConfig: () =>
    invoke<{
      server_url: string
      log_level: string
      app_name: string
      update_url: string
      auto_update: boolean
    }>('get_config'),
  readAsset: (name: string) => invoke<string>('read_asset', { name }),
  // 启动静默检查更新：无网络/无新版时返回 null（界面不显示任何东西）
  checkUpdate: () => invoke<UpdateInfo | null>('check_update'),
  // 下载并静默原地更新（拉起 Inno Setup 安装程序接管，随后本进程退出）。
  // urls：按「用户首选 + 其余备用」排序的下载地址列表，后端依次尝试，某源失败自动切下一源。
  // sha256：清单提供的完整性校验值，每个源下载完成后强制比对，不过则删包换源重试。
  downloadAndUpdate: (urls: string[], sha256?: string) =>
    invoke<void>('download_and_update', { urls, sha256 }),
}
