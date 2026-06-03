"""Hermes system prompt 补丁 — 重写 _build_system_prompt：路径展示 + 精准文件注入"""
import os
import time
import datetime
import re
import yaml
from pathlib import Path
import routers.hermes as hermes_module
from routers.hermes import (
    WORKSPACES_ROOT,
    BASE_DIR,
    _list_workspace_tree,
    _load_json,
    _load_text,
    _load_pdf_text,
)
from config import get_current_user_id, get_user_skills_root, get_user_workspaces_root, DEFAULT_WS

# 宿主机工作区根目录（Hermes 运行在宿主机，需要用宿主机路径）
_HOST_WORKSPACES_ROOT = Path(os.environ.get("HERMES_SKILLS_BASE", str(WORKSPACES_ROOT)))

def _to_host_path(container_path: str) -> str:
    """将容器内工作区路径转为宿主机路径，供 system prompt 发送给 Hermes"""
    ctr_root = str(WORKSPACES_ROOT)
    host_root = str(_HOST_WORKSPACES_ROOT)
    if container_path.startswith(ctr_root):
        return host_root + container_path[len(ctr_root):]
    return container_path

# 从原 hermes.py 复制过来的辅助常量
_TEXT_EXTS = {
    "py", "js", "ts", "tsx", "jsx", "mjs", "cjs",
    "html", "css", "scss", "sass", "less",
    "json", "jsonc", "yaml", "yml", "toml", "xml",
    "md", "rst", "txt", "log",
    "sh", "bash", "zsh", "fish",
    "sql", "graphql", "env",
    "vue", "svelte",
    "c", "cpp", "h", "hpp", "java", "kt", "go", "rs", "cs",
    "rb", "php", "swift", "dart",
    "gradle", "properties",
    "dockerfile", "makefile", "cmake", "tf", "tflite",
    "ipynb",
}
_SKIP_DIRS = {
    "node_modules", "dist", "build", ".nuxt", ".next", ".output", "out",
    "__pycache__", ".git", ".qoder", ".vscode", ".idea",
    "fgyz", "cache", "coverage",
}
_SKIP_FILES = {
    "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb", "pnpm-lock.yaml",
}
_HASH_RE = re.compile(r"[-_][a-zA-Z0-9]{6,}\.(js|css)$")


def _get_recent_files(ws_path: Path, doc_path: str = "") -> list:
    """获取最近修改的 3 个文本文件路径（排除 docPath 和大文件）

    返回 [{"path": "...", "mtime": float}, ...]
    """
    cutoff = time.time() - 7 * 24 * 3600  # 7 天内的文件
    recent = []
    doc_path_normalized = doc_path.replace("\\", "/").lstrip("./")

    for f in ws_path.rglob("*"):
        if not f.is_file():
            continue
        if f.name.startswith("."):
            continue
        if f.name in _SKIP_FILES or _HASH_RE.search(f.name):
            continue
        try:
            rel = f.relative_to(ws_path)
            for part in rel.parts:
                if part in _SKIP_DIRS:
                    break
            else:
                rel_str = str(rel).replace("\\", "/")
                ext = f.suffix.lstrip(".").lower()
                if ext not in _TEXT_EXTS:
                    continue
                if rel_str == doc_path_normalized:
                    continue
                mtime = f.stat().st_mtime
                if mtime >= cutoff:
                    recent.append({"path": rel_str, "mtime": mtime})
        except ValueError:
            continue

    recent.sort(key=lambda x: x["mtime"], reverse=True)
    return recent[:3]


def _load_file_content(full_path: Path, max_chars: int = 3000) -> str:
    """加载文件内容，截断过长文件"""
    ext = full_path.suffix.lstrip(".").lower()
    if ext == "pdf":
        content = _load_pdf_text(full_path)
    else:
        content = _load_text(full_path)
    if not content:
        return "(文件内容为空或无法提取)"
    if len(content) > max_chars:
        content = content[:max_chars] + f"\n... (内容过长已截断，完整内容 {len(content)} 字符)"
    return content


def _format_mtime(mtime: float) -> str:
    """将 mtime 转换为易读字符串"""
    import datetime
    try:
        dt = datetime.datetime.fromtimestamp(mtime)
        now = datetime.datetime.now()
        delta = now - dt
        if delta.days == 0:
            return "今天"
        elif delta.days == 1:
            return "昨天"
        elif delta.days < 7:
            return f"{delta.days}天前"
        else:
            return dt.strftime("%m-%d")
    except Exception:
        return ""


