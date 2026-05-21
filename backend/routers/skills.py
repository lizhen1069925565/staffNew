"""Skills API — 以 .skill.md 文件形式存储在工作区 skills/ 子文件夹"""
from fastapi import APIRouter, HTTPException
from typing import Optional
import uuid
import yaml
import json
import re
from pathlib import Path

from config import *

router = APIRouter()

SKILL_EXT = ".skill.md"


def _skill_dir(ws: str = DEFAULT_WS) -> Path:
    """指定工作区的 skills 根目录"""
    d = get_user_skills_root(ws)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _skill_path(skill_id: str, ws: str = DEFAULT_WS) -> Optional[Path]:
    """根据 id 找到 .skill.md 文件"""
    root = _skill_dir(ws)
    if not root.exists():
        return None
    # id 就是文件名（不含扩展名）
    p = root / f"{skill_id}{SKILL_EXT}"
    return p if p.exists() else None


def _generate_id(name: str) -> str:
    """根据 skill 名称生成短 id"""
    safe = re.sub(r"[^a-zA-Z0-9_-]", "-", name.lower()).strip("-")
    return f"{safe}-{uuid.uuid4().hex[:6]}"


def _parse_skill_md(text: str) -> dict:
    """解析 SKILL.md frontmatter + body"""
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


def _read_skill_file(filepath: Path, skill_id: str) -> Optional[dict]:
    """读取 .skill.md 文件并返回 skill 对象"""
    if not filepath.exists():
        return None
    text = filepath.read_text(encoding="utf-8")
    parsed = _parse_skill_md(text)
    return {
        "id": skill_id,
        **parsed,
        "enabled": True,
        "source": {"kind": "file"},
        "scripts": [],
        "references": [],
        "assets": [],
    }


@router.get("/api/skills")
async def list_skills(ws: str = DEFAULT_WS):
    """列出指定工作区的所有 skills"""
    skills = []
    root = _skill_dir(ws)
    if not root.exists():
        return skills
    for f in sorted(root.iterdir()):
        if f.is_file() and f.name.endswith(SKILL_EXT):
            skill_id = f.stem  # 去掉 .skill.md → 去掉 .skill  → 需要去掉 .skill
            # f.name = "weather-query-a1b2c3.skill.md" → stem = "weather-query-a1b2c3.skill"
            # 去掉最后的 .skill
            if skill_id.endswith(".skill"):
                skill_id = skill_id[:-len(".skill")]
            meta = _read_skill_file(f, skill_id)
            if meta:
                skills.append(meta)
    return skills


@router.get("/api/skills/{skill_id}")
async def get_skill(skill_id: str, ws: str = DEFAULT_WS):
    """获取单个 skill 详情"""
    sp = _skill_path(skill_id, ws)
    if not sp:
        raise HTTPException(404, "Skill 不存在")
    meta = _read_skill_file(sp, skill_id)
    if not meta:
        raise HTTPException(404, "Skill 无法解析")
    return meta


@router.post("/api/skills")
async def create_skill(body: dict, ws: str = DEFAULT_WS):
    """新建 skill"""
    name = body.get("name", "未命名 Skill")
    skill_id = _generate_id(name)
    root = _skill_dir(ws)
    root.mkdir(parents=True, exist_ok=True)

    meta = {
        "id": skill_id,
        "name": name,
        "description": body.get("description", ""),
        "trigger": body.get("trigger") or None,
        "instructions": body.get("instructions", ""),
        "prompt": body.get("instructions", ""),
        "version": body.get("version") or None,
        "author": body.get("author") or None,
        "tags": body.get("tags", []),
        "enabled": body.get("enabled", True),
        "source": {"kind": "manual"},
        "scripts": [],
        "references": [],
        "assets": [],
    }

    filepath = root / f"{skill_id}{SKILL_EXT}"
    filepath.write_text(_serialize_skill_md(meta), encoding="utf-8")
    return meta


@router.put("/api/skills/{skill_id}")
async def update_skill(skill_id: str, body: dict, ws: str = DEFAULT_WS):
    """更新 skill"""
    sp = _skill_path(skill_id, ws)
    if not sp:
        raise HTTPException(404, "Skill 不存在")
    existing = _read_skill_file(sp, skill_id)
    if not existing:
        raise HTTPException(404, "Skill 无法解析")

    for key in ("name", "description", "trigger", "instructions", "prompt",
                "version", "author", "tags", "enabled", "frontmatter"):
        if key in body:
            existing[key] = body[key]

    sp.write_text(_serialize_skill_md(existing), encoding="utf-8")
    return existing


@router.delete("/api/skills/{skill_id}")
async def delete_skill(skill_id: str, ws: str = DEFAULT_WS):
    """删除 skill"""
    sp = _skill_path(skill_id, ws)
    if not sp:
        raise HTTPException(404, "Skill 不存在")
    sp.unlink()
    return {"ok": True}


