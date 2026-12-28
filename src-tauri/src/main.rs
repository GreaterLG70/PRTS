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
/// Win32 标志：让新进程脱离父进程（成为独立进程树根）。
/// 自动更新时必须用它启动 Inno，否则 Inno 作为 PRTS 的子进程，会反过来尝试关闭
/// PRTS（/CLOSEAPPLICATIONS），与 PRTS 阻塞等待形成父子死锁，导致 exe 句柄无法释放。
const DETACHED_PROCESS: u32 = 0x00000008;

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
    // 不透传 ipconfig 的 GBK 输出（前端按 UTF-8 读会乱码），按退出码返回我们自己的中文提示
    let (ok, _) = task::spawn_blocking(|| run_cmd_status("ipconfig /flushdns"))
        .await
        .unwrap_or((false, String::new()));
    if ok {
        "DNS 解析缓存已成功刷新".to_string()
    } else {
        "刷新失败，请确认系统允许执行该命令".to_string()
    }
}

// ===================== 命令: OCR 排班表识别 =====================

/// OCR 单行结果（坐标为包围盒）
#[derive(Serialize)]
pub struct OcrLine {
    text: String,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// 调用 PaddleOCR-json（单次模式）识别一张图片，返回带坐标的文本行。
/// 引擎位置：exe 同目录下 `PaddleOCR-json/PaddleOCR-json.exe`。
#[tauri::command]
async fn ocr_image(base64_img: String) -> Result<Vec<OcrLine>, String> {
    task::spawn_blocking(move || {
        use base64::Engine as _;

        // 1. 定位引擎
        let exe = std::env::current_exe().map_err(|e| format!("无法定位程序: {}", e))?;
        let engine = exe
            .parent()
            .ok_or("无法定位程序目录")?
            .join("PaddleOCR-json")
            .join("PaddleOCR-json.exe");
        if !engine.exists() {
            return Err("OCR 引擎缺失：请把 PaddleOCR-json 文件夹放到程序同级目录".to_string());
        }

        // 2. base64（data-URL）→ 临时图片文件
        let raw = base64_img.split(',').last().unwrap_or(&base64_img);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(raw)
            .map_err(|e| format!("图片解码失败: {}", e))?;
        let tmp = std::env::temp_dir().join(format!("prts_ocr_{}.png", std::process::id()));
        std::fs::write(&tmp, &bytes).map_err(|e| format!("写入临时文件失败: {}", e))?;

        // 3. 单次模式调用（必须以引擎目录为工作目录，models 相对路径才能解析）
        let engine_dir = engine.parent().map(|p| p.to_path_buf());
        let mut cmd = Command::new(&engine);
        cmd.arg(format!("-image_path={}", tmp.to_string_lossy()))
            .creation_flags(CREATE_NO_WINDOW);
        if let Some(dir) = &engine_dir {
            cmd.current_dir(dir);
        }
        let out = cmd.output();

        let _ = std::fs::remove_file(&tmp);

        let out = out.map_err(|e| format!("OCR 引擎启动失败: {}", e))?;
        let stdout = String::from_utf8_lossy(&out.stdout);

        // 4. 解析输出：找到第一个 '{' 起的 JSON
        let json_start = stdout.find('{').ok_or_else(|| {
            format!("OCR 引擎无有效输出: {}", stdout.chars().take(200).collect::<String>())
        })?;
        let v: serde_json::Value =
            serde_json::from_str(stdout[json_start..].trim())
                .map_err(|e| format!("OCR 输出解析失败: {}", e))?;

        let code = v.get("code").and_then(|c| c.as_i64()).unwrap_or(0);
        if code != 100 {
            let msg = v
                .get("data")
                .map(|d| d.as_str().unwrap_or("未知错误"))
                .unwrap_or("未知错误");
            return Err(format!("OCR 识别失败 (code {}): {}", code, msg));
        }

        // 5. 提取行：data[].box(4点) + text
        let mut lines = Vec::new();
        if let Some(items) = v.get("data").and_then(|d| d.as_array()) {
            for it in items {
                let text = it
                    .get("text")
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if text.is_empty() {
                    continue;
                }
                let box_ = it.get("box").and_then(|b| b.as_array());
                let (mut minx, mut miny, mut maxx, mut maxy) = (i32::MAX, i32::MAX, 0, 0);
                if let Some(pts) = box_ {
                    for p in pts {
                        if let Some(pair) = p.as_array() {
                            let x = pair.first().and_then(|n| n.as_i64()).unwrap_or(0) as i32;
                            let y = pair.get(1).and_then(|n| n.as_i64()).unwrap_or(0) as i32;
                            minx = minx.min(x);
                            miny = miny.min(y);
                            maxx = maxx.max(x);
                            maxy = maxy.max(y);
                        }
                    }
                }
                if minx == i32::MAX {
                    continue;
                }
                lines.push(OcrLine {
                    text,
                    x: minx,
                    y: miny,
                    w: maxx - minx,
                    h: maxy - miny,
                });
            }
        }
        Ok(lines)
    })
    .await
    .map_err(|e| format!("OCR 任务失败: {}", e))?
}


#[tauri::command]
fn ping_host(host: String) -> PingResult {
    // TCP 探测依次回退常见端口：443(HTTPS) → 53(DNS) → 80(HTTP)。
    // 8.8.8.8 等 DNS 服务器在国内很多网络下 443 被拦截（此前误报「不可达」），
    // 但 53 端口可达；普通网站的 443 一般直接命中。
    for port in [443u16, 53, 80] {
        let addr = format!("{}:{}", host, port);
        let Ok(mut addrs) = addr.to_socket_addrs() else { continue };
        let Some(socket) = addrs.next() else { continue };
        let start = Instant::now();
        if TcpStream::connect_timeout(&socket, Duration::from_secs(3)).is_ok() {
            return PingResult {
                host: host.clone(),
                ms: start.elapsed().as_secs_f64() * 1000.0,
                ok: true,
            };
        }
    }
    PingResult {
        host,
        ms: -1.0,
        ok: false,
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
    /// 开启后检测到新版本时自动下载并安装（无需用户点「立即更新」）。
    /// config.ini 写 `auto_update=1` 启用；默认关闭（弹窗询问）。
    auto_update: bool,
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
        auto_update: false,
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
                            "auto_update" => cfg.auto_update = v == "1" || v.eq_ignore_ascii_case("true"),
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

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct Mirror {
    name: String,
    url: String,
}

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
    #[serde(default)]
    mirrors: Vec<Mirror>,
    /// 安装包 SHA256（参考 DeskBox 的完整性校验设计）：非空时下载完成后强制校验，
    /// 不匹配则删除半截/被篡改文件并自动换源重试。旧清单无此字段时跳过校验（向后兼容）。
    #[serde(default)]
    sha256: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    notes: String,
    pub_date: String,
    installer_url: String,
    mandatory: bool,
    mirrors: Vec<Mirror>,
    #[serde(default)]
    sha256: String,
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
    // 任何网络/解析错误都静默忽略（不弹窗、不打扰），符合「启动时静默检查」的要求。
    // 参考 DeskBox 的双通道设计：主清单（国内服务器）不可用时，自动回退 GitHub
    // Releases latest API——即使服务器挂了/清单写错了，用户仍能收到更新提示。
    let manifest = match client.get(&url).send().await {
        Ok(r) => match r.error_for_status() {
            Ok(r) => match r.json::<UpdateManifest>().await {
                Ok(m) => m,
                Err(_) => return github_manifest_fallback(&client).await,
            },
            Err(_) => return github_manifest_fallback(&client).await,
        },
        Err(_) => return github_manifest_fallback(&client).await,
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
        mirrors: manifest.mirrors,
        sha256: manifest.sha256,
    })
}

/// GitHub Releases latest API 兜底通道：
/// GET /releases/latest → tag_name（剥 v 前缀）作为版本，找名字以 PRTS_Setup_ 开头且 .exe
/// 结尾的资产作为安装包地址。任何失败返回 None（保持静默，不打扰用户）。
async fn github_manifest_fallback(client: &reqwest::Client) -> Option<UpdateInfo> {
    const GH_LATEST: &str = "https://api.github.com/repos/GreaterLG70/PRTS/releases/latest";
    let r = client
        .get(GH_LATEST)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .ok()?;
    let r = r.error_for_status().ok()?;
    let v: serde_json::Value = r.json().await.ok()?;
    let tag = v.get("tag_name")?.as_str()?.trim_start_matches('v').to_string();
    if !version_gt(&tag, env!("CARGO_PKG_VERSION")) {
        return None;
    }
    // 找完整安装包资产（PRTS_Setup_*.exe），优先最新命名
    let assets = v.get("assets")?.as_array()?;
    let installer = assets
        .iter()
        .filter_map(|a| {
            let name = a.get("name")?.as_str()?;
            if name.starts_with("PRTS_Setup_") && name.ends_with(".exe") {
                a.get("browser_download_url")?.as_str().map(String::from)
            } else {
                None
            }
        })
        .next()?;
    let notes = v
        .get("body")
        .and_then(|b| b.as_str())
        .unwrap_or("已发现新版本（信息来自 GitHub Releases）")
        .chars()
        .take(500)
        .collect::<String>();
    Some(UpdateInfo {
        version: tag,
        notes,
        pub_date: String::new(),
        installer_url: installer.clone(),
        mandatory: false,
        mirrors: vec![Mirror {
            name: "GitHub".into(),
            url: installer,
        }],
        sha256: String::new(), // GitHub 兜底通道暂无清单校验值
    })
}

#[tauri::command]
async fn download_and_update(
    app: AppHandle,
    urls: Vec<String>,
    sha256: Option<String>,
) -> Result<(), String> {
    if urls.is_empty() {
        return Err("未提供任何下载地址".into());
    }
    // 清单提供的完整性校验值（可能为空 → 跳过校验，兼容旧清单）
    let expected_sha = sha256.unwrap_or_default();
    // 临时文件固定路径：所有下载源复用到同一文件，便于「源间切换」时直接覆盖、不重复占空间。
    let tmp = std::env::temp_dir().join("prts_update.exe");
    // 依次尝试各下载源（前端已按「用户首选 + 其余备用」排序」）；每个源内部最多重试 3 次，
    // 应对短暂网络抖动 / 连接被重置导致的「下到一半失败」。某源连续 3 次失败则自动切下一个源。
    let mut last_err = String::new();
    let mut downloaded = false;
    for (src_idx, src_url) in urls.iter().enumerate() {
        for attempt in 1..=3u32 {
            match do_download(&app, src_url.as_str(), &tmp).await {
                Ok(()) => {
                    // SHA256 完整性校验（参考 DeskBox）：清单提供校验值时强制比对，
                    // 防止半截文件 / CDN 篡改 / 源与源之间不一致的包被静默安装。
                    if !expected_sha.is_empty() {
                        match file_sha256(&tmp) {
                            Ok(actual) if actual.eq_ignore_ascii_case(&expected_sha) => {
                                downloaded = true;
                                break;
                            }
                            Ok(actual) => {
                                last_err = format!(
                                    "下载源[{}] 第{}次校验失败: sha256 不匹配（期望 {}, 实际 {}）",
                                    src_idx + 1,
                                    attempt,
                                    &expected_sha[..expected_sha.len().min(16)],
                                    &actual[..actual.len().min(16)],
                                );
                                let _ = app.emit(
                                    "update_progress",
                                    serde_json::json!({
                                        "phase": "retry", "source": src_idx + 1,
                                        "attempt": attempt, "error": last_err,
                                    }),
                                );
                                // 校验不过的文件一律删除，续传字节不可信
                                let _ = std::fs::remove_file(&tmp);
                            }
                            Err(e) => {
                                last_err = format!("下载源[{}] 校验出错: {}", src_idx + 1, e);
                                let _ = std::fs::remove_file(&tmp);
                            }
                        }
                    } else {
                        downloaded = true;
                        break;
                    }
                }
                Err(e) => {
                    last_err = format!("下载源[{}] 第{}次失败: {}", src_idx + 1, attempt, e);
                    let _ = app.emit(
                        "update_progress",
                        serde_json::json!({ "phase": "retry", "source": src_idx + 1, "attempt": attempt, "error": last_err }),
                    );
                    if attempt < 3 {
                        std::thread::sleep(Duration::from_secs(2));
                    }
                }
            }
        }
        if downloaded {
            break;
        }
        // 切到下一个源前，删掉可能残留的半截文件，避免续传误用错误来源的字节。
        let _ = std::fs::remove_file(&tmp);
    }

    if !downloaded {
        return Err(last_err);
    }

    // 目标安装目录 = 当前 exe 所在目录（支持用户自定义安装路径的原地更新）。
    // 关键：把 Windows「长路径前缀」\\?\ 剥掉，否则传给 Inno Setup 后它会因路径含 ? 字符报
    // 「文件夹名称不能包含下列字符」错误（Inno Setup 不识别 \\?\ 前缀里的 ?）。
    // 同时保证尾部不含反斜杠（Inno Setup 对带反斜杠的 /DIR= 值在某些版本下会触发同样的判定）。
    let dir_raw = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_string_lossy().to_string()))
        .ok_or_else(|| "无法定位安装目录".to_string())?;
    let dir = dir_raw
        .strip_prefix(r"\\?\")
        .unwrap_or(&dir_raw)
        .trim_end_matches(|c| c == '\\' || c == '/')
        .to_string();

    // 允许本进程被关闭（托盘逻辑默认拦截窗口关闭，这里放开，便于下方自行退出）。
    ALLOW_EXIT.store(true, Ordering::Relaxed);

    append_log(&format!(
        "[PRTS] 自动更新执行安装: dir='{}' tmp='{}'",
        dir,
        tmp.display(),
    ));
    let _ = app.emit(
        "update_progress",
        serde_json::json!({ "phase": "install" }),
    );

    // 关键修复（此前「闪退但旧版仍在」的根因）：
    // 旧逻辑用 Command::status() 阻塞等待 Inno —— 而 Inno 的 /CLOSEAPPLICATIONS 又要关掉
    // PRTS（它的父进程）。父子互相卡死：PRTS 来不及释放 F:\PRTS\PRTS.exe 句柄 → Inno 复制
    // 文件失败（手动单独运行更新包、PRTS 未运行却能成功，正是这一竞态的佐证）。
    // 新逻辑：以「分离进程(DETACHED) + 非阻塞(spawn)」启动 Inno，由 PRTS 自己退出，
    // 彻底释放 exe 句柄交给 Inno 覆盖；安装完成后的自动重启改由 Inno 的 [Run] 段完成（见 .iss）。
    let args: Vec<String> = vec![
        "/SP-".into(),
        "/VERYSILENT".into(),
        "/NORESTART".into(),
        "/NOICONS".into(),
        "/TASK=".into(),
        format!("/DIR={}", dir),
    ];

    match Command::new(&tmp)
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .args(&args)
        .spawn()
    {
        Ok(_child) => {
            // 分离进程(DETACHED_PROCESS)已独立拉起，不依赖父进程存活，故无需等待。
            // 立即退出本进程、第一时间释放 F:\PRTS\PRTS.exe 句柄，交给独立运行的 Inno
            // 完成覆盖安装 —— 这样从根上消除「父子进程抢 exe 句柄」的竞态（旧 .status() 阻塞
            // 正是同一竞态的另一种表现）。装完后由 Inno 的 [Run] 段自动重启新版本。
            let _ = app.emit(
                "update_progress",
                serde_json::json!({ "phase": "restarting" }),
            );
            app.exit(0);
        }
        Err(e) => {
            ALLOW_EXIT.store(false, Ordering::Relaxed);
            return Err(format!("启动更新程序失败: {}", e));
        }
    }
    Ok(())
}

