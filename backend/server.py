"""Quill Backend — Skills / 文件上传 / Hermes Agent 对接"""
from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from pathlib import Path
from typing import Optional
import yaml
import json
import shutil
import uuid
import datetime
from urllib.parse import quote as url_quote
import httpx

# ─── 路径常量 ───
BASE_DIR = Path(__file__).parent / "data"
SKILLS_DIR = BASE_DIR / "skills"
UPLOADS_DIR = BASE_DIR / "uploads"
TEMPLATES_DIR = BASE_DIR / "templates"
WORKSPACES_ROOT = BASE_DIR / "workspaces"
DEFAULT_WS = "default"

for d in (SKILLS_DIR, UPLOADS_DIR, TEMPLATES_DIR, WORKSPACES_ROOT):
    d.mkdir(parents=True, exist_ok=True)
# 确保默认工作区存在
(WORKSPACES_ROOT / DEFAULT_WS).mkdir(parents=True, exist_ok=True)

# ─── Hermes Agent 配置 ───
HERMES_BASE = "http://127.0.0.1:8642"

app = FastAPI(title="Quill Backend", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ══════════════════════════════════════════════
#  Skills API
# ══════════════════════════════════════════════

def _skill_dir(skill_id: str) -> Path:
    return SKILLS_DIR / skill_id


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
        return json.loads(meta_path.read_text(encoding="utf-8"))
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
            continue
        # 先清空旧文件
        bucket_dir = sd / bucket
        if bucket_dir.exists():
            shutil.rmtree(bucket_dir)
        bucket_dir.mkdir(parents=True, exist_ok=True)
        file_list = []
        for f in files:
            if not isinstance(f, dict) or not f.get("path"):
                continue
            rel_path = f["path"]
            content = f.get("content", "")
            encoding = f.get("encoding", "utf8")
            # 写文件到磁盘
            out_path = bucket_dir / rel_path
            out_path.parent.mkdir(parents=True, exist_ok=True)
            if encoding == "base64":
                out_path.write_bytes(base64.b64decode(content))
            else:
                out_path.write_text(content, encoding="utf-8")
            # 记录到 meta 文件列表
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


@app.get("/api/skills")
async def list_skills():
    """列出所有 skills"""
    skills = []
    for d in SKILLS_DIR.iterdir():
        if d.is_dir():
            meta = _read_skill_meta(d.name)
            if meta:
                skills.append(meta)
    return skills


@app.get("/api/skills/{skill_id}")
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


@app.post("/api/skills")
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
        "enabled": True,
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


@app.post("/api/skills/upload")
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

                # 保存文件
                bucket_dir = sd / bucket / Path(rel).parent
                bucket_dir.mkdir(parents=True, exist_ok=True)
                out_path = sd / bucket / rel
                data = zf.read(entry)
                out_path.write_bytes(data)

                is_text = ext in text_exts
                lang_map = {
                    "py": "python", "js": "javascript", "ts": "typescript",
                    "tsx": "typescript", "md": "markdown", "sh": "shell",
                }
                meta[bucket].append({
                    "path": rel,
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


@app.put("/api/skills/{skill_id}")
async def update_skill(skill_id: str, body: dict):
    """更新 skill 元信息及子文件"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    meta = _read_skill_meta(skill_id)
    if not meta:
        raise HTTPException(404, "Skill 元数据不存在")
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


@app.delete("/api/skills/{skill_id}")
async def delete_skill(skill_id: str):
    """删除 skill"""
    sd = _skill_dir(skill_id)
    if not sd.exists():
        raise HTTPException(404, "Skill 不存在")
    shutil.rmtree(sd)
    return {"ok": True}


@app.post("/api/skills/{skill_id}/files")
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


# ══════════════════════════════════════════════
#  文件上传 API
# ══════════════════════════════════════════════

@app.post("/api/uploads")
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


@app.get("/api/uploads/{file_id}/{filename}")
async def download_uploaded_file(file_id: str, filename: str):
    """下载已上传的文件"""
    file_path = UPLOADS_DIR / file_id / filename
    if not file_path.exists():
        raise HTTPException(404, "文件不存在")
    return FileResponse(file_path, filename=filename)


@app.get("/api/uploads")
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


# ══════════════════════════════════════════════
#  模板 API — 从本地目录读取
# ══════════════════════════════════════════════

@app.get("/api/templates")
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
                fm = yaml.safe_load(m.group(1)) or {}
                name = fm.get("name", name)
                emoji = fm.get("emoji", "📄")
                description = fm.get("description", "")
                body = m.group(2) or ""
            templates.append({
                "id": f"tpl-{f.stem}",
                "name": name,
                "emoji": emoji,
                "description": description,
                "body": body,
            })
    return templates


@app.post("/api/templates")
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


@app.post("/api/templates/upload")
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


@app.delete("/api/templates/{template_id}")
async def delete_template(template_id: str):
    """删除模板"""
    stem = template_id.replace("tpl-", "", 1)
    for ext in (".md", ".txt", ".markdown"):
        p = TEMPLATES_DIR / f"{stem}{ext}"
        if p.exists():
            p.unlink()
            return {"ok": True}
    raise HTTPException(404, "模板不存在")


# ══════════════════════════════════════════════
#  Hermes Agent 对接 — http://127.0.0.1:8642
#  使用 OpenAI 兼容 API 格式 (/v1/chat/completions, /v1/models)
# ══════════════════════════════════════════════

from fastapi.responses import StreamingResponse


@app.get("/api/hermes/health")
async def hermes_health():
    """Hermes Agent 健康检查"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/health")
            return {"connected": True, "health": resp.json()}
    except Exception as e:
        return {"connected": False, "error": str(e)}


@app.get("/api/hermes/models")
async def hermes_models():
    """获取 Hermes 可用模型列表"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/v1/models")
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes Agent 连接失败: {e}")


@app.post("/api/hermes/chat")
async def hermes_chat(body: dict):
    """转发聊天请求到 Hermes Agent POST /v1/chat/completions

    请求体 OpenAI 格式：
    { "model": "hermes-agent", "messages": [...], "stream": true/false }

    stream=false 时返回完整 JSON 响应
    stream=true 时返回 SSE 流式响应
    """
    # 确保有 model 字段
    if "model" not in body:
        body["model"] = "hermes-agent"

    stream = body.get("stream", False)

    try:
        if stream:
            # 流式 SSE：透传 Hermes 的 SSE 流
            async def stream_generator():
                async with httpx.AsyncClient(timeout=120.0) as client:
                    async with client.stream(
                        "POST",
                        f"{HERMES_BASE}/v1/chat/completions",
                        json=body,
                    ) as resp:
                        async for chunk in resp.aiter_bytes():
                            yield chunk

            return StreamingResponse(
                stream_generator(),
                media_type="text/event-stream",
                headers={
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive",
                    "X-Accel-Buffering": "no",
                },
            )
        else:
            # 非流式：直接返回 JSON
            async with httpx.AsyncClient(timeout=120.0) as client:
                resp = await client.post(
                    f"{HERMES_BASE}/v1/chat/completions",
                    json=body,
                )
                return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes Agent 响应超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes Agent 连接失败: {e}")


# ══════════════════════════════════════════════
#  Hermes Dashboard API 代理 — http://127.0.0.1:9119
# ══════════════════════════════════════════════

HERMES_DASHBOARD = "http://127.0.0.1:9119"


@app.get("/api/hermes/dashboard/status")
async def hermes_dashboard_status():
    """获取 Hermes Dashboard 状态"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/status")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@app.get("/api/hermes/dashboard/sessions")
async def hermes_dashboard_sessions():
    """列出 Hermes 最近会话"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@app.get("/api/hermes/dashboard/sessions/{session_id}/messages")
async def hermes_dashboard_session_messages(session_id: str):
    """获取 Hermes 会话消息历史"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/{session_id}/messages")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@app.get("/api/hermes/dashboard/sessions/search")
