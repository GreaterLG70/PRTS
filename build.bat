@echo off
chcp 65001 >nul
echo ========================================
echo         PRTS 项目自动打包脚本
echo ========================================
echo.

REM 检查虚拟环境
if not exist ".venv\Scripts\python.exe" (
    echo [错误] 未找到虚拟环境，请先创建并安装依赖！
    pause
    exit /b 1
)

REM 激活虚拟环境
call .venv\Scripts\activate.bat

REM 检查资源文件
set ADD_DATA=
set ICON_PARAM=
if exist "prts.png" (
    set "ADD_DATA=--add-data "prts.png;.""
) else (
    echo [警告] 缺少 prts.png
)
if exist "prtscl.ico" (
    set "ICON_PARAM=--icon=prtscl.ico"
    set "ADD_DATA=%ADD_DATA% --add-data "prtscl.ico;.""
) else (
    echo [警告] 缺少 prtscl.ico
)

echo.
echo [1/3] 清理旧的构建文件...
rmdir /s /q build dist 2>nul
del *.spec 2>nul

echo [2/3] 开始打包...
pyinstaller ^
    --onefile ^
    --windowed ^
    --name PRTS ^
    %ICON_PARAM% ^
    %ADD_DATA% ^
    --collect-all websocket-client ^
    --hidden-import hmac ^
    --hidden-import hashlib ^
    --hidden-import PyQt5.sip ^
    main.py

if %errorlevel% neq 0 (
    echo [失败] 打包出错，请检查上方错误信息。
    pause
    exit /b %errorlevel%
)

echo.
echo [3/3] 打包完成！
echo 可执行文件位于: %cd%\dist\PRTS.exe
echo.
pause