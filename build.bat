@echo off
REM ============================================================
REM  PRTS 3.0 build script — portable edition
REM  自动扫描 Rust / MSVC / Windows SDK + Inno Setup,生成安装包。
REM ============================================================
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

cd /d "%~dp0"

echo ============================================================
echo        PRTS 3.0  打包脚本 (portable)
echo ============================================================
echo.

REM ---------- 0. Node.js 检查 ----------
where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 npm。请先安装 Node.js: https://nodejs.org/zh-cn/
    pause & exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo [OK] Node.js  %%v
echo.

REM ---------- 1. Rust 工具链扫描 ----------
echo [1/5] 扫描 Rust 工具链...
set "RUST_BIN="
for /f "delims=" %%p in ('where cargo 2^>nul') do (
    set "RUST_BIN=%%~dp" & goto :rust_found
)
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "RUST_BIN=%USERPROFILE%\.cargo\bin\"
:rust_found
if "%RUST_BIN%"=="" (
    echo [错误] 未找到 Rust。请先安装: https://rustup.rs
    echo         安装命令: rustup default stable-msvc
    pause & exit /b 1
)
for /f "delims=" %%v in ('"%RUST_BIN%rustc.exe" --version') do echo [OK] Rust  %%v

REM ---------- 2. MSVC 扫描 ----------
echo [2/5] 扫描 MSVC Build Tools...
set "VCVARS="
for %%D in (
    "C:\Program Files (x86)\Microsoft Visual Studio"
    "C:\Program Files\Microsoft Visual Studio"
) do (
    if exist %%D (
        for /f "delims=" %%E in ('dir /ad /b /s %%D\VC\Auxiliary\Build\vcvars64.bat 2^>nul') do (
            set "VCVARS=%%E" & goto :vc_found
        )
    )
)
:vc_found
if "%VCVARS%"=="" (
    echo [错误] 未找到 MSVC Build Tools。请先安装 VS Build Tools 2022。
    echo         https://aka.ms/vs/17/release/vs_BuildTools.exe
    pause & exit /b 1
)
echo [OK] MSVC  %VCVARS%

REM ---------- 3. Windows SDK 扫描 ----------
echo [3/5] 扫描 Windows SDK...
set "SDK_VER="
if exist "C:\Program Files (x86)\Windows Kits\10\Lib" (
    for /f "delims=" %%S in ('dir /ad /b "C:\Program Files (x86)\Windows Kits\10\Lib" 2^>nul') do (
        if "!SDK_VER!"=="" set "SDK_VER=%%S"
    )
)
if "%SDK_VER%"=="" (
    echo [错误] 未找到 Windows SDK。请在 VS Installer 中勾选 ^"Windows SDK^"。
    pause & exit /b 1
)
echo [OK] SDK   10.0.%SDK_VER%

REM ---------- 4. 编译 release ----------
echo.
echo [4/5] 编译 release 版本 (前端 + Rust)...
call "%VCVARS%" >nul 2>&1
set "PATH=%RUST_BIN%;%PATH%"

if not exist "node_modules" call npm install
if errorlevel 1 ( echo [错误] npm install 失败 & pause & exit /b 1 )

call npm run tauri:build
if errorlevel 1 (
    echo [失败] tauri:build 出错,请检查上方错误信息
    pause & exit /b %errorlevel%
)
if not exist "src-tauri\target\release\prts_v3.exe" (
    echo [失败] 未找到 src-tauri\target\release\prts_v3.exe
    pause & exit /b 1
)
echo      编译成功: src-tauri\target\release\prts_v3.exe
echo.

REM ---------- 5. 调用 Inno Setup 制作安装包 ----------
echo [5/5] 用 Inno Setup 制作安装包...
set "ISCC_EXE="
if not "%ISCC%"=="" set "ISCC_EXE=%ISCC%"
if "%ISCC_EXE%"=="" (
    where ISCC >nul 2>&1 && for /f "delims=" %%P in ('where ISCC') do set "ISCC_EXE=%%P"
)
if "%ISCC_EXE%"=="" (
    for %%P in (
        "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
        "C:\Program Files\Inno Setup 6\ISCC.exe"
        "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
    ) do (
        if exist %%P set "ISCC_EXE=%%~P"
    )
)
if "%ISCC_EXE%"=="" (
    echo [提示] 未找到 Inno Setup,可手动打开 PRTS3_Installer.iss 编译。
    echo        下载 Inno Setup 6: https://jrsoftware.org/isdl.php
    goto :done
)
"%ISCC_EXE%" PRTS3_Installer.iss
if errorlevel 1 (
    echo [失败] Inno Setup 编译出错
    pause & exit /b 1
)

:done
echo.
echo ============================================================
echo  完成!安装包位于 installer_output\PRTS_Setup_v3.x.x.exe
echo  把这个 .exe 拷到任何 Windows 电脑上双击即可安装运行,
echo  安装后从开始菜单启动 "PRTS",完全不依赖本地工具链。
echo ============================================================
echo.
pause
endlocal
