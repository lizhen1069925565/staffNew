"""Skills API — 以 .skill.md 文件形式存储在工作区 skills/ 子文件夹"""
from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from typing import Optional
import uuid
import yaml
import json
import re
import zipfile
import tarfile
import tempfile
import shutil
from pathlib import Path

from config import *

router = APIRouter()

SKILL_EXT = ".skill.md"


def _skill_dir(ws: str = DEFAULT_WS) -> Path:
    """指定工作区的 skills 根目录"""
    d = get_user_skills_root(ws)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _resolve_skill_path(skill_id: str, ws: str = DEFAULT_WS) -> Optional[Path]:
    """根据 id 找到 skill 文件，兼容三种格式"""
    root = _skill_dir(ws)
    if not root.exists():
        return None
    # 1. 新格式：skills/<id>.skill.md
    new_p = root / f"{skill_id}{SKILL_EXT}"
    if new_p.exists():
        return new_p
    # 1b. 新格式：skills/*.skill.md — 通过解析 frontmatter id 匹配（文件名可能与 id 不一致）
    for entry in root.iterdir():
        if entry.is_file() and entry.name.endswith(SKILL_EXT):
            try:
                parsed = _parse_skill_md(entry.read_text(encoding="utf-8"))
                if parsed.get("id") == skill_id:
                    return entry
            except Exception:
                continue
    # 2. 目录格式：skills/<name>/SKILL.md（按目录名匹配 id）
    for subdir in root.iterdir():
        if subdir.is_dir() and subdir.name == skill_id:
            p = subdir / "SKILL.md"
            if p.exists():
                return p
    # 2b. 子目录 .skill.md 格式：skills/<id>/<id>.skill.md（新版 create_skill 产出）
    for subdir in root.iterdir():
        if subdir.is_dir() and subdir.name == skill_id:
            p = subdir / f"{skill_id}{SKILL_EXT}"
            if p.exists():
                return p
    # 3. 目录格式：通过解析 SKILL.md 中的 id 字段匹配
    for subdir in root.iterdir():
        if subdir.is_dir():
            md = subdir / "SKILL.md"
            if md.exists():
                try:
                    parsed = _parse_skill_md(md.read_text(encoding="utf-8"))
                    if parsed.get("id") == skill_id:
                        return md
                except Exception:
                    continue
    # 4. 旧格式：skills/<分类>/<id>/SKILL.md
    for subdir in root.iterdir():
        if subdir.is_dir():
            for child in subdir.iterdir():
                if child.is_dir() and child.name == skill_id:
                    p = child / "SKILL.md"
                    if p.exists():
                        return p
    return None


def _generate_id(name: str) -> str:
    """根据 skill 名称生成短 id"""
    safe = re.sub(r"[^a-zA-Z0-9_-]", "-", name.lower()).strip("-")
    return f"{safe}-{uuid.uuid4().hex[:6]}"


def _parse_skill_md(text: str) -> dict:
    """解析 SKILL.md frontmatter + body"""
    m = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$", text)
    if not m:
        return {"name": "未命名 Skill", "instructions": text, "prompt": text}
    try:
        fm = yaml.safe_load(m.group(1)) or {}
    except Exception:
        # YAML 解析失败（如多行 value 未加引号），降级为纯文本
        return {"name": "未命名 Skill", "instructions": text, "prompt": text}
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
    """读取 .skill.md / SKILL.md 文件并返回 skill 对象，同时扫描子文件"""
    if not filepath.exists():
        return None
    text = filepath.read_text(encoding="utf-8")
    parsed = _parse_skill_md(text)

    # 扫描 scripts / references / assets 子目录
    parent = filepath.parent
    result = {"scripts": [], "references": [], "assets": []}
    for key in ("scripts", "references", "assets"):
        # 目录格式：skills/<name>/SKILL.md → 子目录直接在父目录下
        subdir = parent / key
        if not subdir.is_dir():
            # .skill.md 格式：skills/<id>.skill.md → <id>_{key}/
            subdir = parent / f"{skill_id}_{key}"
        if subdir.is_dir():
            files = []
            for f in sorted(subdir.iterdir()):
                if f.is_file():
                    try:
                        content = f.read_text(encoding="utf-8")
                        files.append({"path": f"{key}/{f.name}", "content": content, "encoding": "utf8"})
                    except (UnicodeDecodeError, PermissionError):
                        import base64
                        raw = f.read_bytes()
                        files.append({"path": f"{key}/{f.name}", "content": base64.b64encode(raw).decode(), "encoding": "base64"})
            result[key] = files

    return {
        "id": skill_id,
        **parsed,
        "enabled": True,
        "source": {"kind": "file"},
        "scripts": result["scripts"],
        "references": result["references"],
        "assets": result["assets"],
    }


