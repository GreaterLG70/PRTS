; PRTS 3.0 客户端安装程序脚本
; 与 2.0 保持一致的打包要求：生成简体中文 exe 安装程序，
; 支持选择安装路径、可选桌面快捷方式、写入开始菜单，
; 安装目录内含 主程序 exe + 配置文件(config.ini) + 资源(resources\images) + 说明文档 + logs 目录。
; 编译方法：运行 build.bat（自动调用 ISCC），或用 Inno Setup Compiler 打开本文件点"编译"。

[Setup]
; ---------- 应用信息 ----------
AppName=PRTS
AppId=PRTS3
AppVersion=3.0.9
AppVerName=PRTS 3.0.9
AppPublisher=牧歌
AppPublisherURL=https://survoid.top
AppSupportURL=https://survoid.top
AppUpdatesURL=https://survoid.top
AppCopyright=Copyright (C) 2026 牧歌
VersionInfoVersion=3.0.9.0
VersionInfoCompany=survoid.top
VersionInfoProductName=PRTS
VersionInfoProductVersion=3.0.9.0

; ---------- 安装目录与开始菜单 ----------
DefaultDirName={localappdata}\PRTS
DefaultGroupName=PRTS
DisableProgramGroupPage=yes
DisableDirPage=no
DisableReadyPage=no

; ---------- 输出 ----------
OutputDir=installer_output
OutputBaseFilename=PRTS_Setup_v3.0.9
Compression=lzma2
SolidCompression=yes

; ---------- 界面 ----------
WizardStyle=modern
SetupIconFile=src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\PRTS.exe
PrivilegesRequired=lowest
DisableWelcomePage=no
; 当前用户安装（无需管理员权限）；使用 AppData 用户区时屏蔽 Inno 编译警告
UsedUserAreasWarning=no
; 安装向导左下角文字
WizardImageStretch=yes

; ---------- 架构 ----------
ArchitecturesInstallIn64BitMode=x64os
ArchitecturesAllowed=x64os

[Languages]
; 简体中文（主语言，安装界面默认中文）
Name: "chinesesimp"; MessagesFile: "ChineseSimplified.isl"
; 英文（备选，用户可在安装时切换）
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
; 桌面快捷方式（可选，默认勾选）
Name: "desktopicon"; Description: "在桌面创建快捷方式"; GroupDescription: "附加选项:"; Flags: checkedonce

[Files]
; Tauri release 产物：单一自包含 exe（依赖已编入 exe 内部，
; 不依赖同目录其他文件）。安装后用户看到的是正式的目录结构。
; 注意：Tauri 2 产物二进制名取 Cargo crate 名 = prts_v3.exe；
; 这里用 DestName 让安装后主程序名为 PRTS.exe（与 2.0 一致、命名更整洁）
Source: "src-tauri\target\release\prts_v3.exe"; DestDir: "{app}"; DestName: "PRTS.exe"; Flags: ignoreversion
; gnu 便携版 exe 运行需要 WebView2Loader.dll（MSVC 版静态链接不需要，多打一份无害）
Source: "src-tauri\target\release\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion

; 配置文件（与 exe 同目录，用户可自定义服务器地址等；卸载时保留，避免丢失设置）
Source: "config.ini"; DestDir: "{app}"; Flags: ignoreversion
; 说明文档（安装目录更完整、易读）
Source: "README.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "更新日志.txt"; DestDir: "{app}"; Flags: ignoreversion
; 品牌图片资源文件夹（程序「关于」页真实读取并展示；卸载时随程序移除）
Source: "resources\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs createallsubdirs
; 自包含 WebView2 固定版运行时（与 exe 同目录）。程序启动时会把 WEBVIEW2_BROWSER_EXE_FOLDER
; 指向此目录，强制使用自带运行时而非系统那份——使精简版/盗版 Windows（系统无 WebView2）也能渲染界面。
Source: "src-tauri\webview2-runtime\*"; DestDir: "{app}\webview2-runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

; 前端 dist（Tauri 启动时读取 frontendDist="dist" 加载 index.html，相对 exe 目录即 {app}\dist）。
; 重要：必须打入安装包！否则 Tauri 找不到前端资源会直接空白/失败（devUrl 已移除，不再静默回退 localhost）。
Source: "dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs

; PaddleOCR-json 本地 OCR 引擎（排班表图片识别用，~300MB 解压后）。
; 程序按「exe 同目录下 PaddleOCR-json\PaddleOCR-json.exe」查找，缺失时该功能提示引擎缺失、其余功能不受影响。
Source: "PaddleOCR-json\*"; DestDir: "{app}\PaddleOCR-json"; Flags: ignoreversion recursesubdirs createallsubdirs

[Dirs]
; 日志目录（安装时预先创建，运行时由程序写入日志，卸载时一并清理）
Name: "{app}\logs"

[Icons]
; 开始菜单快捷方式（WorkingDir={app} 保证启动目录即安装目录，frontendDist="dist" 能正确解析到 {app}\dist）
Name: "{group}\PRTS"; Filename: "{app}\PRTS.exe"; WorkingDir: "{app}"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"
Name: "{group}\卸载 PRTS"; Filename: "{uninstallexe}"
; 桌面快捷方式（仅当用户勾选时创建）
Name: "{commondesktop}\PRTS"; Filename: "{app}\PRTS.exe"; WorkingDir: "{app}"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"; Tasks: desktopicon

[Run]
; 安装完成后可选立即启动
Filename: "{app}\PRTS.exe"; Description: "立即启动 PRTS"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; 卸载时清理运行时日志与内置资源（配置文件、说明文档保留，避免丢失用户设置）
Type: filesandordirs; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\resources"
; 卸载时一并移除自包含的 WebView2 运行时（约数百 MB），避免残留
Type: filesandordirs; Name: "{app}\webview2-runtime"
; 卸载时一并移除本地 OCR 引擎
Type: filesandordirs; Name: "{app}\PaddleOCR-json"
; 注意：dist 是运行时必需资源（前端 bundle），卸载时不应删除，避免下次升级时丢失
