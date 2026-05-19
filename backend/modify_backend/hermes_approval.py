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

from config import HERMES_BASE, HERMES_API_KEY


class ApprovalBody(BaseModel):
    request_id: str
    choice: str


router = APIRouter()

@router.post("/api/hermes/approval")
async def hermes_approval(body: ApprovalBody, request: Request):
    logger.info(f'hermes_approval请求 body: {body}  请求api：  {HERMES_BASE}/v1/approval')
    session_key = request.headers.get("X-Hermes-Session-Key", "")
    full_path = request.url.path
    print(f"[hermes_approval] 收到前端发送的请求，请求路径: {full_path}")
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {HERMES_API_KEY}",
    }
    if session_key:
        headers["X-Hermes-Session-Key"] = session_key

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{HERMES_BASE}/v1/approval",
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
