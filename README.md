# PRTS 3.0.1

远程控制与系统管理桌面工具。从 2.x 的 PyQt5 单体架构迁移到 **Tauri 2 + React 19 + Rust**,体积更小、启动更快、体验更现代。

## 功能概览

- **远程控制**:WebSocket 连接服务端,绑定本机后接收关机/延时关机等指令
- **系统工具**:定时关机/重启/休眠/锁屏、DNS 清理、进程监控、系统信息、网络统计
- **垃圾清理**:逐目录授权 + 透明统计 + 真实进度条(Tauri 事件驱动)
- **个人中心**:头像、昵称、QQ、手机、简介,支持记住密码与自动登录
- **静默更新**:启动时自动检查,有新版弹窗询问,用户本地免管理员一键原地更新
- **单实例防护**:避免多开多托盘
- **无边框圆角窗口** + 自定义标题栏,玻璃拟态视觉,支持亮/暗主题切换

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面框架 | Tauri 2.11.5 |
| 前端 | React 19 + TypeScript + Vite + Tailwind v4 + Zustand |
| 后端 | Rust(sysinfo / reqwest / tokio) |
| 打包 | Inno Setup(当前用户安装,免管理员) |

## 目录结构

```
prts_v3.0/
├── src/                  # React 前端源码
│   ├── pages/            # 各功能页面
│   ├── components/       # 通用组件
│   ├── lib/              # rust.ts(后端封装) / ws.ts(WebSocket)
│   └── store.ts          # Zustand 状态库
├── src-tauri/            # Rust 后端
│   ├── src/main.rs       # 所有 Tauri 命令
│   ├── Cargo.toml
│   └── tauri.conf.json
├── resources/images/     # 品牌图片资源(可替换)
├── config.example.ini    # 配置文件脱敏模板
├── update.json           # 版本更新清单(上线用)
├── PRTS3_Installer.iss   # Inno Setup 安装脚本
└── build.bat             # 一键打包脚本
```

## 开发

```bash
# 安装依赖
npm install

# 开发模式(热重载)
npm run tauri:dev

# 打包 release(npm run tauri:build + ISCC 生成安装包)
build.bat
```

> 打包需要 Rust 工具链 + MSVC Build Tools + Inno Setup 6。

## 配置

安装目录下的 `config.ini`(不入库,见 `config.example.ini` 模板):

```ini
[server]
server_url = ws://your-server-ip:8765

[app]
app_name = PRTS
log_level = info

[update]
update_url = https://your-domain/update.json
```

## 更新机制

- 客户端启动时静默拉取 `update_url` 指向的 `update.json`
- 比对语义化版本号,有新版才弹窗询问
- 用户点"更新"后,后台下载安装包并静默原地安装(免 UAC)
- `update.json` 托管在 web 根目录(低延迟),安装包托管在 Gitee 发行版(CDN 扛流量)

## 发新版本

1. 改 `tauri.conf.json` 和 `src-tauri/Cargo.toml` 的 `version`(两处都要)
2. 跑 `build.bat` 生成安装包
3. Gitee 创建发行版并上传安装包附件
4. 更新 `update.json` 的 `version` 和 `installer_url`,传到 web 根目录

## 分支说明

- `main`:2.x 时代 Python 代码(历史保留)
- `v3`:3.x Tauri + React + Rust 重构版(当前主线)

## 版本历史

见 [更新日志.txt](更新日志.txt)。

## License

仅为我搭了底层之后AI接手后的版本，如果有任何问题都不是我的问题，骂GLM5.2即可，别压力我

私有项目。
