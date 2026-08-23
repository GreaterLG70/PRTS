@echo off
chcp 65001 >nul
REM ============================================================
REM  upload_asset.bat — 把构建好的安装包上传到 Gitee 发行版
REM
REM  用法:
REM    1) 先运行 build.bat，生成 installer_output\PRTS_Setup_v3.0.4.exe
REM    2) 再运行本脚本并传入你的 Gitee 私人令牌:
REM         upload_asset.bat <GITEE私人令牌>
REM
REM  令牌获取: Gitee -> 设置 -> 安全设置 -> 私人令牌 (勾选 projects)
REM  注意: 令牌仅在本次 curl 命令中使用，不会写入任何文件。
REM ============================================================

set "TOKEN=%~1"
if "%TOKEN%"=="" (
  echo [错误] 缺少 Gitee 私人令牌。
  echo 用法: upload_asset.bat ^<GITEE私人令牌^>
  exit /b 1
)

set "OWNER=smooge"
set "REPO=prts"
set "RELEASE_ID=873272"

REM 自动查找构建产物
set "INSTALLER="
if exist "installer_output\PRTS_Setup_v3.0.4.exe" (
  set "INSTALLER=installer_output\PRTS_Setup_v3.0.4.exe"
) else (
  for /r installer_output %%f in (PRTS_Setup_v3.0.4.exe) do set "INSTALLER=%%f"
)
if "%INSTALLER%"=="" (
  echo [错误] 未找到 installer_output\PRTS_Setup_v3.0.4.exe
  echo 请先运行 build.bat 完成打包。
  exit /b 1
)

echo [OK] 找到安装包: %INSTALLER%
echo [..] 正在上传到发行版 #%RELEASE_ID% ...
curl -sS -X POST "https://gitee.com/api/v5/repos/%OWNER%/%REPO%/releases/%RELEASE_ID%/attach_files?access_token=%TOKEN%" -F "file=@%INSTALLER%"
echo.
echo [完成] 请前往 Gitee 发行版页面确认附件已上传:
echo   https://gitee.com/%OWNER%/%REPO%/releases/%RELEASE_ID%