async def hermes_dashboard_session_search(q: str = ""):
    """搜索 Hermes 会话"""
    if not q:
        return {"results": []}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/search", params={"q": q})
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@app.delete("/api/hermes/dashboard/sessions/{session_id}")
async def hermes_dashboard_delete_session(session_id: str):
    """删除 Hermes 会话及其消息历史"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(f"{HERMES_DASHBOARD}/api/sessions/{session_id}")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


# ══════════════════════════════════════════════
#  微信扫码登录 API（代理 Hermes iLink Bot）
# ══════════════════════════════════════════════

# Hermes iLink Bot 服务地址（与 hermes-agent 同机）
HERMES_ILINK = "http://127.0.0.1:8642"


@app.get("/api/wechat/qrcode")
async def wechat_get_qrcode(bot_type: str = "ilink"):
    """获取微信登录二维码

    对应 Hermes: GET ilink/bot/get_bot_qrcode?bot_type=...
    返回 { qrcode, qrcode_img_content }
    """
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{HERMES_ILINK}/ilink/bot/get_bot_qrcode",
                params={"bot_type": bot_type},
            )
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.ConnectError:
        raise HTTPException(502, "Hermes iLink Bot 服务未启动")
    except Exception as e:
        raise HTTPException(502, f"iLink Bot 请求失败: {e}")


@app.get("/api/wechat/qrcode-status")
async def wechat_qrcode_status(qrcode: str):
    """轮询微信扫码状态

    对应 Hermes: GET ilink/bot/get_qrcode_status?qrcode=...
    状态：waiting | scaned | scaned_but_redirect | confirmed
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(
                f"{HERMES_ILINK}/ilink/bot/get_qrcode_status",
                params={"qrcode": qrcode},
            )
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.ConnectError:
        raise HTTPException(502, "Hermes iLink Bot 服务未启动")
    except Exception as e:
        raise HTTPException(502, f"iLink Bot 请求失败: {e}")


# ══════════════════════════════════════════════
#  本地目录浏览 API
# ══════════════════════════════════════════════

TEXT_EXTS = {
    "md", "txt", "markdown", "json", "yaml", "yml", "py", "js", "ts", "tsx",
    "jsx", "sh", "bash", "html", "css", "csv", "xml", "toml", "ini",
    "go", "rs", "java", "rb", "c", "cpp", "h", "hpp", "sql", "env",
    "gitignore", "dockerfile", "makefile", "cfg", "conf", "log", "rst",
    "adoc", "tex", "properties", "gradle",
}

FILE_KIND_MAP = {
    "pdf": "pdf", "docx": "docx", "doc": "doc",
    "png": "image", "jpg": "image", "jpeg": "image",
    "gif": "image", "webp": "image", "svg": "image", "bmp": "image", "ico": "image",
}

# 文本/代码文件 -> 前端 CodePreview 模式
TEXT_PLAIN_EXTS = {"txt", "log", "csv", "env", "gitignore", "conf", "cfg"}

def _text_file_kind(ext: str) -> str:
    """根据扩展名返回 fileKind：md 仍为 markdown 编辑器使用，其余文本走 code/text 预览"""
    if ext in TEXT_PLAIN_EXTS:
        return "text"
    return "code"

