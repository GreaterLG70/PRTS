; PRTS 客户端安装程序脚本
; 用 Inno Setup 6 编译，生成简体中文正式安装包
; 编译方法：用 Inno Setup Compiler 打开本文件，点"编译"按钮

[Setup]
; ---------- 应用信息 ----------
AppName=PRTS
AppVersion=2.1.0
AppVerName=PRTS 2.1.0
AppPublisher=survoid.top
AppPublisherURL=https://survoid.top
AppSupportURL=https://survoid.top
AppUpdatesURL=https://survoid.top
AppCopyright=Copyright (C) 2026 survoid.top
VersionInfoVersion=2.1.0.0
VersionInfoCompany=survoid.top
VersionInfoProductName=PRTS
VersionInfoProductVersion=2.1.0.0

; ---------- 安装目录与开始菜单 ----------
DefaultDirName={autopf}\PRTS
DefaultGroupName=PRTS
DisableProgramGroupPage=yes
DisableDirPage=no
DisableReadyPage=no

; ---------- 输出 ----------
OutputDir=installer_output
OutputBaseFilename=PRTS_Setup_v2.1
Compression=lzma2
SolidCompression=yes

; ---------- 界面 ----------
WizardStyle=modern
SetupIconFile=prtscl.ico
UninstallDisplayIcon={app}\PRTS.exe
PrivilegesRequired=admin
DisableWelcomePage=no
; 安装向导左下角文字
WizardImageStretch=yes

; ---------- 架构 ----------
ArchitecturesInstallIn64BitMode=x64
ArchitecturesAllowed=x64

[Languages]
; 简体中文（主语言，安装界面默认中文）
Name: "chinesesimp"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
; 英文（备选，用户可在安装时切换）
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
; 桌面快捷方式（可选，默认勾选）
Name: "desktopicon"; Description: "在桌面创建快捷方式"; GroupDescription: "附加选项:"; Flags: checkedonce

[Files]
; PyInstaller 目录模式产物：PRTS.exe + _internal\ 依赖文件夹
; 安装后用户看到的是正式的程序目录（非单文件）
Source: "dist\PRTS\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
; 开始菜单快捷方式
Name: "{group}\PRTS"; Filename: "{app}\PRTS.exe"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"
Name: "{group}\卸载 PRTS"; Filename: "{uninstallexe}"
; 桌面快捷方式（仅当用户勾选时创建）
Name: "{commondesktop}\PRTS"; Filename: "{app}\PRTS.exe"; IconFilename: "{app}\PRTS.exe"; Comment: "PRTS 远程控制工具"; Tasks: desktopicon

[Run]
; 安装完成后可选立即启动
Filename: "{app}\PRTS.exe"; Description: "立即启动 PRTS"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; 卸载时清理日志目录（配置文件保留，避免用户数据丢失）
Type: filesandordirs; Name: "{app}\logs"
