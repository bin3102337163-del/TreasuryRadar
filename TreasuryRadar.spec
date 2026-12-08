# -*- mode: python ; coding: utf-8 -*-
import os
import sys

IS_MAC = sys.platform == 'darwin'
ICON_FILE = 'assets/logo.icns' if (IS_MAC and os.path.exists('assets/logo.icns')) else (
    'assets/logo.png' if IS_MAC else 'assets/logo.ico'
)

datas = [('app/static', 'app/static'), ('assets/logo.png', 'assets')]
if IS_MAC and os.path.exists('assets/logo.icns'):
    datas.append(('assets/logo.icns', 'assets'))
elif os.path.exists('assets/logo.ico'):
    datas.append(('assets/logo.ico', 'assets'))

a = Analysis(
    ['main.py'],
    pathex=['app'],
    binaries=[],
    datas=datas,
    hiddenimports=['uvicorn.logging', 'uvicorn.loops.auto', 'uvicorn.protocols.http.auto', 'uvicorn.lifespan.on', 'server', 'paths'],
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
    [],
    exclude_binaries=True,
    name='TreasuryRadar',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=not IS_MAC,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=[ICON_FILE],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=not IS_MAC,
    upx_exclude=[],
    name='TreasuryRadar',
)

if IS_MAC:
    app = BUNDLE(
        coll,
        name='TreasuryRadar.app',
        icon=ICON_FILE,
        bundle_identifier='com.treasuryradar.app',
        info_plist={
            'CFBundleDisplayName': 'TreasuryRadar',
            'CFBundleName': 'TreasuryRadar',
            'CFBundleShortVersionString': '1.0.2',
            'CFBundleVersion': '1.0.2',
            'NSHighResolutionCapable': True,
            'LSUIElement': False,
            'NSAppTransportSecurity': {
                'NSAllowsArbitraryLoads': True,
                'NSAllowsLocalNetworking': True,
            },
        },
    )
