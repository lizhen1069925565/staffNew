from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config import DATA_DIR, HERMES_API_KEY, WORKSPACES_ROOT

try:
    from filelock import FileLock
except ImportError:
    import fcntl

    class FileLock:
        def __init__(self, path: str):
            self.path = path
            self._file = None

        def __enter__(self):
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
            self._file = open(self.path, "a+", encoding="utf-8")
            fcntl.flock(self._file.fileno(), fcntl.LOCK_EX)
            return self

        def __exit__(self, exc_type, exc, tb):
            if self._file:
                fcntl.flock(self._file.fileno(), fcntl.LOCK_UN)
                self._file.close()


MANAGER_API_KEY = os.getenv("MANAGER_API_KEY", os.getenv("HERMES_MANAGER_API_KEY", "")).strip()
HERMES_PUBLIC_HOST = os.getenv("HERMES_PUBLIC_HOST", "127.0.0.1")
HERMES_PORT_START = int(os.getenv("HERMES_PORT_START", "19100"))
HERMES_PORT_END = int(os.getenv("HERMES_PORT_END", "19999"))
HERMES_IMAGE = os.getenv("HERMES_IMAGE", "hermes-full-test7-mainpy")
HERMES_IMAGE_TAR = os.getenv("HERMES_IMAGE_TAR", "").strip()
HERMES_CONTAINER_PORT = int(os.getenv("HERMES_CONTAINER_PORT", "8645"))
HERMES_SOURCE_DIR = Path(os.getenv("HERMES_SOURCE_DIR", "/data3/tangshihan/hermes0603/hermes_0604/hermes"))
HERMES_SOURCE_TARGET = os.getenv("HERMES_SOURCE_TARGET", "/hermes")
HERMES_MANAGER_DATA_DIR = Path(os.getenv("HERMES_MANAGER_DATA_DIR", str(DATA_DIR / "hermes-manager")))
DOCKER_SOCKET = os.getenv("DOCKER_SOCKET", "/var/run/docker.sock")
REGISTRY_PATH = HERMES_MANAGER_DATA_DIR / "hermes_instances.json"
LOCK_PATH = HERMES_MANAGER_DATA_DIR / "hermes_instances.lock"

router = APIRouter()


class EnsureBody(BaseModel):
    user_id: str


def require_manager_auth(authorization: str = Header(default="")):
    if not MANAGER_API_KEY:
        return
    expected = f"Bearer {MANAGER_API_KEY}"
    if authorization != expected:
        raise HTTPException(401, "Unauthorized")


def sanitize_user_id(user_id: str) -> str:
    uid = user_id.strip().lower()
    if not re.fullmatch(r"[a-z0-9]{1,32}", uid):
        raise HTTPException(400, "user_id 只能包含小写字母和数字，长度 1-32")
    return uid


def docker_cli_available() -> bool:
    try:
        proc = subprocess.run(["which", "docker"], capture_output=True, text=True, timeout=5)
        return proc.returncode == 0
    except Exception:
        return False


def docker_socket_available() -> bool:
    return Path(DOCKER_SOCKET).exists()


def docker_client() -> httpx.Client:
    return httpx.Client(transport=httpx.HTTPTransport(uds=DOCKER_SOCKET), base_url="http://docker", timeout=120.0)


def docker_api(method: str, path: str, **kwargs) -> httpx.Response:
    if not docker_socket_available():
        raise HTTPException(500, f"Docker CLI 不可用，且未找到 Docker socket: {DOCKER_SOCKET}")
    with docker_client() as client:
        resp = client.request(method, path, **kwargs)
    return resp


def docker_resource_id(value: str) -> str:
    return quote(value, safe="")


