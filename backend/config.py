"""V-Staffl Backend — Skills / 文件上传 / Hermes Agent 对接"""
from pathlib import Path
from typing import Optional
import os
import yaml
import json
import shutil
import uuid
import datetime
from urllib.parse import quote as url_quote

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
HERMES_API_KEY = os.environ.get("HERMES_API_KEY", "22f6ff6bef279f2d715cfe94aa58fa6aa61f35e89a387cbb5e459c3d28aa9b41")

# ─── Deep Research 后端配置 ───
DEEP_RESEARCH_BASE = os.environ.get(
    "DEEP_RESEARCH_BASE", "http://localhost:8003"
).rstrip("/")
DEEP_RESEARCH_WORKSPACES_BASE = Path(
    os.environ.get(
        "DEEP_RESEARCH_WORKSPACES_BASE",
        str(BASE_DIR / "workspaces"),
    )
)

# ─── OnlyOffice Document Server 配置 ───
ONLYOFFICE_URL = os.environ.get("ONLYOFFICE_URL", "http://localhost:8090")
# 后端自身的可达地址（OnlyOffice 需要回调此地址下载/保存文件）
BACKEND_URL = os.environ.get("BACKEND_URL", "http://172.17.0.1:8004")
# JWT 密钥（须与 Document Server 的 JWT_SECRET 一致）
ONLYOFFICE_JWT_SECRET = os.environ.get("ONLYOFFICE_JWT_SECRET", "123456")

# ─── 文件类型与映射 ───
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

def get_text_file_kind(ext: str) -> str:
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

