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
#  Hermes Agent 对接 — http://127.0.0.1:8642
#  使用 OpenAI 兼容 API 格式 (/v1/chat/completions, /v1/models)
# ══════════════════════════════════════════════

from fastapi.responses import StreamingResponse


def _load_json(path: Path) -> dict:
    """安全读取 JSON 文件"""
    if not path.exists():
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _load_text(path: Path) -> str:
    """安全读取文本文件"""
    if not path.exists():
        return ""
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except Exception:
        return ""


def _list_workspace_tree(ws_name: str) -> list:
    """列出工作区文件树（不含隐藏文件）"""
    ws_path = WORKSPACES_ROOT / ws_name
    if not ws_path.exists():
        return []
    tree = []
    for root, dirs, files in os.walk(ws_path):
        # 过滤隐藏目录
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        rel_root = Path(root).relative_to(ws_path)
        for f in files:
            if f.startswith("."):
                continue
            rel = rel_root / f if str(rel_root) != "." else Path(f)
            tree.append(str(rel).replace("\\", "/"))
    return sorted(tree)


# 上下文注入时排除的目录（与 workspaces.py 保持一致）
_CONTEXT_SKIP_DIRS = {"node_modules", "dist", "build", ".nuxt", ".next", ".output", "out",
                      "__pycache__", ".git", ".qoder", ".vscode", ".idea",
                      "fgyz", "cache", "coverage"}
_CONTEXT_SKIP_FILES = {"package-lock.json", "yarn.lock", "bun.lock", "bun.lockb", "pnpm-lock.yaml"}
_CONTEXT_HASH_FILE_RE = re.compile(r"[-_][a-zA-Z0-9]{6,}\.(js|css)$")


def _collect_workspace_file_contents(ws_name: str, max_files: int = 50, max_chars: int = 40000) -> list:
    """收集工作区中所有文本文件的内容，用于注入 system prompt

    返回 [{"path": "html/index.html", "content": "..."}, ...]
    """
    ws_path = WORKSPACES_ROOT / ws_name
    if not ws_path.exists():
        return []

    all_files = []
    for f in ws_path.rglob("*"):
        if f.is_dir():
            continue
        # 排除隐藏文件
        if f.name.startswith("."):
            continue
        # 排除大文件
        if f.name in _CONTEXT_SKIP_FILES:
            continue
        # 排除含 hash 的构建产物
        if _CONTEXT_HASH_FILE_RE.search(f.name):
            continue
        # 排除特定目录下的文件
        try:
            rel = f.relative_to(ws_path)
            for part in rel.parts:
                if part in _CONTEXT_SKIP_DIRS:
                    break
            else:
                ext = f.suffix.lstrip(".").lower()
                if ext in TEXT_EXTS:
                    all_files.append(f)
        except ValueError:
            continue

    all_files.sort(key=lambda p: str(p.relative_to(ws_path)).replace("\\", "/").lower())

    result = []
    total_chars = 0
    for f in all_files:
        try:
            content = f.read_text(encoding="utf-8")
        except (UnicodeDecodeError, PermissionError):
            continue
        rel_path = str(f.relative_to(ws_path)).replace("\\", "/")
        # 截断过长文件
        if len(content) > 3000:
            content = content[:3000] + "\n... (已截断)"
        total_chars += len(content)
        result.append({"path": rel_path, "content": content})
        if len(result) >= max_files or total_chars >= max_chars:
            break

    return result


