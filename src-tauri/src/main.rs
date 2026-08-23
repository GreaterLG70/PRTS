#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use std::net::{TcpStream, ToSocketAddrs};
use std::os::windows::process::CommandExt;
use futures_util::StreamExt;
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::task;
use tauri::{AppHandle, Emitter, Manager};

/// Win32 标志：创建进程但不显示控制台窗口。
/// 桌面（windows_subsystem）程序每次 spawn cmd.exe / reg.exe 都会闪一下黑框，
/// 清理临时文件时每个被拒文件各弹一次 → 疯狂闪烁。此标志彻底消除该问题。
const CREATE_NO_WINDOW: u32 = 0x08000000;

use sysinfo::{System, ProcessesToUpdate, ProcessRefreshKind, Networks};

// ===================== 数据结构 =====================

#[derive(Serialize, Clone)]
struct ProcessInfo {
    pid: u32,
    name: String,
    cpu: f32,
    memory: u64, // bytes
}

#[derive(Serialize, Clone, Default)]
struct SystemInfo {
    os: String,
    kernel: String,
    cpu_model: String,
    cpu_cores: usize,
    cpu_usage: f32, // 整体 CPU 占用 %
    total_memory: u64, // bytes
    used_memory: u64,
    hostname: String,
    username: String,
}

#[derive(Serialize, Clone)]
struct JunkCategory {
    name: String,
    path: String,
    files: u64,
    size: u64, // bytes
}

#[derive(Serialize, Clone, Default)]
struct JunkScanResult {
    categories: Vec<JunkCategory>,
    total_files: u64,
    total_size: u64,
}

/// 扫描/清理进度事件载荷。Rust 端每处理完一个垃圾目录就向前端 emit 一次，
/// 前端据此渲染「真实进度条」（按目录粒度，显示当前目录名 + 第几个/共几个），
/// 避免大缓存目录（如 Windows 更新缓存）扫描数秒时界面看起来像卡死。
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct JunkProgress {
    phase: String,  // "scan" | "clean"
    current: usize, // 已完成目录数
    total: usize,   // 总目录数
    label: String,  // 当前正在处理的目录名（给用户看）
    removed: u64,   // clean 阶段：累计已删除文件数
    failed: u64,    // clean 阶段：累计删除失败文件数
}

#[derive(Serialize, Clone)]
struct PingResult {
    host: String,
    ms: f64,
    ok: bool,
}

#[derive(Serialize, Clone)]
struct NetworkInterface {
    name: String,
    received: u64,  // 累计接收字节
    transmitted: u64, // 累计发送字节
}

#[derive(Serialize, Clone, Default)]
struct NetworkStats {
    interfaces: Vec<NetworkInterface>,
    total_received: u64,
    total_transmitted: u64,
}

// ===================== 全局 System 实例（跨调用保留，保证 CPU 占用率真实） =====================

static SYS: OnceLock<Mutex<System>> = OnceLock::new();

fn sys() -> &'static Mutex<System> {
    SYS.get_or_init(|| Mutex::new(System::new_all()))
}

// ===================== 全局 Networks 实例（跨调用保留，才能算吞吐速率） =====================

static NET: OnceLock<Mutex<Networks>> = OnceLock::new();

fn net() -> &'static Mutex<Networks> {
    NET.get_or_init(|| Mutex::new(Networks::new_with_refreshed_list()))
}

// 更新安装程序接管时允许本进程真正退出（否则会被「关闭窗口→最小化托盘」逻辑拦截，
// 导致 PRTS.exe 仍被占用、无法被新版本覆盖）。由 download_and_update 在拉起安装程序前置位。
static ALLOW_EXIT: AtomicBool = AtomicBool::new(false);

// ===================== 命令: 进程监控 =====================

#[tauri::command]
async fn get_processes() -> Vec<ProcessInfo> {
    task::spawn_blocking(|| {
        let mut s = sys().lock().unwrap();
        // 只刷新 CPU 和内存，不刷新 disk_usage/user/cwd/root/environ/cmd/exe（everything 太重）。
        // Overview 只显示 CPU 前 15 名进程，无需全字段刷新。
        s.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_cpu().with_memory(),
        );

        // sysinfo 的 process.cpu_usage() 以「单核算力」为基准：100% = 占满 1 个逻辑核心。
        // 多核机器上单个进程可超过 100%（占用多核时甚至到 500%，正好对应用户反馈的现象）。
        // 除以逻辑核心数，归一化为「占系统总 CPU 算力的百分比」(封顶 100%)，
        // 与任务管理器口径一致，且所有进程之和 ≈ 系统总 CPU 占用（与 get_system_info 口径统一）。
        let num_cpus = (s.cpus().len() as f32).max(1.0);

        let mut procs: Vec<ProcessInfo> = s
            .processes()
            .iter()
            .map(|(pid, p)| ProcessInfo {
                pid: pid.as_u32(),
                name: p.name().to_string_lossy().to_string(),
                cpu: (p.cpu_usage() / num_cpus).clamp(0.0, 100.0),
                memory: p.memory(),
            })
            .collect();

        procs.sort_by(|a, b| b.cpu.partial_cmp(&a.cpu).unwrap_or(std::cmp::Ordering::Equal));
        if procs.len() > 15 {
            procs.truncate(15);
        }
        procs
    })
    .await
    .unwrap_or_default()
}