@router.get("/api/skills")
async def list_skills(ws: str = DEFAULT_WS):
    """列出指定工作区的所有 skills（兼容新旧两种目录格式）"""
    skills = []
    root = _skill_dir(ws)
    if not root.exists():
        return skills

    def _collect(entry: Path, skill_id: str) -> Optional[dict]:
        if entry.is_file():
            if entry.name.endswith(SKILL_EXT):
                sid = entry.stem
                if sid.endswith(".skill"):
                    sid = sid[:-len(".skill")]
                return _read_skill_file(entry, sid)
            if entry.name == "SKILL.md":
                return _read_skill_file(entry, entry.parent.name)
        if entry.is_dir():
            md = entry / "SKILL.md"
            if md.exists():
                return _read_skill_file(md, entry.name)
            # ★ 新版子目录 .skill.md 格式：skills/<id>/<id>.skill.md
            smd = entry / f"{entry.name}{SKILL_EXT}"
            if smd.exists():
                return _read_skill_file(smd, entry.name)
        return None

    for entry in sorted(root.iterdir(), key=lambda e: e.name):
        if entry.is_file():
            meta = _collect(entry, "")
            if meta:
                skills.append(meta)
        elif entry.is_dir():
            # 先检查目录本身是否是 skill 目录（skills/<name>/SKILL.md）
            meta = _collect(entry, "")
            if meta:
                skills.append(meta)
            # 再检查是否是分类目录（skills/<category>/<name>/SKILL.md）
            for child in sorted(entry.iterdir(), key=lambda e: e.name):
                if child.is_dir():
                    meta = _collect(child, "")
                    if meta:
                        meta.setdefault("category", entry.name)
                        skills.append(meta)
    # ★ 按 id 去重（兼容多种存储格式并存的情况）
    seen_ids = set()
    id_unique = []
    for s in skills:
        sid = s.get("id")
        if sid and sid not in seen_ids:
            seen_ids.add(sid)
            id_unique.append(s)

    # ★ 再按 name 去重：同名 skill 只保留 id 字典序最大的（最新创建的）
    seen_names: dict = {}
    for s in id_unique:
        name = s.get("name", "")
        if name not in seen_names:
            seen_names[name] = s
        else:
            # 保留 id 更大的（字典序更大 ≈ 更晚创建）
            if (s.get("id") or "") > (seen_names[name].get("id") or ""):
                seen_names[name] = s
    return list(seen_names.values())


@router.get("/api/skills/{skill_id}")
async def get_skill(skill_id: str, ws: str = DEFAULT_WS):
    """获取单个 skill 详情"""
    sp = _resolve_skill_path(skill_id, ws)
    if not sp:
        raise HTTPException(404, "Skill 不存在")
    meta = _read_skill_file(sp, skill_id)
    if not meta:
        raise HTTPException(404, "Skill 无法解析")
    return meta


@router.post("/api/skills")
async def create_skill(body: dict, ws: str = DEFAULT_WS):
    """新建 skill（同名时直接返回已有记录，防止重复创建）"""
    name = body.get("name", "未命名 Skill")
    root = _skill_dir(ws)
    root.mkdir(parents=True, exist_ok=True)

    # ★ 同名校验：扫描现有 skills，同名直接返回，避免重复目录
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "-", name.lower()).strip("-")
    for entry in root.iterdir():
        if entry.is_dir() and entry.name.startswith(safe_name + "-"):
            md = entry / "SKILL.md"
            smd = entry / f"{entry.name}{SKILL_EXT}"
            target = md if md.exists() else (smd if smd.exists() else None)
            if target:
                existing = _read_skill_file(target, entry.name)
                if existing and existing.get("name") == name:
                    return existing

    skill_id = _generate_id(name)
    root = _skill_dir(ws)
    root.mkdir(parents=True, exist_ok=True)

    # ★ 加一层子目录，方便后续扩展（scripts/references/assets）
    skill_dir = root / skill_id
    skill_dir.mkdir(parents=True, exist_ok=True)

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

    filepath = skill_dir / f"{skill_id}{SKILL_EXT}"
    filepath.write_text(_serialize_skill_md(meta), encoding="utf-8")
    # ★ 同时将 scripts/references/assets 写入子目录
    for asset in meta.get("assets", []):
        if isinstance(asset, dict) and asset.get("path") and asset.get("content"):
            ap = skill_dir / asset["path"]
            ap.parent.mkdir(parents=True, exist_ok=True)
            ap.write_text(asset["content"], encoding="utf-8")
    return meta