def _build_system_prompt(meta: dict) -> str:
    """根据前端传来的元数据构建 system prompt

    meta 示例：
    {
        "workspace": "lizhen",
        "skills": ["skill-91df9724.skill", ...],
        "tools": ["联网搜索", "执行代码"],
        "docPath": "doc.md"
    }
    """
    parts = []

    # 1. 工作区上下文（文件列表 + 全部文件内容）
    ws = meta.get("workspace")
    if ws:
        parts.append(f"## 当前工作区：{ws}")
        tree = _list_workspace_tree(ws)
        if tree:
            parts.append("工作区文件列表：")
            parts.extend([f"- {p}" for p in tree[:100]])  # 最多 100 个
            if len(tree) > 100:
                parts.append(f"... 共 {len(tree)} 个文件")
        parts.append("")

        # ★ 注入工作区所有文本文件的内容（避免 Hermes 需要自己读取文件）
        #    Hermes 运行在 WSL 中，无法直接访问 Windows 工作区路径，
        #    因此必须在此处预注入文件内容，Hermes 才能回答关于文件内容的问题。
        file_contents = _collect_workspace_file_contents(ws)
        if file_contents:
            parts.append("### 工作区文件内容")
            parts.append("以下是当前工作区中所有文本文件的内容，你可以直接引用这些内容回答用户问题，无需再去读取文件：")
            parts.append("")
            for fc in file_contents:
                parts.append(f"#### 文件：{fc['path']}")
                parts.append(f"```")
                parts.append(fc["content"])
                parts.append("```")
                parts.append("")
        else:
            parts.append("（当前工作区没有文本文件）")
            parts.append("")

    # 2. 可用 Skill 注入
    skill_ids = meta.get("skills", [])
    if skill_ids:
        parts.append("## 可用 Skills")
        parts.append("你可以根据用户意图自主调用以下 Skill。每个 Skill 的触发词和指令如下：")
        parts.append("")
        for sid in skill_ids:
            # skill id 格式：skill-xxx.skill 或 skill-xxx
            clean_id = sid.replace(".skill", "")
            skill_dir = SKILLS_DIR / clean_id
            if not skill_dir.exists():
                continue
            meta_json = _load_json(skill_dir / "meta.json")
            skill_md = _load_text(skill_dir / "SKILL.md")
            name = meta_json.get("name", clean_id)
            trigger = meta_json.get("trigger", "")
            desc = meta_json.get("description", "")
            parts.append(f"### Skill：{name}")
            if trigger:
                parts.append(f"- 触发词：/{trigger}")
            if desc:
                parts.append(f"- 描述：{desc}")
            if skill_md:
                parts.append("- 指令：")
                parts.append(skill_md)
            parts.append("")

    # 3. 可用 Tool 注入
    tool_names = meta.get("tools", [])
    if tool_names:
        tools_json = _load_json(BASE_DIR / "tools.json")
        parts.append("## 可用 Tools")
        parts.append("你可以根据用户意图自主调用以下工具：")
        parts.append("")
        for tool_def in tools_json:
            if tool_def.get("name") in tool_names and tool_def.get("enabled"):
                name = tool_def["name"]
                desc = tool_def.get("description", "")
                instr = tool_def.get("instructions", "")
                parts.append(f"### Tool：{name}")
                if desc:
                    parts.append(f"- 描述：{desc}")
                if instr:
                    parts.append(f"- 调用说明：{instr}")
                parts.append("")

    # 4. 当前编辑文档（完整内容，优先级高于上方工作区文件内容中的截断版本）
    doc_path = meta.get("docPath")
    if doc_path and ws:
        full_path = WORKSPACES_ROOT / ws / doc_path
        if full_path.exists():
            content = _load_text(full_path)
            parts.append("## 当前编辑文档（完整版）")
            parts.append(f"路径：{doc_path}")
            parts.append("内容：")
            parts.append(content[:8000])  # 最多 8000 字符
            if len(content) > 8000:
                parts.append("... (内容过长已截断)")
            parts.append("")

    if not parts:
        return ""

    system_prompt = "你是 V-Staffl Studio 的智能助手，具备以下能力和上下文信息：\n\n"
    system_prompt += "\n".join(parts)
    # 路径约束：明确限定工作区根目录，防止 Hermes 去查自己的工作目录
    ws = meta.get("workspace")
    if ws:
        ws_root = str(WORKSPACES_ROOT / ws).replace("\\", "/")
        data_root = str(BASE_DIR).replace("\\", "/")
        system_prompt += (
            f"\n\n## ⚠️ 路径与文件查询约束（严格遵守）\n"
            f"- 用户当前选择的工作区是：{ws}\n"
            f"- 工作区根目录是：{ws_root}\n"
            f"- 工作区所有文件的内容已经在上方的「工作区文件内容」部分完整注入，"
            f"  回答关于文件内容的问题时，直接引用上方已注入的内容即可，"
            f"  禁止使用 read_file、search 等文件系统工具去查找文件。\n"
            f"- 如果用户提及的文件不在上方注入的文件列表中，"
            f"  说明该文件不存在于当前工作区，不要去其他目录搜索。\n"
            f"- backend 数据总目录是：{data_root}\n"
            f"- 禁止查询或操作你自身（Hermes Agent）的运行目录、系统临时目录（如 /tmp）、"
            f"  或其他任何不在上述工作区根目录下的路径。\n"
            f"- 如果用户询问「有哪些文件」「工作目录在哪」「当前路径」等问题，"
            f"  只回答 {ws_root} 下的内容。\n"
        )
    system_prompt += "\n\n请根据以上信息，结合用户输入，自主判断是否需要调用 Skill 或 Tool。如果不需要，直接回答用户问题即可。"
    return system_prompt


