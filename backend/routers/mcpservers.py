from fastapi import APIRouter, HTTPException
from typing import Optional, List, Dict, Any
import shutil
import uuid
import json
import subprocess
import signal
import os
from pathlib import Path
import datetime

from config import *

# 进程管理：{ mcp_id: subprocess.Popen }
_running: Dict[str, subprocess.Popen] = {}

router = APIRouter()


def _mcp_dir(mcp_id: str) -> Path:
    return MCPSERVERS_DIR / mcp_id


def _read_mcp_meta(mcp_id: str) -> Optional[dict]:
    sd = _mcp_dir(mcp_id)
    if not sd.exists():
        return None
    meta_path = sd / "meta.json"
    if meta_path.exists():
        return json.loads(meta_path.read_text(encoding="utf-8"))
    return None


def _read_mcp_files(sd: Path) -> list:
    """读取 MCP 目录下的所有源代码文件（递归支持子目录）"""
    files = []
    lang_map = {
        "py": "python", "js": "javascript", "ts": "typescript",
        "json": "json", "txt": "text", "md": "markdown",
        "yaml": "yaml", "yml": "yaml", "sh": "shell",
    }
    for f in sd.rglob("*"):
        if not f.is_file():
            continue
        if f.name == "meta.json":
            continue
        ext = f.suffix.lstrip(".").lower()
        # 相对路径（相对于 MCP server 根目录）
        rel_path = str(f.relative_to(sd)).replace("\\", "/")
        try:
            content = f.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            import base64
            content = base64.b64encode(f.read_bytes()).decode("ascii")
        files.append({
            "path": rel_path,
            "content": content,
            "language": lang_map.get(ext, "plaintext"),
        })
    return files


def _write_mcp_files(sd: Path, files: list):
    """将 files 数组写入磁盘"""
    for f in files:
        if not isinstance(f, dict) or not f.get("path"):
            continue
        file_path = sd / f["path"]
        file_path.parent.mkdir(parents=True, exist_ok=True)
        content = f.get("content", "")
        file_path.write_text(content, encoding="utf-8")


@router.get("/api/mcpservers")
async def list_mcpservers():
    """列出所有 MCP Server"""
    servers = []
    if not MCPSERVERS_DIR.exists():
        return servers
    for d in MCPSERVERS_DIR.iterdir():
        if d.is_dir():
            meta = _read_mcp_meta(d.name)
            if meta:
                servers.append(meta)
    return servers


@router.get("/api/mcpservers/{mcp_id}")
async def get_mcpserver(mcp_id: str):
    """获取单个 MCP Server 详情，包含文件内容"""
    sd = _mcp_dir(mcp_id)
    if not sd.exists():
        raise HTTPException(404, "MCP Server 不存在")
    meta = _read_mcp_meta(mcp_id)
    if not meta:
        raise HTTPException(404, "MCP Server 元数据不存在")
    meta["files"] = _read_mcp_files(sd)
    return meta


@router.post("/api/mcpservers")
async def create_mcpserver(body: dict):
    """新建 MCP Server"""
    mcp_id = f"mcp-{uuid.uuid4().hex[:8]}"
    sd = _mcp_dir(mcp_id)
    sd.mkdir(parents=True, exist_ok=True)

    now = datetime.datetime.now().isoformat()
    meta = {
        "id": mcp_id,
        "name": body.get("name", "未命名 MCP Server"),
        "description": body.get("description", ""),
        "language": body.get("language", "python"),
        "port": body.get("port", 10501),
        "enabled": body.get("enabled", True),
        "source": body.get("source", {"kind": "manual"}),
        "tools": body.get("tools", []),
        "createdAt": now,
        "updatedAt": now,
    }

    files = body.get("files", [])
    if files:
        _write_mcp_files(sd, files)

    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta


@router.put("/api/mcpservers/{mcp_id}")
async def update_mcpserver(mcp_id: str, body: dict):
    """更新 MCP Server 元信息及代码文件"""
    sd = _mcp_dir(mcp_id)
    if not sd.exists():
        raise HTTPException(404, "MCP Server 不存在")
    meta = _read_mcp_meta(mcp_id)
    if not meta:
        raise HTTPException(404, "MCP Server 元数据不存在")

    for key in ("name", "description", "language", "port", "enabled", "source", "tools"):
        if key in body:
            meta[key] = body[key]
    meta["updatedAt"] = datetime.datetime.now().isoformat()

    files = body.get("files")
    if files is not None:
        # 先清除非 meta.json 的旧文件
        for existing in sd.iterdir():
            if existing.name != "meta.json" and existing.is_file():
                existing.unlink()
            elif existing.is_dir():
                shutil.rmtree(existing)
        _write_mcp_files(sd, files)

    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta


@router.delete("/api/mcpservers/{mcp_id}")
async def delete_mcpserver(mcp_id: str):
    """删除 MCP Server"""
    sd = _mcp_dir(mcp_id)
    if not sd.exists():
        raise HTTPException(404, "MCP Server 不存在")
    # 先停止运行中的进程
    if mcp_id in _running:
        _stop_process(mcp_id)
    shutil.rmtree(sd)
    return {"ok": True}


# ─── 进程管理 ───

