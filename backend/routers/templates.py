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
#  模板 API — 从本地目录读取
# ══════════════════════════════════════════════

@router.get("/api/templates")
async def list_templates():
    """列出本地模板目录中的 .md 文件"""
    templates = []
    for f in TEMPLATES_DIR.iterdir():
        if f.is_file() and f.suffix.lower() in (".md", ".txt", ".markdown"):
            content = f.read_text(encoding="utf-8")
            name = f.stem
            # 尝试解析 frontmatter
            import re
            m = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$", content)
            emoji = "📄"
            description = ""
            body = content
            if m:
                try:
                    fm = yaml.safe_load(m.group(1)) or {}
                    name = fm.get("name", name)
                    emoji = fm.get("emoji", "📄")
                    description = fm.get("description", "")
                except Exception:
                    # YAML 解析失败，使用文件名作为 fallback
                    pass
                body = m.group(2) or ""
            templates.append({
                "id": f"tpl-{f.stem}",
                "name": name,
                "emoji": emoji,
                "description": description,
                "body": body,
            })
    return templates


@router.post("/api/templates")
async def create_template(
    name: str = Form(...),
    emoji: str = Form("📄"),
    description: str = Form(""),
    body: str = Form(""),
):
    """新建模板（保存到本地目录）"""
    safe_name = "".join(c if c.isalnum() or c in "-_" else "-" for c in name)
    file_path = TEMPLATES_DIR / f"{safe_name}.md"
    fm = {"name": name, "emoji": emoji, "description": description}
    fm_text = yaml.dump(fm, allow_unicode=True, default_flow_style=False).strip()
    full = f"---\n{fm_text}\n---\n\n{body}\n"
    file_path.write_text(full, encoding="utf-8")
    return {
        "id": f"tpl-{safe_name}",
        "name": name,
        "emoji": emoji,
        "description": description,
        "body": body,
    }


@router.post("/api/templates/upload")
async def upload_template_file(file: UploadFile = File(...)):
    """上传 .md 文件作为模板"""
    if not file.filename:
        raise HTTPException(400, "缺少文件名")
    if not file.filename.lower().endswith((".md", ".txt", ".markdown")):
        raise HTTPException(400, "仅支持 .md / .txt 文件")
    dest = TEMPLATES_DIR / file.filename
    content = await file.read()
    dest.write_bytes(content)
    return {"ok": True, "filename": file.filename}


@router.delete("/api/templates/{template_id}")
async def delete_template(template_id: str):
    """删除模板"""
    stem = template_id.replace("tpl-", "", 1)
    for ext in (".md", ".txt", ".markdown"):
        p = TEMPLATES_DIR / f"{stem}{ext}"
        if p.exists():
            p.unlink()
            return {"ok": True}
    raise HTTPException(404, "模板不存在")