EMOJI_MAP = {
    "pdf": "📕", "docx": "📝", "doc": "📝", "image": "🖼️", "markdown": "📄",
    "py": "🐍", "js": "🟨", "ts": "🔷", "tsx": "🔷", "jsx": "🟨",
    "json": "📋", "yaml": "📋", "yml": "📋", "sh": "⚡", "bash": "⚡",
    "html": "🌐", "css": "🎨", "go": "🔵", "rs": "🦀", "java": "☕",
    "sql": "🗃️",
}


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
                "id": f"local-{item.stem}-{uuid.uuid4().hex[:6]}",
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
                "id": f"local-{item.stem}-{uuid.uuid4().hex[:6]}",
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
                    node["fileKind"] = _text_file_kind(ext)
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


@app.post("/api/local/directory")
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


@app.get("/api/local/file")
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


@app.get("/api/local/browse")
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


@app.put("/api/local/file")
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


# ══════════════════════════════════════════════
#  Channel 推送 API & MCP 测试
# ══════════════════════════════════════════════

@app.post("/api/mcp/test")
async def mcp_test_connection(body: dict):
    """测试 MCP Server 连通性并发现 tools

    请求体：{ "url": "...", "transport": "http" | "sse" | "stdio", "token": "" }
    返回：{ ok, serverInfo, tools: [{name, description}] }
    """
    url = body.get("url", "")
    transport = body.get("transport", "http")
    token = body.get("token", "")

    if not url:
        return {"ok": False, "error": "URL 为空"}

    if transport == "stdio":
        return {"ok": False, "error": "stdio 模式暂不支持远程测试"}

    try:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        base_url = url.rstrip("/")

        # 第一步：initialize
        async with httpx.AsyncClient(timeout=10.0) as client:
            init_resp = await client.post(
                base_url,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {},
                        "clientInfo": {"name": "quill-test", "version": "0.1.0"},
                    },
                },
                headers=headers,
            )
            if init_resp.status_code >= 300:
                return {"ok": False, "error": f"Initialize 失败: HTTP {init_resp.status_code}"}

            init_data = init_resp.json()
            server_info = init_data.get("result", {}).get("serverInfo", {})

            # 第二步：发送 initialized 通知
            await client.post(
                base_url,
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                headers=headers,
            )

            # 第三步：列出 tools
            tools = []
            try:
                tools_resp = await client.post(
                    base_url,
                    json={
                        "jsonrpc": "2.0",
                        "id": 2,
                        "method": "tools/list",
                        "params": {},
                    },
                    headers=headers,
                )
                if tools_resp.status_code < 300:
                    tools_data = tools_resp.json()
                    tool_list = tools_data.get("result", {}).get("tools", [])
                    for t in tool_list:
                        tools.append({
                            "name": t.get("name", ""),
                            "description": t.get("description", ""),
                        })
            except Exception:
                pass  # tools/list 失败不影响连接测试

            return {"ok": True, "serverInfo": server_info, "tools": tools}
    except httpx.TimeoutException:
        return {"ok": False, "error": "连接超时"}
    except Exception as e:
        return {"ok": False, "error": str(e)}
# ══════════════════════════════════════════════

@app.post("/api/channel/dispatch")
async def channel_dispatch(body: dict):
    """统一 Channel 推送端点

    请求体：
    {
      "type": "email" | "webhook" | "telegram",
      "config": { ... },  // channel 配置
      "payload": { "title": "...", "content": "...", "conversation": "..." }
    }
    """
    ch_type = body.get("type", "")
    config = body.get("config", {})
    payload = body.get("payload", {})
    title = payload.get("title", "")
    content = payload.get("content", "")

    if ch_type == "webhook":
        url = config.get("url", "")
        method = config.get("method", "POST")
        body_tpl = config.get("bodyTemplate", '{"text": "{{content}}"}')
        if not url:
            return {"ok": False, "error": "webhook url 为空"}
        rendered = body_tpl.replace("{{content}}", content).replace("{{title}}", title)
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.request(method, url, content=rendered, headers={"Content-Type": "application/json"})
                return {"ok": resp.status_code < 300, "status": resp.status_code}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    elif ch_type == "telegram":
        bot_token = config.get("botToken", "")
        chat_id = config.get("chatId", "")
        if not bot_token or not chat_id:
            return {"ok": False, "error": "Telegram bot_token 或 chat_id 为空"}
        text = f"{title}\n\n{content}" if title else content
        tg_url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.post(tg_url, json={"chat_id": chat_id, "text": text, "parse_mode": "Markdown"})
                return {"ok": resp.status_code == 200, "status": resp.status_code}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    elif ch_type == "email":
        to_address = config.get("toAddress", "")
        from_address = config.get("fromAddress", "")
        from_name = config.get("fromName", "")
        subject = title or "AI 回复"
        smtp_host = config.get("smtpHost", "")
        smtp_port = config.get("smtpPort", 465)
        smtp_user = config.get("smtpUser", "")
        smtp_password = config.get("smtpPassword", "")
        smtp_secure = config.get("smtpSecure", True)
        protocol = config.get("protocol", "lovable-cloud")

        if not to_address:
            return {"ok": False, "error": "邮件收件人为空"}

        # SMTP 模式：使用真实 SMTP 发送
        if protocol == "smtp+imap" and smtp_host:
            try:
                import smtplib
                from email.mime.text import MIMEText
                from email.mime.multipart import MIMEMultipart

                msg = MIMEMultipart()
                msg["Subject"] = subject
                msg["From"] = f"{from_name} <{from_address}>" if from_name else from_address
                msg["To"] = to_address
                msg.attach(MIMEText(content, "plain", "utf-8"))

                if smtp_secure:
                    server = smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=30)
                else:
                    server = smtplib.SMTP(smtp_host, smtp_port, timeout=30)
                    server.starttls()

                if smtp_user and smtp_password:
                    server.login(smtp_user, smtp_password)
                server.sendmail(from_address, [to_address], msg.as_string())
                server.quit()
                return {"ok": True, "note": f"邮件已发送至 {to_address}"}
            except Exception as e:
                return {"ok": False, "error": f"SMTP 发送失败: {e}"}
        else:
            # Lovable Cloud / 无 SMTP 配置：记录日志
            print(f"[EMAIL] From: {from_address} → To: {to_address} | Subject: {subject}")
            print(f"[EMAIL] Body: {content[:200]}...")
            return {"ok": True, "note": "邮件推送已记录（需配置 SMTP 才能实际发送）"}

    elif ch_type == "wechat":
        recipient = config.get("recipient", "filehelper")
        print(f"[WECHAT] → {recipient} | {title}")
        print(f"[WECHAT] Body: {content[:200]}...")
        return {"ok": True, "note": "微信推送需对接 Hermes 桥接"}

    else:
        return {"ok": False, "error": f"不支持的 channel 类型: {ch_type}"}


