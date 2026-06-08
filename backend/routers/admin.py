from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Request

from config import WORKSPACES_ROOT
from user_config import HERMES_MANAGER_API_KEY, HERMES_MANAGER_BASE, ensure_user_hermes, load_user_config

router = APIRouter()

PROTECTED_USERS = {"admin"}
SYSTEM_DIRS = {"uploads", "templates", "quests", "hermes-manager"}
USER_ID_RE = re.compile(r"^[a-z0-9]{1,32}$")


def require_admin(request: Request) -> None:
    user_id = getattr(request.state, "user_id", "") or ""
    if user_id != "admin":
        raise HTTPException(403, "仅 admin 用户可访问")


def sanitize_target_user(user_id: str) -> str:
    uid = user_id.strip().lower()
    if not USER_ID_RE.fullmatch(uid):
        raise HTTPException(400, "用户名只能包含小写字母和数字，长度 1-32")
    return uid


def manager_headers() -> dict[str, str]:
    headers: dict[str, str] = {}
    if HERMES_MANAGER_API_KEY:
        headers["Authorization"] = f"Bearer {HERMES_MANAGER_API_KEY}"
    return headers


async def fetch_manager_instances() -> dict[str, dict[str, Any]]:
    if not HERMES_MANAGER_BASE:
        return {}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{HERMES_MANAGER_BASE}/api/hermes/instances",
                headers=manager_headers(),
            )
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        print(f"[admin] 获取 Hermes 实例列表失败: {exc}")
        return {}
    instances = data.get("instances") or []
    return {
        str(item.get("user_id") or ""): item
        for item in instances
        if item.get("user_id")
    }


def read_wechat_bound(user_id: str) -> bool:
    try:
        from routers import wechat as wc
        path = wc._state_file(user_id)
        if not path.exists():
            return False
        data = json.loads(path.read_text(encoding="utf-8"))
        return bool(data.get("bot_token"))
    except Exception:
        return False


@router.get("/api/admin/users")
async def admin_list_users(request: Request):
    require_admin(request)
    manager_map = await fetch_manager_instances()
    users: list[dict[str, Any]] = []
    seen = set()

    if WORKSPACES_ROOT.exists():
        for user_dir in sorted(WORKSPACES_ROOT.iterdir(), key=lambda p: p.name):
            if not user_dir.is_dir():
                continue
            user_id = user_dir.name
            if not USER_ID_RE.fullmatch(user_id) or user_id in SYSTEM_DIRS:
                continue
            seen.add(user_id)
            cfg = load_user_config(user_id)
            hermes = cfg.get("hermes") or {}
            inst = manager_map.get(user_id, {})
            users.append({
                "user_id": user_id,
                "protected": user_id in PROTECTED_USERS,
                "workspace_exists": True,
                "hermes_base": hermes.get("base") or inst.get("base") or "",
                "container_name": inst.get("container_name") or hermes.get("container_name") or "",
                "container_running": bool(inst.get("running")),
                "port": inst.get("port") or hermes.get("port"),
                "image": inst.get("image") or "",
                "wechat_bound": read_wechat_bound(user_id),
            })

    for user_id, inst in sorted(manager_map.items()):
        if user_id in seen or user_id in SYSTEM_DIRS or not USER_ID_RE.fullmatch(user_id):
            continue
        users.append({
            "user_id": user_id,
            "protected": user_id in PROTECTED_USERS,
            "workspace_exists": False,
            "hermes_base": inst.get("base") or "",
            "container_name": inst.get("container_name") or "",
            "container_running": bool(inst.get("running")),
            "port": inst.get("port"),
            "image": inst.get("image") or "",
            "wechat_bound": read_wechat_bound(user_id),
        })

    return {"ok": True, "users": users}


async def delete_manager_instance(user_id: str) -> bool:
    if not HERMES_MANAGER_BASE:
        return False
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.delete(
                f"{HERMES_MANAGER_BASE}/api/hermes/instances/{user_id}",
                headers=manager_headers(),
            )
            if resp.status_code == 404:
                return False
            resp.raise_for_status()
            return True
    except Exception as exc:
        print(f"[admin] 删除 Hermes 实例失败 user={user_id}: {exc}")
        raise HTTPException(502, f"删除 Hermes 实例失败: {exc}")


def cleanup_wechat_state(user_id: str) -> list[str]:
    deleted: list[str] = []
    try:
        from routers import wechat as wc
        if getattr(wc, "_active_user_id", "") == user_id:
            wc.stop_ilink_poll()
        wc._user_ilink_states.pop(user_id, None)
        if hasattr(wc, "_user_ilink_messages"):
            wc._user_ilink_messages.pop(user_id, None)
        for path in (wc._state_file(user_id), wc._messages_file(user_id)):
            if path.exists():
                path.unlink()
                deleted.append(path.name)
    except Exception as exc:
        print(f"[admin] 清理微信状态失败 user={user_id}: {exc}")
    return deleted


async def restart_manager_instance(user_id: str) -> dict[str, Any]:
    if not HERMES_MANAGER_BASE:
        raise HTTPException(500, "未配置 Hermes Manager")
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(
                f"{HERMES_MANAGER_BASE}/api/hermes/instances/{user_id}/restart",
                headers=manager_headers(),
            )
            if resp.status_code == 404:
                cfg = await ensure_user_hermes(user_id, force_manager=True)
                hermes = cfg.get("hermes") or {}
                return {"ok": True, **hermes, "recreated": True}
            resp.raise_for_status()
            return resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[admin] 重启 Hermes 实例失败 user={user_id}: {exc}")
        raise HTTPException(502, f"重启 Hermes 实例失败: {exc}")


@router.post("/api/admin/users/{target_user}/hermes/restart")
async def admin_restart_user_hermes(request: Request, target_user: str):
    require_admin(request)
    uid = sanitize_target_user(target_user)
    if uid in SYSTEM_DIRS:
        raise HTTPException(400, f"系统目录不可操作：{uid}")
    result = await restart_manager_instance(uid)
    cfg = await ensure_user_hermes(uid, force_manager=True)
    hermes = cfg.get("hermes") or {}
    return {
        "ok": True,
        "user_id": uid,
        "hermes": hermes,
        "manager": result,
        "message": f"用户 {uid} 的 Hermes 容器已启动/重启",
    }


@router.delete("/api/admin/users/{target_user}")
async def admin_delete_user(request: Request, target_user: str):
    require_admin(request)
    uid = sanitize_target_user(target_user)
    if uid in PROTECTED_USERS or uid in SYSTEM_DIRS:
        raise HTTPException(400, f"受保护用户不可删除：{uid}")

    hermes_deleted = await delete_manager_instance(uid)
    wechat_deleted = cleanup_wechat_state(uid)

    workspace_deleted = False
    user_dir = (WORKSPACES_ROOT / uid).resolve()
    root = WORKSPACES_ROOT.resolve()
    if user_dir.exists():
        try:
            user_dir.relative_to(root)
        except ValueError:
            raise HTTPException(400, "用户目录不在工作空间根路径下，拒绝删除")
        shutil.rmtree(user_dir)
        workspace_deleted = True

    return {
        "ok": True,
        "user_id": uid,
        "deleted": {
            "workspace": workspace_deleted,
            "hermes_instance": hermes_deleted,
            "wechat_state": bool(wechat_deleted),
        },
        "deleted_files": wechat_deleted,
    }
