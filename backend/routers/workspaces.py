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
from user_config import get_user_hermes_base, hermes_auth_headers

router = APIRouter()

# ══════════════════════════════════════════════
#  Workspace API — 工作区目录管理（后端存储）
# ══════════════════════════════════════════════

def _get_ws_dir(ws: str) -> Path:
    """获取当前用户的工作区目录，带安全检查（不自动创建）"""
    user_root = get_user_workspaces_root()
    ws_dir = user_root / ws
    try:
        ws_dir.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "工作区名称非法")
    return ws_dir


def _resolve_file_path(path: str, ws: str, user: str = "") -> Path:
    """解析文件路径（skills 现在是 workspace 内的普通子文件夹）"""
    user_root = get_user_workspaces_root(user)
    ws_dir = user_root / ws
    try:
        ws_dir.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "工作区名称非法")
    return ws_dir / path


# ─── 工作区管理 ───

@router.get("/api/workspaces")
async def list_workspaces():
    """列出当前用户的所有工作区"""
    user_root = get_user_workspaces_root()
    workspaces = []
    if user_root.exists():
        for d in sorted(user_root.iterdir()):
            if d.is_dir() and not d.name.startswith("."):
                workspaces.append({"name": d.name})
    # 如果用户还没有任何工作区，自动创建 default
    if not workspaces:
        (user_root / DEFAULT_WS).mkdir(parents=True, exist_ok=True)
        workspaces.append({"name": DEFAULT_WS})
    return {"workspaces": workspaces}


@router.post("/api/workspaces")
async def create_workspace(body: dict):
    """为当前用户创建新工作区"""
    name = body.get("name", "").strip()
    if not name:
        raise HTTPException(400, "缺少工作区名称")
    if "/" in name or "\\" in name or ".." in name:
        raise HTTPException(400, "名称包含非法字符")
    user_root = get_user_workspaces_root()
    ws_dir = user_root / name
    if ws_dir.exists():
        raise HTTPException(409, f"工作区已存在: {name}")
    ws_dir.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "name": name}


@router.delete("/api/workspaces/{ws_name}")
async def delete_workspace(ws_name: str):
    """删除工作区"""
    ws_dir = _get_ws_dir(ws_name)
    if not ws_dir.exists():
        raise HTTPException(404, f"工作区不存在: {ws_name}")
    if ws_name == DEFAULT_WS:
        raise HTTPException(400, "不能删除默认工作区")
    shutil.rmtree(ws_dir)
    return {"ok": True}


@router.put("/api/workspaces/{ws_name}")
async def rename_workspace(ws_name: str, body: dict):
    """重命名工作区"""
    new_name = (body.get("new_name") or "").strip()
    if not new_name:
        raise HTTPException(400, "缺少新名称")
    if "/" in new_name or "\\" in new_name or ".." in new_name:
        raise HTTPException(400, "名称包含非法字符")
    if ws_name == DEFAULT_WS:
        raise HTTPException(400, "不能重命名默认工作区")
    user_root = get_user_workspaces_root()
    ws_dir = _get_ws_dir(ws_name)
    if not ws_dir.exists():
        raise HTTPException(404, f"工作区不存在: {ws_name}")
    new_dir = user_root / new_name
    if new_dir.exists():
        raise HTTPException(409, f"目标名称已存在: {new_name}")
    ws_dir.rename(new_dir)
    return {"ok": True, "name": new_name}


@router.get("/api/workspaces/{ws_name}/download")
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


@router.post("/api/workspace/import-dir")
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


