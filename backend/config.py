"""V-Staffl Backend — Skills / 文件上传 / Hermes Agent 对接

所有可配置项集中在同目录的 .env 文件中管理。
.env.example 是模板文件，部署时复制为 .env 并修改。
"""
from pathlib import Path
from typing import Optional
import os
import yaml
import json
import shutil
import uuid
import datetime
import platform
import subprocess
import sys
import contextvars
from urllib.parse import quote as url_quote

# ─── 应用目录探测（源码运行 / PyInstaller exe 均兼容） ───
def _app_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


# ─── 加载 .env 文件 ───
def _load_dotenv():
    """加载环境变量文件（兼容源码目录、exe 同目录和当前工作目录）。"""
    try:
        from dotenv import load_dotenv
        candidates = [
            Path.cwd() / ".env",
            _app_base_dir() / ".env",
            Path(__file__).resolve().parent / ".env",
        ]
        for env_path in candidates:
            if env_path.exists():
                load_dotenv(env_path, override=False)
                print(f"[config] 已加载环境变量文件: {env_path}")
                return
        if (Path(__file__).resolve().parent / ".env.example").exists():
            print("[config] 提示: 未找到 .env 文件，请复制 .env.example 为 .env 并修改配置")
    except ImportError:
        pass  # python-dotenv 未安装，使用系统环境变量
_load_dotenv()

# ─── 用户上下文（通过中间件注入，每个请求独立） ───
_user_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("vstaff_user", default="anonymous")

def get_current_user_id() -> str:
    """获取当前请求的用户 ID，通过中间件的 X-User-ID header 注入"""
    return _user_ctx.get()

def set_current_user_id(user_id: str) -> None:
    """设置当前请求的用户 ID（仅中间件调用）"""
    _user_ctx.set(user_id)

# ─── OS 与 环境检测 ───
PLATFORM_IS_WINDOWS = platform.system() == "Windows"
PLATFORM_IS_LINUX = platform.system() == "Linux"

def run_cmd(args, **kwargs):
    """
    系统化执行命令：
    1. 如果在 Windows 上，自动补全 'wsl --' 前缀（如果尚未添加）。
    2. 如果在 Linux 上，自动移除 'wsl --' 前缀。
    """
    if not args:
        return None
        
    if PLATFORM_IS_WINDOWS:
        if args[0] != "wsl":
            # 只有在非 wsl 命令时才添加前缀
            args = ["wsl", "--"] + args
    else:
        # Linux 或其他非 Windows 系统
        if args[0] == "wsl":
            # 移除 'wsl --' 或 'wsl'
            if len(args) > 2 and args[1] == "--":
                args = args[2:]
            else:
                args = args[1:]
                
    # 默认设置 capture_output 和 text 为 True，方便调用
    if "capture_output" not in kwargs:
        kwargs["capture_output"] = True
    if "text" not in kwargs:
        kwargs["text"] = True
    # Windows 下子进程默认用 GBK 解码，WSL 输出含 UTF-8（中文/emoji）时会抛
    # UnicodeDecodeError: 'gbk' codec can't decode...；强制 UTF-8 + 容错替换
    if kwargs.get("text") and "encoding" not in kwargs:
        kwargs["encoding"] = "utf-8"
    if kwargs.get("text") and "errors" not in kwargs:
        kwargs["errors"] = "replace"

    return subprocess.run(args, **kwargs)

# ─── Hermes 可执行路径 ───
# 优先从环境变量读取，其次按候选路径自动探测（WSL 内检查文件是否存在）
# HERMES_BIN         — Hermes CLI（profile/skill/tools 管理）
# HERMES_WSL_HOME    — WSL 内 home 目录（默认自动探测），形如 /home/xxx
# HERMES_AGENT_VENV  — hermes-agent venv 下 hermes 可执行路径（gateway setup / tools list）

def _detect_wsl_home() -> str:
    """检测 WSL 中当前用户的 home 目录"""
    override = os.environ.get("HERMES_WSL_HOME", "").strip()
    if override:
        return override
    try:
        r = subprocess.run(
            ["wsl", "--", "bash", "-c", "echo $HOME"],
            capture_output=True, text=True, timeout=5,
            encoding="utf-8", errors="replace",
        )
        home = (r.stdout or "").strip()
        if home and home.startswith("/home/"):
            return home
    except Exception:
        pass
    # 兜底（找不到才用）
    return "/home/lizhen"


WSL_HOME = _detect_wsl_home()