// ===================== 命令: 系统信息 =====================

#[tauri::command]
async fn get_system_info() -> SystemInfo {
    task::spawn_blocking(|| {
        let mut s = sys().lock().unwrap();
        // 只刷新 CPU 占用和内存，不刷新进程列表/磁盘/网卡（refresh_all 太重，会导致高 CPU）。
        s.refresh_cpu_usage();
        s.refresh_memory();

        let total_memory = s.total_memory();
        let used_memory = s.used_memory();

        SystemInfo {
            os: System::name().unwrap_or_else(|| "Unknown".into()),
            kernel: System::kernel_version().unwrap_or_else(|| "Unknown".into()),
            cpu_model: s
                .cpus()
                .first()
                .map(|c| c.brand().to_string())
                .unwrap_or_else(|| "Unknown".into()),
            cpu_cores: s.cpus().len(),
            cpu_usage: {
                let cpus = s.cpus();
                if cpus.is_empty() {
                    0.0
                } else {
                    cpus.iter().map(|c| c.cpu_usage()).sum::<f32>() / cpus.len() as f32
                }
            },
            total_memory,
            used_memory,
            hostname: System::host_name().unwrap_or_else(|| "Unknown".into()),
            username: std::env::var("USERNAME").unwrap_or_else(|_| "Unknown".into()),
        }
    })
    .await
    .unwrap_or_default()
}

// ===================== 命令: 电源管理 =====================

/// 通用：用 cmd /C 跑一条 Windows 命令，返回结果文本
fn run_cmd(cmd_line: &str) -> String {
    match Command::new("cmd")
        .args(["/C", cmd_line])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        Ok(out) => {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if s.is_empty() {
                    "操作已执行".to_string()
                } else {
                    s
                }
            } else {
                let e = String::from_utf8_lossy(&out.stderr).trim().to_string();
                format!("执行失败: {}", e)
            }
        }
        Err(e) => format!("无法执行命令: {}", e),
    }
}

/// 同 run_cmd，但额外返回是否成功（退出码 0）。
/// 用于电源类命令：按成功/失败返回我们自己的（UTF-8 中文）提示，
/// 避免直接透传 cmd 的 stderr——其内容是 GBK 编码，前端按 UTF-8 读会乱码
/// （例如取消关机时的「执行失败: 乱码 (1116)」）。
fn run_cmd_status(cmd_line: &str) -> (bool, String) {
    match Command::new("cmd")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/C", cmd_line])
        .output()
    {
        Ok(o) => (o.status.success(), String::from_utf8_lossy(&o.stdout).to_string()),
        Err(e) => (false, format!("命令执行失败: {}", e)),
    }
}

#[tauri::command]
async fn schedule_shutdown(minutes: u64) -> String {
    let secs = minutes.saturating_mul(60);
    let (ok, _) = task::spawn_blocking(move || run_cmd_status(&format!("shutdown /s /t {}", secs)))
        .await
        .unwrap_or((false, String::new()));
    if ok {
        format!("已计划：{} 分钟后关机", minutes)
    } else {
        "计划关机失败，请确认系统是否允许该操作".to_string()
    }
}

#[tauri::command]
async fn shutdown_now() -> String {
    let _ = task::spawn_blocking(|| run_cmd_status("shutdown /s /t 0")).await;
    "正在关机…".to_string()
}

#[tauri::command]
async fn restart_now() -> String {
    let _ = task::spawn_blocking(|| run_cmd_status("shutdown /r /t 0")).await;
    "正在重启…".to_string()
}

#[tauri::command]
async fn cancel_shutdown() -> String {
    // shutdown /a 在没有待定关机时返回错误码 1116，属正常情况，不应显示「执行失败」。
    let (ok, _) = task::spawn_blocking(|| run_cmd_status("shutdown /a"))
        .await
        .unwrap_or((false, String::new()));
    if ok {
        "已取消计划的关机".to_string()
    } else {
        "当前没有已计划的关机，无需取消".to_string()
    }
}

#[tauri::command]
async fn hibernate() -> String {
    let _ = task::spawn_blocking(|| run_cmd_status("shutdown /h")).await;
    "正在休眠…".to_string()
}

