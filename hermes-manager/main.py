from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx
try:
    from dotenv import load_dotenv
except ImportError:
    def load_dotenv(*args, **kwargs):
        return False
from fastapi import Depends, FastAPI, Header, HTTPException
from filelock import FileLock
from pydantic import BaseModel

load_dotenv()

MANAGER_API_KEY = os.getenv("MANAGER_API_KEY", "change-me")
HERMES_PUBLIC_HOST = os.getenv("HERMES_PUBLIC_HOST", "127.0.0.1")
HERMES_PORT_START = int(os.getenv("HERMES_PORT_START", "9100"))
HERMES_PORT_END = int(os.getenv("HERMES_PORT_END", "9999"))
HERMES_IMAGE = os.getenv("HERMES_IMAGE", "vstaff-hermes-agent:latest")
HERMES_IMAGE_TAR = os.getenv("HERMES_IMAGE_TAR", "./images/vstaff-hermes-agent.tar")
HERMES_CONTAINER_PORT = int(os.getenv("HERMES_CONTAINER_PORT", "8642"))
HERMES_API_KEY = os.getenv("HERMES_API_KEY", "hermes-local-key")
HERMES_SOURCE_DIR = Path(os.getenv("HERMES_SOURCE_DIR", "/data3/tangshihan/hermes0603/hermes_0604/hermes"))
HERMES_SOURCE_TARGET = os.getenv("HERMES_SOURCE_TARGET", "/hermes")
WORKSPACES_ROOT = Path(os.getenv("WORKSPACES_ROOT", "/data3/v-staff-studio-data/users"))
DATA_DIR = Path(os.getenv("DATA_DIR", "./data"))
REGISTRY_PATH = DATA_DIR / "hermes_instances.json"
LOCK_PATH = DATA_DIR / "hermes_instances.lock"

app = FastAPI(title="V-Staff Hermes Manager", version="0.1.0")


class EnsureBody(BaseModel):
    user_id: str


def require_auth(authorization: str = Header(default="")):
    expected = f"Bearer {MANAGER_API_KEY}"
    if MANAGER_API_KEY and authorization != expected:
        raise HTTPException(401, "Unauthorized")


def sanitize_user_id(user_id: str) -> str:
    uid = user_id.strip().lower()
    if not re.fullmatch(r"[a-z0-9]{1,32}", uid):
        raise HTTPException(400, "user_id 只能包含小写字母和数字，长度 1-32")
    return uid


def run_docker(args: list[str], timeout: int = 60) -> subprocess.CompletedProcess[str]:
    cmd = ["docker", *args]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    return proc


def docker_ok(args: list[str], timeout: int = 30) -> bool:
    return run_docker(args, timeout=timeout).returncode == 0


def image_exists() -> bool:
    return docker_ok(["image", "inspect", HERMES_IMAGE], timeout=15)


def ensure_image_loaded():
    if image_exists():
        return
    tar = Path(HERMES_IMAGE_TAR)
    if not tar.exists():
        raise HTTPException(500, f"Hermes 镜像不存在，且未找到 tar: {tar}")
    proc = run_docker(["load", "-i", str(tar)], timeout=300)
    if proc.returncode != 0:
        raise HTTPException(500, f"docker load 失败: {proc.stderr or proc.stdout}")
    if not image_exists():
        raise HTTPException(500, f"docker load 后仍未找到镜像: {HERMES_IMAGE}")


def load_registry() -> dict[str, Any]:
    if not REGISTRY_PATH.exists():
        return {"users": {}, "ports": {}}
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("users", {})
            data.setdefault("ports", {})
            return data
    except Exception:
        pass
    return {"users": {}, "ports": {}}


def save_registry(data: dict[str, Any]):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    REGISTRY_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def is_port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.2)
        return sock.connect_ex(("0.0.0.0", port)) != 0 and sock.connect_ex(("127.0.0.1", port)) != 0


def allocate_port_locked(user_id: str, registry: dict[str, Any]) -> int:
    users = registry.setdefault("users", {})
    ports = registry.setdefault("ports", {})
    if user_id in users and users[user_id].get("port"):
        return int(users[user_id]["port"])
    for port in range(HERMES_PORT_START, HERMES_PORT_END + 1):
        if str(port) in ports:
            continue
        if not is_port_free(port):
            continue
        ports[str(port)] = user_id
        return port
    raise HTTPException(503, "没有可用 Hermes 端口")


def container_name(user_id: str) -> str:
    return f"vstaff-hermes-{user_id}"


def container_exists(name: str) -> bool:
    return docker_ok(["container", "inspect", name], timeout=15)


def container_running(name: str) -> bool:
    proc = run_docker(["inspect", "-f", "{{.State.Running}}", name], timeout=15)
    return proc.returncode == 0 and (proc.stdout or "").strip().lower() == "true"


def start_existing_container(name: str):
    if container_running(name):
        return
    proc = run_docker(["start", name], timeout=60)
    if proc.returncode != 0:
        raise HTTPException(500, f"docker start 失败: {proc.stderr or proc.stdout}")


