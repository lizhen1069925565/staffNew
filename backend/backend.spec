# -*- mode: python ; coding: utf-8 -*-
"""V-Staff Backend PyInstaller 打包配置"""

import os as _os
from pathlib import Path as _Path

_block_cipher = None

# 找到 Vite 构建产出的前端静态文件（从项目根目录构建）
_this_dir = _Path(_os.getcwd()) / "backend"
_dist_dir = _Path(_os.getcwd()) / "dist"
_dist_datas = []
if _dist_dir.exists():
    _dist_datas.append((str(_dist_dir), "dist"))
    print(f"[spec] dist_dir = {_dist_dir}, datas count = {1 if _dist_datas else 0}")
else:
    print(f"[spec] dist_dir NOT FOUND: {_dist_dir}")

a = Analysis(
    ['main.py'],
    pathex=[str(_this_dir)],
    binaries=[],
    datas=_dist_datas,
    hiddenimports=[
        # 路由模块
        'routers', 'routers.admin', 'routers.auth', 'routers.channel',
        'routers.hermes', 'routers.local', 'routers.model_config',
        'routers.onlyoffice', 'routers.quests', 'routers.skills',
        'routers.templates', 'routers.uploads', 'routers.wechat',
        'routers.wechat_login', 'routers.workspaces',
        # 修改后的后端模块
        'modify_backend', 'modify_backend.modify_hermes',
        'modify_backend.modify_workspaces', 'modify_backend.hermes_auth',
        'modify_backend.hermes_approval', 'modify_backend.hermes_clarify',
        'modify_backend.deep_research', 'modify_backend.linux_compat',
        # 核心模块
        'hermes_manager', 'config', 'user_config',
        # FastAPI / Uvicorn 依赖
        'uvicorn', 'uvicorn.loops', 'uvicorn.loops.auto',
        'uvicorn.protocols', 'uvicorn.protocols.http',
        'uvicorn.protocols.http.auto',
        'uvicorn.lifespan', 'uvicorn.lifespan.on',
        'fastapi', 'starlette', 'pydantic',
        # 工具库
        'jinja2', 'yaml', 'aiofiles', 'qrcode', 'PyPDF2',
        'jwt', 'filelock', 'dotenv', 'websockets',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tkinter', 'matplotlib', 'numpy', 'pandas', 'scipy',
        'PIL', 'cv2', 'tensorflow', 'torch',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=_block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=_block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='backend',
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
)