def _inject_system_prompt(body: dict) -> dict:
    """解析 messages 中的 JSON system prompt，注入实际内容"""
    messages = body.get("messages", [])
    if not messages:
        return body

    # 查找 JSON 格式的 system message（由前端生成）
    system_idx = None
    meta = None
    for i, msg in enumerate(messages):
        if msg.get("role") == "system":
            content = msg.get("content", "")
            try:
                parsed = json.loads(content)
                if isinstance(parsed, dict) and ("workspace" in parsed or "skills" in parsed or "tools" in parsed):
                    system_idx = i
                    meta = parsed
                    break
            except (json.JSONDecodeError, ValueError):
                continue

    if meta is None:
        return body

    # 构建实际 system prompt
    system_prompt = _build_system_prompt(meta)
    if not system_prompt:
        # 没有可注入的内容，直接删除这个 JSON system message
        messages.pop(system_idx)
    else:
        messages[system_idx] = {"role": "system", "content": system_prompt}

    body["messages"] = messages
    return body


@router.get("/api/hermes/health")
async def hermes_health():
    """Hermes Agent 健康检查"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/health", headers={"Authorization": f"Bearer {HERMES_API_KEY}"})
            return {"connected": True, "health": resp.json()}
    except Exception as e:
        return {"connected": False, "error": str(e)}


@router.get("/api/hermes/models")
async def hermes_models():
    """获取 Hermes 可用模型列表"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/v1/models", headers={"Authorization": f"Bearer {HERMES_API_KEY}"})
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes Agent 连接失败: {e}")


@router.post("/api/hermes/chat")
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

    # 注入 system prompt（读取 workspace/skills/tools 文件内容）
    body = _inject_system_prompt(body)

    stream = body.get("stream", False)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {HERMES_API_KEY}",
    }

    try:
        if stream:
            # 流式 SSE：透传 Hermes 的 SSE 流
            async def stream_generator():
                async with httpx.AsyncClient(timeout=120.0) as client:
                    async with client.stream(
                        "POST",
                        f"{HERMES_BASE}/v1/chat/completions",
                        json=body,
                        headers=headers,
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
                    headers=headers,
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


@router.get("/api/hermes/dashboard/status")
async def hermes_dashboard_status():
    """获取 Hermes Dashboard 状态"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/status")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions")
async def hermes_dashboard_sessions():
    """列出 Hermes 最近会话"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions/{session_id}/messages")
async def hermes_dashboard_session_messages(session_id: str):
    """获取 Hermes 会话消息历史"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/{session_id}/messages")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions/search")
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


@router.delete("/api/hermes/dashboard/sessions/{session_id}")
async def hermes_dashboard_delete_session(session_id: str):
    """删除 Hermes 会话及其消息历史"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(f"{HERMES_DASHBOARD}/api/sessions/{session_id}")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/tools")
async def hermes_tools():
    """从最近会话消息中提取 Hermes 实际使用过的工具列表"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # 获取最近会话
            sessions_resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            sessions_data = sessions_resp.json()
            sessions = sessions_data.get("sessions", [])[:10]  # 最近10个会话

            # 收集所有 tool_call 名称
            tool_names: dict[str, int] = {}  # name -> 调用次数
            for session in sessions:
                sid = session.get("id")
                if not sid:
                    continue
                try:
                    msg_resp = await client.get(
                        f"{HERMES_DASHBOARD}/api/sessions/{sid}/messages"
                    )
                    messages = msg_resp.json().get("messages", [])
                    for msg in messages:
                        for tc in (msg.get("tool_calls") or []):
                            name = tc.get("name") or tc.get("tool_name")
                            if name:
                                tool_names[name] = tool_names.get(name, 0) + 1
                except Exception:
                    continue

            return {
                "tools": [
                    {"name": name, "call_count": count}
                    for name, count in sorted(tool_names.items(), key=lambda x: -x[1])
                ]
            }
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/config")
async def hermes_config():
    """获取 Hermes Agent 配置（含 toolsets 等）"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/config")
            data = resp.json()
            return {
                "toolsets": data.get("toolsets", []),
                "model": data.get("model", ""),
                "agent": data.get("agent", {}),
                "terminal": data.get("terminal", {}),
                "browser": data.get("browser", {}),
                "memory": data.get("memory", {}),
            }
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.put("/api/hermes/config")
async def hermes_update_config(body: dict):
    """更新 Hermes Agent 配置（如 toolsets），推送到 Hermes Dashboard API

    请求体：{ "toolsets": ["hermes-cli", "https://public-mcp.hermes.run", ...] }
    """
    config = body.get("config", body)
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.put(
                f"{HERMES_DASHBOARD}/api/config",
                json={"config": config},
                headers={"Content-Type": "application/json"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes 配置更新失败: {e}")