# ══════════════════════════════════════════════
#  Workspace API — 工作区目录管理（后端存储）
# ══════════════════════════════════════════════

def _get_ws_dir(ws: str) -> Path:
    """获取工作区目录，带安全检查"""
    ws_dir = WORKSPACES_ROOT / ws
    try:
        ws_dir.resolve().relative_to(WORKSPACES_ROOT.resolve())
    except ValueError:
        raise HTTPException(403, "工作区名称非法")
    return ws_dir


# ─── 工作区管理 ───

@app.get("/api/workspaces")
async def list_workspaces():
    """列出所有工作区"""
    workspaces = []
    if WORKSPACES_ROOT.exists():
        for d in sorted(WORKSPACES_ROOT.iterdir()):
            if d.is_dir() and not d.name.startswith("."):
                workspaces.append({"name": d.name})
    return {"workspaces": workspaces}


@app.post("/api/workspaces")
async def create_workspace(body: dict):
    """创建新工作区"""
    name = body.get("name", "").strip()
    if not name:
        raise HTTPException(400, "缺少工作区名称")
    if "/" in name or "\\" in name or ".." in name:
        raise HTTPException(400, "名称包含非法字符")
    ws_dir = WORKSPACES_ROOT / name
    if ws_dir.exists():
        raise HTTPException(409, f"工作区已存在: {name}")
    ws_dir.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "name": name}


@app.delete("/api/workspaces/{ws_name}")
async def delete_workspace(ws_name: str):
    """删除工作区"""
    ws_dir = _get_ws_dir(ws_name)
    if not ws_dir.exists():
        raise HTTPException(404, f"工作区不存在: {ws_name}")
    if ws_name == DEFAULT_WS:
        raise HTTPException(400, "不能删除默认工作区")
    shutil.rmtree(ws_dir)
    return {"ok": True}


@app.put("/api/workspaces/{ws_name}")
async def rename_workspace(ws_name: str, body: dict):
    """重命名工作区"""
    new_name = (body.get("new_name") or "").strip()
    if not new_name:
        raise HTTPException(400, "缺少新名称")
    if "/" in new_name or "\\" in new_name or ".." in new_name:
        raise HTTPException(400, "名称包含非法字符")
    if ws_name == DEFAULT_WS:
        raise HTTPException(400, "不能重命名默认工作区")
    ws_dir = _get_ws_dir(ws_name)
    if not ws_dir.exists():
        raise HTTPException(404, f"工作区不存在: {ws_name}")
    new_dir = WORKSPACES_ROOT / new_name
    if new_dir.exists():
        raise HTTPException(409, f"目标名称已存在: {new_name}")
    ws_dir.rename(new_dir)
    return {"ok": True, "name": new_name}


@app.get("/api/workspaces/{ws_name}/download")
async def download_workspace(ws_name: str):
    """打包并下载整个工作区为 zip"""
    ws_dir = _get_ws_dir(ws_name)
    if not ws_dir.exists():
        raise HTTPException(404, f"工作区不存在: {ws_name}")
    import tempfile
    tmp_dir = Path(tempfile.mkdtemp(prefix="ws-zip-"))
    archive_base = tmp_dir / ws_name
    archive_path = shutil.make_archive(str(archive_base), "zip", root_dir=str(ws_dir))
    return FileResponse(
        archive_path,
        media_type="application/zip",
        filename=f"{ws_name}.zip",
    )


@app.post("/api/workspace/import-dir")
async def import_directory(body: dict):
    """将本地目录复制到后端工作区存储"""
    src_path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not src_path:
        raise HTTPException(400, "缺少目录路径")
    src = Path(src_path)
    if not src.exists() or not src.is_dir():
        raise HTTPException(404, f"目录不存在: {src_path}")

    ws_dir = _get_ws_dir(ws)
    dir_name = src.name
    dest = ws_dir / dir_name

    if dest.exists():
        shutil.rmtree(dest)

    shutil.copytree(src, dest, ignore=shutil.ignore_patterns(
        "node_modules", "__pycache__", ".git", ".next", "dist", "build",
        ".venv", "venv", ".DS_Store", "*.pyc",
    ))

    tree = _workspace_to_tree(dest, ws)
    return {
        "root": dir_name,
        "tree": tree,
        "importedFrom": str(src),
    }


