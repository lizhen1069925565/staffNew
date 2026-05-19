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
#  Skills API
# ══════════════════════════════════════════════

def _skill_dir(skill_id: str) -> Path:
    user_root = get_user_skills_root()
    user_root.mkdir(parents=True, exist_ok=True)
    return user_root / skill_id


def _parse_skill_md(text: str) -> dict:
    """解析 SKILL.md frontmatter + body"""
    import re
    m = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$", text)
    if not m:
        return {"name": "未命名 Skill", "instructions": text, "prompt": text}
    fm = yaml.safe_load(m.group(1)) or {}
    body = m.group(2) or ""
    return {
        "name": fm.get("name", "未命名 Skill"),
        "description": fm.get("description", ""),
        "version": fm.get("version"),
        "author": fm.get("author"),
        "license": fm.get("license"),
        "tags": fm.get("tags", []),
        "trigger": fm.get("trigger"),
        "instructions": body,
        "prompt": body,
        "frontmatter": {k: v for k, v in fm.items()
                        if k not in ("name", "description", "version", "author", "license", "tags", "trigger")},
    }


def _serialize_skill_md(skill: dict) -> str:
    """将 skill 数据序列化为 SKILL.md 格式"""
    fm: dict = {
        "name": skill.get("name", "未命名 Skill"),
        "description": skill.get("description", ""),
    }
    for key in ("version", "author", "license", "tags", "trigger"):
        val = skill.get(key)
        if val:
            fm[key] = val
    fm.update(skill.get("frontmatter", {}))
    fm_text = yaml.dump(fm, allow_unicode=True, default_flow_style=False).strip()
    body = (skill.get("instructions") or skill.get("prompt") or "").lstrip()
    return f"---\n{fm_text}\n---\n\n{body}\n"


def _read_skill_meta(skill_id: str) -> Optional[dict]:
    """读取 skill 的 meta.json，不存在则从 SKILL.md 解析"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        return None
    meta_path = sd / "meta.json"
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # ★ 清理旧数据中可能残留的 bucket 前缀路径
        for bucket in ("scripts", "references", "assets"):
            files = meta.get(bucket)
            if not files:
                continue
            for f in files:
                p = (f.get("path", "") or "").replace("\\", "/")
                if p.lower().startswith(f"{bucket}/"):
                    f["path"] = p[len(bucket) + 1:]
        return meta
    # fallback: 解析 SKILL.md
    skill_md = sd / "SKILL.md"
    if skill_md.exists():
        parsed = _parse_skill_md(skill_md.read_text(encoding="utf-8"))
        return {"id": skill_id, **parsed, "enabled": True,
                "source": {"kind": "file"}, "scripts": [], "references": [], "assets": []}
    return None


def _write_skill_files(sd: Path, body: dict, meta: dict):
    """将 body 中的 scripts/references/assets 子文件写入磁盘，并更新 meta 中的文件列表"""
    import base64
    for bucket in ("scripts", "references", "assets"):
        files = body.get(bucket)
        if not files or not isinstance(files, list):
            print(f"[_write_skill_files] {bucket}: skipped (not in body or empty)")
            continue
        # 先清空旧文件
        bucket_dir = sd / bucket
        if bucket_dir.exists():
            shutil.rmtree(bucket_dir)
        bucket_dir.mkdir(parents=True, exist_ok=True)
        file_list = []
        for f in files:
            if not isinstance(f, dict) or not f.get("path"):
                print(f"[_write_skill_files] {bucket}: skipping invalid entry: {f}")
                continue
            rel_path = f["path"]
            # 前端 SkillFile.path 可能携带 bucket 前缀（如 "scripts/run.py"），需去掉
            if rel_path.lower().startswith(f"{bucket}/") or rel_path.lower().startswith(f"{bucket}\\"):
                rel_path = rel_path[len(bucket) + 1:]
            if not rel_path:
                continue
            content = f.get("content", "")
            encoding = f.get("encoding", "utf8")
            print(f"[_write_skill_files] {bucket}/{rel_path}: encoding={encoding}, content_len={len(content)}, first_80={repr(content[:80])}")
            # 写文件到磁盘
            out_path = bucket_dir / rel_path
            out_path.parent.mkdir(parents=True, exist_ok=True)
            if encoding == "base64":
                out_path.write_bytes(base64.b64decode(content))
            else:
                out_path.write_text(content, encoding="utf-8")
            # 记录到 meta 文件列表（统一不带 bucket 前缀）
            ext = Path(rel_path).suffix.lstrip(".").lower()
            lang_map = {
                "py": "python", "js": "javascript", "ts": "typescript",
                "tsx": "typescript", "md": "markdown", "json": "json",
                "yaml": "yaml", "yml": "yaml", "sh": "shell",
            }
            file_list.append({
                "path": rel_path,
                "encoding": encoding,
                "language": lang_map.get(ext, "plaintext"),
            })
        meta[bucket] = file_list


@router.get("/api/skills")
async def list_skills():
    """列出当前用户的 skills"""
    skills = []
    user_root = get_user_skills_root()
    if not user_root.exists():
        return skills
    for d in user_root.iterdir():
        if d.is_dir():
            meta = _read_skill_meta(d.name)
            if meta:
                skills.append(meta)
    return skills


@router.get("/api/skills/{skill_id}")
async def get_skill(skill_id: str):
    """获取单个 skill 详情，包含文件内容"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    meta = _read_skill_meta(skill_id)
    if not meta:
        raise HTTPException(404, "Skill 元数据不存在")

    # 读取子文件内容
    for bucket in ("scripts", "references", "assets"):
        bucket_dir = sd / bucket
        files = []
        if bucket_dir.exists():
            for f in bucket_dir.rglob("*"):
                if f.is_file():
                    rel = f.relative_to(bucket_dir).as_posix()
                    ext = f.suffix.lstrip(".").lower()
                    try:
                        content = f.read_text(encoding="utf-8")
                        encoding = "utf8"
                    except UnicodeDecodeError:
                        import base64
                        content = base64.b64encode(f.read_bytes()).decode("ascii")
                        encoding = "base64"
                    lang_map = {
                        "py": "python", "js": "javascript", "ts": "typescript",
                        "tsx": "typescript", "md": "markdown", "json": "json",
                        "yaml": "yaml", "yml": "yaml", "sh": "shell",
                    }
                    files.append({
                        "path": rel,
                        "content": content,
                        "encoding": encoding,
                        "language": lang_map.get(ext, "plaintext"),
                    })
        meta[bucket] = files
    return meta


