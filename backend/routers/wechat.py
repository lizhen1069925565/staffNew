from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request
from fastapi.responses import JSONResponse, FileResponse, StreamingResponse
from typing import Optional, List, Dict, Any
import shutil
import uuid
import datetime
import yaml
import json
import httpx
from pathlib import Path
import base64
import re
import os
import asyncio

from config import *

router = APIRouter()

# ══════════════════════════════════════════════
#  服务地址
# ══════════════════════════════════════════════

# Hermes iLink Bot 服务地址（与 hermes-agent 同机）
HERMES_ILINK = "http://127.0.0.1:8642"

# Hermes Dashboard 地址
HERMES_DASHBOARD = "http://127.0.0.1:9119"

# ══════════════════════════════════════════════
#  微信扫码登录 API（代理 Hermes iLink Bot）
# ══════════════════════════════════════════════


@router.get("/api/wechat/qrcode")
async def wechat_get_qrcode(bot_type: str = "ilink"):
    """获取微信登录二维码

    对应 Hermes: GET ilink/bot/get_bot_qrcode?bot_type=...
    返回 { qrcode, qrcode_img_content }
    """
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{HERMES_ILINK}/ilink/bot/get_bot_qrcode",
                params={"bot_type": bot_type},
            )
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.ConnectError:
        raise HTTPException(502, "Hermes iLink Bot 服务未启动")
    except Exception as e:
        raise HTTPException(502, f"iLink Bot 请求失败: {e}")


@router.get("/api/wechat/qrcode-status")
async def wechat_qrcode_status(qrcode: str):
    """轮询微信扫码状态

    对应 Hermes: GET ilink/bot/get_qrcode_status?qrcode=...
    状态：waiting | scaned | scaned_but_redirect | confirmed
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(
                f"{HERMES_ILINK}/ilink/bot/get_qrcode_status",
                params={"qrcode": qrcode},
            )
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.ConnectError:
        raise HTTPException(502, "Hermes iLink Bot 服务未启动")
    except Exception as e:
        raise HTTPException(502, f"iLink Bot 请求失败: {e}")


# ══════════════════════════════════════════════
#  微信双向同步 API
# ══════════════════════════════════════════════

@router.get("/api/wechat/sync-messages")
async def wechat_sync_messages(since: float = 0, limit: int = 50):
    """从 Hermes Dashboard 拉取 weixin 会话的最新消息"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # 1. 获取所有会话
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            if resp.status_code != 200:
                return {"sessions": [], "messages": [], "weixin_connected": False, "has_more": False}
            data = resp.json()
            all_sessions = data.get("sessions", [])

            # 2. 筛选 weixin 会话
            wx_sessions = [s for s in all_sessions if s.get("source") == "weixin"]

            # 3. 检查 weixin 平台状态
            status_resp = await client.get(f"{HERMES_DASHBOARD}/api/status")
            wx_connected = False
            if status_resp.status_code == 200:
                status = status_resp.json()
                platforms = status.get("gateway_platforms", {})
                wx_state = platforms.get("weixin", {}).get("state", "")
                wx_connected = wx_state == "connected"

            # 4. 拉取每个 weixin 会话的消息
            all_messages = []
            for s in wx_sessions:
                sid = s.get("id")
                msg_resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/{sid}/messages")
                if msg_resp.status_code == 200:
                    msg_data = msg_resp.json()
                    msgs = msg_data.get("messages", [])
                    for m in msgs:
                        ts = m.get("timestamp")
                        if ts and since > 0:
                            m_ts = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp() if isinstance(ts, str) else ts
                            if m_ts <= since:
                                continue
                        all_messages.append({
                            "id": m.get("id"),
                            "role": m.get("role"),
                            "content": m.get("content"),
                            "session_id": sid,
                            "timestamp": m.get("timestamp"),
                            "tool_calls": m.get("tool_calls"),
                        })

            # 按时间排序，限制数量
            all_messages.sort(key=lambda x: x.get("timestamp", "") or "")
            has_more = len(all_messages) > limit
            result_messages = all_messages[-limit:] if has_more else all_messages

            return {
                "sessions": wx_sessions,
                "messages": result_messages,
                "weixin_connected": wx_connected,
                "has_more": has_more,
            }
    except Exception as e:
        print(f"[wechat sync-messages error] {e}")
        return {"sessions": [], "messages": [], "weixin_connected": False, "has_more": False}


@router.post("/api/wechat/chat-to-weixin")
async def wechat_chat_to_weixin(body: dict):
    """通过 Hermes Agent 发送聊天消息（非流式）"""
    message = body.get("message", "")
    session_id = body.get("session_id")
    conversation = body.get("conversation")

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            payload = {
                "model": "hermes-agent",
                "messages": [{"role": "user", "content": message}],
                "stream": False,
            }
            if conversation:
                payload["conversation"] = conversation

            resp = await client.post(
                f"{HERMES_ILINK}/v1/chat/completions",
                json=payload,
                headers={"Content-Type": "application/json"},
            )
            if resp.status_code != 200:
                return {
                    "ok": False,
                    "reply": f"请求失败: {resp.status_code}",
                    "session_id": session_id or "",
                    "pushed_to_weixin": False,
                    "push_note": "Hermes 返回非 200 状态码",
                    "error": resp.text[:200],
                }

            data = resp.json()
            reply = data.get("choices", [{}])[0].get("message", {}).get("content", "")

            return {
                "ok": True,
                "reply": reply,
                "session_id": session_id or "",
                "pushed_to_weixin": False,
                "push_note": "AI 已回复。当前无法直接推送到微信用户（Hermes weixin 平台仅支持 inbound），请在微信端查看。",
            }
    except Exception as e:
        return {
            "ok": False,
            "reply": "",
            "session_id": session_id or "",
            "pushed_to_weixin": False,
            "push_note": f"请求异常: {e}",
            "error": str(e),
        }


@router.post("/api/wechat/chat-to-weixin/stream")
async def wechat_chat_to_weixin_stream(request: Request):
    """流式版本：直接代理 Hermes /v1/chat/completions SSE 流"""
    body = await request.json()
    message = body.get("message", "")
    conversation = body.get("conversation")

    async def stream_generator():
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                payload = {
                    "model": "hermes-agent",
                    "messages": [{"role": "user", "content": message}],
                    "stream": True,
                }
                if conversation:
                    payload["conversation"] = conversation

                async with client.stream(
                    "POST",
                    f"{HERMES_ILINK}/v1/chat/completions",
                    json=payload,
                    headers={"Content-Type": "application/json"},
                ) as resp:
                    if resp.status_code != 200:
                        err_json = json.dumps({"error": f"HTTP {resp.status_code}"})
                        yield f"data: {err_json}\n\n"
                        yield "data: [DONE]\n\n"
                        return

                    async for chunk in resp.aiter_text():
                        yield chunk
        except Exception as e:
            err_json = json.dumps({"error": str(e)})
            yield f"data: {err_json}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(
        stream_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