@router.post("/api/workspace/create-file")
async def create_workspace_file(body: dict):
    """在工作区新建文件"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件路径")
    p = _resolve_file_path(path, ws)
    # 安全检查
    user_root = get_user_workspaces_root()
    try:
        p.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if p.exists():
        raise HTTPException(409, f"文件已存在: {path}")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("", encoding="utf-8")
    ext = p.suffix.lstrip(".").lower()
    emoji = EMOJI_MAP.get(ext, "📄")
    is_skill = p.name.endswith(".skill.md")
    # ★ 路径相对于工作区目录，兼容 _resolve_file_path
    rel_path = str(p.relative_to(_get_ws_dir(ws))).replace("\\", "/")
    is_md = ext in ("md", "markdown")
    node = {
        "id": f"ws-{rel_path}",
        "name": p.name,
        "type": "doc",
        "emoji": "🔧" if is_skill else emoji,
        "status": "saved",
        "content": "",
        "kind": "markdown" if is_md else "file",
        "tags": ["skill"] if is_skill else [],
        "updatedAt": "刚刚",
        "workspacePath": rel_path,
    }
    if not is_md and ext in TEXT_EXTS:
        node["fileKind"] = get_text_file_kind(ext)
    return node


@router.post("/api/workspace/create-folder")
async def create_workspace_folder(body: dict):
    """在工作区新建文件夹"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件夹路径")
    p = _resolve_file_path(path, ws)
    user_root = get_user_workspaces_root()
    try:
        p.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if p.exists():
        raise HTTPException(409, f"文件夹已存在: {path}")
    p.mkdir(parents=True, exist_ok=True)
    rel_path = str(p.relative_to(_get_ws_dir(ws))).replace("\\", "/")
    return {
        "id": f"ws-{rel_path}",
        "name": p.name,
        "type": "folder",
        "emoji": "📁",
        "children": [],
        "tags": [],
        "updatedAt": "刚刚",
        "workspacePath": rel_path,
    }


@router.post("/api/workspace/upload")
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
        "id": f"ws-{rel_clean}",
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
            node["fileKind"] = get_text_file_kind(ext)
    elif file_kind:
        node["kind"] = "file"
        node["fileKind"] = file_kind
        node["dataUrl"] = f"/api/workspace/file?path={url_quote(rel_clean, safe='')}&ws={url_quote(ws, safe='')}&user={url_quote(get_current_user_id(), safe='')}"
    else:
        node["kind"] = "file"
        node["fileKind"] = "file"
        node["dataUrl"] = f"/api/workspace/file?path={url_quote(rel_clean, safe='')}&ws={url_quote(ws, safe='')}&user={url_quote(get_current_user_id(), safe='')}"
    return node


@router.get("/api/workspace/tree")
async def get_workspace_tree(ws: str = DEFAULT_WS):
    """获取工作区目录树"""
    ws_dir = _get_ws_dir(ws)
    tree = _workspace_to_tree(ws_dir, ws)
    return {"tree": tree}


@router.get("/api/workspace/search")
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


@router.get("/api/workspace/semantic-search")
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
        base = get_user_hermes_base()
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{base}/v1/chat/completions",
                json={
                    "model": "hermes-agent",
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": False,
                    "max_tokens": 1000,
                },
                headers=hermes_auth_headers(content_type=True),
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


@router.get("/api/workspace/context")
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


@router.get("/api/workspace/file")
async def read_workspace_file(path: str = "", ws: str = DEFAULT_WS, user: str = ""):
    """读取工作区文件内容"""
    if not path:
        raise HTTPException(400, "缺少文件路径")
    p = _resolve_file_path(path, ws, user)
    user_root = get_user_workspaces_root(user)
    try:
        p.resolve().relative_to(user_root.resolve())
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


