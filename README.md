# SVRD 3.2.0

S.V.R.D. 远程控制与系统管理桌面工具（Survival Void Resistance Directive），附带排班表协作；界面采用深炭 / 混凝土双极与信号黄的「瑞士工业精密」风格。基于 **Tauri 2 + React 19 + Rust**，体积小、启动快、体验现代。

~~SVRD Ω（内部管理版）：~~ 权限等级不足

## 功能概览

### 系统管理
- **远程控制**：WebSocket 连接服务端，绑定本机后接收关机/延时关机等指令
- **系统工具**：定时关机/重启/休眠/锁屏、DNS 清理、进程监控、系统信息、网络统计
- **垃圾清理**：逐目录授权 + 透明统计 + 真实进度条（Tauri 事件驱动）

### 排班表（3.0 新增）
- **手动批量排班**：月历笔刷（白班/夜班/休息/请假/擦除），按住拖拽连续刷格，按月管理
- **图片识别排班**：本地 PaddleOCR-json 离线 OCR（无需 API key、不占服务器），识别后勾选自己的行一键导入
- **家庭共享**：4 人家庭、邀请码加入、成员互看排班；月历默认以**成员颜色拼盘**展示每天谁在上班（排完班即时刷新），点成员「看排班」切换单人视图，每人可自定义颜色
- **数据安全**：按用户隔离，排班仅同家庭成员可见

### 个性化
- **桌面宠物鲸鱼**：右下角常驻，点击切换 DeepSeek 余额气泡，双击刷新，右键菜单关闭，可拖动
- **DeepSeek 余额/用量卡片**：启动自动查询 + 5 分钟刷新 + 低余额预警
- **个人中心**：头像（跟随账号，换设备同步）、昵称、QQ、手机、简介，记住密码与自动登录（token 30 天 + 静默重登兜底）

### 体验
- **静默更新**：启动时自动检查，有新版弹窗询问，免管理员一键原地更新
- **工具页卡片式导航**：工具 > 系统工具 / 排班表
- **无边框圆角窗口** + 自定义标题栏，玻璃拟态视觉，亮/暗主题切换
- **单实例防护**：避免多开多托盘

## 下载

| 渠道 | 内容 |
|---|---|
| [GitHub Releases](https://github.com/GreaterLG70/PRTS/releases) | 完整安装包（含 OCR 引擎 + WebView2 运行时，离线装完即用） |
| [Gitee Releases](https://gitee.com/smooge/prts/releases) | 便携版 zip（3.0.11 起内置 OCR 引擎，解压即用）+ 源码包 |

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面框架 | Tauri 2.11.5 |
| 前端 | React 19 + TypeScript + Vite + Tailwind v4 + Zustand |
| 后端 | Rust（sysinfo / reqwest / tokio / base64） |
| OCR | PaddleOCR-json v1.4.1（Umi-OCR 内核，本地离线） |
| 服务端 | Python + aiomysql + MySQL（私有部署，不入库） |
| 打包 | Inno Setup（当前用户安装，免管理员） |

## 目录结构

```
prts/
├── src/                  # React 前端源码
│   ├── pages/            # 各功能页面（Overview/Network/Tools/Shift/...）
│   ├── components/       # 通用组件（含 PetFish 桌面宠物）
│   ├── lib/              # rust.ts(后端封装) / ws.ts(WebSocket) / dsBalance.ts
│   └── store.ts          # Zustand 状态库
├── src-tauri/            # Rust 后端
│   ├── src/main.rs       # 所有 Tauri 命令（含 ocr_image）
│   ├── Cargo.toml
│   └── tauri.conf.json
├── PaddleOCR-json/       # OCR 引擎（不入库，随安装包分发）
├── resources/images/     # 品牌图片资源(可替换)
├── config.example.ini    # 配置文件脱敏模板
├── update.json           # 版本更新清单(上线用)
├── SVRD3_Installer.iss   # Inno Setup 安装脚本（含引擎/运行时打包）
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

> 打包需要 Rust 工具链 + MSVC Build Tools + Inno Setup 6；安装包打包前需将 `PaddleOCR-json/` 引擎目录放到仓库根。

## 配置

安装目录下的 `config.ini`（不入库，见 `config.example.ini` 模板）：

```ini
[server]
server_url = ws://your-server-ip:8765

[app]
app_name = SVRD
log_level = info

[update]
update_url = https://your-domain/update.json
```

## 更新机制

- 客户端启动时静默拉取 `update_url` 指向的 `update.json`
- 比对语义化版本号，有新版才弹窗询问
- 用户点"更新"后，后台下载安装包并静默原地安装（免 UAC）
- `update.json` 托管在 web 根目录（低延迟），安装包托管在 GitHub Releases

## 发新版本

1. 改 `tauri.conf.json` 和 `src-tauri/Cargo.toml` 的 `version`（两处都要）
2. 跑 `build.bat` 生成安装包
3. GitHub Release 上传安装包；Gitee Release 上传便携版 + 源码包
4. 更新 `update.json` 的 `version` 和 `installer_url`，传到 web 根目录

## 版本历史

见 [更新日志.txt](更新日志.txt)。

## License

仅为我搭了底层之后 AI 接手后的版本

私有项目。
