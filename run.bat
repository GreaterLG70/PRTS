@echo off
echo ========================================
echo         PRTS v2.2 Launcher
echo ========================================
echo.

set PYTHON=E:\output\prts_cleanup\.venv\Scripts\python.exe

cd /d E:\output\prts_v2.2

echo Starting PRTS v2.2...
echo Please click YES if UAC prompt appears.
echo.

"%PYTHON%" main.py

pause