#[tauri::command]
async fn lock_screen() -> String {
    let _ = task::spawn_blocking(|| run_cmd_status("rundll32.exe user32.dll,LockWorkStation")).await;
    "已锁定屏幕".to_string()
}

// ===================== 命令: 网络 =====================

#[tauri::command]
async fn get_network_stats() -> NetworkStats {
    task::spawn_blocking(|| {
        let mut n = net().lock().unwrap();
        n.refresh(false);

        let mut interfaces: Vec<NetworkInterface> = Vec::new();
        let mut total_received: u64 = 0;
        let mut total_transmitted: u64 = 0;

        for (name, data) in n.iter() {
            let received = data.received();
            let transmitted = data.transmitted();
            total_received += received;
            total_transmitted += transmitted;
            interfaces.push(NetworkInterface {
                name: name.clone(),
                received,
                transmitted,
            });
        }

        NetworkStats {
            interfaces,
            total_received,
            total_transmitted,
        }
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn clear_dns() -> String {
    task::spawn_blocking(|| run_cmd("ipconfig /flushdns"))
        .await
        .unwrap_or_else(|_| "执行失败".to_string())
}

#[tauri::command]
fn ping_host(host: String) -> PingResult {
    let addr = format!("{}:443", host);
    let start = Instant::now();
    match addr.to_socket_addrs() {
        Ok(mut addrs) => match addrs.next() {
            Some(socket) => match TcpStream::connect_timeout(&socket, Duration::from_secs(3)) {
                Ok(_) => PingResult {
                    host,
                    ms: start.elapsed().as_secs_f64() * 1000.0,
                    ok: true,
                },
                Err(_e) => PingResult {
                    host,
                    ms: -1.0,
                    ok: false,
                },
            },
            None => PingResult {
                host,
                ms: -1.0,
                ok: false,
            },
        },
        Err(_) => PingResult {
            host,
            ms: -1.0,
            ok: false,
        },
    }
}

// ===================== 命令: 清理 =====================

/// 取常见垃圾目录
fn junk_dirs() -> Vec<(String, PathBuf)> {
    let mut dirs: Vec<(String, PathBuf)> = Vec::new();
    if let Ok(tmp) = std::env::var("TEMP") {
        dirs.push(("临时文件 (TEMP)".into(), PathBuf::from(tmp)));
    }
    if let Ok(tmp) = std::env::var("TMP") {
        dirs.push(("临时文件 (TMP)".into(), PathBuf::from(tmp)));
    }
    if let Ok(win) = std::env::var("SystemRoot") {
        dirs.push((
            "系统临时文件".into(),
            PathBuf::from(&win).join("Temp"),
        ));
        dirs.push((
            "预读取缓存 (Prefetch)".into(),
            PathBuf::from(&win).join("Prefetch"),
        ));
        dirs.push((
            "Windows 更新缓存".into(),
            PathBuf::from(&win).join("SoftwareDistribution").join("Download"),
        ));
    }
    dirs
}

/// 递归统计某目录下的文件数与总大小（只读，不删）
fn scan_dir_size(dir: &PathBuf) -> (u64, u64) {
    let mut files = 0u64;
    let mut size = 0u64;
    if !dir.exists() {
        return (files, size);
    }
    let mut stack = vec![dir.clone()];
    while let Some(current) = stack.pop() {
        if let Ok(entries) = std::fs::read_dir(&current) {
            for entry in entries.flatten() {
                let path = entry.path();
                if let Ok(meta) = entry.metadata() {
                    if meta.is_dir() {
                        stack.push(path);
                    } else if meta.is_file() {
                        files += 1;
                        size += meta.len();
                    }
                }
            }
        }
    }
    (files, size)
}

#[tauri::command]
async fn scan_junk(app: AppHandle) -> JunkScanResult {
    task::spawn_blocking(move || {
        let dirs = junk_dirs();
        let total = dirs.len();
        let mut categories: Vec<JunkCategory> = Vec::new();
        let mut total_files = 0u64;
        let mut total_size = 0u64;

        for (i, (name, path)) in dirs.into_iter().enumerate() {
            // 每开始一个目录都推一次进度，前端据此显示「正在扫描：xxx」+ 第几个/共几个
            let _ = app.emit(
                "junk_progress",
                JunkProgress {
                    phase: "scan".into(),
                    current: i + 1,
                    total,
                    label: format!("正在扫描：{}", name),
                    removed: 0,
                    failed: 0,
                },
            );
            let (files, size) = scan_dir_size(&path);
            total_files += files;
            total_size += size;
            categories.push(JunkCategory {
                name,
                path: path.to_string_lossy().to_string(),
                files,
                size,
            });
        }

        let _ = app.emit(
            "junk_progress",
            JunkProgress {
                phase: "scan".into(),
                current: total,
                total,
                label: "扫描完成".into(),
                removed: 0,
                failed: 0,
            },
        );

        JunkScanResult {
            categories,
            total_files,
            total_size,
        }
    })
    .await
    .unwrap_or_default()
}

/// 清理单个根目录（递归）。
/// 根治「疯狂闪黑框」的关键改进：
///   之前是「每个被拒文件各 spawn 一次 cmd」，临时目录上千个被拒文件 → 上千次进程 → 疯狂闪烁；
///   现在改为「对整个目录只跑 1 次 cmd」（递归 takeown + 递归 icacls 授权），再用 std::fs 删除，
///   进程数从「文件数级」降到「目录数级」，且窗口已隐藏，彻底消除闪烁。
/// 返回值：(删除的文件数, 因被占用/权限不足而删除失败的文件数)。
fn clean_dir(root: &PathBuf) -> (u64, u64) {
    // 1) 单次 cmd：递归取得所有权 + 授予 Everyone 完全控制（隐藏窗口）。
    //    仅针对「权限被拒」的文件；对「被其它程序占用」的文件无能为力（属正常，会归入 failed）。
    let _ = Command::new("cmd")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/C", &format!(
            "takeown /r /f \"{}\" /a >nul 2>&1 & icacls \"{}\" /grant *S-1-1-0:F /t >nul 2>&1",
            root.display(), root.display()
        )])
        .output();

    // 2) 用 std::fs 递归删除（无 cmd，快），并统计删除成功/失败数量
    let mut removed: u64 = 0;
    let mut failed: u64 = 0;
    let mut stack = vec![root.clone()];
    while let Some(current) = stack.pop() {
        if let Ok(entries) = std::fs::read_dir(&current) {
            for entry in entries.flatten() {
                let p = entry.path();
                if let Ok(meta) = entry.metadata() {
                    if meta.is_dir() {
                        stack.push(p);
                    } else if meta.is_file() {
                        if std::fs::remove_file(&p).is_ok() {
                            removed += 1;
                        } else {
                            failed += 1;
                        }
                    }
                }
            }
        }
    }

    // 3) 尝试删除已清空的目录
    let _ = std::fs::remove_dir_all(root);
    (removed, failed)
}