def _stop_process(mcp_id: str):
    """停止进程并从 _running 移除"""
    p = _running.pop(mcp_id, None)
    if p is None:
        return
    try:
        if os.name == "nt":  # Windows: ProcessTerminate
            p.send_signal(signal.CTRL_BREAK_EVENT)
        else:
            p.terminate()
        try:
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
    except Exception:
        pass


def _find_entry_point(sd: Path) -> Optional[str]:
    """在 MCP 项目目录中查找入口文件"""
    candidates = [
        "src/index.ts", "src/index.js", "src/index.py",
        "src/server.py", "src/server.ts", "src/server.js",
        "index.ts", "index.js", "index.py",
        "server.py", "server.ts", "server.js",
        "src/main.py", "src/main.ts", "src/main.js",
        "main.py", "main.ts", "main.js",
    ]
    for c in candidates:
        if (sd / c).exists():
            return c
    # 兜底：找第一个 src/ 下的 .py/.ts/.js 文件
    src_dir = sd / "src"
    if src_dir.is_dir():
        for ext in (".py", ".ts", ".js"):
            for f in src_dir.iterdir():
                if f.is_file() and f.suffix == ext:
                    return str(f.relative_to(sd))
    return None


@router.post("/api/mcpservers/{mcp_id}/start")
async def start_mcpserver(mcp_id: str):
    """一键启动 MCP Server 进程"""
    if mcp_id in _running:
        p = _running[mcp_id]
        if p.poll() is None:
            return {"ok": True, "status": "running", "pid": p.pid,
                    "message": "MCP Server 已在运行中"}
        else:
            # 进程已退出，清理
            _running.pop(mcp_id, None)

    sd = _mcp_dir(mcp_id)
    if not sd.exists():
        raise HTTPException(404, "MCP Server 不存在")
    meta = _read_mcp_meta(mcp_id)
    if not meta:
        raise HTTPException(404, "MCP Server 元数据不存在")

    entry = _find_entry_point(sd)
    if not entry:
        raise HTTPException(400, "未找到 MCP Server 入口文件，请在 src/ 下放置 index.ts/js/py 或 server.ts/js/py")

    lang = meta.get("language", "python")
    port = meta.get("port", 10501 if lang == "python" else 3000)

    # 设置环境变量
    env = os.environ.copy()
    env["PORT"] = str(port)
    env["MCP_PORT"] = str(port)

    cwd = str(sd)

    if lang == "javascript" or lang == "typescript":
        # Node.js 项目：先尝试 build，再启动
        pkg_json = sd / "package.json"
        if pkg_json.exists():
            try:
                subprocess.run(["npm", "install"], cwd=cwd, capture_output=True, timeout=120)
                subprocess.run(["npm", "run", "build"], cwd=cwd, capture_output=True, timeout=120)
            except Exception:
                pass  # 构建非必需
        if (sd / "dist" / "index.js").exists():
            cmd = ["node", "dist/index.js"]
        elif (sd / "dist" / "server.js").exists():
            cmd = ["node", "dist/server.js"]
        else:
            cmd = ["node", entry]
    else:
        # Python 项目
        reqs = sd / "requirements.txt"
        if reqs.exists():
            try:
                subprocess.run(["pip", "install", "-r", str(reqs)], cwd=cwd, capture_output=True, timeout=120)
            except Exception:
                pass
        cmd = ["python", entry]

    try:
        p = subprocess.Popen(
            cmd,
            cwd=cwd,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except FileNotFoundError as e:
        raise HTTPException(500, f"启动失败：缺少运行时 - {e}")
    except Exception as e:
        raise HTTPException(500, f"启动失败：{e}")

    _running[mcp_id] = p

    # 写入 meta
    meta["process"] = {"pid": p.pid, "port": port, "startedAt": datetime.datetime.now().isoformat()}
    (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    return {"ok": True, "status": "running", "pid": p.pid, "port": port,
            "entry": entry, "lang": lang}


@router.post("/api/mcpservers/{mcp_id}/stop")
async def stop_mcpserver(mcp_id: str):
    """停止 MCP Server 进程"""
    if mcp_id not in _running:
        # 检查是否有残留 PID（上次重启后）
        meta = _read_mcp_meta(mcp_id)
        if meta and meta.get("process", {}).get("pid"):
            meta.pop("process", None)
            sd = _mcp_dir(mcp_id)
            (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        return {"ok": True, "status": "stopped", "message": "进程未在运行"}

    pid = _running[mcp_id].pid
    _stop_process(mcp_id)

    # 更新 meta
    meta = _read_mcp_meta(mcp_id)
    if meta:
        meta.pop("process", None)
        sd = _mcp_dir(mcp_id)
        (sd / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    return {"ok": True, "status": "stopped", "pid": pid}


@router.get("/api/mcpservers/{mcp_id}/status")
async def status_mcpserver(mcp_id: str):
    """查询 MCP Server 进程状态"""
    meta = _read_mcp_meta(mcp_id)
    if mcp_id in _running:
        p = _running[mcp_id]
        alive = p.poll() is None
        info = {
            "running": alive,
            "pid": p.pid if alive else None,
            "port": meta.get("port") if meta else None,
            "startedAt": meta.get("process", {}).get("startedAt") if meta else None,
        }
        if not alive:
            _running.pop(mcp_id, None)
        return info
    # 检查 meta 中的残留
    if meta and meta.get("process", {}).get("pid"):
        return {"running": False, "pid": None, "port": meta.get("port")}
    return {"running": False, "pid": None, "port": meta.get("port") if meta else None}
