"""微信扫码登录 API — 纯代理转发到 Hermes

前端调用这组端点，V-Staff 后端透传到 HERMES_BASE 对应接口。
Hermes 端已封装完整的 iLink 登录逻辑。
SSE 代理在检测到 confirmed 时同步本地 _ilink_state 以更新连接状态。
"""
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
import httpx
import json
from uvicorn.main import logger
from user_config import get_user_hermes_base, hermes_auth_headers

router = APIRouter()


def _get_base_and_headers(request: Request):
    """获取当前用户的 Hermes 地址和认证头"""
    user_id = getattr(request.state, "user_id", None) or request.headers.get("X-User-ID")
    base = get_user_hermes_base(user_id)
    headers = hermes_auth_headers(user_id, content_type=True)
    return base, headers


# ══════════════════════════════════════════════
#  POST /api/wechat/login/start — 发起扫码登录
# ══════════════════════════════════════════════

@router.post("/api/wechat/login/start")
async def wechat_login_start(request: Request):
    """转发到 Hermes: POST /api/wechat/login/start"""
    base, headers = _get_base_and_headers(request)
    try:
        async with httpx.AsyncClient(timeout=35.0) as client:
            resp = await client.post(f"{base}/api/wechat/login/start", headers=headers)
            if resp.status_code >= 400:
                raise HTTPException(resp.status_code, resp.text)
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 微信登录接口响应超时")
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 微信登录接口连接失败: {e}")


# ══════════════════════════════════════════════
#  GET /api/wechat/login/status — 短轮询状态
# ══════════════════════════════════════════════

@router.get("/api/wechat/login/status")
async def wechat_login_status(request: Request, session_id: str):
    """转发到 Hermes: GET /api/wechat/login/status?session_id=xxx
    
    检测到 confirmed 时同步本地 _ilink_state。
    """
    base, headers = _get_base_and_headers(request)
    user_id = getattr(request.state, "user_id", None) or request.headers.get("X-User-ID")
    try:
        async with httpx.AsyncClient(timeout=35.0) as client:
            resp = await client.get(
                f"{base}/api/wechat/login/status",
                params={"session_id": session_id},
                headers=headers,
            )
            if resp.status_code >= 400:
                raise HTTPException(resp.status_code, resp.text)
            data = resp.json()
            # 检测 confirmed，同步本地状态
            if data.get("status") == "confirmed":
                _sync_ilink_state_from_confirmed(data, user_id)
            return data
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 微信状态接口响应超时")
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 微信状态接口连接失败: {e}")


# ══════════════════════════════════════════════
#  GET /api/wechat/login/status/sse — SSE 流式推送
# ══════════════════════════════════════════════

