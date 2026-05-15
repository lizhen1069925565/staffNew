"""OnlyOffice Document Server 集成路由

提供两个核心端点：
1. GET /api/onlyoffice/config  — 前端调用，获取编辑器初始化配置
2. POST /api/onlyoffice/callback — Document Server 回调，用于保存编辑后的文档
"""
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, FileResponse
from pathlib import Path
from urllib.parse import quote as url_quote
import uuid
import time
import hashlib
import httpx

from config import (
    WORKSPACES_ROOT, DEFAULT_WS, ONLYOFFICE_URL, BACKEND_URL,
        ONLYOFFICE_CALLBACK_BASE,
    ONLYOFFICE_JWT_SECRET,
    get_user_workspaces_root, get_current_user_id,
)

router = APIRouter(prefix="/api/onlyoffice", tags=["onlyoffice"])


def _get_ws_dir(ws: str) -> Path:
    user_root = get_user_workspaces_root()
    ws_dir = user_root / ws
    try:
        ws_dir.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "工作区名称非法")
    return ws_dir


def _resolve_file(ws: str, path: str) -> Path:
    """安全地解析工作区内的文件路径"""
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists() or not p.is_file():
        raise HTTPException(404, f"文件不存在: {path}")
    return p


def _file_key(p: Path) -> str:
    """生成文档 key：基于路径 + 修改时间，确保编辑后 key 更新"""
    stat = p.stat()
    raw = f"{p.resolve()}:{stat.st_mtime_ns}"
    return hashlib.md5(raw.encode()).hexdigest()[:20]


def _ext_to_doc_type(ext: str) -> str:
    """文件扩展名 -> OnlyOffice documentType"""
    word_exts = {"doc", "docx", "odt", "rtf", "txt", "html", "htm", "epub", "fb2", "djvu"}
    cell_exts = {"xls", "xlsx", "ods", "csv"}
    slide_exts = {"ppt", "pptx", "odp"}
    if ext in word_exts:
        return "word"
    if ext in cell_exts:
        return "cell"
    if ext in slide_exts:
        return "slide"
    return "word"  # 默认


# ─── 文件下载端点（供 OnlyOffice Document Server 拉取文件） ───

@router.get("/download")
async def download_for_onlyoffice(path: str = "", ws: str = DEFAULT_WS, user_id: str = ""):
    """供 OnlyOffice Document Server 下载文件的端点"""
    # OnlyOffice 容器内请求不带 X-User-ID，需从 URL 参数显式传入
    if user_id:
        from config import set_current_user_id
        set_current_user_id(user_id)
    p = _resolve_file(ws, path)
    return FileResponse(p, filename=p.name)


# ─── 获取编辑器配置 ───

@router.get("/config")
async def get_editor_config(path: str = "", ws: str = DEFAULT_WS, mode: str = "edit"):
    """
    返回 OnlyOffice DocumentEditor 需要的完整 config 对象。
    mode: "edit" | "view"
    """
    if not path:
        raise HTTPException(400, "缺少文件路径")

    p = _resolve_file(ws, path)
    ext = p.suffix.lstrip(".").lower()
    doc_type = _ext_to_doc_type(ext)
    file_key = _file_key(p)

    user_id = get_current_user_id()
    # download_url 用于浏览器加载文档 → 使用外部可达地址（附加 user_id，因为容器内请求不带 X-User-ID）
    download_url = (
        f"{BACKEND_URL}/api/onlyoffice/download"
        f"?path={url_quote(path, safe='')}&ws={url_quote(ws, safe='')}"
        f"&user_id={url_quote(user_id, safe='')}"
    )
    # callback_url 用于 OnlyOffice Document Server 回调 → 使用容器内部地址
    callback_url = (
        f"{ONLYOFFICE_CALLBACK_BASE}/api/onlyoffice/callback"
        f"?path={url_quote(path, safe='')}&ws={url_quote(ws, safe='')}"
        f"&user_id={url_quote(user_id, safe='')}"
    )

    config = {
        "document": {
            "fileType": ext,
            "key": file_key,
            "title": p.name,
            "url": download_url,
            "permissions": {
                "comment": True,
                "download": True,
                "edit": mode == "edit",
                "print": True,
                "review": True,
            },
        },
        "documentType": doc_type,
        "editorConfig": {
            "callbackUrl": callback_url,
            "lang": "zh-CN",
            "mode": mode,
            "customization": {
                "autosave": True,
                "forcesave": True,
                "chat": False,
                "comments": True,
                "compactHeader": True,
                "compactToolbar": False,
                "feedback": False,
                "help": False,
                "hideRightMenu": False,
                "toolbarNoTabs": False,
            },
        },
        "type": "desktop",
        "width": "100%",
        "height": "100%",
    }

    # 如果配置了 JWT，签发 token
    if ONLYOFFICE_JWT_SECRET:
        try:
            import jwt
            token = jwt.encode(config, ONLYOFFICE_JWT_SECRET, algorithm="HS256")
            if isinstance(token, bytes):
                token = token.decode("utf-8")
            config["token"] = token
        except ImportError:
            # 没装 PyJWT 则跳过签名
            pass

    return {
        "documentServerUrl": ONLYOFFICE_URL,
        "config": config,
    }


# ─── 保存回调 ───

@router.post("/callback")
async def onlyoffice_callback(request: Request, path: str = "", ws: str = DEFAULT_WS, user_id: str = ""):
    """
    OnlyOffice Document Server 编辑完成后回调此端点。
    status == 2: 文档已准备好保存
    status == 6: 强制保存
    """
    # OnlyOffice 容器内请求不带 X-User-ID，需从 URL 参数显式传入
    if user_id:
        from config import set_current_user_id
        set_current_user_id(user_id)
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": 0})

    status = body.get("status")
    download_url = body.get("url")

    # status 2 = 文档准备好保存, status 6 = 强制保存
    if status in (2, 6) and download_url:
        ws_dir = _get_ws_dir(ws)
        p = ws_dir / path
        try:
            p.resolve().relative_to(ws_dir.resolve())
        except ValueError:
            return JSONResponse({"error": 1})

        # 从 Document Server 下载编辑后的文件
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.get(download_url)
                resp.raise_for_status()
                p.write_bytes(resp.content)
        except Exception as e:
            print(f"[OnlyOffice] 保存回调失败: {e}")
            return JSONResponse({"error": 1})

    # 必须返回 {"error": 0}，否则 Document Server 会持续重试
    return JSONResponse({"error": 0})
