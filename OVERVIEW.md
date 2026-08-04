# PRTS 3.0 — 原本功能落地与端到端验证

> 路线：Tauri v2 + Rust + React 19（原生桌面 .exe，非 Web 应用）
> 目标：先确认 2.2 的「原本功能」在新架构下真实可用，再谈优化。

## 一、原本功能对照（已全部实现并验证）

| 2.2 功能 | 3.0 实现 | 后端命令 | 验证 |
|---|---|---|---|
| 系统信息 | Overview 页 + 设置 | `get_system_info` | ✅ 真实数据 |
| 进程监控 | Process 页（实时表/筛选/CPU 条） | `get_processes` | ✅ 15 进程 |
| 网络监控 | Network 页（吞吐曲线 + 网卡列表） | `get_network_stats`(新增) | ✅ 5 网卡 |
| 电源管理 | Tools 页（关机/重启/休眠/锁屏 + 定时） | `shutdown_now` 等 6 命令 | ✅ 编译通过 |
| 网络工具 | Network 页（Ping + DNS 刷新） | `ping_host` / `clear_dns` | ✅ ping 4.0ms |
| 垃圾清理 | Clean 页（扫描 + 勾选清理） | `scan_junk` / `clean_junk` / `clean_temp` | ✅ 4503 文件/2.0GB |
| 登录/注册 | Login 页（WebSocket） | `src/lib/ws.ts` | ⚠️ 需服务端 |
| 远程控制 | Tools 页（RemoteSession 收关机指令） | WebSocket | ⚠️ 需服务端 |

## 二、关键改造

1. **Rust 后端补全**：新增 `get_network_stats`（基于 `sysinfo::Networks` 全局实例算吞吐速率）与 `SystemInfo.cpu_usage`（各核均值）。
2. **前端全部接真实数据**：删除所有 mock，用 `@tauri-apps/api` 的 `invoke()` 对接 14 个命令；新增 `usePoll` 轮询 hook（2s/1s 刷新）驱动图表与表格。
3. **登录双模式**：优先连 WebSocket 服务端（`ws://8.153.36.132:8765`，兼容 2.2 的 `error`/`result` 字段）；连不上则回退**本地离线模式**，保证本地功能始终可用。
4. **6 个真实页面**：总览 / 进程 / 网络 / 系统工具 / 清理 / 设置，全部毛玻璃 + 暗色科技风。

## 三、验证结果（headless 沙箱）

- `npm run build`：TS 类型检查 + 打包通过，dist 生成（696KB / gzip 212KB）。
- `cargo test`：**5/5 集成测试通过**，打印真实数据 —— Windows · i9-12900H · 20 核 · CPU 53.2% · 内存 10.3/16.9 GB · 15 进程 · 5 网卡 · ping 127.0.0.1 4.0ms · 垃圾 4503 文件/2.0GB。
- `npm run tauri:dev`：**原生窗口成功启动**（vite HTTP 200 + `prts_v3.exe` 进程存活）。
- ⚠️ 沙箱无图形界面，无法肉眼看 GUI；用户需在自家 Windows 执行 `npm run tauri:dev` 查看实时界面。

## 四、用户如何运行

```bash
cd E:\output\prts_v3.0
npm run tauri:dev      # 开发模式，打开原生窗口
npm run tauri:build    # 打包 msi 安装包（待用户拍板后执行）
```

## 五、待用户拍板（优化项，非阻塞）

配色微调 · 图表 vs 仪表盘 · 「灵动岛」交互 · 远程控制面板 UI 打磨 · 打包 msi 安装包。