/// 计算文件 SHA256（十六进制小写）。参考 DeskBox 的下载完整性校验设计。
fn file_sha256(path: &std::path::Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let mut f = std::fs::File::open(path).map_err(|e| format!("打开文件失败: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 256];
    loop {
        let n = f.read(&mut buf).map_err(|e| format!("读取失败: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// 实际下载：流式写入临时文件，并按时间节流（约每 250ms）向前端推送进度，
/// 附带瞬时下载速度（bytes/s）。高频 emit 会拖垮 Tauri 事件循环、使下载变慢甚至超时，
/// 因此这里必须节流——这正是此前「200MB 下载极慢且下到一半失败」的根因。
async fn do_download(app: &AppHandle, url: &str, tmp: &std::path::Path) -> Result<(), String> {
    // 关键修复：不再使用「整个请求的总超时」(旧值 180s)。
    // 255MB 在慢速网络(≈380KB/s)下需 ~11 分钟，180s 一到就被掐断 → 表现为「下到 30% 就连接错误 / 自动重试」。
    // 改为「每个 chunk 的读取超时」：只要数据还在流动（即便很慢）就不会中断；只有真·卡死 60s 无新数据才判超时。
    let client = reqwest::Client::builder()
        .read_timeout(Duration::from_secs(60))
        .user_agent("PRTS-Updater")
        .build()
        .map_err(|e| format!("初始化下载器失败: {}", e))?;

    // 断点续传：若上次重试中断已留下部分文件，从断点继续，而不是每次都从 0 重下
    //（旧逻辑每次重试都从 0 开始，慢速网络下永远下不完）。
    let resume_from: u64 = if tmp.exists() {
        std::fs::metadata(tmp).map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };

    // 续传则 append，否则从头开始（truncate）
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resume_from > 0)
        .truncate(resume_from == 0)
        .open(tmp)
        .map_err(|e| format!("无法打开临时文件: {}", e))?;

    let req = if resume_from > 0 {
        client
            .get(url)
            .header(reqwest::header::RANGE, format!("bytes={}-", resume_from))
    } else {
        client.get(url)
    };
    let resp = req
        .send()
        .await
        .map_err(|e| format!("连接更新服务器失败: {}", e))?;

    // 处理服务器可能返回的状态码：
    // - 206 Partial Content：续传成功，body 为剩余字节。
    // - 200 OK：服务器忽略 Range 头，返回完整 body。temp 文件残留无意义，truncate 后从头写。
    // - 416 Range Not Satisfiable：请求范围超出文件大小（如服务器已切换到更小的更新包）。
    //   此时 temp 文件是旧的、大于当前文件的残留，删除后从头下载。
    let (total, downloaded_start) = if resp.status() == reqwest::StatusCode::PARTIAL_CONTENT {
        let remain = resp.content_length().unwrap_or(0);
        (resume_from + remain, resume_from)
    } else if resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        // 服务端文件比本地 temp 文件小（或不同），删掉旧的从头下。
        drop(file);
        let _ = std::fs::remove_file(tmp);
        file = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(tmp)
            .map_err(|e| format!("无法重置临时文件: {}", e))?;
        // 服务器既然拒绝了我们的续传，说明它不支持 Range，
        // 重新发起一次普通 GET（不用 Range 头）拿完整文件。
        let retry_resp = client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("连接更新服务器失败(重试): {}", e))?;
        if !retry_resp.status().is_success() {
            return Err(format!(
                "下载失败：服务器返回 HTTP {}",
                retry_resp.status().as_u16()
            ));
        }
        let total = retry_resp.content_length().unwrap_or(0);
        // 替换 resp 流，让后续循环读 retry_resp 的 body
        // （没法直接替换 resp 变量——下面改用一次性读取整个 body 简化逻辑）
        let bytes = retry_resp
            .bytes()
            .await
            .map_err(|e| format!("下载内容失败: {}", e))?;
        use std::io::Write;
        file.write_all(&bytes).map_err(|e| format!("写入失败: {}", e))?;
        let downloaded = bytes.len() as u64;
        let _ = app.emit(
            "update_progress",
            serde_json::json!({
                "phase": "download",
                "downloaded": downloaded,
                "total": total.max(downloaded),
                "speed": 0.0,
            }),
        );
        drop(file);
        return Ok(());
    } else {
        let total = resp.content_length().unwrap_or(0);
        // 之前以 append 模式打开，这里重新以 truncate 打开以保证从头写
        drop(file);
        file = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(tmp)
            .map_err(|e| format!("无法重置临时文件: {}", e))?;
        (total, 0u64)
    };

    use std::io::Write;
    let mut downloaded = downloaded_start;
    let mut stream = resp.bytes_stream();
    let mut last_emit = Instant::now();
    let mut last_downloaded: u64 = downloaded_start;
    let mut last_speed: f64 = 0.0;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("下载中断: {}", e))?;
        file.write_all(chunk.as_ref()).map_err(|e| format!("写入失败: {}", e))?;
        downloaded += chunk.len() as u64;
        let now = Instant::now();
        let dt = now.duration_since(last_emit).as_secs_f64();
        // 节流：每 250ms 或下载完成时 emit 一次，顺带算瞬时速度
        if dt >= 0.25 || (total > 0 && downloaded >= total) {
            let speed = if dt > 0.0 {
                (downloaded - last_downloaded) as f64 / dt
            } else {
                last_speed
            };
            last_speed = speed;
            let _ = app.emit(
                "update_progress",
                serde_json::json!({
                    "phase": "download",
                    "downloaded": downloaded,
                    "total": total,
                    "speed": speed,
                }),
            );
            last_emit = now;
            last_downloaded = downloaded;
        }
    }
    drop(file);
    // 收尾保底发一次 100%
    let _ = app.emit(
        "update_progress",
        serde_json::json!({
            "phase": "download",
            "downloaded": total.max(downloaded),
            "total": total,
            "speed": 0.0,
        }),
    );
    Ok(())
}

// ===================== WebView2 运行时保障（绿版/安装版通用） =====================
// 返回 true 表示已找到可用运行时（自带或系统）；false 表示需要用户自行安装（已引导）。
fn ensure_webview2() -> bool {
    // 1) 自带固定版（安装包内置或绿版同目录手动放置）：强制使用，优先级最高。
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let fixed = dir.join("webview2-runtime");
            if fixed.exists() && fixed.join("msedgewebview2.exe").exists() {
                std::env::set_var("WEBVIEW2_BROWSER_EXE_FOLDER", &fixed);
                let _ = append_log(&format!("[PRTS] 使用自带 WebView2 运行时: {}", fixed.display()));
                return true;
            }
        }
    }

    // 2) 系统 Evergreen WebView2 Runtime：查微软官方注册表位置（含当前用户/系统两级）。
    //    HKLM/HKCU 下 Microsoft\EdgeWebView\Application 的 pv 子键即已安装版本目录。
    if system_webview2_present() {
        let _ = append_log("[PRTS] 使用系统已安装的 WebView2 Runtime (Evergreen)");
        return true;
    }

    // 3) 都没有：打开官方下载页 + 弹出引导，随后主流程退出。
    let _ = append_log("[PRTS] 未检测到 WebView2，引导用户安装后退出");
    let download_url = "https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/#download-section";
    // 用系统默认浏览器打开下载页（不影响 Tauri 窗口，因为本进程即将退出）。
    let _ = Command::new("cmd")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/c", "start", "", download_url])
        .status();
    show_webview2_missing_dialog(download_url);
    false
}

