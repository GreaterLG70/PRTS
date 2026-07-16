@echo off
chcp 65001 >nul
echo ========================================
echo         PRTS 客户端打包脚本
echo         （目录模式 - 含依赖文件）
echo ========================================
echo.

REM 检查虚拟环境
if not exist ".venv\Scripts\python.exe" (
    echo [错误] 未找到虚拟环境 .venv
    echo 请先运行：
    echo   python -m venv .venv
    echo   .venv\Scripts\activate
    echo   pip install -r requirements.txt
    echo   pip install pyinstaller
    pause
    exit /b 1
)

REM 激活虚拟环境
call .venv\Scripts\activate.bat

echo [1/4] 清理旧构建文件...
rmdir /s /q build 2>nul
rmdir /s /q dist 2>nul
echo     已清理
echo.

echo [2/4] 使用 PyInstaller 打包（目录模式）...
pyinstaller PRTS.spec --noconfirm
if %errorlevel% neq 0 (
    echo.
    echo [失败] PyInstaller 打包出错，请检查上方错误信息
    pause
    exit /b %errorlevel%
)
echo     打包成功
echo.

echo [3/4] 检查产物...
if not exist "dist\PRTS\PRTS.exe" (
    echo [失败] 未找到 dist\PRTS\PRTS.exe
    pause
    exit /b 1
)
echo     产物目录: %cd%\dist\PRTS\
echo       - PRTS.exe        （主程序）
echo       - _internal\      （依赖文件：PyQt5、Python 运行时等）
echo.

echo [4/4] 完成！
echo ========================================
echo  下一步：用 Inno Setup 编译 PRTS_Installer.iss
echo  生成正式安装包到 installer_output\ 目录
echo ========================================
echo.
pause