@app.post("/api/workspace/create-file")
async def create_workspace_file(body: dict):
    """在工作区新建文件"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件路径")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    # 安全检查
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if p.exists():
        raise HTTPException(409, f"文件已存在: {path}")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("", encoding="utf-8")
    ext = p.suffix.lstrip(".").lower()
    emoji = EMOJI_MAP.get(ext, "📄")
    rel_path = str(p.relative_to(ws_dir)).replace("\\", "/")
    is_md = ext in ("md", "markdown")
    node = {
        "id": f"ws-{uuid.uuid4().hex[:8]}",
        "name": p.name,
        "type": "doc",
        "emoji": emoji,
        "status": "saved",
        "content": "",
        "kind": "markdown" if is_md else "file",
        "tags": [],
        "updatedAt": "刚刚",
        "workspacePath": rel_path,
    }
    if not is_md and ext in TEXT_EXTS:
        node["fileKind"] = _text_file_kind(ext)
    return node


@app.post("/api/workspace/create-folder")
async def create_workspace_folder(body: dict):
    """在工作区新建文件夹"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件夹路径")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if p.exists():
        raise HTTPException(409, f"文件夹已存在: {path}")
    p.mkdir(parents=True, exist_ok=True)
    rel_path = str(p.relative_to(ws_dir)).replace("\\", "/")
    return {
        "id": f"ws-{uuid.uuid4().hex[:8]}",
        "name": p.name,
        "type": "folder",
        "emoji": "📁",
        "children": [],
        "tags": [],
        "updatedAt": "刚刚",
        "workspacePath": rel_path,
    }


@app.post("/api/workspace/upload")
async def upload_to_workspace(
    file: UploadFile = File(...),
    ws: str = Form(DEFAULT_WS),
    relpath: str = Form(""),
):
    """上传单个文件到工作区"""
    if not file.filename:
        raise HTTPException(400, "缺少文件名")
    ws_dir = _get_ws_dir(ws)

    # 解析相对路径（来自 webkitRelativePath，可保留目录结构）
    rel = (relpath or "").replace("\\", "/").strip("/")
    if rel:
        # 安全校验：禁止绝对路径与 .. 越权
        parts = [p for p in rel.split("/") if p and p != "."]
        if any(p == ".." for p in parts) or Path(rel).is_absolute():
            raise HTTPException(400, "非法的相对路径")
        rel_clean = "/".join(parts)
    else:
        rel_clean = file.filename

    dest = ws_dir / rel_clean
    dest.parent.mkdir(parents=True, exist_ok=True)
    content = await file.read()
    dest.write_bytes(content)

    ext = Path(rel_clean).suffix.lstrip(".").lower()
    file_kind = FILE_KIND_MAP.get(ext)
    emoji = EMOJI_MAP.get(ext, "📄")

    node = {
        "id": f"ws-{uuid.uuid4().hex[:8]}",
        "name": Path(rel_clean).name,
        "type": "doc",
        "emoji": emoji,
        "status": "saved",
        "updatedAt": "刚刚",
    }
    if ext in TEXT_EXTS:
        node["kind"] = "markdown" if ext in ("md", "txt", "markdown", "rst") else "file"
        try:
            node["content"] = content.decode("utf-8")
        except UnicodeDecodeError:
            node["kind"] = "file"
        if node["kind"] == "file" and "content" in node:
            node["fileKind"] = _text_file_kind(ext)
    elif file_kind:
        node["kind"] = "file"
        node["fileKind"] = file_kind
        node["dataUrl"] = f"/api/workspace/file?path={url_quote(rel_clean, safe='')}&ws={url_quote(ws, safe='')}"
    else:
        node["kind"] = "file"
        node["fileKind"] = "file"
        node["dataUrl"] = f"/api/workspace/file?path={url_quote(rel_clean, safe='')}&ws={url_quote(ws, safe='')}"
    return node


@app.get("/api/workspace/tree")
async def get_workspace_tree(ws: str = DEFAULT_WS):
    """获取工作区目录树"""
    ws_dir = _get_ws_dir(ws)
    tree = _workspace_to_tree(ws_dir, ws)
    return {"tree": tree}


@app.get("/api/workspace/search")
async def search_workspace(q: str = "", ws: str = DEFAULT_WS):
    """搜索工作区文档内容，返回匹配的文件路径和内容片段"""
    if not q:
        return {"results": []}
    ws_dir = _get_ws_dir(ws)
    if not ws_dir.exists():
        return {"results": []}

    results = []
    q_lower = q.lower()
    for f in ws_dir.rglob("*"):
        if f.is_dir() or f.name.startswith("."):
            continue
        ext = f.suffix.lstrip(".").lower()
        if ext not in TEXT_EXTS:
            continue
        try:
            content = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, PermissionError):
            continue

        rel_path = str(f.relative_to(ws_dir)).replace("\\", "/")
        content_lower = content.lower()

        # 关键词匹配
        if q_lower in content_lower or q_lower in f.name.lower():
            # 找到匹配行的上下文
            lines = content.split("\n")
            snippets = []
            for i, line in enumerate(lines):
                if q_lower in line.lower():
                    start = max(0, i - 1)
                    end = min(len(lines), i + 2)
                    snippet = "\n".join(lines[start:end])
                    snippets.append(f"L{start+1}: {snippet}")
                    if len(snippets) >= 3:
                        break
            results.append({
                "path": rel_path,
                "name": f.name,
                "snippets": snippets,
                "lineCount": len(lines),
            })
            if len(results) >= 10:
                break
    return {"results": results}


