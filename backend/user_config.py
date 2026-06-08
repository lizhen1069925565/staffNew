"""用户级 Hermes 配置与实例初始化。

- 用户配置文件：WORKSPACES_ROOT/{user_id}/user-config.json
- Hermes 地址优先读取用户配置，缺失时回退全局 HERMES_BASE
- 可选调用远端轻量管理服务（132 服务器）为用户创建/恢复 Hermes 容器
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

import httpx

from config import (
    HERMES_API_KEY,
    HERMES_BASE,
    WORKSPACES_ROOT,
    get_current_user_id,
)


HERMES_MANAGER_BASE = os.environ.get("HERMES_MANAGER_BASE", "").strip().rstrip("/")
HERMES_MANAGER_API_KEY = os.environ.get("HERMES_MANAGER_API_KEY", "").strip()
HERMES_AUTO_PROVISION = os.environ.get("HERMES_AUTO_PROVISION", "false").lower() in {"1", "true", "yes", "on"}


def user_config_path(user_id: str) -> Path:
    return WORKSPACES_ROOT / user_id / "user-config.json"


def load_user_config(user_id: str | None = None) -> dict[str, Any]:
    uid = user_id or get_current_user_id()
    path = user_config_path(uid)
    if not path.exists():
        return {"user_id": uid}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("user_id", uid)
            return data
    except Exception as exc:
        print(f"[user_config] 读取失败 user={uid}: {exc}")
    return {"user_id": uid}


def save_user_config(user_id: str, data: dict[str, Any]) -> dict[str, Any]:
    path = user_config_path(user_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = {**data, "user_id": user_id, "updated_at": time.time()}
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def get_user_hermes_base(user_id: str | None = None) -> str:
    cfg = load_user_config(user_id)
    base = ((cfg.get("hermes") or {}).get("base") or HERMES_BASE or "").rstrip("/")
    return base


def get_user_hermes_api_key(user_id: str | None = None) -> str:
    cfg = load_user_config(user_id)
    return (cfg.get("hermes") or {}).get("api_key") or HERMES_API_KEY


def hermes_auth_headers(user_id: str | None = None, content_type: bool = False) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {get_user_hermes_api_key(user_id)}"}
    if content_type:
        headers["Content-Type"] = "application/json"
    return headers


async def ensure_user_hermes(user_id: str, force_manager: bool = False) -> dict[str, Any]:
    """确保用户有 Hermes 配置。

    HERMES_AUTO_PROVISION=false 时只写入全局 HERMES_BASE 作为兼容配置。
    HERMES_AUTO_PROVISION=true 且配置 HERMES_MANAGER_BASE 时调用管理服务创建/恢复 Hermes 容器。
    force_manager=true 时即使已有 hermes.base，也会调用管理服务确保容器真实存在。
    """
    cfg = load_user_config(user_id)
    hermes = cfg.get("hermes") or {}
    if hermes.get("base") and not force_manager:
        return cfg

    if HERMES_AUTO_PROVISION and HERMES_MANAGER_BASE:
        headers: dict[str, str] = {"Content-Type": "application/json"}
        if HERMES_MANAGER_API_KEY:
            headers["Authorization"] = f"Bearer {HERMES_MANAGER_API_KEY}"
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{HERMES_MANAGER_BASE}/api/hermes/instances/ensure",
                json={"user_id": user_id},
                headers=headers,
            )
            resp.raise_for_status()
            data = resp.json()
        base = (data.get("base") or data.get("hermes_base") or "").rstrip("/")
        if not base:
            raise RuntimeError("Hermes 管理服务未返回 base/hermes_base")
        hermes = {
            "base": base,
            "api_key": data.get("api_key") or HERMES_API_KEY,
            "container_name": data.get("container_name"),
            "port": data.get("port"),
            "source": "manager",
            "created_at": time.time(),
        }
    else:
        hermes = {
            "base": HERMES_BASE.rstrip("/"),
            "api_key": HERMES_API_KEY,
            "source": "fallback-env",
            "created_at": time.time(),
        }

    cfg["hermes"] = hermes
    return save_user_config(user_id, cfg)
