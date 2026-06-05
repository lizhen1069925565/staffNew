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
from user_config import get_user_hermes_base, hermes_auth_headers

router = APIRouter()

# ══════════════════════════════════════════════
#  Quest 批量任务 API
# ══════════════════════════════════════════════

QUESTS_DIR = BASE_DIR / "quests"
QUESTS_DIR.mkdir(parents=True, exist_ok=True)


def _quest_path(quest_id: str) -> Path:
    return QUESTS_DIR / f"{quest_id}.json"


def _read_quest(quest_id: str) -> Optional[dict]:
    p = _quest_path(quest_id)
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def _write_quest(quest: dict):
    p = _quest_path(quest["id"])
    p.write_text(json.dumps(quest, ensure_ascii=False, indent=2), encoding="utf-8")


@router.get("/api/quests")
async def list_quests():
    """列出所有 Quest"""
    quests = []
    for f in sorted(QUESTS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            quests.append(json.loads(f.read_text(encoding="utf-8")))
        except:
            pass
    return quests


@router.post("/api/quests")
async def create_quest(body: dict):
    """创建 Quest 并通过 Hermes 后台执行"""
    quest_id = f"q-{uuid.uuid4().hex[:8]}"
    quest_type = body.get("type", "generate")
    brief = body.get("brief", "")
    targets = body.get("targets", "")
    ws = body.get("ws", DEFAULT_WS)

    labels = {"generate": "生成", "rewrite": "重写", "translate": "翻译", "summarize": "摘要", "style": "风格统一"}
    title = f"{labels.get(quest_type, '处理')}：{brief[:36] or targets}"

    quest = {
        "id": quest_id,
        "title": title,
        "type": quest_type,
        "status": "running",
        "progress": 0,
        "total": 6,
        "startedAt": "刚刚",
        "steps": [
            {"label": "Planning · 解析任务", "state": "running"},
            {"label": "Reading · 加载文档", "state": "pending"},
            {"label": "Drafting · 处理中", "state": "pending"},
            {"label": "Review · 等待审批", "state": "pending"},
        ],
        "brief": brief,
        "targets": targets,
        "ws": ws,
        "createdAt": datetime.datetime.now().isoformat(),
    }
    _write_quest(quest)

    # 后台异步执行 Quest
    import asyncio
    asyncio.create_task(_execute_quest(quest_id))

    return quest


async def _execute_quest(quest_id: str):
    """后台执行 Quest：通过 Hermes 逐步处理"""
    quest = _read_quest(quest_id)
    if not quest:
        return

    ws = quest.get("ws", DEFAULT_WS)
    brief = quest.get("brief", "")
    quest_type = quest.get("type", "generate")

    # Step 1: Planning
    quest["steps"][0]["state"] = "done"
    quest["steps"][1]["state"] = "running"
    quest["progress"] = 1
    _write_quest(quest)

    # Step 2: Reading - 获取工作区文件列表
    ws_dir = get_user_workspaces_root() / ws
    files = []
    if ws_dir.exists():
        for f in ws_dir.rglob("*"):
            if f.is_file() and f.suffix.lstrip(".").lower() in TEXT_EXTS and not f.name.startswith("."):
                files.append(str(f.relative_to(ws_dir)).replace("\\", "/"))

    quest["steps"][1]["state"] = "done"
    quest["steps"][2]["state"] = "running"
    quest["progress"] = 2
    quest["total"] = max(len(files), 1)
    _write_quest(quest)

    # Step 3: Drafting - 用 Hermes 处理每个文件
    for i, fpath in enumerate(files[:20]):  # 最多处理 20 个文件
        try:
            file_path = ws_dir / fpath
            content = file_path.read_text(encoding="utf-8")

            type_prompts = {
                "translate": f"请将以下内容翻译为中文，保留代码块和技术术语原文：\n\n{content}",
                "rewrite": f"请重写以下内容，保持原意但提升表达：\n\n{content}",
                "summarize": f"请总结以下内容的要点：\n\n{content}",
                "style": f"请将以下内容统一为专业但友好的语气：\n\n{content}",
                "generate": f"请基于以下内容生成文档：\n\n{brief}\n\n当前文件内容：\n{content}",
            }
            prompt = type_prompts.get(quest_type, type_prompts["generate"])

            base = get_user_hermes_base()
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    f"{base}/v1/chat/completions",
                    json={
                        "model": "hermes-agent",
                        "messages": [{"role": "user", "content": prompt[:3000]}],
                        "stream": False,
                    },
                    headers=hermes_auth_headers(content_type=True),
                )
                result = resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
                # 将结果写回文件
                if result:
                    file_path.write_text(result, encoding="utf-8")
        except Exception as e:
            print(f"[QUEST] Error processing {fpath}: {e}")

        quest["progress"] = i + 3
        _write_quest(quest)

    # Step 4: Review
    quest["steps"][2]["state"] = "done"
    quest["steps"][3]["state"] = "running"
    quest["status"] = "review"
    quest["progress"] = quest["total"]
    _write_quest(quest)


@router.get("/api/quests/{quest_id}")
async def get_quest(quest_id: str):
    quest = _read_quest(quest_id)
    if not quest:
        raise HTTPException(404, "Quest 不存在")
    return quest


@router.put("/api/quests/{quest_id}/approve")
async def approve_quest(quest_id: str):
    quest = _read_quest(quest_id)
    if not quest:
        raise HTTPException(404, "Quest 不存在")
    quest["status"] = "done"
    quest["steps"][3]["state"] = "done"
    _write_quest(quest)
    return quest


@router.delete("/api/quests/{quest_id}")
async def delete_quest(quest_id: str):
    p = _quest_path(quest_id)
    if not p.exists():
        raise HTTPException(404, "Quest 不存在")
    p.unlink()
    return {"ok": True}