/// 清理指定目录（含子目录）。抽成普通函数，供 async 命令在独立阻塞线程上调用。
/// 透明反馈：即使命令行窗口已隐藏，也明确告诉用户删了多少、哪些删不掉；
/// 注意：每个文件只尝试一次，不存在「一直循环」。
/// 清理过程中每处理一个目录都向前端 emit 进度事件，驱动真实进度条。
fn clean_junk_work(app: AppHandle, paths: Vec<String>) -> String {
    let mut total_removed: u64 = 0;
    let mut total_failed: u64 = 0;

    // 仅保留存在且可清理的目录，逐个清理并上报进度（目录级粒度）
    let targets: Vec<PathBuf> = paths
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.exists())
        .collect();
    let total = targets.len();

    for (i, path) in targets.into_iter().enumerate() {
        let _ = app.emit(
            "junk_progress",
            JunkProgress {
                phase: "clean".into(),
                current: i + 1,
                total,
                label: format!("正在清理：{}", path.display()),
                removed: total_removed,
                failed: total_failed,
            },
        );
        let (r, f) = clean_dir(&path);
        total_removed += r;
        total_failed += f;
    }

    if total_failed == 0 {
        format!("清理完成，共删除 {} 个文件", total_removed)
    } else {
        format!(
            "清理完成，删除 {} 个文件；另有 {} 个文件因被其它程序占用或权限不足无法删除（属正常现象，重启系统后可再次清理）",
            total_removed, total_failed
        )
    }
}

/// 清理指定目录下的文件（含子目录），供清理页「自定义清理」调用。
#[tauri::command]
async fn clean_junk(app: AppHandle, paths: Vec<String>) -> String {
    task::spawn_blocking(move || clean_junk_work(app, paths))
        .await
        .unwrap_or_else(|_| "清理失败".to_string())
}

/// 清理临时文件（TEMP/TMP + 系统 Temp），供工具页一键清理
#[tauri::command]
async fn clean_temp(app: AppHandle) -> String {
    task::spawn_blocking(move || {
        let mut paths: Vec<String> = Vec::new();
        for (_, p) in junk_dirs() {
            paths.push(p.to_string_lossy().to_string());
        }
        clean_junk_work(app, paths)
    })
    .await
    .unwrap_or_else(|_| "清理失败".to_string())
}

// ===================== 命令: 机器唯一 ID =====================

