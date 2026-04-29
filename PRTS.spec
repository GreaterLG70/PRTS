# -*- mode: python ; coding: utf-8 -*-


a = Analysis(
    ['main.py'],
    pathex=[],
    binaries=[],
    datas=[('prts.png', '.'), ('prtscl.ico', '.'), ('.venv\\Lib\\site-packages\\websocket', 'websocket')],
    hiddenimports=['hmac', 'hashlib', 'socket', 'ssl', 'http', 'http.client', 'http.cookies', 'email', 'email.message', 'email.parser', 'email.utils', 'base64', 'struct', 'random', 'errno', 'select', 'threading', 'urllib', 'urllib.parse', 'logging', 'PyQt5.sip'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='PRTS',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['prtscl.ico'],
)
