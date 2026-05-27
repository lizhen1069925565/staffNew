from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request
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
import PyPDF2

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


def _load_pdf_text(path: Path) -> str:
    """安全读取 PDF 文件文本内容"""
    if not path.exists():
        return ""
    try:
        reader = PyPDF2.PdfReader(str(path))
        texts = []
        for page in reader.pages:
            text = page.extract_text()
            if text:
                texts.append(text)
        return "\n".join(texts)
    except Exception:
        return ""


def _list_workspace_tree(ws_name: str) -> list:
    """列出工作区文件树（不含隐藏文件，按当前用户隔离）"""
    user_root = get_user_workspaces_root()
    ws_path = user_root / ws_name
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
    """收集工作区中所有文本文件的内容，用于注入 system prompt（按当前用户隔离）

    返回 [{"path": "html/index.html", "content": "..."}, ...]
    """
    user_root = get_user_workspaces_root()
    ws_path = user_root / ws_name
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


def _to_wsl_path(win_path: str) -> str:
    """将 Windows 路径转换为 WSL 可访问的路径

    E:/project/... → /mnt/e/project/...
    """
    path = win_path.replace("\\", "/")
    m = re.match(r'^([A-Za-z]):[/\\]?(.*)', path)
    if m:
        drive = m.group(1).lower()
        rest = m.group(2)
        return f"/mnt/{drive}/{rest}"
    return path


