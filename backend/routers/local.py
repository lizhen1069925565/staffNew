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


# ─── 本地目录浏览 API ───



def _dir_to_tree(dir_path: Path, max_depth: int = 5) -> list:
    """递归将目录结构转为 DocNode 树"""
    if max_depth <= 0:
        return []
    nodes = []
    try:
        items = sorted(dir_path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except PermissionError:
        return nodes

    for item in items:
        # 跳过隐藏目录和常见忽略目录
        if item.name.startswith("."):
            continue
        if item.is_dir() and item.name in ("node_modules", "__pycache__", ".git", "dist", "build", ".next", ".venv", "venv"):
            continue

        if item.is_dir():
            children = _dir_to_tree(item, max_depth - 1)
            node = {
                "id": f"local-{str(item)}",
                "name": item.name,
                "type": "folder",
                "emoji": "📁",
                "children": children,
                "tags": [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
            }
            nodes.append(node)
        elif item.is_file():
            ext = item.suffix.lstrip(".").lower()
            file_kind = FILE_KIND_MAP.get(ext)
            emoji = EMOJI_MAP.get(ext, "📄")

            # 文本文件读取内容
            content = None
            if ext in TEXT_EXTS:
                try:
                    content = item.read_text(encoding="utf-8")
                except (UnicodeDecodeError, PermissionError):
                    content = None

            node = {
                "id": f"local-{str(item)}",
                "name": item.name,
                "type": "doc",
                "emoji": emoji,
                "status": "saved",
                "tags": [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "localPath": str(item),
            }
            if content is not None:
                node["content"] = content
                if ext in ("md", "markdown"):
                    node["kind"] = "markdown"
                else:
                    node["kind"] = "file"
                    node["fileKind"] = get_text_file_kind(ext)
            elif file_kind:
                node["kind"] = "file"
                node["fileKind"] = file_kind
                node["dataUrl"] = f"http://localhost:8000/api/local/file?path={url_quote(str(item), safe='')}"
            else:
                node["kind"] = "file"
                node["fileKind"] = "file"
                node["dataUrl"] = f"http://localhost:8000/api/local/file?path={url_quote(str(item), safe='')}"
            nodes.append(node)
    return nodes


@router.post("/api/local/directory")
async def open_local_directory(body: dict):
    """打开本地目录，返回 DocNode 树结构"""
    dir_path = body.get("path", "")
    if not dir_path:
        raise HTTPException(400, "缺少目录路径")
    p = Path(dir_path)
    if not p.exists():
        raise HTTPException(404, f"目录不存在: {dir_path}")
    if not p.is_dir():
        raise HTTPException(400, f"不是目录: {dir_path}")
    tree = _dir_to_tree(p)
    return {
        "root": dir_path,
        "tree": tree,
    }


@router.get("/api/local/file")
async def read_local_file(path: str = ""):
    """读取本地文件内容（二进制文件返回文件下载）"""
    if not path:
        raise HTTPException(400, "缺少文件路径")
    p = Path(path)
    if not p.exists() or not p.is_file():
        raise HTTPException(404, f"文件不存在: {path}")

    ext = p.suffix.lstrip(".").lower()
    if ext in TEXT_EXTS:
        try:
            content = p.read_text(encoding="utf-8")
            return {"id": f"local-{p.stem}", "name": p.name, "content": content, "localPath": str(p)}
        except UnicodeDecodeError:
            pass
    # 二进制文件直接返回文件
    return FileResponse(p, filename=p.name)


@router.get("/api/local/browse")
async def browse_local_directories(path: str = ""):
    """浏览本地目录结构（仅返回子目录，用于目录选择器）"""
    if not path:
        # 返回根目录列表
        if Path("C:/").exists():
            drives = []
            for letter in "CDEFGH":
                dp = Path(f"{letter}:/")
                if dp.exists():
                    drives.append({"name": f"{letter}:/", "path": str(dp), "type": "drive", "hasChildren": True})
            return {"current": "", "children": drives}
        return {"current": "/", "children": [{"name": "/", "path": "/", "type": "drive", "hasChildren": True}]}

    p = Path(path)
    if not p.exists() or not p.is_dir():
        raise HTTPException(404, f"目录不存在: {path}")

    children = []
    try:
        for item in sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
            if item.is_dir() and not item.name.startswith("."):
                has_children = False
                try:
                    has_children = any(child.is_dir() and not child.name.startswith(".") for child in item.iterdir())
                except PermissionError:
                    has_children = False
                children.append({"name": item.name, "path": str(item), "type": "folder", "hasChildren": has_children})
    except PermissionError:
        pass

    return {"current": str(p), "parent": str(p.parent) if str(p.parent) != str(p) else None, "children": children}


@router.put("/api/local/file")
async def save_local_file(body: dict):
    """保存文件到本地"""
    path = body.get("path", "")
    content = body.get("content", "")
    if not path:
        raise HTTPException(400, "缺少文件路径")
    p = Path(path)
    if not p.exists():
        raise HTTPException(404, f"文件不存在: {path}")
    try:
        p.write_text(content, encoding="utf-8")
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, f"保存失败: {e}")