@router.put("/api/workspace/file")
async def save_workspace_file(body: dict):
    """保存文件到工作区"""
    path = body.get("path", "")
    content = body.get("content", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少文件路径")
    p = _resolve_file_path(path, ws)
    try:
        p.resolve().relative_to(get_user_workspaces_root().resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    # ★ 文件不存在时自动创建父目录和文件
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
    try:
        p.write_text(content, encoding="utf-8")
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, f"保存失败: {e}")


@router.put("/api/workspace/rename")
async def rename_workspace_item(body: dict):
    """重命名工作区文件或文件夹"""
    old_path = body.get("oldPath", "")
    new_name = body.get("newName", "")
    ws = body.get("ws", DEFAULT_WS)
    if not old_path or not new_name:
        raise HTTPException(400, "缺少路径或新名称")
    p = _resolve_file_path(old_path, ws)
    user_root = get_user_workspaces_root()
    try:
        p.resolve().relative_to(user_root.resolve())
    except ValueError:
        raise HTTPException(403, "路径越界")
    if not p.exists():
        raise HTTPException(404, f"不存在: {old_path}")
    new_p = p.parent / new_name
    if new_p.exists():
        raise HTTPException(409, f"名称已存在: {new_name}")
    try:
        p.rename(new_p)
        new_rel = str(new_p.relative_to(user_root)).replace("\\", "/")
        return {"ok": True, "newPath": new_rel}
    except Exception as e:
        raise HTTPException(500, f"重命名失败: {e}")


@router.delete("/api/workspace/item")
async def delete_workspace_item(body: dict):
    """删除工作区中的文件或目录"""
    path = body.get("path", "")
    ws = body.get("ws", DEFAULT_WS)
    if not path:
        raise HTTPException(400, "缺少路径")
    p = _resolve_file_path(path, ws)
    try:
        p.resolve().relative_to(get_user_workspaces_root().resolve())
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


@router.delete("/api/workspace/tree")
async def clear_workspace(ws: str = DEFAULT_WS):
    """清空工作区"""
    ws_dir = _get_ws_dir(ws)
    if ws_dir.exists():
        shutil.rmtree(ws_dir)
        ws_dir.mkdir(parents=True, exist_ok=True)
    return {"ok": True}


def _workspace_to_tree(dir_path: Path, ws: str = DEFAULT_WS, max_depth: int = 5,
                       base_dir: Path = None, path_prefix: str = "") -> list:
    """将工作区目录转为 DocNode 树
    base_dir: 用于计算相对路径的基准目录（默认取 ws 工作区目录）
    path_prefix: 拼接在 rel_path 前面的路径前缀（用于 skills/ 等跨目录情况）
    """
    if max_depth <= 0:
        return []
    if base_dir is None:
        base_dir = _get_ws_dir(ws)
    nodes = []
    try:
        items = sorted(dir_path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except (PermissionError, FileNotFoundError):
        return nodes

    for item in items:
        if item.name.startswith("."):
            continue

        # 相对于 base_dir 的路径
        rel_path = str(item.relative_to(base_dir)).replace("\\", "/")
        # 拼上前缀得到完整虚拟路径
        full_path = f"{path_prefix}/{rel_path}" if path_prefix else rel_path

        if item.is_dir():
            children = _workspace_to_tree(item, ws, max_depth - 1, base_dir=base_dir, path_prefix=path_prefix)
            # ★ skills/ 文件夹加特殊标识
            is_skills = item.name == "skills"
            node = {
                "id": f"ws-{full_path}",
                "name": item.name,
                "type": "folder",
                "emoji": "🔧" if is_skills else "📁",
                "children": children,
                "tags": ["skills"] if is_skills else [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": full_path,
            }
            nodes.append(node)
        elif item.is_file():
            ext = item.suffix.lstrip(".").lower()
            file_kind = FILE_KIND_MAP.get(ext)
            emoji = EMOJI_MAP.get(ext, "📄")
            # ★ .skill.md 文件识别为 Skill
            is_skill = item.name.endswith(".skill.md")

            content = None
            if ext in TEXT_EXTS:
                try:
                    content = item.read_text(encoding="utf-8")
                except (UnicodeDecodeError, PermissionError):
                    content = None

            node = {
                "id": f"ws-{full_path}",
                "name": item.name,
                "type": "doc",
                "emoji": "🔧" if is_skill else emoji,
                "status": "saved",
                "tags": ["skill"] if is_skill else [],
                "updatedAt": datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": full_path,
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
                node["dataUrl"] = f"/api/workspace/file?path={url_quote(full_path, safe='')}&ws={url_quote(ws, safe='')}&user={url_quote(get_current_user_id(), safe='')}"
            else:
                node["kind"] = "file"
                node["fileKind"] = "file"
                node["dataUrl"] = f"/api/workspace/file?path={url_quote(full_path, safe='')}&ws={url_quote(ws, safe='')}&user={url_quote(get_current_user_id(), safe='')}"
            nodes.append(node)
    return nodes