def create_container(user_id: str, name: str, port: int):
    user_dir = WORKSPACES_ROOT / user_id
    user_dir.mkdir(parents=True, exist_ok=True)
    if not HERMES_SOURCE_DIR.exists():
        raise HTTPException(500, f"Hermes 代码目录不存在: {HERMES_SOURCE_DIR}")
    proc = run_docker([
        "run", "-d",
        "--name", name,
        "--restart", "unless-stopped",
        "-p", f"{port}:{HERMES_CONTAINER_PORT}",
        "-e", f"API_SERVER_KEY={HERMES_API_KEY}",
        "-v", f"{HERMES_SOURCE_DIR}:{HERMES_SOURCE_TARGET}",
        "-v", f"{user_dir}:{user_dir}",
        HERMES_IMAGE,
    ], timeout=120)
    if proc.returncode != 0:
        raise HTTPException(500, f"docker run 失败: {proc.stderr or proc.stdout}")


async def wait_health(base: str, timeout_seconds: int = 45):
    deadline = time.time() + timeout_seconds
    last_error = ""
    headers = {"Authorization": f"Bearer {HERMES_API_KEY}"}
    async with httpx.AsyncClient(timeout=5.0) as client:
        while time.time() < deadline:
            try:
                resp = await client.get(f"{base}/health", headers=headers)
                if resp.status_code < 500:
                    return
                last_error = f"HTTP {resp.status_code}: {resp.text[:200]}"
            except Exception as exc:
                last_error = str(exc)
            time.sleep(1)
    raise HTTPException(504, f"Hermes 健康检查失败: {last_error}")


def build_instance(user_id: str, port: int) -> dict[str, Any]:
    name = container_name(user_id)
    base = f"http://{HERMES_PUBLIC_HOST}:{port}"
    return {
        "user_id": user_id,
        "container_name": name,
        "image": HERMES_IMAGE,
        "port": port,
        "base": base,
        "api_key": HERMES_API_KEY,
        "updated_at": time.time(),
    }


@app.get("/health")
def health():
    return {"ok": True, "service": "hermes-manager"}


@app.get("/api/hermes/instances", dependencies=[Depends(require_auth)])
def list_instances():
    registry = load_registry()
    instances = []
    for user_id, inst in sorted(registry.get("users", {}).items()):
        uid = sanitize_user_id(user_id)
        name = inst.get("container_name") or container_name(uid)
        instances.append({**inst, "user_id": uid, "container_name": name, "running": container_running(name)})
    return {"ok": True, "instances": instances}


@app.post("/api/hermes/instances/ensure", dependencies=[Depends(require_auth)])
async def ensure_instance(body: EnsureBody):
    user_id = sanitize_user_id(body.user_id)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with FileLock(str(LOCK_PATH)):
        registry = load_registry()
        port = allocate_port_locked(user_id, registry)
        inst = build_instance(user_id, port)
        registry.setdefault("users", {})[user_id] = {**registry.get("users", {}).get(user_id, {}), **inst}
        registry.setdefault("ports", {})[str(port)] = user_id
        save_registry(registry)

    ensure_image_loaded()
    name = container_name(user_id)
    if container_exists(name):
        start_existing_container(name)
    else:
        create_container(user_id, name, port)
    await wait_health(inst["base"])
    return {"ok": True, **inst}


@app.get("/api/hermes/instances/{user_id}", dependencies=[Depends(require_auth)])
async def get_instance(user_id: str):
    uid = sanitize_user_id(user_id)
    registry = load_registry()
    inst = registry.get("users", {}).get(uid)
    if not inst:
        raise HTTPException(404, "用户 Hermes 实例不存在")
    name = inst.get("container_name") or container_name(uid)
    return {"ok": True, **inst, "running": container_running(name)}


@app.post("/api/hermes/instances/{user_id}/restart", dependencies=[Depends(require_auth)])
async def restart_instance(user_id: str):
    uid = sanitize_user_id(user_id)
    registry = load_registry()
    inst = registry.get("users", {}).get(uid)
    if not inst:
        raise HTTPException(404, "用户 Hermes 实例不存在")
    name = inst.get("container_name") or container_name(uid)
    if not container_exists(name):
        raise HTTPException(404, "容器不存在")
    proc = run_docker(["restart", name], timeout=90)
    if proc.returncode != 0:
        raise HTTPException(500, f"docker restart 失败: {proc.stderr or proc.stdout}")
    await wait_health(inst["base"])
    return {"ok": True, **inst}


@app.delete("/api/hermes/instances/{user_id}", dependencies=[Depends(require_auth)])
def delete_instance(user_id: str):
    uid = sanitize_user_id(user_id)
    with FileLock(str(LOCK_PATH)):
        registry = load_registry()
        inst = registry.get("users", {}).pop(uid, None)
        if not inst:
            raise HTTPException(404, "用户 Hermes 实例不存在")
        port = str(inst.get("port"))
        registry.get("ports", {}).pop(port, None)
        save_registry(registry)
    name = inst.get("container_name") or container_name(uid)
    if container_exists(name):
        proc = run_docker(["rm", "-f", name], timeout=60)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker rm 失败: {proc.stderr or proc.stdout}")
    return {"ok": True, "deleted": uid}