@router.post("/api/skills")
async def create_skill(body: dict):
    """新建 skill，支持传入子文件内容"""
    skill_id = f"skill-{uuid.uuid4().hex[:8]}"
    sd = _skill_dir(skill_id)
    sd.mkdir(parents=True, exist_ok=True)

    meta = {
        "id": skill_id,
        "name": body.get("name", "未命名 Skill"),
        "description": body.get("description", ""),
        "trigger": body.get("trigger") or None,
        "instructions": body.get("instructions", ""),
        "prompt": body.get("instructions", ""),
        "version": body.get("version") or None,
        "author": body.get("author") or None,
        "tags": body.get("tags", []),
        "enabled": body.get("enabled", True),
        "source": {"kind": body.get("source", {}).get("kind", "manual")},
        "scripts": [],
        "references": [],
        "assets": [],
    }

    # 保存子文件到磁盘
    _write_skill_files(sd, body, meta)

    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (sd / "SKILL.md").write_text(_serialize_skill_md(meta), encoding="utf-8")
    return meta


@router.post("/api/skills/upload")
async def upload_skill_zip(file: UploadFile = File(...)):
    """上传 skill zip 包，解压保存"""
    if not file.filename:
        raise HTTPException(400, "缺少文件名")

    skill_id = f"skill-{uuid.uuid4().hex[:8]}"
    sd = _skill_dir(skill_id)
    sd.mkdir(parents=True, exist_ok=True)

    tmp_zip = sd / "upload.zip"
    with open(tmp_zip, "wb") as f:
        shutil.copyfileobj(file.file, f)

    # 解压
    import zipfile
    try:
        with zipfile.ZipFile(tmp_zip, "r") as zf:
            # 找 SKILL.md
            skill_md_name = None
            for name in zf.namelist():
                if name.lower().endswith("skill.md"):
                    skill_md_name = name
                    break
            if not skill_md_name:
                tmp_zip.unlink()
                shutil.rmtree(sd)
                raise HTTPException(400, "压缩包内未找到 SKILL.md")

            root = str(Path(skill_md_name).parent)
            skill_md_text = zf.read(skill_md_name).decode("utf-8")
            parsed = _parse_skill_md(skill_md_text)

            meta = {
                "id": skill_id,
                "name": parsed.get("name", file.filename),
                "description": parsed.get("description", ""),
                "trigger": parsed.get("trigger"),
                "instructions": parsed.get("instructions", ""),
                "prompt": parsed.get("prompt", ""),
                "version": parsed.get("version"),
                "author": parsed.get("author"),
                "tags": parsed.get("tags", []),
                "enabled": True,
                "source": {"kind": "zip", "ref": file.filename},
                "scripts": [],
                "references": [],
                "assets": [],
            }

            text_exts = {"md", "txt", "json", "yaml", "yml", "py", "js", "ts", "tsx",
                         "jsx", "sh", "bash", "html", "css", "csv", "xml", "toml", "ini"}

            for entry in zf.namelist():
                if entry.endswith("/") or entry == skill_md_name:
                    continue
                if not entry.startswith(root):
                    continue
                rel = str(Path(entry).relative_to(root)) if root != "." else entry
                if not rel:
                    continue

                ext = Path(entry).suffix.lstrip(".").lower()
                # 分类
                if rel.lower().startswith("scripts/"):
                    bucket = "scripts"
                elif rel.lower().startswith("references/"):
                    bucket = "references"
                elif rel.lower().startswith("assets/"):
                    bucket = "assets"
                elif ext in ("md", "txt", "rst"):
                    bucket = "references"
                elif ext in ("py", "js", "ts", "sh", "bash"):
                    bucket = "scripts"
                else:
                    bucket = "assets"

                # ★ 如果 rel 已带 bucket 前缀，去掉，避免嵌套为 assets/assets/xxx
                rel_stripped = rel
                if rel.lower().startswith(f"{bucket}/"):
                    rel_stripped = rel[len(bucket) + 1:]

                # 保存文件
                bucket_dir = sd / bucket / Path(rel_stripped).parent
                bucket_dir.mkdir(parents=True, exist_ok=True)
                out_path = sd / bucket / rel_stripped
                data = zf.read(entry)
                out_path.write_bytes(data)

                is_text = ext in text_exts
                lang_map = {
                    "py": "python", "js": "javascript", "ts": "typescript",
                    "tsx": "typescript", "md": "markdown", "sh": "shell",
                }
                # ★ 同时存入 content，方便前端直接展示
                content_data = data.decode("utf-8") if is_text else base64.b64encode(data).decode("ascii")
                meta[bucket].append({
                    "path": rel_stripped,
                    "content": content_data,
                    "encoding": "utf8" if is_text else "base64",
                    "language": lang_map.get(ext, "plaintext"),
                })

            (sd / "SKILL.md").write_text(skill_md_text, encoding="utf-8")
    except zipfile.BadZipFile:
        tmp_zip.unlink()
        shutil.rmtree(sd)
        raise HTTPException(400, "无效的 zip 文件")
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()

    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta


