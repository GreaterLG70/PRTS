# PRTS 远程控制工具

> 一个轻量级 Windows 远程控制客户端，支持远程关机、系统管理、网络诊断等功能。

## 最新版本更新 (v2.1.0)

### 新增功能

- **系统信息**：实时查看 CPU、内存、磁盘使用率，带可视化进度条
- **电源管理**：重启、休眠、锁屏、关机，带二次确认防误操作
- **网络诊断**：本机 IP 查看、网络接口列表、Ping 测试、DNS 缓存刷新
- **菜单栏重构**：去掉与主界面重复的功能，重新设计为「系统管理 / 实用工具 / 帮助」三个菜单
- **UI 美化**：菜单栏 QSS 样式（圆角、hover 效果、分隔线）

### 功能列表

| 功能 | 说明 |
|------|------|
| 远程关机 | 网页端/小爱同学远程触发，30 秒倒计时可取消 |
| 系统信息 | CPU/内存/磁盘使用率、开机时间、主机名 |
| 电源管理 | 重启/休眠/锁屏/关机 |
| 网络诊断 | IP 查看、Ping 测试、DNS 刷新 |
| 清理临时文件 | 一键清理 Windows 临时目录 |
| 定时关机 | 自定义分钟数定时关机，可取消 |
| UID 绑定 | 每台电脑唯一标识，绑定账号后可远程控制 |

### 界面预览

客户端基于 PyQt5 开发，采用毛玻璃卡片式 UI 设计。

## 技术栈

- Python 3.6+
- PyQt5（GUI 界面）
- websocket-client（与服务端通信）
- psutil（系统信息采集）

## 快速开始

### 安装

1. 下载 `PRTS_Setup_v2.1.exe` 安装包
2. 双击运行，选择安装位置
3. 安装完成后启动 PRTS

### 使用

1. 启动 PRTS，使用账号密码登录
2. 登录后自动连接服务端，状态栏显示「已连接」
3. 在网页端绑定本机 UID（客户端菜单 → 实用工具 → 查看 UID）
4. 网页端即可远程控制这台电脑

### 开发者构建

```bat
# 创建虚拟环境
python -m venv .venv
.venv\Scripts\activate

# 安装依赖
pip install -r requirements.txt
pip install pyinstaller

# 打包（目录模式）
build.bat

# 生成安装包（需安装 Inno Setup 6）
# 用 Inno Setup 打开 PRTS_Installer.iss 编译
```

## 项目结构

```
prts_cleanup/
├── main.py              # 程序入口
├── login_window.py      # 登录窗口
├── main_window.py       # 主窗口 + 菜单栏
├── websocket_client.py  # WebSocket 客户端
├── system_tools.py      # 系统工具（信息/电源/网络）
├── utils.py             # 工具函数
├── PRTS.spec            # PyInstaller 打包配置
├── PRTS_Installer.iss   # Inno Setup 安装包脚本
├── build.bat            # 一键打包脚本
├── requirements.txt     # Python 依赖
├── prtscl.ico           # 程序图标
└── prts.png             # 背景图片
```

## 服务端

服务端代码（prts-websocket）需单独部署，基于 Python asyncio + websockets + MySQL。

## 相关链接

- 官网：[survoid.top](https://survoid.top)
- Gitee：[gitee.com/smooge/prts](https://gitee.com/smooge/prts)

## License

MIT License