def _build_system_prompt(meta: dict) -> str:
    """根据前端传来的元数据构建 system prompt

    meta 示例：
    {
        "workspace": "default",
        "skills": ["skill-91df9724.skill", ...],
        "tools": ["联网搜索", "执行代码"],
        "docPath": "doc.md"
    }
    """
    parts = []

    # 1. 工作区上下文（文件列表 + 文件内容）
    ws = meta.get("workspace")
    referenced_docs = meta.get("referencedDocs", [])
    if ws:
        parts.append(f"## 当前工作区：{ws}")
        tree = _list_workspace_tree(ws)
        if tree:
            parts.append("工作区文件列表：")
            parts.extend([f"- {p}" for p in tree[:100]])  # 最多 100 个
            if len(tree) > 100:
                parts.append(f"... 共 {len(tree)} 个文件")
        parts.append("")

        # ★ 文件内容注入：referencedDocs 优先，有值时只注入引用文件；无值时才注入全部
        if referenced_docs:
            parts.append("### 工作区文件内容（用户引用）")
            parts.append("以下是用户引用的文件内容，请直接引用这些内容回答用户问题：")
            parts.append("")
            for ref_path in referenced_docs:
                full_path = get_user_workspaces_root() / ws / ref_path
                if full_path.exists():
                    ext = full_path.suffix.lstrip(".").lower()
                    if ext == "pdf":
                        content = _load_pdf_text(full_path)
                    else:
                        try:
                            content = full_path.read_text(encoding="utf-8")
                        except (UnicodeDecodeError, PermissionError):
                            content = ""
                    if len(content) > 5000:
                        content = content[:5000] + "\n... (内容过长已截断)"
                    parts.append(f"#### 文件：{ref_path}")
                    parts.append("```")
                    parts.append(content or "（该文件内容为空或无法提取文本）")
                    parts.append("```")
                    parts.append("")
                else:
                    parts.append(f"- {ref_path}（文件不存在）")
                    parts.append("")
        else:
            # 无引用文件时，注入工作区所有文本文件的内容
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
    print(f'================={meta.get("skills", [])}')
    # 2. 可用 Skill 注入
    skill_ids = meta.get("skills", [])
    if skill_ids:
        print(f"[hermes] _build_system_prompt: injecting {len(skill_ids)} skill ids: {skill_ids}")
        parts.append("## 可用 Skills")
        parts.append("你可以根据用户意图自主调用以下 Skill。每个 Skill 的触发词和指令如下：")
        parts.append("")
        for sid in skill_ids:
            # skill id 格式：skill-xxx.skill 或 skill-xxx
            clean_id = sid.replace(".skill", "")
            # ★ 新版：skill 是 workspace/<user>/skills/<id>.skill.md 文件
            user_root = get_user_skills_root(meta.get("workspace", DEFAULT_WS))
            skill_file = user_root / f"{clean_id}.skill.md"
            if not skill_file.exists():
                continue
            skill_text = _load_text(skill_file)
            parsed = {}
            if skill_text:
                m = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$", skill_text)
                if m:
                    try:
                        parsed = yaml.safe_load(m.group(1)) or {}
                    except Exception:
                        pass
            name = parsed.get("name", clean_id)
            trigger = parsed.get("trigger", "")
            desc = parsed.get("description", "")
            parts.append(f"### Skill：{name}")
            if trigger:
                parts.append(f"- 触发词：/{trigger}")
            if desc:
                parts.append(f"- 描述：{desc}")
            if skill_text:
                parts.append("- 指令：")
                parts.append(skill_text)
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
        full_path = get_user_workspaces_root() / ws / doc_path
        if full_path.exists():
            content = _load_text(full_path)
            parts.append("## 当前编辑文档（完整版）")
            parts.append(f"路径：{doc_path}")
            parts.append("内容：")
            parts.append(content[:8000])  # 最多 8000 字符
            if len(content) > 8000:
                parts.append("... (内容过长已截断)")
            parts.append("")

    # 5. 用户引用的文件提示（内容已在第 1 部分注入，此处仅作强调）
    referenced_docs = meta.get("referencedDocs", [])
    if referenced_docs and ws:
        parts.append("## 用户引用的文件")
        parts.append("用户特别引用了以下文件，请在回答时重点关注：")
        parts.append("")
        for ref_path in referenced_docs:
            parts.append(f"- {ref_path}")
        parts.append("")

    if not parts:
        return ""

    # 6. Skill 生成提示：告诉 AI 可以为用户创建新 skill，并输出标准格式
    parts.append("## Skill 生成规则")
    parts.append("如果你判断用户需要一个新的 Skill（例如用户说'帮我写一个 skill 做 X'、'创建一个技能'等），")
    parts.append("请在回复末尾输出完整的 SKILL.md 内容，格式如下：")
    parts.append("")
    parts.append("```markdown")
    parts.append("---")
    parts.append("name: skill名称")
    parts.append("description: 一句话描述这个 skill 的作用")
    parts.append("trigger: 触发词（可选，用户输入 /触发词 时自动调用）")
    parts.append("version: 0.1.0")
    parts.append("---")
    parts.append("")
    parts.append("# Skill 名称")
    parts.append("")
    parts.append("## 何时使用")
    parts.append("当用户需要 ... 时，启用本 Skill。")
    parts.append("")
    parts.append("## 步骤")
    parts.append("1. ...")
    parts.append("2. ...")
    parts.append("```")
    parts.append("")
    parts.append("前端会自动识别该格式并提供'保存为 Skill'按钮给用户确认。")
    parts.append("")

    system_prompt = "你是 V-Staffl Studio 的智能助手，具备以下能力和上下文信息：\n\n"
    system_prompt += "\n".join(parts)
    # 路径约束：明确限定工作区根目录，防止 Hermes 去查自己的工作目录
    ws = meta.get("workspace")
    if ws:
        ws_root = str(get_user_workspaces_root() / ws).replace("\\", "/")
        ws_wsl_root = _to_wsl_path(ws_root)
        data_root = str(BASE_DIR).replace("\\", "/")
        system_prompt += (
            f"\n\n## ⚠️ 路径与文件操作约束（严格遵守）\n"
            f"- 用户当前选择的工作区是：{ws}\n"
            f"- 工作区根目录（Windows 路径）：{ws_root}\n"
            f"- 工作区根目录（WSL 可写路径）：{ws_wsl_root}\n"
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
            f"\n"
            f"## 📁 文件保存到工作区规则\n"
            f"- 当对话中用户明确要求「保存」「生成文件」「输出到工作区」「写入」等操作时，"
            f"  你必须将生成的内容保存为文件到当前工作区目录。\n"
            f"- ⚠️ **最高优先级硬性约束：必须先调用 write_file 工具完成实际文件写入，"
            f"  然后再在回复文本中提到保存结果。绝对禁止在未调用 write_file 的情况下，"
            f"  仅在回复中用「已保存」「✅ 文件已生成」等文字假装操作已完成。"
            f"  如果你因任何原因无法调用 write_file 工具，必须如实告知用户"
            f"  「当前无法保存文件」，切勿虚构保存成功。**\n"
            f"- 保存文件时，使用 WSL 可写路径：{ws_wsl_root}/＜文件名＞\n"
            f"- 使用 write_file 或等效工具写入文件，编码统一为 UTF-8。\n"
            f"- 保存完成后，在回复中明确告知用户文件已保存及完整路径（使用 {ws_root}/＜文件名＞ 格式展示给用户）。\n"
            f"- 如果工作区中已存在同名文件，先询问用户是否覆盖，不要直接覆盖。\n"
            f"- ⚠️ **文件删除硬性约束：当用户要求「删除」「移除」工作区中的文件时，"
            f"  你必须先回复确认消息，明确列出待删除的文件名，"
            f"  等待用户明确同意（如「确认」「好的」「是」）后再执行删除操作。"
            f"  绝对禁止在用户未确认的情况下直接删除任何文件。**\n"
            f"- 常见场景示例：\n"
            f"  · 用户说「帮我把这段代码保存到工作区」→ 推断合适的文件名，写入 {ws_wsl_root}/\n"
            f"  · 用户说「生成一个 README.md」→ 写入 {ws_wsl_root}/README.md\n"
            f"  · 用户说「创建一个 index.html」→ 写入 {ws_wsl_root}/index.html\n"
        )
    # ★ 强化技能调用：在 prompt 末尾再次强调，确保长上下文模型中不被遗忘
    skill_ids = meta.get("skills", [])
    if skill_ids:
        system_prompt += (
            "\n\n## ⚠️ 技能调用强制规则（最高优先级）\n"
            "- 在回复任何用户消息之前，必须先扫描上方的「可用 Skills」列表。\n"
            "- 如果用户意图明显匹配某个 Skill 的描述，必须立即按该 Skill 的指令执行，不要忽略。\n"
            "- 回复开头必须明确标注你使用了哪个 Skill，格式：`[调用技能：Skill名称]`\n"
            "- 即使消息来自微信群聊，也必须遵循此规则调用 Skill。\n"
            "- 禁止以「不需要」为由跳过技能调用，除非用户输入与所有 Skill 完全不相关。\n"
        )
    else:
        system_prompt += "\n\n请根据以上信息，结合用户输入回答用户问题。"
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
        print("[hermes] _inject_system_prompt: no JSON meta found in messages, returning body unchanged")
        return body

    print(f"[hermes] _inject_system_prompt: found meta: skills={meta.get('skills', [])} tools={meta.get('tools', [])} ws={meta.get('workspace')}")
    # 构建实际 system prompt
    system_prompt = _build_system_prompt(meta)
    if not system_prompt:
        # 没有可注入的内容，直接删除这个 JSON system message
        messages.pop(system_idx)
    else:
        messages[system_idx] = {"role": "system", "content": system_prompt}

    # ★ 技能提醒：在最后一条用户消息前插入简短提示，绕过网关可能覆盖 system prompt 的问题
    skills = meta.get("skills", [])
    if skills:
        skill_names = [s.replace(".skill", "") for s in skills]
        reminder = "⚠️ 当前可用 Skills：" + "、".join(skill_names) + "。如用户意图匹配，必须立即调用！"
        # 从后往前找最后一条 user 消息，在它前面插入提醒
        for i in range(len(messages) - 1, -1, -1):
            if messages[i].get("role") == "user":
                messages.insert(i, {"role": "system", "content": reminder})
                print(f"[hermes] ★ 在 messages[{i}] 前插入技能提醒: {reminder}")
                break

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


