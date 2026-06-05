"""用户认证路由 — 简单用户名登录（工作区隔离由目录结构实现，不再依赖 Hermes profile）"""
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel

router = APIRouter()


class LoginBody(BaseModel):
    username: str


@router.post("/api/auth/login")
async def login(body: LoginBody):
    """用户登录：
    1. 验证用户名格式
    2. 切换到该用户的微信/iLink 状态
    3. 首次登录时自动创建用户工作区目录
    工作区隔离由 WORKSPACES_ROOT/{user_id}/ 目录结构实现，不再创建 Hermes profile。
    """
    username = body.username.strip().lower()
    if not username or not username.isalnum():
        raise HTTPException(400, "用户名只能包含字母和数字")
    if len(username) > 32:
        raise HTTPException(400, "用户名最长 32 字符")

    # ★ 首次登录时自动创建用户工作区
    try:
        from config import WORKSPACES_ROOT, DEFAULT_WS
        user_ws = WORKSPACES_ROOT / username / DEFAULT_WS
        user_ws.mkdir(parents=True, exist_ok=True)
        (WORKSPACES_ROOT / username / DEFAULT_WS / "skills").mkdir(parents=True, exist_ok=True)
        print(f"[auth] 用户工作区已就绪: {user_ws}")
    except Exception as e:
        print(f"[auth] WARNING: 创建用户工作区失败: {e}")

    # ★ 确保当前用户有独立 Hermes 配置（可选调用 132 管理服务）
    try:
        from user_config import ensure_user_hermes
        user_cfg = await ensure_user_hermes(username)
        hermes_base = ((user_cfg.get("hermes") or {}).get("base") or "")
        print(f"[auth] 用户 Hermes 配置已就绪: user={username}, base={hermes_base}")
    except Exception as e:
        print(f"[auth] WARNING: 初始化用户 Hermes 失败: {e}")

    # ★ 切换 iLink 微信状态到当前用户
    try:
        from routers import wechat
        wechat.switch_user(username)
    except Exception as e:
        print(f"[auth] Failed to switch wechat user: {e}")

    return {"ok": True, "username": username}


@router.get("/api/auth/me")
async def me(request: Request):
    """获取当前用户信息"""
    user_id = request.state.user_id
    return {"username": user_id}