def _build_system_prompt(meta: dict) -> str:
    """根据前端传来的元数据构建 system prompt（重写版）

    变更：
    - 工作区标题改为绝对路径
    - 只注入 docPath + 最近修改的 3 个文件的内容
    - 其余文件只给路径，不注入内容
    """
    parts = []
    ws = meta.get("workspace")
    doc_path = meta.get("docPath", "")
    doc_path_norm = doc_path.replace("\\", "/").lstrip("./")
    referenced_docs = meta.get("referencedDocs", [])
    print(f"[modify_hermes] _build_system_prompt: ws={ws} docPath={doc_path_norm} refs={referenced_docs}")

    # ── 1. 工作区信息（路径）──────────────────────────────────────────────
    if ws:
        user_ws_root = get_user_workspaces_root()
        ws_abs = _to_host_path(str(user_ws_root / ws).replace("\\", "/"))
        parts.append(f"## 当前工作区\n**路径：{ws_abs}**\n")
        tree = _list_workspace_tree(ws)
        if tree:
            parts.append("### 文件列表")
            for p in tree[:200]:
                parts.append(f"- {p}")
            if len(tree) > 200:
                parts.append(f"- ... (共 {len(tree)} 个文件)")
        parts.append("")

        # ── 2. 精准文件内容注入 ────────────────────────────────────────
        ws_path = user_ws_root / ws

        # ★ referencedDocs：列出用户引用的文件路径（不注入内容）
        if referenced_docs:
            parts.append("### 用户引用的文件")
            parts.append("用户正在引用以下文件，文件中可能包含用户关心的信息：")
            parts.append("")
            for ref_path in referenced_docs:
                parts.append(f"  - {ref_path}")
            parts.append("")

        if doc_path_norm:
            parts.append("### 文件内容（已注入）")
            parts.append("以下文件的内容已完整注入，请直接引用：")
            parts.append("")
            full = ws_path / doc_path_norm
            content = _load_file_content(full) if full.exists() else "(文件不存在)"
            parts.append(f"#### {doc_path_norm} — 当前打开的文件")
            parts.append("```")
            parts.append(content)
            parts.append("```")
            parts.append("")
        else:
            parts.append("### 文件内容")
            parts.append("（当前没有打开的文件）\n")

    # ── 3. 可用 Skill 注入 ─────────────────────────────────────────────
    skill_ids = meta.get("skills", [])
    print(f'================={meta.get("skills", [])}')
    if skill_ids:
        parts.append("## 可用 Skills")
        parts.append("你可以根据用户意图自主调用以下 Skill：")
        parts.append("")
        user_root = get_user_skills_root(meta.get("workspace", DEFAULT_WS))
        for sid in skill_ids:
            # 移除可能的 .skill 后缀
            clean_id = sid.replace(".skill", "")
            # ★ 新版：skill 是 workspace/<user>/skills/<id>.skill.md 文件
            skill_file = user_root / f"{clean_id}.skill.md"
            if not skill_file.exists():
                continue
            skill_text = _load_text(skill_file)
            # 解析 frontmatter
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

    # ── 4. 可用 Tool 注入 ───────────────────────────────────────────────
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

    # ── 5. 路径约束 ────────────────────────────────────────────────────
    if ws:
        ws_root = _to_host_path(str(get_user_workspaces_root() / ws).replace("\\", "/"))
        data_root = str(BASE_DIR).replace("\\", "/")
        injected = referenced_docs if referenced_docs else ([doc_path_norm] if doc_path_norm else [])
        injected_str = "、".join(injected) if injected else "无"
        print(f"打印时间时分秒 ★★★★★ :  {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
        parts.append(
            f"## ⚠️ 路径与文件查询约束（严格遵守）\n"
            f"- 工作区根目录是：{ws_root}\n"
            f"- 已注入内容的文件：{injected_str}，回答这些问题时直接引用上方内容即可。\n"
            f"- 其余文件只在上方「文件列表」中列出，回答前请先确认文件是否在已注入列表中。\n"
            # f"- 禁止使用 read_file、search 等文件系统工具查找文件。\n"
            f"- backend 数据总目录是：{data_root}\n"
            f"- 禁止查询或操作 Hermes 自身运行目录、系统临时目录（如 /tmp）等。\n"
            f"- 如果用户询问「有哪些文件」「工作目录在哪」等问题，只回答 {ws_root} 下的内容。\n"
        )

    # ── 5.5. 引用文件提示
    if referenced_docs:
        parts.append("## 用户引用的文件")
        parts.append("用户正在引用以下文件作为对话上下文：")
        parts.append("")
        for ref_path in referenced_docs:
            parts.append(f"- {ref_path}")
        parts.append("")

    # ── 6. Skill 生成规则 ───────────────────────────────────────────────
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

    if not parts:
        return ""

    prompt = "你是 V-Staffl Studio 的智能助手，具备以下能力和上下文信息：\n\n"
    prompt += "\n".join(parts)
    prompt += "\n\n请根据以上信息，结合用户输入，自主判断是否需要调用 Skill 或 Tool。如果不需要，直接回答用户问题即可。"
    return prompt


def apply():
    hermes_module._build_system_prompt = _build_system_prompt
