@echo off
REM ============================================================
REM  PRTS 3.0 dev launcher
REM  Sets up Rust + MSVC toolchain, then runs tauri dev
REM  Usage: run dev.bat inside the prts_v3.0 folder
REM  To build installer, change last line to: npm run tauri:build
REM ============================================================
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
call npm install
npm run tauri:dev