def run_docker(args: list[str], timeout: int = 60) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["docker", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def docker_ok(args: list[str], timeout: int = 30) -> bool:
    if not docker_cli_available():
        return False
    return run_docker(args, timeout=timeout).returncode == 0


def image_exists() -> bool:
    if docker_cli_available():
        return docker_ok(["image", "inspect", HERMES_IMAGE], timeout=15)
    resp = docker_api("GET", f"/images/{docker_resource_id(HERMES_IMAGE)}/json")
    return resp.status_code == 200


def _extract_image_name_from_load_output(output: str) -> str | None:
    """从 docker load 输出中提取镜像名，如 'Loaded image: hermes-test1:v1'"""
    import re as _re
    m = _re.search(r'Loaded image(?: ID)?:\s*(\S+)', output)
    return m.group(1) if m else None


def _update_env_hermes_image(name: str) -> None:
    """将新的镜像名写入 /workspace/backend/.env"""
    env_path = Path("/workspace/backend/.env")
    if not env_path.exists():
        return
    text = env_path.read_text(encoding="utf-8")
    lines = text.splitlines()
    for i, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("HERMES_IMAGE=") or stripped.startswith("HERMES_IMAGE "):
            lines[i] = f"HERMES_IMAGE={name}"
            break
    else:
        lines.append(f"HERMES_IMAGE={name}")
    env_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ensure_image_loaded():
    global HERMES_IMAGE
    if image_exists():
        return
    if not HERMES_IMAGE_TAR:
        raise HTTPException(500, f"Hermes 镜像不存在，且未配置 HERMES_IMAGE_TAR: {HERMES_IMAGE}")
    tar = Path(HERMES_IMAGE_TAR)
    if not tar.exists():
        raise HTTPException(500, f"Hermes 镜像不存在，且未找到 tar: {tar}")
    loaded_name = None
    if docker_cli_available():
        proc = run_docker(["load", "-i", str(tar)], timeout=300)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker load 失败: {proc.stderr or proc.stdout}")
        loaded_name = _extract_image_name_from_load_output(proc.stdout or "")
    else:
        with tar.open("rb") as file_obj:
            resp = docker_api("POST", "/images/load", content=file_obj.read(), headers={"Content-Type": "application/x-tar"})
        if resp.status_code >= 300:
            raise HTTPException(500, f"Docker API load 失败: {resp.text}")
        loaded_name = _extract_image_name_from_load_output(resp.text)
    # 如果 load 输出里拿到了真实镜像名，且和配置不一致，自动更新
    if loaded_name and loaded_name != HERMES_IMAGE:
        _update_env_hermes_image(loaded_name)
        os.environ["HERMES_IMAGE"] = loaded_name
        HERMES_IMAGE = loaded_name
    if not image_exists():
        raise HTTPException(500, f"docker load 后仍未找到镜像: {loaded_name or HERMES_IMAGE}")


def load_registry() -> dict[str, Any]:
    if not REGISTRY_PATH.exists():
        return {"users": {}, "ports": {}}
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("users", {})
            data.setdefault("ports", {})
            return data
    except Exception as exc:
        print(f"[hermes_manager] 读取 registry 失败: {exc}")
    return {"users": {}, "ports": {}}


def save_registry(data: dict[str, Any]):
    HERMES_MANAGER_DATA_DIR.mkdir(parents=True, exist_ok=True)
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
    if docker_cli_available():
        return docker_ok(["container", "inspect", name], timeout=15)
    resp = docker_api("GET", f"/containers/{docker_resource_id(name)}/json")
    return resp.status_code == 200


def container_running(name: str) -> bool:
    if docker_cli_available():
        proc = run_docker(["inspect", "-f", "{{.State.Running}}", name], timeout=15)
        return proc.returncode == 0 and (proc.stdout or "").strip().lower() == "true"
    resp = docker_api("GET", f"/containers/{docker_resource_id(name)}/json")
    if resp.status_code != 200:
        return False
    return bool((resp.json().get("State") or {}).get("Running"))


def start_existing_container(name: str):
    if container_running(name):
        return
    if docker_cli_available():
        proc = run_docker(["start", name], timeout=60)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker start 失败: {proc.stderr or proc.stdout}")
        return
    resp = docker_api("POST", f"/containers/{docker_resource_id(name)}/start")
    if resp.status_code not in {204, 304}:
        raise HTTPException(500, f"Docker API start 失败: {resp.text}")


def create_container(user_id: str, name: str, port: int):
    user_dir = WORKSPACES_ROOT / user_id
    user_dir.mkdir(parents=True, exist_ok=True)
    if docker_cli_available() and not HERMES_SOURCE_DIR.exists():
        raise HTTPException(500, f"Hermes 代码目录不存在: {HERMES_SOURCE_DIR}")
    if docker_cli_available():
        proc = run_docker([
            "run", "-d",
            "--name", name,
            "--restart", "unless-stopped",
            "-p", f"{port}:{HERMES_CONTAINER_PORT}",
            "-e", f"API_SERVER_KEY={HERMES_API_KEY}",
            "-v", f"{HERMES_SOURCE_DIR}:{HERMES_SOURCE_TARGET}",
            "-v", f"{user_dir}:{user_dir}",
            "-v", "/data3/v-staff-studio-data/hermes-skills/:/data3/v-staff-studio-data/hermes-skills/",
            HERMES_IMAGE,
        ], timeout=120)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker run 失败: {proc.stderr or proc.stdout}")
        return

    body = {
        "Image": HERMES_IMAGE,
        "Env": [f"API_SERVER_KEY={HERMES_API_KEY}"],
        "ExposedPorts": {f"{HERMES_CONTAINER_PORT}/tcp": {}},
        "HostConfig": {
            "RestartPolicy": {"Name": "unless-stopped"},
            "PortBindings": {f"{HERMES_CONTAINER_PORT}/tcp": [{"HostPort": str(port)}]},
            "Binds": [
                f"{HERMES_SOURCE_DIR}:{HERMES_SOURCE_TARGET}",
                f"{user_dir}:{user_dir}",
                "/data3/v-staff-studio-data/hermes-skills/:/data3/v-staff-studio-data/hermes-skills/",
            ],
        },
    }
    resp = docker_api("POST", f"/containers/create?name={docker_resource_id(name)}", json=body)
    if resp.status_code >= 300:
        raise HTTPException(500, f"Docker API create 失败: {resp.text}")
    container_id = resp.json().get("Id") or name
    resp = docker_api("POST", f"/containers/{docker_resource_id(container_id)}/start")
    if resp.status_code not in {204, 304}:
        raise HTTPException(500, f"Docker API start 失败: {resp.text}")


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


def list_instances_data() -> list[dict[str, Any]]:
    registry = load_registry()
    instances = []
    for user_id, inst in sorted(registry.get("users", {}).items()):
        uid = sanitize_user_id(user_id)
        name = inst.get("container_name") or container_name(uid)
        instances.append({**inst, "user_id": uid, "container_name": name, "running": container_running(name)})
    return instances


async def ensure_instance_data(user_id: str) -> dict[str, Any]:
    uid = sanitize_user_id(user_id)
    HERMES_MANAGER_DATA_DIR.mkdir(parents=True, exist_ok=True)
    with FileLock(str(LOCK_PATH)):
        registry = load_registry()
        port = allocate_port_locked(uid, registry)
        inst = build_instance(uid, port)
        registry.setdefault("users", {})[uid] = {**registry.get("users", {}).get(uid, {}), **inst}
        registry.setdefault("ports", {})[str(port)] = uid
        save_registry(registry)

    ensure_image_loaded()
    name = container_name(uid)
    if container_exists(name):
        start_existing_container(name)
    else:
        create_container(uid, name, int(inst["port"]))
    await wait_health(inst["base"])
    return {"ok": True, **inst}


async def get_instance_data(user_id: str) -> dict[str, Any]:
    uid = sanitize_user_id(user_id)
    registry = load_registry()
    inst = registry.get("users", {}).get(uid)
    if not inst:
        raise HTTPException(404, "用户 Hermes 实例不存在")
    name = inst.get("container_name") or container_name(uid)
    return {"ok": True, **inst, "running": container_running(name)}


async def restart_instance_data(user_id: str) -> dict[str, Any]:
    uid = sanitize_user_id(user_id)
    registry = load_registry()
    inst = registry.get("users", {}).get(uid)
    if not inst:
        return await ensure_instance_data(uid)
    name = inst.get("container_name") or container_name(uid)
    if not container_exists(name):
        return await ensure_instance_data(uid)
    if docker_cli_available():
        proc = run_docker(["restart", name], timeout=90)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker restart 失败: {proc.stderr or proc.stdout}")
    else:
        resp = docker_api("POST", f"/containers/{docker_resource_id(name)}/restart?t=10")
        if resp.status_code != 204:
            raise HTTPException(500, f"Docker API restart 失败: {resp.text}")
    await wait_health(inst["base"])
    return {"ok": True, **inst}


def delete_instance_data(user_id: str) -> bool:
    uid = sanitize_user_id(user_id)
    with FileLock(str(LOCK_PATH)):
        registry = load_registry()
        inst = registry.get("users", {}).pop(uid, None)
        if not inst:
            return False
        port = str(inst.get("port"))
        registry.get("ports", {}).pop(port, None)
        save_registry(registry)
    name = inst.get("container_name") or container_name(uid)
    if container_exists(name):
        if docker_cli_available():
            proc = run_docker(["rm", "-f", name], timeout=60)
            if proc.returncode != 0:
                raise HTTPException(500, f"docker rm 失败: {proc.stderr or proc.stdout}")
        else:
            resp = docker_api("DELETE", f"/containers/{docker_resource_id(name)}?force=true")
            if resp.status_code not in {204, 404}:
                raise HTTPException(500, f"Docker API rm 失败: {resp.text}")
    return True


@router.get("/api/hermes/instances")
def list_instances(authorization: str = Header(default="")):
    require_manager_auth(authorization)
    return {"ok": True, "instances": list_instances_data()}


@router.post("/api/hermes/instances/ensure")
async def ensure_instance(body: EnsureBody, authorization: str = Header(default="")):
    require_manager_auth(authorization)
    return await ensure_instance_data(body.user_id)


@router.get("/api/hermes/instances/{user_id}")
async def get_instance(user_id: str, authorization: str = Header(default="")):
    require_manager_auth(authorization)
    return await get_instance_data(user_id)


@router.post("/api/hermes/instances/{user_id}/restart")
async def restart_instance(user_id: str, authorization: str = Header(default="")):
    require_manager_auth(authorization)
    return await restart_instance_data(user_id)


@router.delete("/api/hermes/instances/{user_id}")
def delete_instance(user_id: str, authorization: str = Header(default="")):
    require_manager_auth(authorization)
    deleted = delete_instance_data(user_id)
    if not deleted:
        raise HTTPException(404, "用户 Hermes 实例不存在")
    return {"ok": True, "deleted": sanitize_user_id(user_id)}