@app.get("/api/workspace/semantic-search")
async def semantic_search_workspace(q: str = "", ws: str = DEFAULT_WS):
    """语义搜索：先取所有文件内容，再用 Hermes AI 评估相关性并排序"""
    if not q:
        return {"results": []}
    ws_dir = _get_ws_dir(ws)
    if not ws_dir.exists():
        return {"results": []}

    # 第一步：收集所有文本文件内容（最多 20 个）
    candidates = []
    for f in sorted(ws_dir.rglob("*"), key=lambda p: (not p.is_file(), p.name.lower())):
        if f.is_dir() or f.name.startswith("."):
            continue
        ext = f.suffix.lstrip(".").lower()
        if ext not in TEXT_EXTS:
            continue
        try:
            content = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, PermissionError):
            continue
        rel_path = str(f.relative_to(ws_dir)).replace("\\", "/")
        # 截断过长内容
        preview = content[:1500] if len(content) > 1500 else content
        candidates.append({"path": rel_path, "name": f.name, "preview": preview, "lineCount": content.count("\n") + 1})
        if len(candidates) >= 20:
            break

    if not candidates:
        return {"results": []}

    # 第二步：用 Hermes AI 评估每个文件与查询的相关性
    file_list = "\n".join([f"{i+1}. {c['path']} ({c['lineCount']} lines): {c['preview'][:200]}" for i, c in enumerate(candidates)])
    prompt = f"""Given the user query: "{q}"

Rank the following files by relevance to the query. Return ONLY a JSON array of objects with "path" and "relevance" (1-10 score).
Example: [{{"path": "file1.md", "relevance": 9}}, {{"path": "file2.md", "relevance": 3}}]

Files:
{file_list}"""

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{HERMES_BASE}/v1/chat/completions",
                json={
                    "model": "hermes-agent",
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": False,
                    "max_tokens": 1000,
                },
            )
            text = resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
            # 解析 AI 返回的 JSON
            import re
            json_match = re.search(r'\[.*\]', text, re.DOTALL)
            if json_match:
                ranked = json.loads(json_match.group())
                # 合并 AI 排序结果与原始文件信息
                path_to_candidate = {c["path"]: c for c in candidates}
                results = []
                for item in sorted(ranked, key=lambda x: x.get("relevance", 0), reverse=True):
                    path = item.get("path", "")
                    if path in path_to_candidate and item.get("relevance", 0) >= 3:
                        c = path_to_candidate[path]
                        results.append({
                            "path": c["path"],
                            "name": c["name"],
                            "snippets": [c["preview"][:300]],
                            "lineCount": c["lineCount"],
                            "relevance": item.get("relevance", 0),
                        })
                return {"results": results[:10]}
    except Exception as e:
        pass  # AI 搜索失败时回退到关键词搜索

    # 回退：关键词搜索
    return await search_workspace(q, ws)


# 上下文注入时排除的目录（构建产物、依赖、缓存等）
CONTEXT_SKIP_DIRS = {"node_modules", "dist", "build", ".nuxt", ".next", ".output", "out",
                     "__pycache__", ".git", ".qoder", ".vscode", ".idea",
                     "fgyz", "cache", "coverage"}

# 上下文注入时仅在构建产物子目录下排除的目录（如 FY-pro/public、FY-pro/assets）
CONTEXT_SKIP_SUBDIRS = {"public", "static", "assets"}

# 上下文注入时排除的文件名模式（含 hash 的构建产物）
import re as _re
_CONTEXT_HASH_FILE_RE = _re.compile(r"[-_][a-zA-Z0-9]{6,}\.(js|css)$")


def _is_context_skip_file(f: Path, ws_dir: Path) -> bool:
    """判断文件是否应从上下文注入中跳过"""
    # 排除隐藏文件
    if f.name.startswith("."):
        return True
    # 排除大文件（package-lock.json 等）
    if f.name in ("package-lock.json", "yarn.lock", "bun.lock", "bun.lockb", "pnpm-lock.yaml"):
        return True
    # 排除含 hash 的构建产物文件名（如 404-bH2CDLWH.js）
    if _CONTEXT_HASH_FILE_RE.search(f.name):
        return True
    # 排除特定目录下的文件
    try:
        rel = f.relative_to(ws_dir)
        parts = rel.parts
        for part in parts:
            if part in CONTEXT_SKIP_DIRS:
                return True
        # 仅排除顶层项目下的 assets/public/static 子目录（构建产物）
        # 但保留 src/assets 等源码目录下的文件
        if len(parts) >= 3 and parts[1] in CONTEXT_SKIP_SUBDIRS:
            return True
    except ValueError:
        return True
    return False


@app.get("/api/workspace/context")
async def get_workspace_context(ws: str = DEFAULT_WS, max_files: int = 50, max_chars: int = 100000):
    """获取工作区所有文本文件的内容摘要，用于 AI 上下文注入"""
    ws_dir = _get_ws_dir(ws)
    if not ws_dir.exists():
        return {"files": [], "total": 0}

    # 先收集所有源码文件，过滤掉构建产物
    all_files = []
    for f in ws_dir.rglob("*"):
        if f.is_dir():
            continue
        if _is_context_skip_file(f, ws_dir):
            continue
        ext = f.suffix.lstrip(".").lower()
        if ext not in TEXT_EXTS:
            continue
        all_files.append(f)
    # 按相对路径排序，保持目录结构一致
    all_files.sort(key=lambda p: str(p.relative_to(ws_dir)).replace("\\", "/").lower())

    files = []
    total_chars = 0
    for f in all_files:
        try:
            content = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, PermissionError):
            continue

        rel_path = str(f.relative_to(ws_dir)).replace("\\", "/")
        # 截断过长文件
        truncated = len(content) > 3000
        display_content = content[:3000] if truncated else content
        total_chars += len(display_content)

        files.append({
            "path": rel_path,
            "name": f.name,
            "content": display_content,
            "truncated": truncated,
            "totalLines": content.count("\n") + 1,
        })

        if len(files) >= max_files or total_chars >= max_chars:
            break

    return {"files": files, "total": len(files), "totalChars": total_chars}