/// 检测系统是否已安装 Evergreen WebView2 Runtime（查注册表 pv 键是否存在）。
/// 检测系统是否已安装 Evergreen WebView2 Runtime（查多个注册表位置，覆盖 WOW64/Evergreen/User 路径）。
/// 任一命中即视为已安装——避免不同发行/打包方式造成的检测盲区。
fn system_webview2_present() -> bool {
    // 注意：EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5} 的 pv 值就是版本号字符串。
    // 该 GUID 是 WebView2 Runtime 在 EdgeUpdate 中的固定 ID，覆盖绝大多数安装方式（含 Evergreen Bootstrapper）。
    const KEYS: &[&str] = &[
        // 标准 / 系统范围（32 位注册表，32 位/64 位应用均可见）
        r"HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        // 标准 64 位注册表位置
        r"HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        // 当前用户安装（早期 Evergreen 用户级安装会写到这）
        r"HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        // 一些老版本（Edge WebView 应用注册表位置）
        r"HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeWebView\Applications",
        r"HKLM\SOFTWARE\Microsoft\EdgeWebView\Applications",
        r"HKCU\SOFTWARE\Microsoft\EdgeWebView\Applications",
    ];
    for key in KEYS {
        if let Ok(o) = Command::new("reg")
            .args(["query", key])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if o.status.success()
                && !String::from_utf8_lossy(&o.stdout).contains("ERROR")
                && !String::from_utf8_lossy(&o.stdout).trim().is_empty()
            {
                return true;
            }
        }
    }
    false
}