@router.put("/api/skills/{skill_id}")
async def update_skill(skill_id: str, body: dict):
    """更新 skill 元信息及子文件"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    meta = _read_skill_meta(skill_id)
    if not meta:
        raise HTTPException(404, "Skill 元数据不存在")
    print(f"[update_skill] skill={skill_id}, body keys={list(body.keys())}")
    for b in ("scripts", "references", "assets"):
        val = body.get(b)
        if val:
            print(f"[update_skill]   {b}: {len(val)} files, paths={[f.get('path','?') for f in val[:5]]}")
        else:
            print(f"[update_skill]   {b}: NOT in body (will skip)")
    # 合并更新元信息
    for key in ("name", "description", "trigger", "instructions", "prompt",
                "version", "author", "tags", "enabled", "source", "frontmatter"):
        if key in body:
            meta[key] = body[key]
    # 保存子文件到磁盘（如果传了子文件内容）
    _write_skill_files(sd, body, meta)
    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (sd / "SKILL.md").write_text(_serialize_skill_md(meta), encoding="utf-8")
    return meta


@router.delete("/api/skills/{skill_id}")
async def delete_skill(skill_id: str):
    """删除 skill"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    shutil.rmtree(sd)
    return {"ok": True}


@router.post("/api/skills/{skill_id}/files")
async def add_skill_file(skill_id: str, bucket: str = Form(...), path: str = Form(...), file: UploadFile = File(...)):
    """向 skill 的 bucket (scripts/references/assets) 添加文件"""
    if bucket not in ("scripts", "references", "assets"):
        raise HTTPException(400, "bucket 必须是 scripts/references/assets")
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    bucket_dir = sd / bucket / Path(path).parent
    bucket_dir.mkdir(parents=True, exist_ok=True)
    out_path = sd / bucket / path
    content = await file.read()
    out_path.write_bytes(content)
    return {"ok": True, "path": path}