@app.get("/api/workspace/file")
async def read_workspace_file(path: str = "", ws: str = DEFAULT_WS):
    """读取工作区文件内容"""
    if not path:
        raise HTTPException(400, "缺少文件路径")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    # 安全检查：不允许路径穿越
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists() or not p.is_file():
        raise HTTPException(404, f"文件不存在: {path}")

    ext = p.suffix.lstrip(".").lower()
    if ext in TEXT_EXTS:
        try:
            content = p.read_text(encoding="utf-8")
            return {"id": f"ws-{p.stem}", "name": p.name, "content": content, "workspacePath": path}
        except UnicodeDecodeError:
            pass
    return FileResponse(p, filename=p.name)


@app.put("/api/workspace/file")
async def save_workspace_file(body: dict):
    """保存文件到工作区"""
    path = body.get("path", "")
    content = body.get("content", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件路径")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists():
        raise HTTPException(404, f"文件不存在: {path}")
    try:
        p.write_text(content, encoding="utf-8")
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, f"保存失败: {e}")


@app.put("/api/workspace/rename")
async def rename_workspace_item(body: dict):
    """重命名工作区文件或文件夹"""
    old_path = body.get("oldPath", "")
    new_name = body.get("newName", "")
    ws = body.get("ws", DEFAULT_WS)
    if not old_path or not new_name:
        raise HTTPException(400, "缺少路径或新名称")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / old_path
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists():
        raise HTTPException(404, f"不存在: {old_path}")
    new_p = p.parent / new_name
    if new_p.exists():
        raise HTTPException(409, f"名称已存在: {new_name}")
    try:
        p.rename(new_p)
        new_rel = str(new_p.relative_to(ws_dir)).replace("\\", "/")
        return {"ok": True, "newPath": new_rel}
    except Exception as e:
        raise HTTPException(500, f"重命名失败: {e}")


