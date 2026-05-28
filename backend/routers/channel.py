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

    支持三种 MCP 协议模式（自动探测）：
    1. 标准 JSON-RPC（Streamable HTTP / SSE）
    2. REST 风格（GET /mcp/info + GET /mcp/tools）
    3. 基础连通性检测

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

    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    base_url = url.rstrip("/")

    async def do_jsonrpc(client: httpx.AsyncClient, endpoint: str) -> dict:
        """向指定 endpoint 执行 JSON-RPC initialize + tools/list"""
        print(f"[mcp-test] do_jsonrpc -> {endpoint}")
        try:
            init_resp = await client.post(
                endpoint,
                json={
                    "jsonrpc": "2.0", "id": 1, "method": "initialize",
                    "params": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {},
                        "clientInfo": {"name": "V-Staffl-test", "version": "0.1.0"},
                    },
                },
                headers=headers,
            )
            print(f"[mcp-test] do_jsonrpc {endpoint} -> status={init_resp.status_code}")
        except Exception as e:
            print(f"[mcp-test] do_jsonrpc {endpoint} -> exception: {e}")
            return {"ok": False, "error": f"请求异常: {e}"}
        if init_resp.status_code >= 300:
            body_preview = init_resp.text[:200] if init_resp.text else ""
            print(f"[mcp-test] do_jsonrpc {endpoint} -> 非2xx, body={body_preview}")
            return {"ok": False, "error": f"Initialize 失败: HTTP {init_resp.status_code}, body={body_preview}"}

        init_data = init_resp.json()
        server_info = init_data.get("result", {}).get("serverInfo", {})

        try:
            await client.post(
                endpoint,
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                headers=headers,
            )
        except Exception:
            pass

        tools = []
        try:
            tools_resp = await client.post(
                endpoint,
                json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
                headers=headers,
            )
            if tools_resp.status_code < 300:
                tool_list = tools_resp.json().get("result", {}).get("tools", [])
                tools = [{"name": t.get("name", ""), "description": t.get("description", "")} for t in tool_list]
        except Exception:
            pass

        return {"ok": True, "serverInfo": server_info, "tools": tools}

    async def do_rest_probe(client: httpx.AsyncClient, base: str) -> dict | None:
        """探测 REST 风格 MCP（GET /mcp/info + GET /mcp/tools）
        如果同时支持 JSON-RPC（POST /mcp），优先标记为标准协议（Hermes 原生调用）
        """
        # 尝试多种 REST 路径组合
        rest_paths: list[tuple[str, str, str]] = [
            (f"{base}/mcp/info", f"{base}/mcp/tools", "/mcp/info"),
            (f"{base}/info", f"{base}/tools", "/info"),
        ]
        
        for info_url, tools_url, label in rest_paths:
            print(f"[mcp-test] do_rest_probe -> GET {info_url}")
            try:
                info_resp = await client.get(info_url, headers=headers, timeout=5.0)
                print(f"[mcp-test] do_rest_probe {info_url} -> status={info_resp.status_code}")
                if info_resp.status_code >= 300:
                    continue
                server_info = info_resp.json()
                tools = []
                try:
                    tools_resp = await client.get(tools_url, headers=headers, timeout=5.0)
                    if tools_resp.status_code < 300:
                        tool_list = tools_resp.json().get("tools", [])
                        tools = [{"name": t.get("name", ""), "description": t.get("description", "")} for t in tool_list]
                except Exception:
                    pass

                # 额外检测：同时支持 JSON-RPC 则标记为标准协议（Hermes 原生可调用）
                protocol = "rest"
                for rpc_path in ["/mcp", ""]:
                    try:
                        init_resp = await client.post(
                            f"{base}{rpc_path}",
                            json={"jsonrpc": "2.0", "id": 99, "method": "initialize",
                                  "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                                             "clientInfo": {"name": "V-Staffl-probe", "version": "0.1"}}},
                            headers=headers, timeout=5.0,
                        )
                        if init_resp.status_code < 300:
                            data = init_resp.json()
                            if data.get("result", {}).get("protocolVersion"):
                                protocol = "jsonrpc"
                                break
                    except Exception:
                        pass

                print(f"[mcp-test] do_rest_probe SUCCESS via {label}, protocol={protocol}, tools={len(tools)}")
                return {"ok": True, "serverInfo": server_info, "tools": tools, "protocol": protocol}
            except Exception as e:
                print(f"[mcp-test] do_rest_probe {info_url} -> exception: {e}")
                continue
        return None

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:

            # ── 第一步：先试 REST 风格探测（最轻量） ──────────────────────
            rest_result = await do_rest_probe(client, base_url)
            if rest_result:
                return rest_result

            # ── SSE transport ────────────────────────────────────────────
            if transport == "sse":
                sse_url = f"{base_url}/sse"
                message_endpoint = None

                try:
                    async with client.stream(
                        "GET", sse_url,
                        headers={**headers, "Accept": "text/event-stream"},
                        timeout=httpx.Timeout(connect=8.0, read=8.0, write=5.0, pool=5.0),
                    ) as sse_resp:
                        if sse_resp.status_code < 300:
                            line_count = 0
                            async for line in sse_resp.aiter_lines():
                                line = line.strip()
                                if line.startswith("data:"):
                                    data_str = line[5:].strip()
                                    try:
                                        parsed = json.loads(data_str)
                                        if isinstance(parsed, str):
                                            message_endpoint = parsed
                                            break
                                        elif isinstance(parsed, dict) and "endpoint" in parsed:
                                            message_endpoint = parsed["endpoint"]
                                            break
                                    except Exception:
                                        if data_str.startswith("/") or data_str.startswith("http"):
                                            message_endpoint = data_str
                                            break
                                line_count += 1
                                if line_count >= 30:
                                    break
                except Exception:
                    pass

                if message_endpoint:
                    full_ep = message_endpoint if message_endpoint.startswith("http") else f"{base_url}{message_endpoint}"
                    return await do_jsonrpc(client, full_ep)

                # 没拿到 endpoint，尝试 Streamable HTTP（直接 POST 到 base_url）
                try:
                    result = await do_jsonrpc(client, base_url)
                    if result.get("ok"):
                        return result
                except Exception:
                    pass

                # 最后：仅验证服务存活
                try:
                    ping = await client.get(sse_url, headers=headers, timeout=5.0)
                    if ping.status_code < 500:
                        return {
                            "ok": True,
                            "serverInfo": {"name": "SSE MCP Server"},
                            "tools": [],
                            "note": "SSE 端点可达，但暂未获取工具列表（需完整会话握手）",
                        }
                except Exception:
                    pass

                return {"ok": False, "error": f"无法建立 SSE 连接: {sse_url}，请确认地址和网络"}

            # ── HTTP transport ───────────────────────────────────────────
            else:
                # 尝试标准 JSON-RPC
                try:
                    result = await do_jsonrpc(client, base_url)
                    if result.get("ok"):
                        return result
                except Exception:
                    pass

                # JSON-RPC 失败，尝试带 /mcp 路径的 JSON-RPC
                for path in ["/mcp", "/v1"]:
                    try:
                        result = await do_jsonrpc(client, f"{base_url}{path}")
                        if result.get("ok"):
                            return result
                    except Exception:
                        pass

                # 全部失败，尝试基础连通性检测
                try:
                    ping = await client.get(base_url, headers=headers, timeout=5.0)
                    return {
                        "ok": False,
                        "error": f"服务器可达（HTTP {ping.status_code}），但无法完成 MCP 协议握手。\n请确认该地址是否支持 MCP JSON-RPC 或 REST 协议。",
                    }
                except Exception as e:
                    return {"ok": False, "error": f"无法连接: {e}"}

    except httpx.TimeoutException:
        return {"ok": False, "error": "连接超时（15s），服务器未响应"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@router.post("/api/mcp/execute")
async def mcp_execute(body: dict):
    """代理 MCP 工具调用

    请求体：{ "server_url": "http://...", "name": "tool_name", "parameters": {...} }
    后端代为调用 MCP 服务器的 /mcp/execute 端点，解决 WSL → Windows 网络隔离问题。
    """
    server_url = body.get("server_url", "").rstrip("/")
    tool_name = body.get("name", "")
    parameters = body.get("parameters", {})

    if not server_url or not tool_name:
        return {"ok": False, "error": "server_url 和 name 不能为空"}

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{server_url}/mcp/execute",
                json={"name": tool_name, "parameters": parameters},
                headers={"Content-Type": "application/json"},
            )
            if resp.status_code < 300:
                return {"ok": True, "result": resp.json()}
            else:
                return {"ok": False, "error": f"MCP 服务器返回 HTTP {resp.status_code}", "detail": resp.text[:500]}
    except httpx.TimeoutException:
        return {"ok": False, "error": "MCP 服务器连接超时"}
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