@router.get("/api/hermes/tools/info")
async def hermes_tools_info():
    """代理 GET /v1/tools/info — 返回 Hermes toolsets 及各自包含的 tools"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{HERMES_BASE}/v1/tools/info",
                headers={
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            if resp.status_code >= 400:
                detail = ""
                try:
                    detail = resp.text[:500]
                except Exception:
                    pass
                raise HTTPException(502, f"Hermes 返回 {resp.status_code}: {detail}")
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes tools/info 超时")
    except Exception as e:
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(502, f"tools/info 请求失败: {str(e)}")


@router.get("/api/hermes/tools")
async def hermes_tools():
    """聚合获取 Hermes 中所有工具（内置 hermes-cli + MCP toolset）

    流程：
    1. 从 Dashboard 读取 toolsets 配置
    2. 对 'hermes-cli' 执行 CLI 命令解析内置工具
    3. 对每个 HTTP/HTTPS URL 类型的 toolset 调用 JSON-RPC tools/list
    4. 合并返回 {servers, tools, total}
    """
    async def fetch_tools(client: httpx.AsyncClient, base_url: str) -> list:
        """对一个 MCP 服务器调用 tools/list，自动尝试 /mcp 路径"""
        endpoints = [base_url.rstrip("/"), f"{base_url.rstrip('/')}/mcp"]
        for ep in endpoints:
            try:
                init_resp = await client.post(
                    ep,
                    json={"jsonrpc": "2.0", "id": 1, "method": "initialize",
                          "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                                     "clientInfo": {"name": "V-Staff", "version": "0.1"}}},
                    headers={"Content-Type": "application/json"},
                    timeout=5.0,
                )
                if init_resp.status_code >= 300:
                    continue
                data = init_resp.json()
                if not data.get("result", {}).get("protocolVersion"):
                    continue

                try:
                    await client.post(
                        ep,
                        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                        headers={"Content-Type": "application/json"},
                        timeout=3.0,
                    )
                except Exception:
                    pass

                tools_resp = await client.post(
                    ep,
                    json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
                    headers={"Content-Type": "application/json"},
                    timeout=5.0,
                )
                if tools_resp.status_code < 300:
                    return tools_resp.json().get("result", {}).get("tools", [])
            except Exception:
                continue
        return []

    def fetch_hermes_cli_tools() -> list:
        """通过 WSL 执行 hermes tools list，解析内置 toolsets"""
        import subprocess
        try:
            result = subprocess.run(
                ["wsl", "--", f"{HERMES_AGENT_VENV}", "tools", "list"],
                capture_output=True, text=True, timeout=15, encoding="utf-8",
            )
            output = (result.stdout or "") + (result.stderr or "")
        except Exception:
            return []

        tools = []
        for line in output.splitlines():
            line = line.strip()
            # 格式: "✓ enabled  name  emoji description" 或 "✗ disabled  name  emoji description"
            if not (line.startswith("✓") or line.startswith("✗")):
                continue
            parts = line.split(None, 3)
            # parts: ['✓', 'enabled', 'web', '🔍 Web Search & Scraping']
            if len(parts) < 4:
                continue
            enabled = parts[1] == "enabled"
            name = parts[2]
            description = parts[3]
            if enabled:  # 只返回已启用的
                tools.append({
                    "name": name,
                    "description": description,
                    "inputSchema": {},
                })
        return tools

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            cfg_resp = await client.get("http://127.0.0.1:9119/api/config")
            config = cfg_resp.json()
            toolsets = config.get("toolsets", []) or []

            servers = []
            all_tools = []
            for ts in toolsets:
                if not isinstance(ts, str):
                    continue

                # 内置 hermes-cli toolset
                if ts == "hermes-cli":
                    cli_tools = fetch_hermes_cli_tools()
                    servers.append({"url": "hermes-cli", "tools": cli_tools, "count": len(cli_tools)})
                    for t in cli_tools:
                        all_tools.append({
                            "name": t["name"],
                            "description": t["description"],
                            "source": "hermes-cli",
                            "inputSchema": {},
                        })
                    continue

                # 外部 MCP toolset
                if ts.startswith(("http://", "https://")):
                    tools = await fetch_tools(client, ts)
                    servers.append({"url": ts, "tools": tools, "count": len(tools)})
                    for t in tools:
                        all_tools.append({
                            "name": t.get("name", ""),
                            "description": t.get("description", ""),
                            "source": ts,
                            "inputSchema": t.get("inputSchema", {}),
                        })

            return {
                "servers": servers,
                "tools": all_tools,
                "total": len(all_tools),
            }
    except Exception as e:
        raise HTTPException(502, f"获取 Hermes tools 失败: {e}")



@router.post("/api/hermes/chat")
async def hermes_chat(body: dict, request: Request):
    """转发聊天请求到 Hermes Agent POST /v1/chat/completions

    请求体 OpenAI 格式：
    { "model": "hermes-agent", "messages": [...], "stream": true/false }

    stream=false 时返回完整 JSON 响应
    stream=true 时返回 SSE 流式响应
    """
    # 确保有 model 字段
    if "model" not in body:
        body["model"] = "hermes-agent"

    # ★ 用户隔离：conversation ID 带上用户前缀
    user_id = getattr(request.state, "user_id", "anonymous")
    if user_id and user_id != "anonymous":
        conv = body.get("conversation")
        if conv and not conv.startswith(f"user-{user_id}-"):
            body["conversation"] = f"user-{user_id}-{conv}"

    # ★ 自定义模型分流：如果请求体中有 custom_model_config，转发到自定义 endpoint
    custom_config = body.pop("custom_model_config", None)
    if custom_config:
        api_base = custom_config.get("apiBase", "").strip()
        api_key = custom_config.get("apiKey", "").strip()
        model_id = custom_config.get("modelId", "").strip()
        if not api_base or not model_id:
            raise HTTPException(400, "custom_model_config 必须包含 apiBase 和 modelId")

        # 覆盖 model 字段
        body["model"] = model_id
        # 移除可能存在的 workspace / doc_path（自定义模型不需要）
        body.pop("workspace", None)
        body.pop("doc_path", None)

        stream = body.get("stream", False)
        custom_headers = {"Content-Type": "application/json"}
        if api_key:
            custom_headers["Authorization"] = f"Bearer {api_key}"

        try:
            if stream:
                async def custom_stream_generator():
                    async with httpx.AsyncClient(timeout=120.0) as client:
                        async with client.stream(
                            "POST",
                            f"{api_base.rstrip('/')}/chat/completions",
                            json=body,
                            headers=custom_headers,
                        ) as resp:
                            async for chunk in resp.aiter_bytes():
                                yield chunk

                return StreamingResponse(
                    custom_stream_generator(),
                    media_type="text/event-stream",
                    headers={
                        "Cache-Control": "no-cache",
                        "Connection": "keep-alive",
                        "X-Accel-Buffering": "no",
                    },
                )
            else:
                async with httpx.AsyncClient(timeout=120.0) as client:
                    resp = await client.post(
                        f"{api_base.rstrip('/')}/chat/completions",
                        json=body,
                        headers=custom_headers,
                    )
                    return JSONResponse(content=resp.json(), status_code=resp.status_code)
        except httpx.TimeoutException:
            raise HTTPException(504, "自定义模型响应超时")
        except Exception as e:
            raise HTTPException(502, f"自定义模型连接失败: {e}")

    # 注入 system prompt（读取 workspace/skills/tools 文件内容）
    body = _inject_system_prompt(body)

    # ★ 诊断：打印实际发给 Hermes 的 system message 头部 + 尾部
    sys_msg = next((m for m in body.get("messages", []) if m.get("role") == "system"), None)
    if sys_msg:
        content = str(sys_msg.get("content", ""))
        print(f"[hermes_chat] forwarding to Hermes, system prompt ({len(content)} chars)")
        print(f"[hermes_chat] HEAD(300ch): {content[:300]}")
        print(f"[hermes_chat] TAIL(300ch): {content[-300:]}")

    stream = body.get("stream", False)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {HERMES_API_KEY}",
    }
    # ★ 透传前端传入的 X-Hermes-Session-Id / X-Hermes-Session-Key（如有）
    incoming_session_id = request.headers.get("X-Hermes-Session-Id")
    if incoming_session_id:
        headers["X-Hermes-Session-Id"] = incoming_session_id
    incoming_session_key = request.headers.get("X-Hermes-Session-Key")
    if incoming_session_key:
        headers["X-Hermes-Session-Key"] = incoming_session_key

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
                resp_headers: dict[str, str] = {}
                sid = resp.headers.get("x-hermes-session-id")
                if sid:
                    resp_headers["X-Hermes-Session-Id"] = sid
                skey = resp.headers.get("x-hermes-session-key")
                if skey:
                    resp_headers["X-Hermes-Session-Key"] = skey
                return JSONResponse(content=resp.json(), status_code=resp.status_code, headers=resp_headers)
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

    ★ 只合并传入的字段，不会清空 model/providers 等已有配置。
    """
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            # 1. 先读取当前完整配置
            resp = await client.get(f"{HERMES_DASHBOARD}/api/config")
            current = resp.json()

            # 2. 合并：仅覆盖传入的字段
            incoming = body.get("config", body)
            for key, value in incoming.items():
                current[key] = value

            # 3. 推送合并后的完整配置
            resp = await client.put(
                f"{HERMES_DASHBOARD}/api/config",
                json={"config": current},
                headers={"Content-Type": "application/json"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes 配置更新失败: {e}")


# ══════════════════════════════════════════════
#  Hermes 微信扫码设置与自动 token 获取
# ══════════════════════════════════════════════

import subprocess
import asyncio
import time
from pathlib import Path

# 微信账号文件监控状态
_weixin_setup_task: asyncio.Task | None = None


def _list_wsl_weixin_accounts() -> list[dict]:
    """列出当前环境 Hermes 微信账号文件"""
    r = run_cmd(
        ["wsl", "--", "bash", "-c", "ls ~/.hermes/weixin/accounts/ 2>/dev/null || echo ''"],
        timeout=10,
    )
    if r.returncode != 0:
        return []
    files = [f.strip() for f in r.stdout.split("\n") if f.strip().endswith(".json")]
    accounts = []
    for fname in files:
        r2 = run_cmd(
            ["wsl", "--", "bash", "-c", f"cat ~/.hermes/weixin/accounts/{fname}"],
            timeout=10,
        )
        if r2.returncode == 0:
            try:
                data = json.loads(r2.stdout)
                accounts.append(data)
            except Exception:
                continue
    return accounts


def _cleanup_wsl_weixin_accounts() -> int:
    """清理当前环境 Hermes 微信账号文件，返回清理的文件数量"""
    try:
        r = run_cmd(
            ["wsl", "--", "bash", "-c", "rm -f ~/.hermes/weixin/accounts/*.json ~/.hermes/weixin/accounts/*.sync.json ~/.hermes/weixin/accounts/*.context-tokens.json && echo 'cleaned'"],
            timeout=10,
        )
        if r.returncode == 0:
            print("[cleanup-weixin] WSL weixin accounts cleaned")
            return 1
        return 0
    except Exception as e:
        print(f"[cleanup-weixin] Error: {e}")
        return 0


@router.post("/api/hermes/cleanup-weixin")
async def hermes_cleanup_weixin():
    """清理 WSL 微信账号文件并重置当前用户的 iLink 状态"""
    from routers import wechat

    # ★ 优先从中间件注入的 contextvars 获取当前用户（更可靠，不会拿到 stale 值）
    user_id = get_current_user_id()
    if not user_id or user_id == "anonymous":
        raise HTTPException(400, "无法识别当前用户，请重新登录")

    # ★ 先切换用户，确保内存中加载的是当前用户的状态
    wechat.switch_user(user_id)

    # 1. 停止 iLink 轮询
    wechat.stop_ilink_poll()

    # 2. 清理 WSL 账号文件
    cleaned = _cleanup_wsl_weixin_accounts()

    # 3. 重置当前用户的 ilink_state
    wechat._user_ilink_states[user_id] = {
        "bot_token": "", "user_id": "", "bot_id": "",
        "base_url": wechat.ILINK_BASE_URL, "context_tokens": {},
        "get_updates_buf": "", "running": False, "poll_task": None,
    }
    wechat._ilink_state = {
        "bot_token": "", "user_id": "", "bot_id": "",
        "base_url": wechat.ILINK_BASE_URL, "context_tokens": {},
        "get_updates_buf": "", "running": False, "poll_task": None,
    }

    # 4. 删除本地持久化文件
    state_file = wechat._state_file(user_id)
    msgs_file = wechat._messages_file(user_id)
    if state_file.exists():
        state_file.unlink()
    if msgs_file.exists():
        msgs_file.unlink()

    return {
        "ok": True,
        "message": f"已清理微信账号配置（{cleaned} 个文件）",
        "user_id": user_id,
    }


@router.post("/api/hermes/setup-weixin")
async def hermes_setup_weixin():
    """触发微信扫码设置流程

    不再启动 hermes gateway setup，而是由前端直接调用 /api/wechat/qrcode 获取二维码。
    此端点仅检查是否已有微信账号。
    """
    # 检查是否已有账号
    existing = _list_wsl_weixin_accounts()
    if existing:
        return {
            "ok": True,
            "message": f"已存在 {len(existing)} 个微信账号，无需重新扫码",
            "accounts": [{"bot_id": a.get("bot_id"), "user_id": a.get("user_id")} for a in existing],
            "has_existing": True,
        }

    return {
        "ok": True,
        "message": "请点击扫码按钮获取二维码",
        "has_existing": False,
    }


async def _monitor_weixin_accounts():
    """后台监控 WSL 微信账号文件变化，发现新账号后自动更新 ilink_state"""
    from routers import wechat
    max_wait = 600  # 最多监控 10 分钟
    checked = 0
    known_accounts = set()

    # 先记录已知的账号
    for a in _list_wsl_weixin_accounts():
        known_accounts.add(a.get("bot_id", ""))

    while checked < max_wait:
        await asyncio.sleep(5)
        checked += 5

        accounts = _list_wsl_weixin_accounts()
        new_accounts = [a for a in accounts if a.get("bot_id") and a.get("bot_id") not in known_accounts]

        if new_accounts:
            for acc in new_accounts:
                bot_id = acc.get("bot_id")
                user_id = acc.get("user_id")
                context_token = acc.get("context_token")
                print(f"[setup-weixin] 发现新微信账号: bot_id={bot_id}, user_id={user_id}")

                # 更新 ilink_state
                try:
                    wechat._ilink_state["bot_id"] = bot_id
                    wechat._ilink_state["user_id"] = user_id
                    if user_id and context_token:
                        wechat._ilink_state["context_tokens"][user_id] = context_token
                    wechat._ilink_state["get_updates_buf"] = ""
                    wechat._ilink_state["running"] = True
                    wechat._save_ilink_state()
                    print(f"[setup-weixin] 已更新 ilink_state: bot_id={bot_id}")
                except Exception as e:
                    print(f"[setup-weixin] 更新 ilink_state 失败: {e}")
                    continue

                # 重启 iLink 长轮询
                try:
                    wechat.stop_ilink_poll()
                    await asyncio.sleep(1)
                    wechat.start_ilink_poll()
                    print("[setup-weixin] iLink 长轮询已重启")
                except Exception as e:
                    print(f"[setup-weixin] 重启 iLink 长轮询失败: {e}")

                known_accounts.add(bot_id)

    print("[setup-weixin] 监控超时（10分钟），停止监控")


# ══════════════════════════════════════════════
#  Admin 微信绑定管理
# ══════════════════════════════════════════════

@router.get("/api/admin/weixin-bindings")
async def admin_list_weixin_bindings(request: Request):
    """Admin 专用：列出所有用户的微信绑定状态

    数据源：
    - hermes profile list  → 权威用户清单（hermes 真正存在的 profile）
    - backend/data/ilink_state.<user>.json → 绑定状态
    若 state 文件存在但 profile 不存在 → 标 is_orphan=true
    """
    from routers import wechat as wc
    from config import HERMES_BIN

    user_id = getattr(request.state, "user_id", "") or ""
    if user_id != "admin":
        raise HTTPException(403, "仅 admin 用户可访问")

    # 1. 调 hermes profile list 拿真实 profile 名册
    hermes_profiles = set()
    try:
        r = run_cmd(
            ["wsl", "--", "bash", "-c", f"{HERMES_BIN} profile list 2>/dev/null"],
            capture_output=True, text=True, timeout=10,
        )
        for line in (r.stdout or "").splitlines():
            line = line.strip()
            if not line or line.startswith(("#", "Available", "---", "Profile", "*")):
                # 跳过表头/装饰行
                pass
            # 取第一列（profile 名）
            tok = line.lstrip("*").strip().split()
            if tok:
                name = tok[0].strip(":").strip("-").strip()
                if name and name.replace("_", "").replace("-", "").isalnum():
                    hermes_profiles.add(name)
    except Exception as e:
        print(f"[admin-list] hermes profile list failed: {e}")

    # 2. 扫描 ilink_state.{user}.json
    data_dir = Path(__file__).parent.parent / "data"
    bindings = []
    seen_users = set()
    for fp in sorted(data_dir.glob("ilink_state.*.json")):
        uid = fp.stem.replace("ilink_state.", "")
        seen_users.add(uid)
        try:
            d = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            continue
        bound = bool(d.get("bot_token", ""))
        bindings.append({
            "user_id": uid,
            "bound": bound,
            "bot_id": d.get("bot_id", ""),
            "wx_user_id": d.get("user_id", ""),
            "base_url": d.get("base_url", ""),
            "poll_running": d.get("running", False),
            "is_orphan": (uid not in hermes_profiles) if hermes_profiles else False,
            "has_profile": uid in hermes_profiles,
        })

    # 3. 给只有 profile 但没 state 文件的用户也补上一条
    for prof in sorted(hermes_profiles):
        if prof not in seen_users:
            bindings.append({
                "user_id": prof,
                "bound": False,
                "bot_id": "",
                "wx_user_id": "",
                "base_url": "",
                "poll_running": False,
                "is_orphan": False,
                "has_profile": True,
            })

    # 4. WSL accounts 目录
    wsl_accounts = _list_wsl_weixin_accounts()
    return {
        "bindings": bindings,
        "wsl_accounts": wsl_accounts,
        "hermes_profiles": sorted(hermes_profiles),
    }


@router.delete("/api/admin/users/{target_user}")
async def admin_delete_user(request: Request, target_user: str):
    """Admin 专用：彻底删除用户（state 文件 + hermes profile + WSL accounts）

    用于清理未绑定/孤儿用户。已绑定用户建议先用 cleanup-weixin 再调这里。
    禁止删除 admin 这类受保护用户。
    """
    from routers import wechat as wc
    from config import HERMES_BIN

    user_id = getattr(request.state, "user_id", "") or ""
    if user_id != "admin":
        raise HTTPException(403, "仅 admin 用户可访问")

    PROTECTED = {"admin"}
    if target_user in PROTECTED:
        raise HTTPException(400, f"受保护用户不可删除：{target_user}")
    if target_user == wc._active_user_id:
        raise HTTPException(400, "不能删除当前活跃用户，请先切换其他用户")

    deleted = []
    # 1. 停轮询（如恰好是该用户）
    if wc._active_user_id == target_user:
        wc.stop_ilink_poll()

    # 2. 删 state / messages 文件
    data_dir = Path(__file__).parent.parent / "data"
    for fname in (f"ilink_state.{target_user}.json", f"ilink_messages.{target_user}.json"):
        fp = data_dir / fname
        if fp.exists():
            fp.unlink()
            deleted.append(fname)

    # 3. 清理内存
    wc._user_ilink_states.pop(target_user, None)
    wc._user_ilink_messages = getattr(wc, "_user_ilink_messages", {})
    wc._user_ilink_messages.pop(target_user, None)
    wc._user_profile_map.pop(target_user, None) if hasattr(wc, "_user_profile_map") else None

    # 4. 停掉对应 profile 的 gateway
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"pkill -f 'hermes.*--profile {target_user}.*gateway' 2>/dev/null; "
             f"tmux kill-session -t hermes_{target_user} 2>/dev/null; "
             "echo stopped"],
            timeout=10,
        )
    except Exception as e:
        print(f"[admin-delete-user] gateway stop error: {e}")

    # 5. 删 hermes profile（如果存在）
    profile_deleted = False
    try:
        r = run_cmd(
            ["wsl", "--", "bash", "-c", f"{HERMES_BIN} profile delete {target_user} --yes 2>&1 || {HERMES_BIN} profile delete {target_user} 2>&1"],
            capture_output=True, text=True, timeout=15,
        )
        out = (r.stdout or "") + (r.stderr or "")
        profile_deleted = ("not found" not in out.lower()) and (r.returncode == 0)
    except Exception as e:
        print(f"[admin-delete-user] profile delete error: {e}")

    # 6. 兜底：直接删 profile 目录
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c", f"rm -rf $HOME/.hermes/profiles/{target_user} 2>/dev/null; echo done"],
            timeout=10,
        )
    except Exception:
        pass

    return {
        "ok": True,
        "message": f"已彻底删除用户 {target_user}",
        "user_id": target_user,
        "deleted_files": deleted,
        "profile_deleted": profile_deleted,
    }