/// 弹出「缺少 WebView2」引导对话框（用系统 MessageBox，不依赖 Tauri 窗口）。
fn show_webview2_missing_dialog(download_url: &str) {
    use std::ptr;
    use winapi::um::winuser::{MessageBoxW, MB_ICONINFORMATION, MB_OK};
    let text = format!(
        "PRTS 需要 Microsoft Edge WebView2 运行时才能显示界面。\n\n\
         已为你打开官方下载页面：\n{}\n\n\
         请点击「下载 Evergreen 独立安装程序 (x64)」，运行安装后重新启动 PRTS。\n\
         （大多数 Windows 10/11 已自带，若未安装多半是精简版/定制系统。）",
        download_url
    );
    let title = "PRTS 缺少 WebView2 运行时";
    let to_wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let _ = unsafe {
        MessageBoxW(
            ptr::null_mut(),
            to_wide(&text).as_ptr(),
            to_wide(title).as_ptr(),
            MB_ICONINFORMATION | MB_OK,
        )
    };
}

// ===================== 入口 =====================

fn main() {
    // WebView2 运行时保障（三级兜底）：
    //   1) 安装目录自带 webview2-runtime/（安装包内置）→ 强制使用该固定版；
    //   2) 否则查系统是否已安装 Evergreen WebView2 Runtime → 用系统那份；
    //   3) 都没有 → 打开微软官方下载页 + 弹出引导说明，随后退出，绝不黑屏。
    // 同一份 exe 因此既能随安装包「自包含运行」，也能作为「绿色版」在已装系统运行时的机器上免安装使用。
    let webview_ok = ensure_webview2();
    if !webview_ok {
        // 引导页已在 ensure_webview2 内打开；给系统浏览器留几秒拉起，然后退出。
        std::thread::sleep(Duration::from_secs(3));
        std::process::exit(2);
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

            // 桌面宠物窗口（DeepSeek 余额鲸鱼）：透明 / 无边框 / 置顶 / 不在任务栏 / 钉右下角。
            // 窗口属性在此设定，内部渲染与余额逻辑全在前端 PetFish.tsx（复用 dsBalance）。
            #[cfg(desktop)]
            {
                let builder = tauri::WebviewWindowBuilder::new(
                    app,
                    "pet",
                    tauri::WebviewUrl::App("index.html".into()),
                )
                .title("PRTS 鲸鱼")
                .inner_size(190.0, 230.0)
                .resizable(false)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(true);
                if let Ok(win) = builder.build() {
                    // 初次定位到主监视器右下角（距边缘 24px）。窗口属性已透明/置顶/不在任务栏，
                    // 之后由前端 PetFish 的 startDragging 负责拖动。
                    if let Ok(Some(mon)) = app.primary_monitor() {
                        if let Ok(size) = win.outer_size() {
                            let sf = mon.scale_factor();
                            let x = ((mon.position().x as f64 + mon.size().width as f64) / sf
                                - size.width as f64 / sf
                                - 24.0) as i32;
                            let y = ((mon.position().y as f64 + mon.size().height as f64) / sf
                                - size.height as f64 / sf
                                - 24.0) as i32;
                            let _ = win.set_position(tauri::LogicalPosition::new(x, y));
                        }
                    }
                }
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
                // 宠物窗口（pet）：直接允许关闭，不进「最小化到托盘」逻辑（否则点 × 只会缩回托盘）
                if window.label() == "pet" {
                    return;
                }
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
            ocr_image,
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