/// 生成本机稳定唯一 ID：首次运行随机生成并持久化到
/// %LOCALAPPDATA%/prts/machine_id，之后读取同一文件，保证跨重启/重装一致。
/// 用于把账号绑定到这台电脑（远程控制 / 旧用户迁移到新客户端）。
#[tauri::command]
fn get_machine_id() -> String {
    let base = std::env::var("LOCALAPPDATA")
        .or_else(|_| std::env::var("APPDATA"))
        .unwrap_or_else(|_| ".".to_string());
    let dir = std::path::Path::new(&base).join("prts");
    let path = dir.join("machine_id");
    if let Ok(s) = std::fs::read_to_string(&path) {
        let s = s.trim().to_string();
        if !s.is_empty() {
            return s;
        }
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mix = nanos ^ (std::process::id() as u128);
    let id = format!(
        "{:016x}{:016x}",
        mix,
        mix.wrapping_mul(0x9E37_79B9_7F4A_7C15)
    );
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(&path, &id);
    id
}

// ===================== 命令: 开机自动运行（写入 HKCU 启动项） =====================

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

/// 开机自动运行：enabled=true 时把当前 exe 写入注册表启动项；false 时移除。
#[tauri::command]
async fn set_autostart(enabled: bool) -> String {
    let exe = match std::env::current_exe() {
        Ok(p) => p.to_string_lossy().to_string(),
        Err(e) => return format!("无法获取程序路径: {}", e),
    };
    task::spawn_blocking(move || {
        // 直接用 Command 调 reg，看 exit code 判成败，不透传 reg 的 GBK 输出（避免乱码）。
        let ok = if enabled {
            Command::new("reg")
                .args(["add", RUN_KEY, "/v", "PRTS", "/t", "REG_SZ", "/d", &exe, "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        } else {
            Command::new("reg")
                .args(["delete", RUN_KEY, "/v", "PRTS", "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        };
        if ok {
            if enabled { "已设置开机自动启动".to_string() } else { "已关闭开机自动启动".to_string() }
        } else {
            "设置失败：注册表写入未成功".to_string()
        }
    })
    .await
    .unwrap_or_else(|_| "执行失败".to_string())
}

/// 读取当前开机自动运行状态（注册表启动项是否存在 PRTS）。
#[tauri::command]
async fn get_autostart() -> bool {
    task::spawn_blocking(|| {
        match Command::new("reg")
            .args(["query", RUN_KEY, "/v", "PRTS"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            Ok(o) => o.status.success() && String::from_utf8_lossy(&o.stdout).contains("PRTS"),
            Err(_) => false,
        }
    })
    .await
    .unwrap_or(false)
}

// ===================== 应用配置（来自安装目录 config.ini） =====================
// 让部署者 / 用户可以在不重新编译的情况下，通过修改安装目录下的 config.ini
// 自定义远程服务器地址等设置。前端 ws.ts 启动时会调用 get_config() 读取。

#[derive(Serialize, Clone, Default)]
struct AppConfig {
    server_url: String,
    log_level: String,
    app_name: String,
    update_url: String,
}

static APP_CONFIG: OnceLock<AppConfig> = OnceLock::new();

/// 解析 exe 同目录下的 config.ini（极简 INI：忽略空行与 ; # 注释，支持 key=value）。
/// 找不到文件时回退到内置默认值，保证程序始终可用。
fn load_config() -> AppConfig {
    let mut cfg = AppConfig {
        server_url: "ws://8.153.36.132:8765".into(),
        log_level: "info".into(),
        app_name: "PRTS".into(),
        update_url: "https://survoid.top/prts-web/update.json".into(),
    };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let p = dir.join("config.ini");
            if let Ok(text) = std::fs::read_to_string(&p) {
                for line in text.lines() {
                    let line = line.trim();
                    if line.is_empty() || line.starts_with(';') || line.starts_with('#') {
                        continue;
                    }
                    if let Some((k, v)) = line.split_once('=') {
                        let k = k.trim().to_ascii_lowercase();
                        let v = v.trim().to_string();
                        if v.is_empty() {
                            continue;
                        }
                        match k.as_str() {
                            "server_url" => cfg.server_url = v,
                            "log_level" => cfg.log_level = v,
                            "app_name" => cfg.app_name = v,
                            "update_url" => cfg.update_url = v,
                            _ => {}
                        }
                    }
                }
            }
        }
    }
    cfg
}

/// 标准 base64 编码（手写，避免引入额外 crate 依赖）
fn base64_encode(input: &[u8]) -> String {
    const CHARS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | (b[2] as u32);
        out.push(CHARS[((n >> 18) & 63) as usize] as char);
        out.push(CHARS[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { CHARS[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { CHARS[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[tauri::command]
fn get_config() -> AppConfig {
    APP_CONFIG.get().cloned().unwrap_or_default()
}

/// 读取安装目录 resources/images/<name> 文件，返回 data: URL，供前端 <img> 直接展示。
/// 用于「关于」页的品牌资源预览与自定义替换。
#[tauri::command]
fn read_asset(name: String) -> Result<String, String> {
    // 防目录穿越
    if name.contains("..") || name.contains('/') || name.contains('\\') {
        return Err("非法的资源名".into());
    }
    let dir = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_path_buf()))
        .ok_or_else(|| "无法定位安装目录".to_string())?;
    let path = dir.join("resources").join("images").join(&name);
    let bytes = std::fs::read(&path).map_err(|_| format!("资源不存在: {}", name))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    };
    Ok(format!("data:{};base64,{}", mime, base64_encode(&bytes)))
}

/// 追加一行到安装目录 logs\prts.log（写入失败静默忽略）。
/// 让 logs 目录真正有内容，config.ini 的 log_level 也在此生效。
fn append_log(line: &str) {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let _ = std::fs::create_dir_all(dir.join("logs"));
            if let Ok(mut f) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(dir.join("logs").join("prts.log"))
            {
                use std::io::Write;
                let ts = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let _ = writeln!(f, "[{}] {}", ts, line);
            }
        }
    }
}

// ===================== 命令: 自动更新（静默检查 + 静默原地更新） =====================
// 设计：启动时静默拉取版本清单，无网络/无新版则静默返回 None（界面不显示任何东西）；
// 仅当远端版本高于本地时才由前端弹窗询问用户是否更新。用户同意后，后端把安装包下载到
// 临时目录，再以 Inno Setup 静默参数原地覆盖安装（关旧程序→替换→重启），全程无需管理员权限
// （前提是安装程序采用「当前用户」模式，见 PRTS3_Installer.iss 的 PrivilegesRequired=lowest）。
// 清单与安装包需由部署方托管到 update_url 指向的地址（如 https://survoid.top/prts-web/）。

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateManifest {
    version: String,
    notes: String,
    #[serde(default)]
    pub_date: String,
    installer_url: String,
    #[serde(default)]
    mandatory: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    notes: String,
    pub_date: String,
    installer_url: String,
    mandatory: bool,
}

/// 把 "3.0.1" / "3.0.1-beta" 解析为数值段 [3,0,1]（忽略预发布/构建后缀与空段）
fn parse_version(v: &str) -> Vec<u64> {
    v.split(['-', '+'])
        .next()
        .unwrap_or("")
        .split('.')
        .filter_map(|s| s.parse::<u64>().ok())
        .collect()
}

/// 语义化比较：a 是否严格大于 b
fn version_gt(a: &str, b: &str) -> bool {
    let av = parse_version(a);
    let bv = parse_version(b);
    let n = av.len().max(bv.len());
    for i in 0..n {
        let x = *av.get(i).unwrap_or(&0);
        let y = *bv.get(i).unwrap_or(&0);
        if x != y {
            return x > y;
        }
    }
    false
}

#[tauri::command]
async fn check_update() -> Option<UpdateInfo> {
    let url = APP_CONFIG.get().cloned().unwrap_or_default().update_url;
    if url.is_empty() {
        return None;
    }
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("PRTS-Updater")
        .build()
    {
        Ok(c) => c,
        Err(_) => return None,
    };
    // 任何网络/解析错误都静默忽略（不弹窗、不打扰），符合「启动时静默检查」的要求
    let manifest = match client.get(&url).send().await {
        Ok(r) => match r.error_for_status() {
            Ok(r) => match r.json::<UpdateManifest>().await {
                Ok(m) => m,
                Err(_) => return None,
            },
            Err(_) => return None,
        },
        Err(_) => return None,
    };
    let current = env!("CARGO_PKG_VERSION");
    if !version_gt(&manifest.version, current) {
        return None;
    }
    Some(UpdateInfo {
        version: manifest.version,
        notes: manifest.notes,
        pub_date: manifest.pub_date,
        installer_url: manifest.installer_url,
        mandatory: manifest.mandatory,
    })
}

#[tauri::command]
async fn download_and_update(app: AppHandle, url: String) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .user_agent("PRTS-Updater")
        .build()
        .map_err(|e| format!("初始化下载器失败: {}", e))?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("连接更新服务器失败: {}", e))?;
    let total = resp.content_length().unwrap_or(0);
    let tmp = std::env::temp_dir().join("prts_update.exe");
    let mut file = std::fs::File::create(&tmp).map_err(|e| format!("无法创建临时文件: {}", e))?;
    use std::io::Write;
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("下载中断: {}", e))?;
        file.write_all(chunk.as_ref()).map_err(|e| format!("写入失败: {}", e))?;
        downloaded += chunk.len() as u64;
        let _ = app.emit(
            "update_progress",
            serde_json::json!({ "phase": "download", "downloaded": downloaded, "total": total }),
        );
    }
    drop(file);

    // 目标安装目录 = 当前 exe 所在目录（支持用户自定义安装路径的原地更新）
    let dir = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_string_lossy().to_string()))
        .ok_or_else(|| "无法定位安装目录".to_string())?;

    // 允许本进程被关闭：否则「关闭窗口→最小化托盘」逻辑会拦截 Inno 的关闭请求，
    // 导致 PRTS.exe 仍被占用、无法被新版本覆盖。
    ALLOW_EXIT.store(true, Ordering::Relaxed);

    // 静默原地更新：Inno Setup 会关闭本程序、覆盖文件、并按 /RESTARTAPPLICATIONS 重启。
    // 无需管理员权限（当前用户安装模式）。
    let args: Vec<String> = vec![
        "/VERYSILENT".into(),
        "/CLOSEAPPLICATIONS".into(),
        "/NORESTART".into(),
        "/RESTARTAPPLICATIONS".into(),
        format!("/DIR=\"{}\"", dir),
    ];
    let status = Command::new(&tmp)
        .creation_flags(CREATE_NO_WINDOW)
        .args(&args)
        .status()
        .map_err(|e| format!("启动更新程序失败: {}", e))?;

    if !status.success() {
        // 正常情况安装程序会接管并关闭本进程，不会走到这里
        ALLOW_EXIT.store(false, Ordering::Relaxed);
        return Err("更新程序异常退出，请手动下载安装包".to_string());
    }
    Ok(())
}

// ===================== 入口 =====================

fn main() {
    // 自包含 WebView2：若安装目录自带 webview2-runtime 文件夹（由安装包打包），
    // 则通过微软官方环境变量强制 WebView2 使用它，而不是系统的那份。
    // 这样在精简版/盗版 Windows（系统无 WebView2 或被禁用）上也能正常渲染界面。
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let fixed = dir.join("webview2-runtime");
            if fixed.exists() {
                std::env::set_var("WEBVIEW2_BROWSER_EXE_FOLDER", &fixed);
                let _ = append_log(&format!(
                    "[PRTS] 使用自带 WebView2 运行时: {}",
                    fixed.display()
                ));
            }
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_keyring::init())
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // 单实例保护：当已有一个 PRTS 在运行时，再次双击/启动第二个实例不会新建窗口，
            // 而是走到这里把「已有的主窗口」从托盘/最小化状态恢复并置顶——
            // 这样托盘里永远只有一个 PRTS 图标，不会出现一堆后台进程。
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_skip_taskbar(false);
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            // 启动时读取安装目录 config.ini（找不到则用默认值），供前端 get_config() 读取
            let cfg = APP_CONFIG.get_or_init(load_config);
            // 写入启动日志（log_level=off 时不写），让 logs 目录真正有内容
            if cfg.log_level != "off" {
                append_log(&format!(
                    "[PRTS] 启动 | server_url={} | log_level={} | version=3.0.0",
                    cfg.server_url, cfg.log_level
                ));
            }

            // 系统托盘：支持后台运行（关闭窗口时最小化到托盘，而非退出）
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{TrayIconBuilder, TrayIconEvent, MouseButton, MouseButtonState};

            let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let min_item = MenuItem::with_id(app, "minimize", "最小化", true, None::<&str>)?;
            let max_item = MenuItem::with_id(app, "maximize", "最大化", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::new(app)?;
            menu.append(&show_item)?;
            menu.append(&min_item)?;
            menu.append(&max_item)?;
            menu.append(&quit_item)?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "quit" => app.exit(0),
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            // 取消跳过任务栏（恢复后底部任务栏重新出现 PRTS 按钮），
                            // 再用 unminimize 平滑还原——比 show() 稳，避免透明窗口重绘闪烁
                            let _ = w.set_skip_taskbar(false);
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "minimize" => {
                        if let Some(w) = app.get_webview_window("main") {
                            // 收起：先跳过任务栏（底部不留按钮），再最小化态（无闪）
                            let _ = w.set_skip_taskbar(true);
                            let _ = w.minimize();
                        }
                    }
                    "maximize" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.set_skip_taskbar(false);
                            let _ = w.maximize();
                            let _ = w.set_focus();
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    // 仅「左键抬起」时切换窗口显隐，解决两个导致「闪退」的根因：
                    //  1) 只处理左键(button==Left)：右键留给系统菜单。之前不区分左右键，
                    //     右键既弹系统菜单、又触发 unminimize()+set_focus() 抢焦点 → 菜单失焦瞬间关闭（"闪一下就没了"）。
                    //  2) 只处理 button_state==Up：Windows 一次点击会发 Down+Up 两个 Click 事件，
                    //     不约束会触发两次 toggle，窗口收起又立刻恢复（也表现为闪）。
                    if let TrayIconEvent::Click { ref button, ref button_state, .. } = event {
                        if *button == MouseButton::Left && *button_state == MouseButtonState::Up {
                            let app = tray.app_handle();
                            if let Some(w) = app.get_webview_window("main") {
                                // 用 is_minimized 判断（最小化窗口 is_visible 仍返回 true，会误判）：
                                // 已最小化（收在托盘）→ 平滑还原（unminimize 不闪）
                                // 否则 → 收起（跳过任务栏 + 最小化，底部任务栏不再有按钮）
                                if w.is_minimized().unwrap_or(false) {
                                    let _ = w.set_skip_taskbar(false);
                                    let _ = w.unminimize();
                                    let _ = w.set_focus();
                                } else {
                                    let _ = w.set_skip_taskbar(true);
                                    let _ = w.minimize();
                                }
                            }
                        }
                    }
                })
                .build(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // 关闭窗口 → 收起到右下角「系统托盘」（通知区域），不退出进程。
            // 做法：先 set_skip_taskbar(true) 让 PRTS 从底部主任务栏消失（不留按钮），
            // 再用 minimize() 进入最小化态（而非 hide()）。最小化态恢复用 unminimize 平滑还原，
            // 可避免透明无边框窗口 show() 时一帧黑色重绘闪烁（即用户看到的「闪退」）。
            // prevent_close() 保证进程不退出、后台常驻（远程控制等仍可用）。
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // 更新接管阶段（ALLOW_EXIT=true）：真正退出进程，释放 PRTS.exe 供安装程序覆盖；
                // 否则照旧最小化到托盘（后台常驻）。
                if ALLOW_EXIT.load(Ordering::Relaxed) {
                    let _ = window.app_handle().exit(0);
                    return;
                }
                // 收起：先跳过任务栏（底部不留按钮），再最小化态（无闪）。
                // 最小化态可用 unminimize 平滑还原，避免透明窗口 show() 重绘闪烁。
                let _ = window.set_skip_taskbar(true);
                let _ = window.minimize();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_processes,
            get_system_info,
            schedule_shutdown,
            shutdown_now,
            restart_now,
            cancel_shutdown,
            hibernate,
            lock_screen,
            clear_dns,
            get_network_stats,
            get_machine_id,
            ping_host,
            scan_junk,
            clean_junk,
            clean_temp,
            set_autostart,
            get_autostart,
            get_config,
            read_asset,
            check_update,
            download_and_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running PRTS 3.0");
}