_HERMES_BIN_CANDIDATES = [
    f"{WSL_HOME}/common_env/bin/hermes",
    "/usr/local/bin/hermes",
    "/usr/bin/hermes",
]


def _detect_hermes_bin() -> str:
    """在 WSL 中按候选路径探测，返回第一个存在的"""
    env_val = os.environ.get("HERMES_BIN")
    if env_val:
        return env_val
    for cand in _HERMES_BIN_CANDIDATES:
        try:
            r = subprocess.run(
                ["wsl", "--", "bash", "-c", f"test -x {cand} && echo OK"],
                capture_output=True, text=True, timeout=5,
                encoding="utf-8", errors="replace",
            )
            if "OK" in (r.stdout or ""):
                return cand
        except Exception:
            continue
    # 都找不到时回退到候选第一个（让后续命令报错时能看到具体原因）
    return _HERMES_BIN_CANDIDATES[0]


HERMES_BIN = _detect_hermes_bin()

# hermes-agent venv 下 hermes 可执行路径（gateway setup / tools list 使用）
_HERMES_AGENT_VENV = os.environ.get("HERMES_AGENT_VENV", "").strip()
if not _HERMES_AGENT_VENV:
    # 自动探测：优先 ~/hermes-agent/.venv/bin/hermes
    _candidate = f"{WSL_HOME}/hermes-agent/.venv/bin/hermes"
    try:
        r = subprocess.run(
            ["wsl", "--", "bash", "-c", f"test -x {_candidate} && echo OK"],
            capture_output=True, text=True, timeout=5,
            encoding="utf-8", errors="replace",
        )
        if "OK" in (r.stdout or ""):
            _HERMES_AGENT_VENV = _candidate
    except Exception:
        pass
HERMES_AGENT_VENV = _HERMES_AGENT_VENV or f"{WSL_HOME}/hermes-agent/.venv/bin/hermes"

# 自动推导 Python 路径（假设在同一个 bin 目录下）
HERMES_PYTHON = os.environ.get("HERMES_PYTHON", str(Path(HERMES_BIN).parent / "python"))
print(f"[config] WSL_HOME = {WSL_HOME}")
print(f"[config] HERMES_BIN = {HERMES_BIN}")
print(f"[config] HERMES_AGENT_VENV = {HERMES_AGENT_VENV}")
print(f"[config] HERMES_PYTHON = {HERMES_PYTHON}")

# ─── 路径常量 ───
# DATA_DIR 可配置数据根目录，通过环境变量 DATA_DIR 覆盖
# 未配置时自动回退到 backend/data（自动创建），生产环境应通过 .env 显式配置
_DATA_DIR_RAW = os.environ.get("DATA_DIR", "").strip()
if not _DATA_DIR_RAW:
    _DATA_DIR_RAW = str(_app_base_dir() / "data")
DATA_DIR = Path(_DATA_DIR_RAW)
BASE_DIR = DATA_DIR
UPLOADS_DIR = BASE_DIR / "uploads"
TEMPLATES_DIR = BASE_DIR / "templates"
WORKSPACES_ROOT = Path(os.environ.get("WORKSPACES_ROOT", str(BASE_DIR / "workspaces")))
DEFAULT_WS = "default"

print(f"[config] DATA_DIR = {DATA_DIR}")
print(f"[config] WORKSPACES_ROOT = {WORKSPACES_ROOT}")

def get_user_workspaces_root(user_id: str = "") -> Path:
    """获取用户专属工作区根目录"""
    uid = user_id or get_current_user_id()
    return WORKSPACES_ROOT / uid

def get_user_skills_root(ws: str = DEFAULT_WS, user_id: str = "") -> Path:
    """获取用户专属 skills 根目录 — 位于指定工作区 skills/ 子文件夹"""
    uid = user_id or get_current_user_id()
    return WORKSPACES_ROOT / uid / ws / "skills"

# ★ 自动创建所有数据根目录（包括 DATA_DIR 自身）
for d in (DATA_DIR, UPLOADS_DIR, TEMPLATES_DIR, WORKSPACES_ROOT):
    try:
        d.mkdir(parents=True, exist_ok=True)
    except Exception as e:
        print(f"[config] WARNING: 创建目录失败 {d}: {e}")
# 注意：用户专属工作区目录在首次访问时按需创建（_get_ws_dir）