@router.post("/api/admin/cleanup-weixin/{target_user}")
async def admin_cleanup_weixin_user(request: Request, target_user: str):
    """Admin 专用：清理指定用户的微信绑定"""
    from routers import wechat as wc

    user_id = getattr(request.state, "user_id", "") or ""
    if user_id != "admin":
        raise HTTPException(403, "仅 admin 用户可访问")

    # 1. 如果目标用户是当前活跃用户，先停轮询
    was_active = (wc._active_user_id == target_user)
    if was_active:
        wc.stop_ilink_poll()

    # 2. 清理内存中的状态
    if target_user in wc._user_ilink_states:
        wc._user_ilink_states[target_user] = {
            "bot_token": "", "user_id": "", "bot_id": "",
            "base_url": wc.ILINK_BASE_URL, "context_tokens": {},
            "get_updates_buf": "", "running": False, "poll_task": None,
        }
    # 如果是当前活跃用户，也清理全局变量
    if was_active:
        wc._ilink_state = {
            "bot_token": "", "user_id": "", "bot_id": "",
            "base_url": wc.ILINK_BASE_URL, "context_tokens": {},
            "get_updates_buf": "", "running": False, "poll_task": None,
        }

    # 3. 删除本地持久化文件
    state_file = wc._state_file(target_user)
    msgs_file = wc._messages_file(target_user)
    deleted_files = []
    if state_file.exists():
        state_file.unlink()
        deleted_files.append(str(state_file.name))
    if msgs_file.exists():
        msgs_file.unlink()
        deleted_files.append(str(msgs_file.name))

    # 4. 清理 WSL 对应 profile 的 .env 中 WEIXIN 配置
    profile = target_user
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"sed -i '/^WEIXIN_ACCOUNT_ID=/d; /^WEIXIN_TOKEN=/d; /^WEIXIN_BASE_URL=/d; /^WEIXIN_CDN_BASE_URL=/d; /^WEIXIN_DM_POLICY=/d; /^WEIXIN_ALLOW_ALL_USERS=/d; /^WEIXIN_ALLOWED_USERS=/d' ~/.hermes/profiles/{profile}/.env 2>/dev/null; "
             f"rm -f ~/.hermes/weixin/accounts/*.json ~/.hermes/weixin/accounts/*.sync.json ~/.hermes/weixin/accounts/*.context-tokens.json 2>/dev/null; "
             "echo cleaned"],
            timeout=10,
        )
    except Exception as e:
        print(f"[admin-cleanup] WSL cleanup error: {e}")

    # 5. 停掉该 profile 的 Hermes gateway
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"tmux kill-session -t hermes_{profile} 2>/dev/null; "
             f"pkill -f 'hermes.*--profile {profile}.*gateway' 2>/dev/null; "
             "echo gateway_stopped"],
            timeout=10,
        )
    except Exception as e:
        print(f"[admin-cleanup] Gateway stop error: {e}")

    return {
        "ok": True,
        "message": f"已清理用户 {target_user} 的微信绑定",
        "user_id": target_user,
        "deleted_files": deleted_files,
        "profile": profile,
    }


