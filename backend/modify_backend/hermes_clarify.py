"""Hermes 澄清接口 Patch — 注入路由 POST /api/hermes/clarify，转发到 Hermes 后端 /v1/clarify

会话流程：
1. Hermes Agent 通过 SSE 推送 event: hermes.clarify.request（含问题 + 选项列表）
2. 前端检测到该事件后弹出选择框，用户选择一个选项
3. 前端携带 X-Hermes-Session-Key 调用本接口，本 patch 将其转发到 Hermes /v1/clarify。
"""
from __future__ import annotations
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel
import httpx
import json
from uvicorn.main import logger

from user_config import get_user_hermes_base, hermes_auth_headers


class ClarifyBody(BaseModel):
    clarify_id: str
    answer: str


router = APIRouter()

@router.post("/api/hermes/clarify")
async def hermes_clarify(body: ClarifyBody, request: Request):
    # ★ 从多方提取用户：header > middleware > session key > body
    user_id = (
        request.headers.get("x-user-id") or
        getattr(request.state, "user_id", None) or
        ""
    ).strip().lower()
    if not user_id or user_id == "anonymous":
        for _h in ("x-hermes-session-key", "x-hermes-session-id"):
            _val = (request.headers.get(_h) or "").strip()
            if _val.startswith("vstaff-user-"):
                _extracted = _val[len("vstaff-user-"):].split("-")[0]
                if _extracted:
                    user_id = _extracted
                    break
    # 尝试从 body 提取（clarify_id 可能带用户前缀）
    if not user_id or user_id == "anonymous":
        rid = (body.clarify_id or "").strip()
        if rid.startswith("vstaff-user-"):
            user_id = rid[len("vstaff-user-"):].split("-")[0]
    if not user_id or user_id == "anonymous":
        user_id = ""

    base = get_user_hermes_base(user_id or None)
    logger.info(f"[hermes_clarify] user={user_id or 'anonymous'}, body={body}  →  {base}/v1/clarify")
    session_key = request.headers.get("X-Hermes-Session-Key", "")
    headers = hermes_auth_headers(user_id or None, content_type=True)
    if session_key:
        headers["X-Hermes-Session-Key"] = session_key

    # 转发给 Hermes: { clarify_id, answer }
    hermes_payload = {"clarify_id": body.clarify_id, "answer": body.answer}

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{base}/v1/clarify",
                json=hermes_payload,
                headers=headers,
            )
            try:
                result = json.loads(resp.text)
                logger.info(f"[hermes_clarify] 响应: {result}")
                return result
            except json.JSONDecodeError as e:
                logger.warning(f"[hermes_clarify] 响应非JSON: {resp.text}, status={resp.status_code}")
                raise HTTPException(502, f"Hermes 澄清接口返回非JSON响应: {resp.text[:200]}")
    except httpx.HTTPStatusError as e:
        raise HTTPException(e.response.status_code, f"Hermes 澄清接口错误: {e.response.text[:200]}")
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 澄清接口响应超时")
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Hermes 澄清接口连接失败: {e}")


def apply():
    from routers import hermes
    hermes.router.include_router(router)
