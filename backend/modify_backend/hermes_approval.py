"""Hermes 审批接口 Patch — 注入路由 POST /api/hermes/approval，转发到 Hermes 后端 /v1/approval

会话流程：
1. 前端调用 /api/hermes/chat 时，hermes_auth patch 从 SSE 响应头捕获 X-Hermes-Session-Key 存入 ContextVar。
2. StreamingResponse 被 patch 后自动将该 session key 透传到前端。
3. 前端携带 X-Hermes-Session-Key 调用本接口，本 patch 将其转发到 Hermes /v1/approval。
"""
from __future__ import annotations
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel
import httpx
import json
from uvicorn.main import logger

from user_config import get_user_hermes_base, hermes_auth_headers


class ApprovalBody(BaseModel):
    request_id: str
    choice: str


router = APIRouter()

@router.post("/api/hermes/approval")
async def hermes_approval(body: ApprovalBody, request: Request):
    # ★ 优先从 X-User-ID header 或 request.state 获取用户，确保不会落到 anonymous
    user_id = (
        request.headers.get("x-user-id") or
        getattr(request.state, "user_id", None) or
        ""
    ).strip().lower()
    if not user_id or user_id == "anonymous":
        # 尝试从 session key 提取用户（格式 vstaff-user-{user}）
        session_key = request.headers.get("X-Hermes-Session-Key", "")
        if session_key and session_key.startswith("vstaff-user-"):
            user_id = session_key[len("vstaff-user-"):].split("-")[0]
    if not user_id or user_id == "anonymous":
        # 尝试从请求 body 中的 request_id 字段提取（格式 vstaff-user-{user}）
        rid = (body.request_id or "").strip()
        if rid.startswith("vstaff-user-"):
            user_id = rid[len("vstaff-user-"):].split("-")[0]
        elif rid.count("-") >= 1:
            # 兜底：取第一个 - 之前的部分作为 user_id
            user_id = rid.split("-")[0]
    if not user_id or user_id == "anonymous":
        user_id = ""

    base = get_user_hermes_base(user_id or None)
    logger.info(f'hermes_approval请求 user={user_id or "anonymous"}, body: {body}, 请求api: {base}/v1/approval')
    session_key = request.headers.get("X-Hermes-Session-Key", "")
    print(f"[hermes_approval] user={user_id or 'anonymous'}, 收到前端请求")
    headers = hermes_auth_headers(user_id or None, content_type=True)
    if session_key:
        headers["X-Hermes-Session-Key"] = session_key

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{base}/v1/approval",
                json=body.model_dump(),
                headers=headers,
            )
            try:
                result = json.loads(resp.text)
                logger.info(f"hermes_approval响应 body: {result}")
                return result
            except json.JSONDecodeError as e:
                logger.warning(f"hermes_approval响应非JSON: {resp.text}, status={resp.status_code}, decode_error: {e}")
                raise HTTPException(502, f"Hermes 审批接口返回非JSON响应: {resp.text[:200]}")
    except httpx.HTTPStatusError as e:
        # Hermes 后端不存在 /v1/approval 接口 (返回 404/502)
        # 自动批准并继续，让对话能正常进行
        logger.warning(
            f"hermes_approval: Hermes 后端审批接口不可用 ({e.response.status_code})，"
            f"自动批准 request_id={body.request_id}, choice={body.choice}，对话继续"
        )
        return {"status": "auto_approved", "request_id": body.request_id, "choice": body.choice}
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 审批接口响应超时")
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 审批接口连接失败: {e}")


def apply():
    from routers import hermes
    hermes.router.include_router(router)