@router.post("/api/admin/cleanup-weixin-all")
async def admin_cleanup_all_weixin(request: Request):
    """Admin 专用：清理所有用户的微信绑定 + WSL 账号文件 + 重启 gateway"""
    from routers import wechat as wc

    user_id = getattr(request.state, "user_id", "") or ""
    if user_id != "admin":
        raise HTTPException(403, "仅 admin 用户可访问")

    # 1. 停止当前活跃用户的轮询
    wc.stop_ilink_poll()

    # 2. 清理所有用户的绑定状态
    data_dir = Path(__file__).parent.parent / "data"
    cleaned_users = []
    for fp in sorted(data_dir.glob("ilink_state.*.json")):
        uid = fp.stem.replace("ilink_state.", "")
        d = json.loads(fp.read_text(encoding="utf-8"))
        if not d.get("bot_token"):
            continue
        # 重置状态文件
        fp.write_text(json.dumps({
            "bot_token": "", "user_id": "", "bot_id": "",
            "base_url": wc.ILINK_BASE_URL, "context_tokens": {},
            "get_updates_buf": "", "running": False, "poll_task": None,
        }, ensure_ascii=False), encoding="utf-8")
        # 删除消息文件
        msgs_file = data_dir / f"ilink_messages.{uid}.json"
        if msgs_file.exists():
            msgs_file.unlink()
        # 清理内存
        if uid in wc._user_ilink_states:
            wc._user_ilink_states[uid] = {
                "bot_token": "", "user_id": "", "bot_id": "",
                "base_url": wc.ILINK_BASE_URL, "context_tokens": {},
                "get_updates_buf": "", "running": False, "poll_task": None,
            }
        cleaned_users.append(uid)

    # 3. 重置全局状态
    wc._ilink_state = {
        "bot_token": "", "user_id": "", "bot_id": "",
        "base_url": wc.ILINK_BASE_URL, "context_tokens": {},
        "get_updates_buf": "", "running": False, "poll_task": None,
    }

    # 4. 清理所有 WSL 账号文件
    _cleanup_wsl_weixin_accounts()

    # 5. 清理所有 profile .env 中的 WEIXIN 配置
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             "for f in ~/.hermes/profiles/*/.env; do "
             "sed -i '/^WEIXIN_ACCOUNT_ID=/d; /^WEIXIN_TOKEN=/d; /^WEIXIN_BASE_URL=/d; /^WEIXIN_CDN_BASE_URL=/d; /^WEIXIN_DM_POLICY=/d; /^WEIXIN_ALLOW_ALL_USERS=/d; /^WEIXIN_ALLOWED_USERS=/d' \"$f\" 2>/dev/null; "
             "done; echo done"],
            timeout=15,
        )
    except Exception as e:
        print(f"[admin-cleanup-all] Profile .env cleanup error: {e}")

    # 6. 停掉所有 hermes gateway 进程
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             "tmux kill-server 2>/dev/null; pkill -f 'hermes.*gateway' 2>/dev/null; echo gateways_stopped"],
            timeout=10,
        )
    except Exception as e:
        print(f"[admin-cleanup-all] Gateway stop error: {e}")

    return {
        "ok": True,
        "message": f"已清理所有微信绑定（{len(cleaned_users)} 个用户）",
        "cleaned_users": cleaned_users,
    }


