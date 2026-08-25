; PRTS 自动更新专用「增量」安装程序
; 与 PRTS3_Installer.iss 同 AppId(=PRTS3)，因此可被 /VERYSILENT 原地升级已有安装。
; 关键差异：不包含自带的 WebView2 固定版运行时（约数百 MB）——因为走自动更新的用户
; 必然已经通过完整安装包装过 WebView2（位于 {app}\webview2-runtime），无需重复下载。
; 这样更新包从 ~255MB 降到约 20-30MB，在服务器出口带宽受限(≈380KB/s)时也能在 1 分钟内完成。

[Setup]
; ---------- 应用信息（与完整安装包保持一致，确保原地升级识别为同一应用） ----------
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
OutputBaseFilename=PRTS_Update_v3.0.9
Compression=lzma2
SolidCompression=yes

; ---------- 界面 ----------
WizardStyle=modern
SetupIconFile=src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\PRTS.exe
PrivilegesRequired=lowest
DisableWelcomePage=yes
UsedUserAreasWarning=no
WizardImageStretch=yes

; ---------- 架构 ----------
ArchitecturesInstallIn64BitMode=x64os
ArchitecturesAllowed=x64os

[Languages]
Name: "chinesesimp"; MessagesFile: "ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "在桌面创建快捷方式"; GroupDescription: "附加选项:"; Flags: checkedonce

[Files]
; Tauri release 产物：单一自包含 exe（依赖已编入 exe 内部）
Source: "src-tauri\target\release\prts_v3.exe"; DestDir: "{app}"; DestName: "PRTS.exe"; Flags: ignoreversion
; 配置文件（与 exe 同目录，用户可自定义服务器地址等；更新时覆盖为最新默认）
Source: "config.ini"; DestDir: "{app}"; Flags: ignoreversion
Source: "README.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "更新日志.txt"; DestDir: "{app}"; Flags: ignoreversion
; 品牌图片资源文件夹
Source: "resources\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs createallsubdirs
; 前端 dist（Tauri 启动时读取 frontendDist="dist" 加载 index.html）
Source: "dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
; 注意：此处【不含】webview2-runtime —— 沿用已有安装目录下的那份，避免重复下载数百 MB。

[Dirs]
Name: "{app}\logs"

[Icons]
Name: "{group}\PRTS"; Filename: "{app}\PRTS.exe"; WorkingDir: "{app}"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"
Name: "{group}\卸载 PRTS"; Filename: "{uninstallexe}"
Name: "{commondesktop}\PRTS"; Filename: "{app}\PRTS.exe"; WorkingDir: "{app}"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"; Tasks: desktopicon

[Run]
; 静默更新完成后自动拉起新版本（去掉 skipifsilent，使 /VERYSILENT 下也会执行）。
; 这是自动更新「装完自动重启」的可靠实现：PRTS 自身已退出并释放 exe 句柄，
; Inno 装完直接启动新 exe，不依赖 /RESTARTAPPLICATIONS（它只对 Inno 关闭过的进程生效）。
Filename: "{app}\PRTS.exe"; Description: "立即启动 PRTS"; Flags: nowait postinstall

[UninstallDelete]
; 卸载时清理运行时日志与内置资源（配置文件、说明文档保留，避免丢失用户设置）
Type: filesandordirs; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\resources"
; 注意：webview2-runtime 由首次完整安装包写入，本更新包不管理其卸载，保留原样。