@router.put("/api/skills/{skill_id}")
async def update_skill(skill_id: str, body: dict, ws: str = DEFAULT_WS):
    """更新 skill"""
    sp = _resolve_skill_path(skill_id, ws)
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
    """删除 skill（连文件带目录一并清理）"""
    sp = _resolve_skill_path(skill_id, ws)
    if not sp:
        raise HTTPException(404, "Skill 不存在")
    parent = sp.parent
    skills_root = _skill_dir(ws)
    print(f"[delete_skill] sp={sp}")
    print(f"[delete_skill] parent={parent}")
    print(f"[delete_skill] skills_root={skills_root}")
    print(f"[delete_skill] str(parent)==str(skills_root): {str(parent)==str(skills_root)}")
    # 删除 skill 文件
    sp.unlink(missing_ok=True)
    # ★ 如果文件在子目录里，删整个子目录
    if str(parent) != str(skills_root) and parent.exists():
        print(f"[delete_skill] rmtree: {parent}")
        shutil.rmtree(parent, ignore_errors=True)
    else:
        print(f"[delete_skill] 跳过 rmtree，parent==skills_root 或目录不存在")
    return {"ok": True}


@router.post("/api/skills/upload")
async def upload_skill_zip(
    file: UploadFile = File(...),
    ws: str = Form(""),
):
    """导入 Skill 压缩包（.zip / .tar.gz），解析 SKILL.md 并保存到工作区"""
    if not file.filename:
        raise HTTPException(400, "未提供文件")

    ws = ws.strip() or DEFAULT_WS

    # 用 .suffixes 正确识别 .tar.gz
    raw_suffixes = Path(file.filename).suffixes
    suffix = "".join(raw_suffixes).lower()
    is_tgz = suffix in (".tar.gz", ".tgz")
    is_zip = suffix == ".zip"
    if not is_zip and not is_tgz:
        raise HTTPException(400, f"不支持的格式 {suffix}，请使用 .zip 或 .tar.gz")

    # 写入临时文件
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        shutil.copyfileobj(file.file, tmp)
        tmp_path = Path(tmp.name)

    extract_dir = None
    try:
        # 解压到临时目录
        extract_dir = tmp_path.parent / f"skill_import_{uuid.uuid4().hex[:8]}"
        extract_dir.mkdir(exist_ok=True)

        if is_zip:
            with zipfile.ZipFile(tmp_path, "r") as zf:
                zf.extractall(extract_dir)
        else:
            with tarfile.open(tmp_path, "r:gz") as tf:
                tf.extractall(extract_dir)

        # 查找 SKILL.md（递归、大小写不敏感）
        skill_md_paths = [p for p in extract_dir.rglob("*") if p.is_file() and p.name.lower() == "skill.md"]
        if not skill_md_paths:
            raise HTTPException(400, "压缩包中未找到 SKILL.md")

        # 多技能导入：遍历所有找到的 SKILL.md
        imported_skills = []
        for skill_md_path in skill_md_paths:
            skill_text = skill_md_path.read_text(encoding="utf-8")
            parsed = _parse_skill_md(skill_text)

            skill_name = parsed.get("name", Path(file.filename).stem)
            skill_id = _generate_id(skill_name)

            # 以技能名建子目录，结构：skills/<skill_name>/SKILL.md + scripts/ + references/ + assets/
            root = _skill_dir(ws)
            skill_dir = root / skill_name
            # 如已有同名目录则追加 id
            if skill_dir.exists():
                skill_dir = root / f"{skill_name}_{skill_id[-6:]}"
            skill_dir.mkdir(parents=True, exist_ok=True)

            # 保存 SKILL.md（注入 id 到 frontmatter）
            save_text = skill_text
            if save_text.startswith("---"):
                end_idx = save_text.find("---", 3)
                if end_idx > 0:
                    fm_block = save_text[3:end_idx]
                    rest = save_text[end_idx + 3:]
                    save_text = f"---\nid: {skill_id}\n{fm_block}---{rest}"
                else:
                    save_text = f"---\nid: {skill_id}\n---\n\n{save_text[3:]}"
            else:
                save_text = f"---\nid: {skill_id}\n---\n\n{save_text}"
            (skill_dir / "SKILL.md").write_text(save_text, encoding="utf-8")

            meta: dict = {
                "id": skill_id,
                **parsed,
                "enabled": True,
                "source": {"kind": "upload", "format": suffix.lstrip(".")},
                "scripts": [],
                "references": [],
                "assets": [],
            }

            # 复制 scripts / references / assets 子目录
            src_dir = skill_md_path.parent
            for key in ("scripts", "references", "assets"):
                src = src_dir / key
                if src.exists() and src.is_dir():
                    dst = skill_dir / key
                    if dst.exists():
                        shutil.rmtree(dst)
                    shutil.copytree(src, dst)
                    meta[key] = [p.name for p in src.iterdir()]

            imported_skills.append(meta)

        # 单个技能返回 dict，多个返回列表
        if len(imported_skills) == 1:
            return imported_skills[0]
        return {"imported": imported_skills, "count": len(imported_skills)}

    finally:
        tmp_path.unlink(missing_ok=True)
        if extract_dir and extract_dir.exists():
            shutil.rmtree(extract_dir)


