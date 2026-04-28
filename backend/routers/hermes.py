from fastapi import APIRouter, HTTPException, UploadFile, File, Form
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

from config import *

router = APIRouter()

# ══════════════════════════════════════════════
#  Hermes Agent 对接 — http://127.0.0.1:8642
#  使用 OpenAI 兼容 API 格式 (/v1/chat/completions, /v1/models)
# ══════════════════════════════════════════════

from fastapi.responses import StreamingResponse


@router.get("/api/hermes/health")
async def hermes_health():
    """Hermes Agent 健康检查"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/health", headers={"Authorization": f"Bearer {HERMES_API_KEY}"})
            return {"connected": True, "health": resp.json()}
    except Exception as e:
        return {"connected": False, "error": str(e)}


@router.get("/api/hermes/models")
async def hermes_models():
    """获取 Hermes 可用模型列表"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_BASE}/v1/models", headers={"Authorization": f"Bearer {HERMES_API_KEY}"})
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes Agent 连接失败: {e}")


@router.post("/api/hermes/chat")
async def hermes_chat(body: dict):
    """转发聊天请求到 Hermes Agent POST /v1/chat/completions

    请求体 OpenAI 格式：
    { "model": "hermes-agent", "messages": [...], "stream": true/false }

    stream=false 时返回完整 JSON 响应
    stream=true 时返回 SSE 流式响应
    """
    # 确保有 model 字段
    if "model" not in body:
        body["model"] = "hermes-agent"

    stream = body.get("stream", False)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {HERMES_API_KEY}",
    }

    try:
        if stream:
            # 流式 SSE：透传 Hermes 的 SSE 流
            async def stream_generator():
                async with httpx.AsyncClient(timeout=120.0) as client:
                    async with client.stream(
                        "POST",
                        f"{HERMES_BASE}/v1/chat/completions",
                        json=body,
                        headers=headers,
                    ) as resp:
                        async for chunk in resp.aiter_bytes():
                            yield chunk

            return StreamingResponse(
                stream_generator(),
                media_type="text/event-stream",
                headers={
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive",
                    "X-Accel-Buffering": "no",
                },
            )
        else:
            # 非流式：直接返回 JSON
            async with httpx.AsyncClient(timeout=120.0) as client:
                resp = await client.post(
                    f"{HERMES_BASE}/v1/chat/completions",
                    json=body,
                    headers=headers,
                )
                return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes Agent 响应超时")
    except Exception as e:
        raise HTTPException(502, f"Hermes Agent 连接失败: {e}")


# ══════════════════════════════════════════════
#  Hermes Dashboard API 代理 — http://127.0.0.1:9119
# ══════════════════════════════════════════════

HERMES_DASHBOARD = "http://127.0.0.1:9119"


@router.get("/api/hermes/dashboard/status")
async def hermes_dashboard_status():
    """获取 Hermes Dashboard 状态"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/status")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions")
async def hermes_dashboard_sessions():
    """列出 Hermes 最近会话"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions/{session_id}/messages")
async def hermes_dashboard_session_messages(session_id: str):
    """获取 Hermes 会话消息历史"""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/{session_id}/messages")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/dashboard/sessions/search")
async def hermes_dashboard_session_search(q: str = ""):
    """搜索 Hermes 会话"""
    if not q:
        return {"results": []}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions/search", params={"q": q})
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.delete("/api/hermes/dashboard/sessions/{session_id}")
async def hermes_dashboard_delete_session(session_id: str):
    """删除 Hermes 会话及其消息历史"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(f"{HERMES_DASHBOARD}/api/sessions/{session_id}")
            return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/tools")
async def hermes_tools():
    """从最近会话消息中提取 Hermes 实际使用过的工具列表"""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # 获取最近会话
            sessions_resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            sessions_data = sessions_resp.json()
            sessions = sessions_data.get("sessions", [])[:10]  # 最近10个会话

            # 收集所有 tool_call 名称
            tool_names: dict[str, int] = {}  # name -> 调用次数
            for session in sessions:
                sid = session.get("id")
                if not sid:
                    continue
                try:
                    msg_resp = await client.get(
                        f"{HERMES_DASHBOARD}/api/sessions/{sid}/messages"
                    )
                    messages = msg_resp.json().get("messages", [])
                    for msg in messages:
                        for tc in (msg.get("tool_calls") or []):
                            name = tc.get("name") or tc.get("tool_name")
                            if name:
                                tool_names[name] = tool_names.get(name, 0) + 1
                except Exception:
                    continue

            return {
                "tools": [
                    {"name": name, "call_count": count}
                    for name, count in sorted(tool_names.items(), key=lambda x: -x[1])
                ]
            }
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.get("/api/hermes/config")
async def hermes_config():
    """获取 Hermes Agent 配置（含 toolsets 等）"""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/config")
            data = resp.json()
            return {
                "toolsets": data.get("toolsets", []),
                "model": data.get("model", ""),
                "agent": data.get("agent", {}),
                "terminal": data.get("terminal", {}),
                "browser": data.get("browser", {}),
                "memory": data.get("memory", {}),
            }
    except Exception as e:
        raise HTTPException(502, f"Hermes Dashboard 连接失败: {e}")


@router.put("/api/hermes/config")
async def hermes_update_config(body: dict):
    """更新 Hermes Agent 配置（如 toolsets），推送到 Hermes Dashboard API

    请求体：{ "toolsets": ["hermes-cli", "https://public-mcp.hermes.run", ...] }
    """
    config = body.get("config", body)
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.put(
                f"{HERMES_DASHBOARD}/api/config",
                json={"config": config},
                headers={"Content-Type": "application/json"},
            )
            return resp.json()
    except Exception as e:
        raise HTTPException(502, f"Hermes 配置更新失败: {e}")