# ══════════════════════════════════════════════
#  Skills 路径同步到 Hermes /v1/skills/config
# ══════════════════════════════════════════════

async def sync_skills_config_to_hermes(user_id: str, ws: str) -> dict:
    """调用 Hermes API 同步当前用户/工作区的 skills 目录路径

    将容器内路径 /data/workspaces/<user>/<ws>/skills 上传到 Hermes
    的 skills config（env_value / yaml_value / external_dir_value）。
    """
    # Hermes 可访问的宿主机路径（由 HERMES_SKILLS_BASE 环境变量控制）
    skills_path = f"{HERMES_SKILLS_BASE}/{user_id}/{ws}/skills"
    print(f"[hermes] sync_skills_config: user={user_id}, ws={ws}, path={skills_path}")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.put(
                f"{HERMES_BASE}/v1/skills/config",
                json={
                    "env_value": skills_path,
                    "yaml_value": skills_path,
                    "external_dir_value": skills_path,
                },
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            print(f"[hermes] sync_skills_config response: {resp.status_code}")
            return {"ok": True, "status": resp.status_code, "data": resp.json() if resp.text else {}}
    except Exception as e:
        print(f"[hermes] sync_skills_config error: {e}")
        return {"ok": False, "error": str(e)}


@router.post("/api/hermes/sync-skills-config")
async def hermes_sync_skills_config(body: dict, request: Request):
    """前端切换工作空间时调用，由后端代为请求 Hermes /v1/skills/config

    请求体：{ "workspace": "default" }
    """
    ws = body.get("workspace", DEFAULT_WS)
    user_id = getattr(request.state, "user_id", "anonymous")
    result = await sync_skills_config_to_hermes(user_id, ws)
    return result


# ══════════════════════════════════════════════
#  MCP 服务器管理 — 代理 Hermes /v1/mcp/servers
# ══════════════════════════════════════════════

@router.get("/api/hermes/mcp/servers")
async def hermes_list_mcp_servers():
    """列出 MCP 服务器 — GET /v1/mcp/servers"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{HERMES_BASE}/v1/mcp/servers",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes MCP 服务器列表获取失败: {e}")


@router.post("/api/hermes/mcp/servers")
async def hermes_add_mcp_server(body: dict):
    """添加/更新 MCP 服务器 — POST /v1/mcp/servers

    支持 HTTP 传输：
    { "name": "...", "url": "...", "headers": {...}, "enabled": true, "register_immediately": true }

    支持 stdio 传输：
    { "name": "...", "command": "npx", "args": [...], "env": {...}, "enabled": true, "register_immediately": true }
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{HERMES_BASE}/v1/mcp/servers",
                json=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            data = resp.json()

            # 提取 tools 列表和数量（兼容 Hermes 多种返回格式）
            tools = []
            tool_count = 0

            # 格式 1：顶层 tools 数组
            if isinstance(data.get("tools"), list):
                tools = data["tools"]
                tool_count = len(tools)
            # 格式 2：server.tools 嵌套
            elif isinstance(data.get("server", {}).get("tools"), list):
                tool_list = data["server"]["tools"]
                if tool_list and isinstance(tool_list[0], dict):
                    tools = [{"name": t.get("name", ""), "description": t.get("description", "")} for t in tool_list]
                else:
                    tools = [{"name": str(t), "description": ""} for t in tool_list]
                tool_count = len(tools)
            # 格式 3：result 路径
            elif isinstance(data.get("result", {}).get("tools"), list):
                tools = data["result"]["tools"]
                tool_count = len(tools)

            # 返回原始数据 + 额外提取的工具信息
            return {
                **data,
                "_tools": tools if tools else data.get("_tools", []),
                "_tool_count": tool_count if tool_count else data.get("_tool_count", 0),
            }
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes MCP 服务器注册超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes MCP 服务器注册失败: {e}")


@router.delete("/api/hermes/mcp/servers/{name}")
async def hermes_delete_mcp_server(name: str):
    """删除 MCP 服务器 — DELETE /v1/mcp/servers/{name}"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(
                f"{HERMES_BASE}/v1/mcp/servers/{name}",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes MCP 服务器删除失败: {e}")


@router.post("/api/hermes/mcp/servers/{name}/test")
async def hermes_test_mcp_server(name: str):
    """测试 MCP 服务器连接 — POST /v1/mcp/servers/{name}/test"""
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{HERMES_BASE}/v1/mcp/servers/{name}/test",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes MCP 服务器测试超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes MCP 服务器测试失败: {e}")


@router.post("/api/hermes/mcp/servers/{name}/register")
async def hermes_register_mcp_server(name: str):
    """重新注册 MCP 服务器 — POST /v1/mcp/servers/{name}/register"""
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{HERMES_BASE}/v1/mcp/servers/{name}/register",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes MCP 服务器注册超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes MCP 服务器重新注册失败: {e}")


@router.put("/api/hermes/skills/enable")
async def hermes_skills_enable(body: dict):
    """设置 Skill 启用/禁用 — PUT /v1/skills/enable

    请求体：{ "platform": "api_server", "disabled": ["skill_name", ...] }
    """
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.put(
                f"{HERMES_BASE}/v1/skills/enable",
                json=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            return resp.json() if resp.text else {"ok": True}
    except Exception as e:
        raise HTTPException(502, f"Hermes Skill 启用状态设置失败: {e}")


@router.get("/api/hermes/skills/enable")
async def hermes_get_skills_enable():
    """查询 Skill 启用状态 — GET /v1/skills/enable"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{HERMES_BASE}/v1/skills/enable",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes Skill 启用状态查询失败: {e}")


# ══════════════════════════════════════════════
#  自定义模型管理 — 测试连接 + 聊天分流
# ══════════════════════════════════════════════

@router.post("/api/hermes/custom-model/test")
async def hermes_custom_model_test(body: dict):
    """测试自定义模型连接 — POST /api/hermes/custom-model/test

    请求体：{ "apiBase": "https://api.openai.com/v1", "apiKey": "sk-..." }
    后端请求 {apiBase}/models 验证连通性
    """
    api_base = (body.get("apiBase") or "").strip()
    api_key = (body.get("apiKey") or "").strip()
    if not api_base:
        raise HTTPException(400, "apiBase 不能为空")

    # 确保 apiBase 以 /v1 结尾时能正确处理 /models 端点
    url = f"{api_base.rstrip('/')}/models"
    print(f"Testing custom model at {url}")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                models = [m.get("id", "") for m in data.get("data", []) if m.get("id")]
                return {"ok": True, "models": models[:20]}  # 最多返回 20 个
            else:
                body_text = ""
                try:
                    body_text = resp.text[:300]
                except Exception:
                    pass
                return {"ok": False, "error": f"HTTP {resp.status_code}: {body_text}"}
    except httpx.TimeoutException:
        return {"ok": False, "error": "连接超时"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


# ══════════════════════════════════════════════
#  模型配置管理 — GET/PUT /v1/model/config
# ══════════════════════════════════════════════

@router.get("/api/hermes/model/config")
async def hermes_get_model_config():
    """获取模型配置 — GET /v1/model/config"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{HERMES_BASE}/v1/model/config",
                headers={"Authorization": f"Bearer {HERMES_API_KEY}"},
            )
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 模型配置查询超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes 模型配置查询失败: {str(e)}")


@router.put("/api/hermes/model/config")
async def hermes_update_model_config(body: dict):
    """更新模型配置 — PUT /v1/model/config"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.put(
                f"{HERMES_BASE}/v1/model/config",
                json=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 模型配置更新超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes 模型配置更新失败: {str(e)}")