@app.delete("/api/workspace/item")
async def delete_workspace_item(body: dict):
    """删除工作区中的文件或目录"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少路径")
    ws_dir = _get_ws_dir(ws)
    p = ws_dir / path
    # 安全检查：不允许路径穿越
    try:
        p.resolve().relative_to(ws_dir.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists():
        raise HTTPException(404, f"不存在: {path}")
    try:
        if p.is_dir():
            shutil.rmtree(p)
        else:
            p.unlink()
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, f"删除失败: {e}")


@app.delete("/api/workspace/tree")
async def clear_workspace(ws: str = DEFAULT_WS):
    """清空工作区"""
    ws_dir = _get_ws_dir(ws)
    if ws_dir.exists():
        shutil.rmtree(ws_dir)
        ws_dir.mkdir(parents=True, exist_ok=True)
    return {"ok": True}


def _workspace_to_tree(dir_path: Path, ws: str = DEFAULT_WS, max_depth: int = 5) -> list:
    """将工作区目录转为 DocNode 树"""
    if max_depth <= 0:
        return []
    nodes = []
    try:
        items = sorted(dir_path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except PermissionError:
        return nodes

    for item in items:
        if item.name.startswith("."):
            continue

        # 相对于工作区根目录的路径
        ws_dir = _get_ws_dir(ws)
        rel_path = str(item.relative_to(ws_dir)).replace("\\", "/")

        if item.is_dir():
            children = _workspace_to_tree(item, ws, max_depth - 1)
            node = {
                "id": f"ws-{uuid.uuid4().hex[:8]}",
                "name": item.name,
                "type": "folder",
                "emoji": "📁",
                "children": children,
                "tags": [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": rel_path,
            }
            nodes.append(node)
        elif item.is_file():
            ext = item.suffix.lstrip(".").lower()
            file_kind = FILE_KIND_MAP.get(ext)
            emoji = EMOJI_MAP.get(ext, "📄")

            content = None
            if ext in TEXT_EXTS:
                try:
                    content = item.read_text(encoding="utf-8")
                except (UnicodeDecodeError, PermissionError):
                    content = None

            node = {
                "id": f"ws-{uuid.uuid4().hex[:8]}",
                "name": item.name,
                "type": "doc",
                "emoji": emoji,
                "status": "saved",
                "tags": [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": rel_path,
            }
            if content is not None:
                node["content"] = content
                if ext in ("md", "markdown"):
                    node["kind"] = "markdown"
                else:
                    node["kind"] = "file"
                    node["fileKind"] = _text_file_kind(ext)
            elif file_kind:
                node["kind"] = "file"
                node["fileKind"] = file_kind
                node["dataUrl"] = f"http://localhost:8000/api/workspace/file?path={url_quote(rel_path, safe='')}&ws={url_quote(ws, safe='')}"
            else:
                node["kind"] = "file"
                node["fileKind"] = "file"
                node["dataUrl"] = f"http://localhost:8000/api/workspace/file?path={url_quote(rel_path, safe='')}&ws={url_quote(ws, safe='')}"
            nodes.append(node)
    return nodes


# ══════════════════════════════════════════════
#  Quest 批量任务 API
# ══════════════════════════════════════════════

QUESTS_DIR = BASE_DIR / "quests"
QUESTS_DIR.mkdir(parents=True, exist_ok=True)


def _quest_path(quest_id: str) -> Path:
    return QUESTS_DIR / f"{quest_id}.json"


def _read_quest(quest_id: str) -> Optional[dict]:
    p = _quest_path(quest_id)
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def _write_quest(quest: dict):
    p = _quest_path(quest["id"])
    p.write_text(json.dumps(quest, ensure_ascii=False, indent=2), encoding="utf-8")


@app.get("/api/quests")
async def list_quests():
    """列出所有 Quest"""
    quests = []
    for f in sorted(QUESTS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            quests.append(json.loads(f.read_text(encoding="utf-8")))
        except:
            pass
    return quests


@app.post("/api/quests")
async def create_quest(body: dict):
    """创建 Quest 并通过 Hermes 后台执行"""
    quest_id = f"q-{uuid.uuid4().hex[:8]}"
    quest_type = body.get("type", "generate")
    brief = body.get("brief", "")
    targets = body.get("targets", "")
    ws = body.get("ws", DEFAULT_WS)

    labels = {"generate": "生成", "rewrite": "重写", "translate": "翻译", "summarize": "摘要", "style": "风格统一"}
    title = f"{labels.get(quest_type, '处理')}：{brief[:36] or targets}"

    quest = {
        "id": quest_id,
        "title": title,
        "type": quest_type,
        "status": "running",
        "progress": 0,
        "total": 6,
        "startedAt": "刚刚",
        "steps": [
            {"label": "Planning · 解析任务", "state": "running"},
            {"label": "Reading · 加载文档", "state": "pending"},
            {"label": "Drafting · 处理中", "state": "pending"},
            {"label": "Review · 等待审批", "state": "pending"},
        ],
        "brief": brief,
        "targets": targets,
        "ws": ws,
        "createdAt": datetime.datetime.now().isoformat(),
    }
    _write_quest(quest)

    # 后台异步执行 Quest
    import asyncio
    asyncio.create_task(_execute_quest(quest_id))

    return quest


async def _execute_quest(quest_id: str):
    """后台执行 Quest：通过 Hermes 逐步处理"""
    quest = _read_quest(quest_id)
    if not quest:
        return

    ws = quest.get("ws", DEFAULT_WS)
    brief = quest.get("brief", "")
    quest_type = quest.get("type", "generate")

    # Step 1: Planning
    quest["steps"][0]["state"] = "done"
    quest["steps"][1]["state"] = "running"
    quest["progress"] = 1
    _write_quest(quest)

    # Step 2: Reading - 获取工作区文件列表
    ws_dir = WORKSPACES_ROOT / ws
    files = []
    if ws_dir.exists():
        for f in ws_dir.rglob("*"):
            if f.is_file() and f.suffix.lstrip(".").lower() in TEXT_EXTS and not f.name.startswith("."):
                files.append(str(f.relative_to(ws_dir)).replace("\\", "/"))

    quest["steps"][1]["state"] = "done"
    quest["steps"][2]["state"] = "running"
    quest["progress"] = 2
    quest["total"] = max(len(files), 1)
    _write_quest(quest)

    # Step 3: Drafting - 用 Hermes 处理每个文件
    for i, fpath in enumerate(files[:20]):  # 最多处理 20 个文件
        try:
            file_path = ws_dir / fpath
            content = file_path.read_text(encoding="utf-8")

            type_prompts = {
                "translate": f"请将以下内容翻译为中文，保留代码块和技术术语原文：\n\n{content}",
                "rewrite": f"请重写以下内容，保持原意但提升表达：\n\n{content}",
                "summarize": f"请总结以下内容的要点：\n\n{content}",
                "style": f"请将以下内容统一为专业但友好的语气：\n\n{content}",
                "generate": f"请基于以下内容生成文档：\n\n{brief}\n\n当前文件内容：\n{content}",
            }
            prompt = type_prompts.get(quest_type, type_prompts["generate"])

            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    f"{HERMES_BASE}/v1/chat/completions",
                    json={
                        "model": "hermes-agent",
                        "messages": [{"role": "user", "content": prompt[:3000]}],
                        "stream": False,
                    },
                )
                result = resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
                # 将结果写回文件
                if result:
                    file_path.write_text(result, encoding="utf-8")
        except Exception as e:
            print(f"[QUEST] Error processing {fpath}: {e}")

        quest["progress"] = i + 3
        _write_quest(quest)

    # Step 4: Review
    quest["steps"][2]["state"] = "done"
    quest["steps"][3]["state"] = "running"
    quest["status"] = "review"
    quest["progress"] = quest["total"]
    _write_quest(quest)


@app.get("/api/quests/{quest_id}")
async def get_quest(quest_id: str):
    quest = _read_quest(quest_id)
    if not quest:
        raise HTTPException(404, "Quest 不存在")
    return quest


@app.put("/api/quests/{quest_id}/approve")
async def approve_quest(quest_id: str):
    quest = _read_quest(quest_id)
    if not quest:
        raise HTTPException(404, "Quest 不存在")
    quest["status"] = "done"
    quest["steps"][3]["state"] = "done"
    _write_quest(quest)
    return quest


@app.delete("/api/quests/{quest_id}")
async def delete_quest(quest_id: str):
    p = _quest_path(quest_id)
    if not p.exists():
        raise HTTPException(404, "Quest 不存在")
    p.unlink()
    return {"ok": True}


@app.get("/api/health")
async def health():
    return {"status": "ok", "time": datetime.datetime.now().isoformat()}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)
