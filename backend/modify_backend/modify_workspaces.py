"""Workspaces 目录树补丁 — 移除 max_depth 限制，支持任意深度的目录"""
from pathlib import Path
import routers.workspaces as ws_module


_orig_workspace_to_tree = ws_module._workspace_to_tree


def _patched_workspace_to_tree(dir_path: Path, ws: str = "default") -> list:
    """将工作区目录转为 DocNode 树（无深度限制）"""
    nodes = []
    try:
        items = sorted(dir_path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except (PermissionError, FileNotFoundError):
        return nodes

    for item in items:
        if item.name.startswith("."):
            continue

        ws_dir = ws_module._get_ws_dir(ws)
        rel_path = str(item.relative_to(ws_dir)).replace("\\", "/")

        if item.is_dir():
            children = _patched_workspace_to_tree(item, ws)
            node = {
                "id": f"ws-{rel_path}",
                "name": item.name,
                "type": "folder",
                "emoji": "📁",
                "children": children,
                "tags": [],
                "updatedAt": ws_module.datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": rel_path,
            }
            nodes.append(node)
        elif item.is_file():
            ext = item.suffix.lstrip(".").lower()
            file_kind = ws_module.FILE_KIND_MAP.get(ext)
            emoji = ws_module.EMOJI_MAP.get(ext, "📄")

            content = None
            if ext in ws_module.TEXT_EXTS:
                try:
                    content = item.read_text(encoding="utf-8")
                except (UnicodeDecodeError, PermissionError):
                    content = None

            node = {
                "id": f"ws-{rel_path}",
                "name": item.name,
                "type": "doc",
                "emoji": emoji,
                "status": "saved",
                "tags": [],
                "updatedAt": ws_module.datetime.datetime.fromtimestamp(item.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "workspacePath": rel_path,
            }
            if content is not None:
                node["content"] = content
                if ext in ("md", "markdown"):
                    node["kind"] = "markdown"
                else:
                    node["kind"] = "file"
                    node["fileKind"] = ws_module.get_text_file_kind(ext)
            elif file_kind:
                node["kind"] = "file"
                node["fileKind"] = file_kind
                node["dataUrl"] = f"/api/workspace/file?path={ws_module.url_quote(rel_path, safe='')}&ws={ws_module.url_quote(ws, safe='')}"
            else:
                node["kind"] = "file"
                node["fileKind"] = "file"
                node["dataUrl"] = f"/api/workspace/file?path={ws_module.url_quote(rel_path, safe='')}&ws={ws_module.url_quote(ws, safe='')}"
            nodes.append(node)
    return nodes


def apply():
    ws_module._workspace_to_tree = _patched_workspace_to_tree