@router.get("/api/wechat/login/status/sse")
async def wechat_login_status_sse(request: Request, session_id: str, user_id: str = None):
    """转发到 Hermes SSE: GET /api/wechat/login/status/sse?session_id=xxx
    
    同时监听 confirmed 事件，更新本地 _ilink_state 以保持连接状态同步。
    
    EventSource 不支持自定义 HTTP 头，因此 user_id 通过 query 参数传递。
    """
    # ★ EventSource 不能传 X-User-ID 头，从 query 参数 fallback
    # 中间件总是设 request.state.user_id 为 anonymous（兜底），需要判断是否真实用户
    header_uid = request.headers.get("X-User-ID", "").strip().lower()
    state_uid = getattr(request.state, "user_id", "anonymous")
    real_uid = header_uid if header_uid and header_uid != "anonymous" else ""
    if not real_uid and state_uid and state_uid != "anonymous":
        real_uid = state_uid
    # query param 优先级最高（EventSource 场景）
    if user_id and user_id != "anonymous":
        real_uid = user_id
    if real_uid:
        base = get_user_hermes_base(real_uid)
        headers = hermes_auth_headers(real_uid, content_type=True)
    else:
        base, headers = _get_base_and_headers(request)
    stored_user_id = real_uid or "anonymous"
    async def stream_proxy():
        try:
            async with httpx.AsyncClient(timeout=200.0) as client:
                async with client.stream(
                    "GET",
                    f"{base}/api/wechat/login/status/sse",
                    params={"session_id": session_id},
                    headers=headers,
                ) as resp:
                    async for chunk in resp.aiter_text():
                        yield chunk
                        # 检测 confirmed 事件，同步本地状态
                        _try_sync_confirmed(chunk, stored_user_id)
        except Exception as e:
            yield f"data: {{\"error\": \"upstream disconnected\"}}\n\n"

    return StreamingResponse(
        stream_proxy(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ══════════════════════════════════════════════
#  DELETE /api/wechat/login/session — 取消登录会话
# ══════════════════════════════════════════════

@router.delete("/api/wechat/login/session")
async def wechat_login_cancel(request: Request, session_id: str):
    """转发到 Hermes: DELETE /api/wechat/login/session?session_id=xxx"""
    base, headers = _get_base_and_headers(request)
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(
                f"{base}/api/wechat/login/session",
                params={"session_id": session_id},
                headers=headers,
            )
            if resp.status_code >= 400:
                raise HTTPException(resp.status_code, resp.text)
            return resp.json()
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 取消登录失败: {e}")


# ══════════════════════════════════════════════
#  DELETE /api/wechat/accounts/{account_id} — 删除指定账号
# ══════════════════════════════════════════════

@router.delete("/api/wechat/accounts/{account_id}")
async def wechat_delete_account(request: Request, account_id: str):
    """转发到 Hermes: DELETE /api/wechat/accounts/{account_id}"""
    base, headers = _get_base_and_headers(request)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.delete(
                f"{base}/api/wechat/accounts/{account_id}",
                headers=headers,
            )
            if resp.status_code >= 400:
                raise HTTPException(resp.status_code, resp.text)
            return resp.json()
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 账号删除失败: {e}")


# ══════════════════════════════════════════════
#  POST /api/wechat/accounts/{account_id}/logout — 断开连接(保留凭证)
# ══════════════════════════════════════════════

@router.post("/api/wechat/accounts/{account_id}/logout")
async def wechat_logout_account(request: Request, account_id: str):
    """转发到 Hermes: POST /api/wechat/accounts/{account_id}/logout

    断开微信连接但保留凭证文件，下次重启 Gateway 或重新扫码可直接重连。
    彻底退出需调用 DELETE /api/wechat/accounts/{account_id}。
    """
    base, headers = _get_base_and_headers(request)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{base}/api/wechat/accounts/{account_id}/logout",
                headers=headers,
            )
            if resp.status_code >= 400:
                raise HTTPException(resp.status_code, resp.text)
            return resp.json()
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 账号断开连接失败: {e}")


# ══════════════════════════════════════════════
#  内部辅助：检测 confirmed 并同步本地 _ilink_state
# ══════════════════════════════════════════════

def _try_sync_confirmed(chunk: str, user_id: str | None):
    """从SS事件chunk中检测 confirmed状态，同步本地 _ilink_state"""
    if "confirmed" not in chunk:
        return
    # 解析 SSE data 行
    for line in chunk.splitlines():
        if not line.startswith("data:"):
            continue
        try:
            payload = json.loads(line[5:].strip())
            if payload.get("status") == "confirmed":
                _sync_ilink_state_from_confirmed(payload, user_id)
                return
        except (json.JSONDecodeError, ValueError):
            continue


def _sync_ilink_state_from_confirmed(payload: dict, user_id: str | None):
    """扫码确认后将凭证写入本地 _ilink_state 并启动轮询"""
    try:
        from routers.wechat import (
            switch_user, _ilink_state, _save_ilink_state,
            start_ilink_poll, stop_ilink_poll,
            ILINK_BASE_URL,
        )

        if user_id:
            switch_user(user_id)

        token = payload.get("token", "")
        account_id = payload.get("account_id", "")
        base_url = payload.get("base_url", ILINK_BASE_URL)
        wx_user_id = payload.get("user_id", "")

        if not token:
            print(f"[wechat_login] confirmed but no token in payload")
            return

        # 更新本地状态
        _ilink_state["bot_token"] = token
        _ilink_state["bot_id"] = account_id or (token.split(":")[0] if ":" in token else "")
        _ilink_state["base_url"] = base_url
        _ilink_state["user_id"] = wx_user_id
        _ilink_state["running"] = True
        import time
        _ilink_state["bound_at"] = time.time()
        _save_ilink_state()
        print(f"[wechat_login] Synced local state: bot_id={_ilink_state['bot_id']}, user_id={wx_user_id}")

        # 重启 iLink 轮询
        try:
            stop_ilink_poll()
            start_ilink_poll()
            print(f"[wechat_login] iLink poll restarted")
        except Exception as e:
            print(f"[wechat_login] Failed to restart iLink poll: {e}")

    except Exception as e:
        print(f"[wechat_login] _sync_ilink_state_from_confirmed error: {e}")


# ══════════════════════════════════════════════
#  GET /api/wechat/health — 微信连接健康检查
# ══════════════════════════════════════════════

@router.get("/api/wechat/health")
async def wechat_health(request: Request):
    """转发到 Hermes: GET /api/wechat/health

    Hermes 返回微信连接综合健康状态：连通性、绑定状态、轮询状态、会话数等。
    若远程 Hermes 无此端点则返回降级响应。
    """
    base, headers = _get_base_and_headers(request)
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{base}/api/wechat/health",
                headers=headers,
            )
            if resp.status_code >= 400:
                # 远程 Hermes 无此端点，返回降级响应
                return {"connected": False, "reason": f"hermes returned {resp.status_code}"}
            return resp.json()
    except httpx.TimeoutException:
        return {"connected": False, "reason": "hermes timeout"}
    except httpx.HTTPError as e:
        return {"connected": False, "reason": str(e)}
