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
#  微信扫码登录 API（代理 Hermes iLink Bot）
# ══════════════════════════════════════════════

# Hermes iLink Bot 服务地址（与 hermes-agent 同机）
HERMES_ILINK = "http://127.0.0.1:8642"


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


