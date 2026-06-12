from __future__ import annotations

"""
Hermes 实例管理（单机 EXE 模式）

打包后 Hermes 由 Electron 直接管理进程，后端通过固定端口
HERMES_BASE (http://127.0.0.1:8642) 直连，不再使用 Docker。
"""

import os
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config import DATA_DIR, HERMES_API_KEY, WORKSPACES_ROOT, HERMES_BASE

# ─── 单机模式固定配置 ───
MANAGER_API_KEY = os.getenv("MANAGER_API_KEY", os.getenv("HERMES_MANAGER_API_KEY", "")).strip()
HERMES_PUBLIC_HOST = "127.0.0.1"
HERMES_FIXED_PORT = 8642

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
    if not uid:
        raise HTTPException(400, "user_id 不能为空")
    return uid


async def wait_health(base: str, timeout_seconds: int = 45):
    """等待 Hermes 健康检查通过"""
    deadline = time.time() + timeout_seconds
    headers = {"Authorization": f"Bearer {HERMES_API_KEY}"}
    async with httpx.AsyncClient(timeout=5.0) as client:
        while time.time() < deadline:
            try:
                resp = await client.get(f"{base}/health", headers=headers)
                if resp.status_code < 500:
                    return
            except Exception:
                pass
            time.sleep(1)
    # 单机模式：健康检查失败仅警告，不抛异常
    print(f"[hermes_manager] WARNING: Hermes 健康检查超时 ({base})")


def build_instance(user_id: str) -> dict[str, Any]:
    """构建固定实例信息"""
    return {
        "user_id": user_id,
        "container_name": f"vstaff-hermes-{user_id}",
        "image": "hermes-standalone",
        "port": HERMES_FIXED_PORT,
        "base": HERMES_BASE,
        "api_key": HERMES_API_KEY,
        "updated_at": time.time(),
    }


def list_instances_data() -> list[dict[str, Any]]:
    """返回单实例列表"""
    return [{
        "user_id": "_standalone",
        "container_name": "vstaff-hermes-standalone",
        "image": "hermes-standalone",
        "port": HERMES_FIXED_PORT,
        "base": HERMES_BASE,
        "api_key": HERMES_API_KEY,
        "running": True,
        "updated_at": time.time(),
    }]


async def ensure_instance_data(user_id: str) -> dict[str, Any]:
    """单机模式：直接返回固定实例"""
    uid = sanitize_user_id(user_id)
    inst = build_instance(uid)
    await wait_health(inst["base"])
    return {"ok": True, **inst}


async def get_instance_data(user_id: str) -> dict[str, Any]:
    """单机模式：直接返回固定实例"""
    uid = sanitize_user_id(user_id)
    return {"ok": True, **build_instance(uid), "running": True}


async def restart_instance_data(user_id: str) -> dict[str, Any]:
    """单机模式：返回固定实例（无需重启）"""
    uid = sanitize_user_id(user_id)
    inst = build_instance(uid)
    await wait_health(inst["base"])
    return {"ok": True, **inst}


def delete_instance_data(user_id: str) -> bool:
    """单机模式：no-op"""
    return True


# 废弃的 Docker 函数 — 保留导出以兼容 admin.py
docker_api = None
docker_resource_id = None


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
    delete_instance_data(user_id)
    return {"ok": True, "deleted": sanitize_user_id(user_id)}
