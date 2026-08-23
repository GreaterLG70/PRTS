# PRTS 3.0 — 新电脑迁移与启动指南

> 适用场景：刚装好 Windows / 换了一台电脑 / 项目代码从 Gitee 拉下来后跑不起来。

---

## ⚠️ 重要：这是桌面应用，不是网页

PRTS 3.0 是一个 **Tauri 原生桌面程序**（Rust + React 打包出来的 `.exe`），
**不要在浏览器访问 `http://localhost:5173/`**。那个端口是开发模式下 Vite 的临时地址，
只有运行 `dev.bat` / `build.bat` 时才会有，本机没有任何东西在监听时就显示截图里的"拒绝连接"。

✅ 正确启动方式：**双击 `PRTS.exe`**（安装包安装后从开始菜单启动），或者开发模式下双击 `dev.bat`。

---

## 三种使用场景

### 场景 A：只想用 PRTS，不需要改代码

最简单，从 Gitee 发行版下载 `PRTS_Setup_v3.x.x.exe`，双击安装即可。
**完全无需任何开发工具链（Node / Rust / MSVC 都不需要）。**

### 场景 B：自己编译出安装包

在任意 Windows 电脑上准备好下面 3 件套，然后双击 `build.bat`，会自动生成 `installer_output\PRTS_Setup_v3.x.x.exe`：

| 工具 | 下载 | 备注 |
|---|---|---|
| Node.js ≥ 18 | https://nodejs.org/zh-cn/ | 勾选 "Add to PATH" |
| Rust (stable-msvc) | https://rustup.rs | 安装后执行 `rustup default stable-msvc` |
| VS Build Tools 2022 | https://aka.ms/vs/17/release/vs_BuildTools.exe | 安装时勾选 **"使用 C++ 的桌面开发"**（自动包含 Windows SDK） |

3 件套齐了之后：
```cmd
git clone https://gitee.com/smooge/prts.git
cd prts
build.bat
```
等待 3-10 分钟（首次要拉一堆 Rust crate），完成后安装包在 `installer_output\` 目录。

### 场景 C：开发模式热重载

准备上面的 3 件套，然后：
```cmd
git clone https://gitee.com/smooge/prts.git
cd prts
dev.bat
```

`dev.bat` 会自动扫描工具链，启动后弹出 PRTS 原生窗口，编辑 `src/` 下的文件会自动热重载。

---

## 故障排查

### 报错 "localhost 拒绝连接"

**99% 是因为你在浏览器里手动输入了 `localhost:5173`。**
Tauri 是桌面应用，Vite 那个端口只在 `dev.bat` / `build.bat` 启动期间短暂监听外部访问，
正常情况下你应该看到 PRTS.exe 弹出的原生窗口，而不是浏览器。

### `dev.bat` 报错 "未找到 Rust"

打开 PowerShell：
```powershell
irm https://win.rustup.rs/x86_64 | iex
rustup default stable-msvc
```
然后新开一次终端再跑 `dev.bat`。

### `dev.bat` 报错 "未找到 MSVC Build Tools"

重新打开 Visual Studio Installer：
- 修改 → 工作负载 → 勾选 **"使用 C++ 的桌面开发"**
- 右侧详情里 **"Windows 11 SDK"** 或 **"Windows 10 SDK"** 至少勾一个
- 点修改安装

### `dev.bat` 报错 "未找到 Windows SDK"

同上，在 VS Installer 里勾选 Windows SDK。

### `build.bat` 报错 "未找到 Inno Setup"

下载安装：https://jrsoftware.org/isdl.php （选 `innosetup-6.x.x.exe`）。
或者跳过 Inno Setup，`build.bat` 仍会编译出 `src-tauri\target\release\prts_v3.exe`（已可用，只是没有图形安装向导）。

---

## 路径约定（开发时）

PRTS 3.0 不再依赖任何绝对路径，迁移电脑后只要：

1. 系统装了 Node / Rust / MSVC 之一即可（`dev.bat` / `build.bat` 会自动扫描）
2. 项目代码能放到任意目录（脚本用 `%~dp0` 自动定位当前目录）

老版本 `dev.bat` 中写死的 `C:\Users\lenovo\rust_sys\bin` 和 `E:\output\prts_v3.0` 已废弃，新版脚本已完全去除。
