"""用户认证路由 — 简单用户名登录，支持 Hermes profile 创建与切换"""
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel
import subprocess
import asyncio

from config import run_cmd, HERMES_BIN

router = APIRouter()

# 活跃 Hermes profile 映射：user_id -> profile_name
_active_hermes_profiles: dict = {}


class LoginBody(BaseModel):
    username: str


def _run_hermes_cmd(cmd: str, timeout: int = 10) -> subprocess.CompletedProcess:
    """在当前环境执行 Hermes 命令（自动处理 WSL/Linux 差异）"""
    return run_cmd(
        ["wsl", "--", "bash", "-c", f"{HERMES_BIN} {cmd}"],
        timeout=timeout,
    )


@router.post("/api/auth/login")
async def login(body: LoginBody):
    """用户登录：
    1. 验证用户名格式
    2. 为首次登录的用户创建 Hermes profile（--clone 继承当前配置）
    3. 记录活跃 profile
    """
    username = body.username.strip().lower()
    if not username or not username.isalnum():
        raise HTTPException(400, "用户名只能包含字母和数字")
    if len(username) > 32:
        raise HTTPException(400, "用户名最长 32 字符")

    # 检查 Hermes profile 是否存在（后台线程执行，避免阻塞事件循环）
    r = await asyncio.to_thread(
        _run_hermes_cmd, f"profile list | grep -w '{username}'", 10
    )
    profile_exists = r.returncode == 0 and username in r.stdout

    if not profile_exists:
        # 首次登录：创建 Hermes profile（继承当前 default 配置）
        r2 = await asyncio.to_thread(
            _run_hermes_cmd, f"profile create {username} --clone", 30
        )
        if r2.returncode != 0:
            print(f"[auth] Hermes profile create failed: {r2.stderr}")
            # 不阻断登录，继续用 default profile
        else:
            print(f"[auth] Created Hermes profile: {username}")
            # ★ 新建 profile 后立即注入 V-Staff 必需的 .env 变量
            try:
                from routers import wechat
                await asyncio.to_thread(wechat.inject_profile_env, username)
            except Exception as e:
                print(f"[auth] inject_profile_env failed: {e}")

    # 切换 Hermes 默认 profile（sticky，影响后续 Hermes 行为）
    r3 = await asyncio.to_thread(
        _run_hermes_cmd, f"profile use {username}", 10
    )
    if r3.returncode == 0:
        _active_hermes_profiles[username] = username
        print(f"[auth] Switched Hermes profile to: {username}")
        # ★ 注册到 wechat 模块，让 _get_hermes_profile() 能找到正确的 profile
        try:
            from routers import wechat
            wechat.set_user_profile(username, username)
        except Exception as e:
            print(f"[auth] set_user_profile failed: {e}")
    else:
        print(f"[auth] Hermes profile switch failed: {r3.stderr}")

    # ★ 切换 iLink 微信状态到当前用户
    try:
        from routers import wechat
        wechat.switch_user(username)
    except Exception as e:
        print(f"[auth] Failed to switch wechat user: {e}")

    return {"ok": True, "username": username, "profile_created": not profile_exists}


@router.get("/api/auth/me")
async def me(request: Request):
    """获取当前用户信息"""
    user_id = request.state.user_id
    return {"username": user_id, "hermes_profile": _active_hermes_profiles.get(user_id, "default")}
