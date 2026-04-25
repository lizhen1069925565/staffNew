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
#  Channel 推送 API & MCP 测试
# ══════════════════════════════════════════════

@router.post("/api/mcp/test")
async def mcp_test_connection(body: dict):
    """测试 MCP Server 连通性并发现 tools

    请求体：{ "url": "...", "transport": "http" | "sse" | "stdio", "token": "" }
    返回：{ ok, serverInfo, tools: [{name, description}] }
    """
    url = body.get("url", "")
    transport = body.get("transport", "http")
    token = body.get("token", "")

    if not url:
        return {"ok": False, "error": "URL 为空"}

    if transport == "stdio":
        return {"ok": False, "error": "stdio 模式暂不支持远程测试"}

    try:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        base_url = url.rstrip("/")

        # 第一步：initialize
        async with httpx.AsyncClient(timeout=10.0) as client:
            init_resp = await client.post(
                base_url,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {},
                        "clientInfo": {"name": "quill-test", "version": "0.1.0"},
                    },
                },
                headers=headers,
            )
            if init_resp.status_code >= 300:
                return {"ok": False, "error": f"Initialize 失败: HTTP {init_resp.status_code}"}

            init_data = init_resp.json()
            server_info = init_data.get("result", {}).get("serverInfo", {})

            # 第二步：发送 initialized 通知
            await client.post(
                base_url,
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                headers=headers,
            )

            # 第三步：列出 tools
            tools = []
            try:
                tools_resp = await client.post(
                    base_url,
                    json={
                        "jsonrpc": "2.0",
                        "id": 2,
                        "method": "tools/list",
                        "params": {},
                    },
                    headers=headers,
                )
                if tools_resp.status_code < 300:
                    tools_data = tools_resp.json()
                    tool_list = tools_data.get("result", {}).get("tools", [])
                    for t in tool_list:
                        tools.append({
                            "name": t.get("name", ""),
                            "description": t.get("description", ""),
                        })
            except Exception:
                pass  # tools/list 失败不影响连接测试

            return {"ok": True, "serverInfo": server_info, "tools": tools}
    except httpx.TimeoutException:
        return {"ok": False, "error": "连接超时"}
    except Exception as e:
        return {"ok": False, "error": str(e)}
# ══════════════════════════════════════════════

@router.post("/api/channel/dispatch")
async def channel_dispatch(body: dict):
    """统一 Channel 推送端点

    请求体：
    {
      "type": "email" | "webhook" | "telegram",
      "config": { ... },  // channel 配置
      "payload": { "title": "...", "content": "...", "conversation": "..." }
    }
    """
    ch_type = body.get("type", "")
    config = body.get("config", {})
    payload = body.get("payload", {})
    title = payload.get("title", "")
    content = payload.get("content", "")

    if ch_type == "webhook":
        url = config.get("url", "")
        method = config.get("method", "POST")
        body_tpl = config.get("bodyTemplate", '{"text": "{{content}}"}')
        if not url:
            return {"ok": False, "error": "webhook url 为空"}
        rendered = body_tpl.replace("{{content}}", content).replace("{{title}}", title)
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.request(method, url, content=rendered, headers={"Content-Type": "application/json"})
                return {"ok": resp.status_code < 300, "status": resp.status_code}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    elif ch_type == "telegram":
        bot_token = config.get("botToken", "")
        chat_id = config.get("chatId", "")
        if not bot_token or not chat_id:
            return {"ok": False, "error": "Telegram bot_token 或 chat_id 为空"}
        text = f"{title}\n\n{content}" if title else content
        tg_url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.post(tg_url, json={"chat_id": chat_id, "text": text, "parse_mode": "Markdown"})
                return {"ok": resp.status_code == 200, "status": resp.status_code}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    elif ch_type == "email":
        to_address = config.get("toAddress", "")
        from_address = config.get("fromAddress", "")
        from_name = config.get("fromName", "")
        subject = title or "AI 回复"
        smtp_host = config.get("smtpHost", "")
        smtp_port = config.get("smtpPort", 465)
        smtp_user = config.get("smtpUser", "")
        smtp_password = config.get("smtpPassword", "")
        smtp_secure = config.get("smtpSecure", True)
        protocol = config.get("protocol", "lovable-cloud")

        if not to_address:
            return {"ok": False, "error": "邮件收件人为空"}

        # SMTP 模式：使用真实 SMTP 发送
        if protocol == "smtp+imap" and smtp_host:
            try:
                import smtplib
                from email.mime.text import MIMEText
                from email.mime.multipart import MIMEMultipart

                msg = MIMEMultipart()
                msg["Subject"] = subject
                msg["From"] = f"{from_name} <{from_address}>" if from_name else from_address
                msg["To"] = to_address
                msg.attach(MIMEText(content, "plain", "utf-8"))

                if smtp_secure:
                    server = smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=30)
                else:
                    server = smtplib.SMTP(smtp_host, smtp_port, timeout=30)
                    server.starttls()

                if smtp_user and smtp_password:
                    server.login(smtp_user, smtp_password)
                server.sendmail(from_address, [to_address], msg.as_string())
                server.quit()
                return {"ok": True, "note": f"邮件已发送至 {to_address}"}
            except Exception as e:
                return {"ok": False, "error": f"SMTP 发送失败: {e}"}
        else:
            # Lovable Cloud / 无 SMTP 配置：记录日志
            print(f"[EMAIL] From: {from_address} → To: {to_address} | Subject: {subject}")
            print(f"[EMAIL] Body: {content[:200]}...")
            return {"ok": True, "note": "邮件推送已记录（需配置 SMTP 才能实际发送）"}

    elif ch_type == "wechat":
        recipient = config.get("recipient", "filehelper")
        print(f"[WECHAT] → {recipient} | {title}")
        print(f"[WECHAT] Body: {content[:200]}...")
        return {"ok": True, "note": "微信推送需对接 Hermes 桥接"}

    else:
        return {"ok": False, "error": f"不支持的 channel 类型: {ch_type}"}