# ─── Hermes Agent 配置 ───
HERMES_BASE = os.environ.get("HERMES_BASE", "http://192.168.22.222:8642")
HERMES_API_KEY = os.environ.get("HERMES_API_KEY", "22f6ff6bef279f2d715cfe94aa58fa6aa61f35e89a387cbb5e459c3d28aa9b41")
# Hermes 可访问的 skills 根路径（宿主机路径，默认跟随 DATA_DIR）
HERMES_SKILLS_BASE = os.environ.get("HERMES_SKILLS_BASE", str(WORKSPACES_ROOT))

# ─── Deep Research 后端配置 ───
DEEP_RESEARCH_BASE = os.environ.get(
"DEEP_RESEARCH_BASE", "http://192.168.22.222:8003"
).rstrip("/")
DEEP_RESEARCH_WORKSPACES_BASE = Path(
os.environ.get(
"DEEP_RESEARCH_WORKSPACES_BASE",
str(BASE_DIR / "workspaces"),
)
)

def _detect_onlyoffice_secret() -> str:
    """自动探测 OnlyOffice JWT secret

    优先级：
    1. 环境变量 ONLYOFFICE_JWT_SECRET（显式配置最高）
    2. Docker 容器内直接挂载的 local.json
    3. 通过 docker exec 从宿主机 OnlyOffice 容器读取
    4. 兜底默认值
    """
    import subprocess as _subprocess

    # 1. 环境变量
    env_val = os.environ.get("ONLYOFFICE_JWT_SECRET", "")
    if env_val:
        print("[config] ONLYOFFICE_JWT_SECRET: from env var")
        return env_val

    # JSON 提取辅助
    def _extract(path_or_text: str, is_path: bool = True) -> str:
        try:
            cfg = json.loads(path_or_text) if not is_path else json.load(open(path_or_text, encoding="utf-8"))
            coauth = cfg.get("services", {}).get("CoAuthoring", {})
            secret = coauth.get("secret", {})
            if isinstance(secret, dict):
                for key in ("session", "browser"):
                    val = secret.get(key, {})
                    if isinstance(val, dict):
                        s = val.get("string", "")
                        if s:
                            return s
            elif isinstance(secret, str) and secret:
                return secret
        except Exception:
            pass
        return ""

    # 2. 容器内挂载的 local.json
    for p in ("/etc/onlyoffice/documentserver/local.json", "/etc/onlyoffice/local.json"):
        secret = _extract(p, is_path=True)
        if secret:
            print(f"[config] ONLYOFFICE_JWT_SECRET: from {p}")
            return secret

    # 3. 通过 docker exec 探测 OnlyOffice 容器
    for cname in ("onlyoffice-documentserver", "onlyoffice", "oo-documentserver"):
        try:
            r = _subprocess.run(
                ["docker", "exec", cname, "cat", "/etc/onlyoffice/documentserver/local.json"],
                capture_output=True, text=True, timeout=5, encoding="utf-8", errors="replace",
            )
            if r.returncode == 0 and r.stdout.strip():
                secret = _extract(r.stdout, is_path=False)
                if secret:
                    print(f"[config] ONLYOFFICE_JWT_SECRET: from docker exec {cname}")
                    return secret
        except Exception:
            continue

    # 4. 兜底
    fallback = "I7Ru9D3ajMOTZ8Q0l0SWNQfnChtXwZRt"
    print("[config] ONLYOFFICE_JWT_SECRET: using default")
    return fallback


# ─── OnlyOffice Document Server 配置 ───
def _get_host_ip():
    """获取本机 IP 用于 Docker 中的 OnlyOffice 回调"""
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        # 不一定要真连上，只要能推导出出口 IP 即可
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "localhost"

_HOST_IP = _get_host_ip()
_BACKEND_PORT = int(os.environ.get("PORT", "8600"))
ONLYOFFICE_URL = os.environ.get("ONLYOFFICE_URL", "http://192.168.23.161:8088")
# 后端自身的可达地址（OnlyOffice Docker 容器需要回调此地址下载/保存文件）
# Windows Docker Desktop 中用 host.docker.internal 访问宿主机
# 若 BACKEND_URL 未设置，优先用 host.docker.internal（Docker 标准），回退到探测 IP
_BACKEND_DEFAULT = f"http://host.docker.internal:{_BACKEND_PORT}" if platform.system() == "Windows" else f"http://{_HOST_IP}:{_BACKEND_PORT}"
BACKEND_URL = os.environ.get("BACKEND_URL", _BACKEND_DEFAULT)
# JWT 密钥（自动探测或显式配置）
ONLYOFFICE_JWT_SECRET = _detect_onlyoffice_secret()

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

