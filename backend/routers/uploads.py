from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from fastapi.responses import JSONResponse, FileResponse, StreamingResponse
from typing import Optional, List, Dict, Any
import shutil
import uuid
import datetime
import yaml
import json
import httpx
from pathlib import Path
import base64
import re
import os

from config import *

router = APIRouter()

# ══════════════════════════════════════════════
#  文件上传 API
# ══════════════════════════════════════════════

@router.post("/api/uploads")
async def upload_file(file: UploadFile = File(...)):
    """上传通用文件"""
    if not file.filename:
        raise HTTPException(400, "缺少文件名")

    file_id = f"file-{uuid.uuid4().hex[:8]}"
    file_dir = UPLOADS_DIR / file_id
    file_dir.mkdir(parents=True, exist_ok=True)

    dest = file_dir / file.filename
    with open(dest, "wb") as f:
        shutil.copyfileobj(file.file, f)

    ext = Path(file.filename).suffix.lstrip(".").lower()
    kind_map = {"pdf": "pdf", "docx": "docx", "doc": "doc",
                "png": "image", "jpg": "image", "jpeg": "image",
                "gif": "image", "webp": "image", "svg": "image",
                "md": "markdown", "txt": "markdown"}
    emoji_map = {"pdf": "📕", "docx": "📝", "doc": "📝", "image": "🖼️", "markdown": "📄"}

    file_kind = kind_map.get(ext, "file")
    emoji = emoji_map.get(file_kind, "📎")

    return {
        "id": file_id,
        "name": file.filename,
        "kind": "file",
        "fileKind": file_kind,
        "emoji": emoji,
        "status": "saved",
        "updatedAt": "刚刚",
        "url": f"/api/uploads/{file_id}/{file.filename}",
    }


@router.get("/api/uploads/{file_id}/{filename}")
async def download_uploaded_file(file_id: str, filename: str):
    """下载已上传的文件"""
    file_path = UPLOADS_DIR / file_id / filename
    if not file_path.exists():
        raise HTTPException(404, "文件不存在")
    return FileResponse(file_path, filename=filename)


@router.get("/api/uploads")
async def list_uploads():
    """列出所有已上传文件"""
    results = []
    for d in UPLOADS_DIR.iterdir():
        if d.is_dir():
            for f in d.iterdir():
                if f.is_file():
                    results.append({
                        "id": d.name,
                        "name": f.name,
                        "url": f"/api/uploads/{d.name}/{f.name}",
                        "size": f.stat().st_size,
                    })
    return results


