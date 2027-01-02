@echo off
REM ============================================================
REM  SVRD 3.0 dev launcher — portable edition
REM  自动扫描 Rust / MSVC / Windows SDK,适用于任意新电脑。
REM  Usage: 在 prts_v3.0 根目录下双击运行即可。
REM ============================================================
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

cd /d "%~dp0"

echo ============================================================
echo        SVRD 3.0  开发模式启动器 (portable)
echo ============================================================
echo.

REM ---------- 0. Node.js 检查 ----------
where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js。
    echo         下载: https://nodejs.org/zh-cn/ ^>= 18
    pause & exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo [OK] Node.js %%v
where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] npm 未找到,请重新安装 Node.js。
    pause & exit /b 1
)
echo.

REM ---------- 1. Rust 工具链扫描 ----------
echo [1/4] 扫描 Rust 工具链...
set "RUST_BIN="
for /f "delims=" %%p in ('where cargo 2^>nul') do (
    set "RUST_BIN=%%~dp"
    goto :rust_found
)
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "RUST_BIN=%USERPROFILE%\.cargo\bin\"
if exist "C:\Users\%USERNAME%\.cargo\bin\cargo.exe" set "RUST_BIN=C:\Users\%USERNAME%\.cargo\bin\"

:rust_found
if "%RUST_BIN%"=="" (
    echo [错误] 未找到 Rust。
    echo         下载 rustup-init.exe: https://rustup.rs
    echo         安装后请运行 ^"rustup default stable-msvc^"
    pause & exit /b 1
)
for /f "delims=" %%v in ('"%RUST_BIN%rustc.exe" --version') do echo [OK] Rust  %%v ^(位于 %RUST_BIN%^)
echo.

REM ---------- 2. MSVC Build Tools 扫描 ----------
echo [2/4] 扫描 MSVC Build Tools...
set "VCVARS="
REM 优先扫描常见安装位置
for %%D in (
    "C:\Program Files (x86)\Microsoft Visual Studio"
    "C:\Program Files\Microsoft Visual Studio"
) do (
    if exist %%D (
        for /f "delims=" %%E in ('dir /ad /b /s %%D\VC\Auxiliary\Build\vcvars64.bat 2^>nul') do (
            set "VCVARS=%%E"
            goto :vc_found
        )
    )
)

:vc_found
if "%VCVARS%"=="" (
    echo [错误] 未找到 MSVC Build Tools ^(vcvars64.bat^)。
    echo         下载 Build Tools 2022: https://aka.ms/vs/17/release/vs_BuildTools.exe
    echo         安装时勾选 ^"使用 C++ 的桌面开发^" 工作负载。
    pause & exit /b 1
)
echo [OK] MSVC  %VCVARS%
echo.

REM ---------- 3. Windows SDK 扫描 ----------
echo [3/4] 扫描 Windows SDK...
set "SDK_VER="
if exist "C:\Program Files (x86)\Windows Kits\10\Lib" (
    for /f "delims=" %%S in ('dir /ad /b "C:\Program Files (x86)\Windows Kits\10\Lib" 2^>nul') do (
        REM 取版本号最大的
        if "!SDK_VER!"=="" set "SDK_VER=%%S"
    )
)
if "%SDK_VER%"=="" (
    echo [错误] 未找到 Windows SDK。
    echo         在 Visual Studio Installer 中勾选 ^"Windows 11 SDK^" 或 ^"Windows 10 SDK^"。
    pause & exit /b 1
)
echo [OK] SDK   10.0.%SDK_VER%
echo.

REM ---------- 4. 启动 Vite + Tauri dev ----------
echo [4/4] 启动开发服务 (Vite + Tauri)...
echo.

REM 通过 vcvars64.bat 注入完整 MSVC 环境,然后启动 tauri dev
REM 用 /K 防止环境丢失;但实际只需把 PATH/LIB/INCLUDE 捞过来即可
call "%VCVARS%" >nul 2>&1
if errorlevel 1 (
    echo [错误] vcvars64.bat 执行失败: %VCVARS%
    pause & exit /b 1
)

REM 把 PATH 内的 rust 路径置顶
set "PATH=%RUST_BIN%;%PATH%"

REM 安装前端依赖(如已有 node_modules 则很快)
if not exist "node_modules" call npm install
if errorlevel 1 ( echo [错误] npm install 失败 & pause & exit /b 1 )

echo 提示: 首次编译会下载并构建大量 Rust crate,需要数分钟时间。
echo       编译完成后会弹出 SVRD 原生窗口,不要在浏览器访问 localhost:5173!
echo.
npm run tauri:dev
endlocal
