# -*- mode: python ; coding: utf-8 -*-
"""
PRTS 客户端 PyInstaller 打包配置（目录模式）。

目录模式（COLLECT）生成 dist/PRTS/ 文件夹：
  - PRTS.exe          主程序入口
  - _internal/        依赖文件（PyQt5、Python 运行时、DLL 等）

安装后用户看到的是正式的程序目录结构，而非单文件 exe。
"""
from PyInstaller.utils.hooks import collect_all

# ---------- 资源文件 ----------
datas = [('prts.png', '.'), ('prtscl.ico', '.')]
binaries = []
hiddenimports = ['PyQt5.sip', 'hmac', 'hashlib']

# ---------- 完整收集第三方依赖 ----------
# collect_all 会把包的所有数据文件、二进制、子模块都收集进来
# 避免运行时 "No module named xxx" 或缺 DLL 的问题
for pkg in ['websocket-client', 'PyQt5', 'psutil']:
    tmp_data, tmp_bin, tmp_hidden = collect_all(pkg)
    datas += tmp_data
    binaries += tmp_bin
    hiddenimports += tmp_hidden


a = Analysis(
    ['main.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

# EXE：exclude_binaries=True 表示不把依赖塞进 exe，而是放到 _internal/
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='PRTS',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,           # 无控制台窗口（GUI 程序）
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['prtscl.ico'],
)

# COLLECT：把 exe + 所有依赖打包成一个目录（dist/PRTS/）
# 这就是"安装后文件夹里有 exe + 依赖文件"的来源
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='PRTS',
)
