@echo off
chcp 65001 >nul
echo ========================================
echo         PRTS 3.0 打包脚本
echo         （生成 exe 安装程序，要求与 2.0 一致）
echo ========================================
echo.

REM ---------- 设置 Rust + MSVC 工具链（同 dev.bat）----------
setlocal
set RUST_BIN=C:\Users\lenovo\rust_sys\bin
set VS_BIN=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64
set SDK_BIN=C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64
set VS_LIB=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\lib\x64
set SDK_LIB_UM=C:\Program Files (x86)\Windows Kits\10\Lib\10.0.26100.0\um\x64
set SDK_LIB_UCRT=C:\Program Files (x86)\Windows Kits\10\Lib\10.0.26100.0\ucrt\x64
set VS_INC=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\include
set SDK_INC_UM=C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0\um
set SDK_INC_UCRT=C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0\ucrt
set SDK_INC_SHARED=C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0\shared

set "PATH=%RUST_BIN%;%VS_BIN%;%SDK_BIN%;%PATH%"
set "LIB=%VS_LIB%;%SDK_LIB_UM%;%SDK_LIB_UCRT%"
set "INCLUDE=%VS_INC%;%SDK_INC_UM%;%SDK_INC_UCRT%;%SDK_INC_SHARED%"

cd /d E:\output\prts_v3.0

echo [1/3] 安装 / 更新前端依赖...
call npm install
echo      依赖就绪
echo.

REM 如需从零纯净构建，可取消下面两行的注释（会清空 target\release，首次重编较慢）
REM if exist "src-tauri\target\release" rmdir /s /q "src-tauri\target\release" 2>nul

echo [2/3] 编译 release 版本（前端 + Rust）...
npm run tauri:build
if %errorlevel% neq 0 (
    echo.
    echo [失败] 编译出错，请检查上方错误信息
    pause
    exit /b %errorlevel%
)
if not exist "src-tauri\target\release\prts_v3.exe" (
    echo [失败] 未找到 src-tauri\target\release\prts_v3.exe
    pause
    exit /b 1
)
echo      编译成功，产物: %cd%\src-tauri\target\release\prts_v3.exe （安装包内主程序名为 PRTS.exe）
echo.

echo [3/3] 用 Inno Setup 生成安装包...
if where ISCC >nul 2>&1 (
    ISCC PRTS3_Installer.iss
) else (
    set ISCC_X86="C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
    set ISCC_X64="C:\Program Files\Inno Setup 6\ISCC.exe"
    set ISCC_USER="C:\Users\lenovo\AppData\Local\Programs\Inno Setup 6\ISCC.exe"
    if exist %ISCC_X86% (
        %ISCC_X86% PRTS3_Installer.iss
    ) else if exist %ISCC_X64% (
        %ISCC_X64% PRTS3_Installer.iss
    ) else if exist %ISCC_USER% (
        %ISCC_USER% PRTS3_Installer.iss
    ) else (
        echo [提示] 未找到 Inno Setup (ISCC)，请手动用 Inno Setup Compiler 打开 PRTS3_Installer.iss 编译
        echo        生成安装包到 installer_output\PRTS_Setup_v3.0.exe
    )
)
echo.
echo ========================================
echo  完成！安装包位于 installer_output\PRTS_Setup_v3.0.exe
echo ========================================
echo.
pause