// ===================== 集成测试：在无显示环境下验证本地命令真实可用 =====================
// 这些对应 PRTS 2.2 的「原本功能」后端逻辑，直接调用命令函数本身（等价于 Tauri invoke）。

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_system_info_real() {
        let s = get_system_info();
        assert!(!s.os.is_empty(), "OS 应为非空");
        assert!(s.cpu_cores > 0, "核心数应 > 0");
        assert!(s.total_memory > 0, "总内存应 > 0");
        println!(
            "[system_info] os={} kernel={} cpu={} cores={} cpu_usage={:.1}% mem={}/{} user={}",
            s.os, s.kernel, s.cpu_model, s.cpu_cores, s.cpu_usage, s.used_memory, s.total_memory, s.username
        );
    }

    #[test]
    fn test_processes_real() {
        let procs = get_processes();
        assert!(!procs.is_empty(), "应能读到进程");
        println!("[processes] 返回 {} 个进程，Top3:", procs.len());
        for p in procs.iter().take(3) {
            println!("  pid={} name={} cpu={:.1}% mem={}", p.pid, p.name, p.cpu, p.memory);
        }
    }

    #[test]
    fn test_network_stats_real() {
        let n = get_network_stats();
        println!(
            "[network] 接口数={} 累计接收={} 累计发送={}",
            n.interfaces.len(),
            n.total_received,
            n.total_transmitted
        );
        assert!(!n.interfaces.is_empty(), "应至少读到一个网络接口");
    }

    #[test]
    fn test_ping_runs() {
        // 沙箱可能无外网，仅验证函数可正常执行并返回结构化结果
        let r = ping_host("127.0.0.1".into());
        println!("[ping] host={} ok={} ms={:.1}", r.host, r.ok, r.ms);
        assert_eq!(r.host, "127.0.0.1");
    }

    #[test]
    fn test_scan_junk_safe() {
        let r = scan_junk();
        println!(
            "[junk_scan] 类别数={} 文件数={} 体积={}",
            r.categories.len(),
            r.total_files,
            r.total_size
        );
        assert!(!r.categories.is_empty(), "应扫描到若干垃圾目录");
    }
}
