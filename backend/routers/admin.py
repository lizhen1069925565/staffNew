from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import re
import shutil
import tarfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from config import WORKSPACES_ROOT
from hermes_manager import delete_instance_data, docker_api, docker_resource_id, list_instances_data, restart_instance_data
from user_config import ensure_user_hermes, load_user_config, save_user_config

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


async def fetch_manager_instances() -> dict[str, dict[str, Any]]:
    try:
        instances = list_instances_data()
    except Exception as exc:
        print(f"[admin] 获取 Hermes 实例列表失败: {exc}")
        return {}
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
    try:
        return delete_instance_data(user_id)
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
    try:
        return await restart_instance_data(user_id)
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


@router.post("/api/admin/users/{target_user}/hermes/reset")
async def admin_reset_user_hermes(request: Request, target_user: str):
    """Admin 专用：重置用户 Hermes 容器（删除容器+清 hermes.base），用户下次登录时自动重建。"""
    require_admin(request)
    uid = sanitize_target_user(target_user)
    if uid in SYSTEM_DIRS:
        raise HTTPException(400, f"系统目录不可操作：{uid}")

    # 1. 删除容器 + 注册记录
    try:
        delete_instance_data(uid)
    except Exception as exc:
        raise HTTPException(502, f"删除 Hermes 容器失败: {exc}")

    # 2. 清掉 hermes.base，确保登录时触发重建
    cfg = load_user_config(uid)
    hermes = cfg.get("hermes") or {}
    hermes.pop("base", None)
    hermes.pop("container_name", None)
    hermes.pop("port", None)
    hermes.pop("source", None)
    hermes.pop("created_at", None)
    cfg["hermes"] = hermes
    save_user_config(uid, cfg)

    return {
        "ok": True,
        "user_id": uid,
        "message": f"已重置 {uid} 的 Hermes 配置，下次登录将自动重建容器",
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


class RestartBackendBody(BaseModel):
    hermes_image: str | None = None
    hermes_image_tar: str | None = None
    skip_build: bool = False  # 跳过前端构建，仅改配置+重启


class PeekBody(BaseModel):
    tar_path: str  # 用户填的 tar 路径


class LoadImageBody(BaseModel):
    tar_path: str
    image_name: str | None = None


@router.post("/api/admin/peek-image-name")
async def admin_peek_image_name(request: Request, body: PeekBody):
    """Admin 专用：从指定的 TAR 文件中提取真实镜像名，无需 load。"""
    require_admin(request)
    import tarfile

    tar_path = Path(body.tar_path)
    if not tar_path.exists():
        raise HTTPException(400, f"tar 文件不存在: {body.tar_path}")

    try:
        with tarfile.open(tar_path, "r") as t:
            mf = t.extractfile("manifest.json")
            if not mf:
                raise HTTPException(500, "tar 中未找到 manifest.json")
            data = json.loads(mf.read().decode("utf-8"))
        repotags = data[0].get("RepoTags", []) if isinstance(data, list) and data else []
        name = repotags[0] if repotags else None
        if not name:
            raise HTTPException(500, "manifest.json 中未找到 RepoTags")
        return {"ok": True, "image_name": name}
    except json.JSONDecodeError:
        raise HTTPException(500, "manifest.json 解析失败")
    except Exception as e:
        raise HTTPException(500, f"读取镜像名失败: {e}")


@router.post("/api/admin/load-image")
async def admin_load_image(request: Request, body: LoadImageBody):
    """Admin 专用：加载指定的镜像 tar 文件到 Docker。
    若镜像已存在则跳过加载，直接返回 already_loaded。"""
    require_admin(request)
    from hermes_manager import docker_cli_available, run_docker, docker_api, docker_ok, docker_resource_id, _extract_image_name_from_load_output

    tar_path = Path(body.tar_path)
    if not tar_path.exists():
        raise HTTPException(400, f"tar 文件不存在: {body.tar_path}")

    # ★ 若已知镜像名，先检查是否已存在
    if body.image_name:
        already = False
        if docker_cli_available():
            already = docker_ok(["image", "inspect", body.image_name], timeout=15)
        else:
            resp = docker_api("GET", f"/images/{docker_resource_id(body.image_name)}/json")
            already = resp.status_code == 200
        if already:
            return {"ok": True, "image_name": body.image_name, "loaded": False, "already_loaded": True}

    loaded_name = None
    if docker_cli_available():
        proc = run_docker(["load", "-i", str(tar_path)], timeout=300)
        if proc.returncode != 0:
            raise HTTPException(500, f"docker load 失败: {proc.stderr or proc.stdout}")
        loaded_name = _extract_image_name_from_load_output(proc.stdout or "")
    else:
        with tar_path.open("rb") as f:
            resp = docker_api("POST", "/images/load", content=f.read(), headers={"Content-Type": "application/x-tar"})
        if resp.status_code >= 300:
            raise HTTPException(500, f"Docker API load 失败: {resp.text}")
        loaded_name = _extract_image_name_from_load_output(resp.text)

    name = loaded_name or body.image_name or ""
    return {"ok": True, "image_name": name, "loaded": True, "already_loaded": False}


@router.post("/api/admin/restart-backend")
async def admin_restart_backend(request: Request, body: RestartBackendBody = RestartBackendBody()):
    """Admin 专用：构建前端 + 可选更新 .env 镜像配置 + 重启 v-staff-backend 容器。
    skip_build=True 时仅更新配置并重启，跳过前端构建。"""
    require_admin(request)

    env_path = Path("/workspace/backend/.env")
    changed = []

    if body.hermes_image:
        _patch_env(env_path, "HERMES_IMAGE", body.hermes_image)
        changed.append(f"HERMES_IMAGE={body.hermes_image}")
    if body.hermes_image_tar:
        _patch_env(env_path, "HERMES_IMAGE_TAR", body.hermes_image_tar)
        changed.append(f"HERMES_IMAGE_TAR={body.hermes_image_tar}")

    # 后台任务：构建前端 → 部署 → 重启
    asyncio.create_task(_build_deploy_restart(changed, skip_build=body.skip_build))

    parts = []
    if changed:
        parts.append(f"配置已更新（{'; '.join(changed)}）")
    if body.skip_build:
        parts.append("正在重启后端")
    else:
        parts.append("正在构建前端")
    return {"ok": True, "message": "，".join(parts), "changed": changed}


def _patch_env(path: Path, key: str, value: str) -> None:
    """原地更新 .env 中的 KEY=value（不存在则追加）。"""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    lines = text.splitlines()
    found = False
    for i, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith(f"{key}=") or stripped.startswith(f"{key} "):
            lines[i] = f"{key}={value}"
            found = True
            break
    if not found:
        lines.append(f"{key}={value}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


async def _build_deploy_restart(changed: list[str], skip_build: bool = False) -> None:
    """后台任务：Docker API 同步源码 → 构建前端 → 部署 dist → 重启后端。
    skip_build=True 时跳过前端构建步骤，仅重启。"""
    import httpx
    logger = logging.getLogger("admin")
    build_container = "v-staff-0519"
    backend_container = "v-staff-backend"

    if skip_build:
        await asyncio.sleep(0.3)
        try:
            docker_api("POST", f"/containers/{docker_resource_id(backend_container)}/restart")
        except Exception as e:
            logger.warning(f"重启后端失败: {e}")
        return

    def _sync_src():
        """导出当前容器 src → 写入构建容器"""
        resp = docker_api("GET", f"/containers/{docker_resource_id(backend_container)}/archive?path=/workspace/src")
        if resp.status_code == 200:
            docker_api(
                "PUT",
                f"/containers/{docker_resource_id(build_container)}/archive?path=/workspace",
                content=resp.content,
                headers={"Content-Type": "application/x-tar"},
                timeout=60.0,
            )

    def _build():
        """在构建容器中执行 npm run build"""
        exec_id = docker_api(
            "POST",
            f"/containers/{docker_resource_id(build_container)}/exec",
            json={
                "Cmd": ["sh", "-lc", "cd /workspace && npm run build 2>&1"],
                "AttachStdout": True,
                "AttachStderr": True,
            },
        ).json().get("Id")
        if exec_id:
            docker_api("POST", f"/exec/{exec_id}/start", json={"Detach": False, "Tty": False}, timeout=120.0)

    def _deploy():
        """从构建容器拉取 dist 并写入后端容器"""
        resp = docker_api("GET", f"/containers/{docker_resource_id(build_container)}/archive?path=/workspace/dist")
        if resp.status_code == 200:
            dist_dir = Path("/workspace/backend/dist")
            if dist_dir.exists():
                shutil.rmtree(dist_dir)
            dist_dir.mkdir(parents=True, exist_ok=True)
            with tarfile.open(fileobj=io.BytesIO(resp.content)) as tar:
                for member in tar.getmembers():
                    member_path = member.name
                    if member_path.startswith("dist/"):
                        member.name = member_path[5:]
                        if member.name:
                            tar.extract(member, str(dist_dir))

    def _restart():
        """重启后端容器"""
        docker_api("POST", f"/containers/{docker_resource_id(backend_container)}/restart")

    # 1. 同步源码
    try:
        await asyncio.to_thread(_sync_src)
    except Exception as e:
        logger.warning(f"同步源码到构建容器失败: {e}")

    # 2. 构建前端
    try:
        await asyncio.to_thread(_build)
    except Exception as e:
        logger.warning(f"前端构建失败: {e}")

    # 3. 部署 dist
    try:
        await asyncio.to_thread(_deploy)
    except Exception as e:
        logger.warning(f"前端部署失败: {e}")

    # 4. 重启自身
    await asyncio.sleep(0.3)
    try:
        await asyncio.to_thread(_restart)
    except Exception:
        pass
