"""Deep Research 流式接口 — 转发到深度研究后端 /v1/chat/completions/"""
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import StreamingResponse
import httpx
import uuid

from pathlib import Path

from config import DEEP_RESEARCH_BASE, DEEP_RESEARCH_WORKSPACES_BASE

# 深度研究在服务器上落盘的工作区根目录（通过环境变量 DEEP_RESEARCH_WORKSPACES_BASE 配置，
# 缺省为 ./backend/data/workspaces，与前端 VITE_DR_WORKSPACE_PATH 的默认值一致）

router = APIRouter()



@router.post("/api/deepresearch")
async def deep_research_chat(request: Request, body: dict):
    """
    接收前端请求，从 body 中提取 user_id / session_id，
    转发到深度研究后端的 /v1/chat/completions/，实时流式返回给前端。

    请求体格式（与 OpenAI chat completions 兼容，额外字段）：
        {
            "model": "...",
            "messages": [...],
            "stream": true,
            "user_id": "xxx",       # 必填
            "session_id": "xxx",     # 必填
        }
    task_id 由后端自动生成（8位十六进制字符串），workspace 路径会自动拼接。
    """
    print(f'请求深度研究报告 body: {body}')
    user_id = body.pop("user_id", None)
    session_id = body.pop("session_id", None)
    save_path = body.pop("save_path", None)
    if not user_id or not session_id:
        raise HTTPException(422, "user_id 和 session_id 为必填字段")

    import time
    query = (body.get("messages", [{}])[-1].get("content", "") or "")[:15].replace(" ", "_")
    print(query)
    task_id = f"task-{query}-{int(time.time())}"

    if save_path:
        if save_path.startswith("/"):
            workspace = str(Path(save_path) / task_id)
        else:
            workspace = str(DEEP_RESEARCH_WORKSPACES_BASE / save_path / task_id)
    else:
        workspace = str(DEEP_RESEARCH_WORKSPACES_BASE / user_id / session_id / "DeepResearch" / task_id)
    body["task_id"] = task_id
    body["workspace"] = workspace

    body["stream"] = True
    body["deep_research"] = True
    if "query" not in body and "messages" in body:
        body["query"] = body["messages"][-1]["content"]

    async def stream_generator():
        async with httpx.AsyncClient(timeout=300.0) as client:
            try:
                async with client.stream(
                    "POST",
                    f"{DEEP_RESEARCH_BASE}/v1/chat/completions/",
                    json=body,
                    headers={"Content-Type": "application/json"},
                ) as resp:
                    async for chunk in resp.aiter_bytes():
                        yield chunk
            except httpx.TimeoutException:
                raise HTTPException(504, "深度研究后端响应超时")
            except Exception as e:
                raise HTTPException(502, f"深度研究后端连接失败: {e}")

    return StreamingResponse(
        stream_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
