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
import subprocess
import random

from config import *

router = APIRouter()

# ══════════════════════════════════════════════
#  服务地址
# ══════════════════════════════════════════════

# Hermes API 服务地址
HERMES_ILINK = "http://127.0.0.1:8642"

# Hermes Dashboard 地址
HERMES_DASHBOARD = "http://127.0.0.1:9119"

# iLink Bot API 地址
ILINK_BASE_URL = "https://ilinkai.weixin.qq.com"

# ══════════════════════════════════════════════
#  iLink Bot 状态 — 自建长轮询替代 Hermes weixin adapter
# ══════════════════════════════════════════════

ILINK_STATE_FILE = Path(__file__).parent.parent / "data" / "ilink_state.json"
ILINK_MESSAGES_FILE = Path(__file__).parent.parent / "data" / "ilink_messages.json"

_ilink_state: Dict[str, Any] = {
    "bot_token": "",
    "user_id": "",       # 微信用户 ID（to_user_id）
    "bot_id": "",        # Bot ID（from_user_id）
    "base_url": ILINK_BASE_URL,
    "context_tokens": {},  # { user_id: context_token }
    "get_updates_buf": "",  # 长轮询游标
    "running": False,       # 长轮询是否在运行
    "poll_task": None,      # asyncio task 引用
}

# 自建微信消息存储（替代 Hermes Dashboard 的 weixin 会话）
_ilink_messages: List[Dict[str, Any]] = []

# ★ 已处理的 iLink 消息 client_id 集合（防止同一条消息被重复处理）
_ilink_processed_client_ids: set = set()


def _save_ilink_state():
    """持久化 iLink 状态到本地文件"""
    ILINK_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    save_data = {
        "get_updates_buf": _ilink_state.get("get_updates_buf", ""),
        "context_tokens": _ilink_state.get("context_tokens", {}),
    }
    with open(ILINK_STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(save_data, f, ensure_ascii=False)


def _load_ilink_state():
    """从本地文件加载 iLink 状态"""
    if ILINK_STATE_FILE.exists():
        try:
            with open(ILINK_STATE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            _ilink_state["get_updates_buf"] = data.get("get_updates_buf", "")
            _ilink_state["context_tokens"] = data.get("context_tokens", {})
            print(f"[ilink] Loaded persisted state: buf={_ilink_state['get_updates_buf'][:30]}...")
        except Exception as e:
            print(f"[ilink] Failed to load state: {e}")


def _save_ilink_messages():
    """持久化微信消息到本地文件"""
    ILINK_MESSAGES_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(ILINK_MESSAGES_FILE, "w", encoding="utf-8") as f:
        json.dump(_ilink_messages[-500:], f, ensure_ascii=False)  # 最多保存500条


def _load_ilink_messages():
    """从本地文件加载微信消息"""
    if ILINK_MESSAGES_FILE.exists():
        try:
            with open(ILINK_MESSAGES_FILE, "r", encoding="utf-8") as f:
                _ilink_messages.extend(json.load(f))
            print(f"[ilink] Loaded {len(_ilink_messages)} persisted messages")
        except Exception as e:
            print(f"[ilink] Failed to load messages: {e}")


def _add_ilink_message(role: str, content: str, from_user: str = "", session_id: str = ""):
    """添加一条微信消息到自建存储"""
    msg = {
        "id": str(uuid.uuid4()),
        "role": role,
        "content": content,
        "from_user_id": from_user,
        "session_id": session_id or from_user,
        "timestamp": datetime.datetime.now().isoformat(),
    }
    _ilink_messages.append(msg)
    # 异步保存（避免阻塞）
    try:
        _save_ilink_messages()
    except Exception:
        pass

# 从 Hermes 的 weixin accounts 文件初始化 iLink 状态
def _init_ilink_state_from_hermes():
    """启动时从 WSL 的 ~/.hermes/weixin/accounts/ 读取凭证，并加载本地持久化状态"""
    try:
        r_ls = subprocess.run(
            ["wsl", "--", "bash", "-c", "ls $HOME/.hermes/weixin/accounts/"],
            capture_output=True, text=True, timeout=5,
        )
        all_files = r_ls.stdout.strip().split()
        bot_json_name = ""
        for f in all_files:
            if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                bot_json_name = f
                break
        if not bot_json_name:
            print("[ilink] No bot account file found")
            return

        r1 = subprocess.run(
            ["wsl", "--", "bash", "-c", "cat $HOME/.hermes/weixin/accounts/" + bot_json_name],
            capture_output=True, text=True, timeout=5,
        )
        if r1.stdout.strip():
            obj = json.loads(r1.stdout.strip())
            _ilink_state["bot_token"] = obj.get("token", "")
            _ilink_state["base_url"] = obj.get("base_url", ILINK_BASE_URL)
            _ilink_state["user_id"] = obj.get("user_id", "")
            _ilink_state["bot_id"] = obj.get("token", "").split(":")[0] if ":" in obj.get("token", "") else ""

        # ★ 加载本地持久化状态（覆盖 Hermes 缓存中的旧值）
        _load_ilink_state()
        _load_ilink_messages()

        # 如果本地没有 get_updates_buf，从 Hermes sync 文件读取初始值
        if not _ilink_state.get("get_updates_buf"):
            sync_json_name = bot_json_name.replace(".json", ".sync.json")
            r3 = subprocess.run(
                ["wsl", "--", "bash", "-c", "cat $HOME/.hermes/weixin/accounts/" + sync_json_name],
                capture_output=True, text=True, timeout=5,
            )
            if r3.stdout.strip():
                sync = json.loads(r3.stdout.strip())
                _ilink_state["get_updates_buf"] = sync.get("get_updates_buf", "")

        # ★ 从 WSL context-tokens.json 读取最新的 context_token（覆盖本地旧值）
        ctx_tokens_name = bot_json_name.replace(".json", ".context-tokens.json")
        r4 = subprocess.run(
            ["wsl", "--", "bash", "-c", "cat $HOME/.hermes/weixin/accounts/" + ctx_tokens_name],
            capture_output=True, text=True, timeout=5,
        )
        if r4.stdout.strip():
            try:
                ctx_tokens = json.loads(r4.stdout.strip())
                if ctx_tokens:
                    _ilink_state["context_tokens"] = ctx_tokens
                    print(f"[ilink] Loaded context_tokens from WSL: {list(ctx_tokens.keys())}")
            except Exception:
                pass

        print(f"[ilink] Initialized: bot_id={_ilink_state['bot_id']} user_id={_ilink_state['user_id']} buf_len={len(_ilink_state.get('get_updates_buf',''))} ctx_keys={list(_ilink_state.get('context_tokens',{}).keys())}")
    except Exception as e:
        print(f"[ilink init error] {e}")


def _ilink_headers() -> Dict[str, str]:
    """生成 iLink API 请求头"""
    uin_raw = str(random.randint(0, 4294967295))
    x_uin = base64.b64encode(uin_raw.encode()).decode()
    return {
        "Content-Type": "application/json",
        "AuthorizationType": "ilink_bot_token",
        "Authorization": f"Bearer {_ilink_state['bot_token']}",
        "X-WECHAT-UIN": x_uin,
    }


async def _ilink_send_message(text: str, context_token: str = None, to_user_id: str = None) -> Dict[str, Any]:
    """通过 iLink Bot API 向微信用户发送文本消息"""
    bot_token = _ilink_state.get("bot_token", "")
    uid = to_user_id or _ilink_state.get("user_id", "")
    ctx_token = context_token or _ilink_state.get("context_tokens", {}).get(uid, "")
    base_url = _ilink_state.get("base_url", ILINK_BASE_URL)

    if not bot_token or not ctx_token or not uid:
        return {"ok": False, "error": "iLink Bot 未登录或 context_token 缺失"}

    client_id = f"wx-msg-{int(datetime.datetime.now().timestamp()*1000)}-{uuid.uuid4().hex[:8]}"
    payload = {
        "base_info": {"channel_version": "1.0.0"},
        "msg": {
            "from_user_id": "",
            "to_user_id": uid,
            "client_id": client_id,
            "message_type": 2,
            "message_state": 2,
            "context_token": ctx_token,
            "item_list": [{"type": 1, "text_item": {"text": text}}],
        }
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{base_url}/ilink/bot/sendMessage", json=payload, headers=_ilink_headers())
            print(f"[ilink send] status={resp.status_code} body={resp.text[:200]}")
            if resp.status_code == 200:
                try:
                    data = json.loads(resp.text) if resp.text else {}
                    if data.get("ret") is not None and data.get("ret") != 0:
                        return {"ok": False, "error": f"iLink ret={data['ret']}"}
                    if data.get("errcode") is not None and data.get("errcode") == -14:
                        return {"ok": False, "error": "iLink session expired (errcode=-14)"}
                except json.JSONDecodeError:
                    pass
                return {"ok": True, "pushed_to_weixin": True}
            else:
                return {"ok": False, "error": f"iLink API HTTP {resp.status_code}", "detail": resp.text[:200]}
    except Exception as e:
        return {"ok": False, "error": str(e)}

# ══════════════════════════════════════════════
#  iLink Bot 长轮询 Background Task
# ══════════════════════════════════════════════

async def _ilink_poll_loop():
    """iLink Bot 长轮询循环：接收微信 inbound 消息，转发给 Hermes AI，回复推回微信"""
    _ilink_state["running"] = True
    print("[ilink poll] Starting long-poll loop...")
    base_url = _ilink_state.get("base_url", ILINK_BASE_URL)
    _poll_iteration = 0  # 轮询计数器，方便追踪

    while _ilink_state["running"]:
        _poll_iteration += 1
        try:
            payload = {
                "base_info": {"channel_version": "1.0.0"},
                "get_updates_buf": _ilink_state.get("get_updates_buf", ""),
            }
            async with httpx.AsyncClient(timeout=40.0) as client:
                resp = await client.post(f"{base_url}/ilink/bot/getupdates", json=payload, headers=_ilink_headers(), timeout=35)

            if resp.status_code != 200:
                print(f"[ilink poll #{_poll_iteration}] getupdates HTTP {resp.status_code}, retry in 5s...")
                await asyncio.sleep(5)
                continue

            data = resp.json()
            ret = data.get("ret")
            if ret == -14:
                print("[ilink poll] Session expired (errcode=-14), need re-login")
                _ilink_state["running"] = False
                break

            new_buf = data.get("get_updates_buf", "")
            _ilink_state["get_updates_buf"] = new_buf
            # ★ 每次更新 buf 后持久化
            _save_ilink_state()

            msgs = data.get("msgs", []) or []
            print(f"[ilink poll #{_poll_iteration}] got {len(msgs)} msgs, buf_len={len(new_buf)}")

            for idx, msg in enumerate(msgs):
                from_user = msg.get("from_user_id", "")
                ctx_token = msg.get("context_token", "")
                msg_type = msg.get("message_type", 0)
                msg_state = msg.get("message_state", 0)
                client_msg_id = msg.get("client_id", "")
                content = ""
                items = msg.get("item_list", [])
                if items and items[0].get("type") == 1:
                    content = items[0].get("text_item", {}).get("text", "")

                # ★ 日志：打印每条 msg 的关键字段
                print(f"[ilink poll #{_poll_iteration}] msg[{idx}]: type={msg_type} state={msg_state} from={from_user} client_id={client_msg_id} content={content[:40]}")

                # 更新 context_token（per user）并持久化
                if ctx_token and from_user:
                    _ilink_state["context_tokens"][from_user] = ctx_token
                    _save_ilink_state()

                # ★ 基于 client_id 去重（最可靠的去重方式）
                if client_msg_id and client_msg_id in _ilink_processed_client_ids:
                    print(f"[ilink poll #{_poll_iteration}] Skipping already-processed client_id={client_msg_id}")
                    continue

                # 只处理用户消息（type=1 表示 inbound）
                if msg_type == 1 and content:
                    # ★ 记录 client_id 已处理
                    if client_msg_id:
                        _ilink_processed_client_ids.add(client_msg_id)

                    print(f"[ilink poll #{_poll_iteration}] ★ NEW inbound from {from_user}: {content[:50]}")
                    # ★ 存储用户消息
                    _add_ilink_message("user", content, from_user=from_user)
                    # ★ 转发给 Hermes AI，获取回复后通过 iLink sendmessage 推回微信
                    try:
                        print(f"[ilink poll #{_poll_iteration}] Calling Hermes AI...")
                        async with httpx.AsyncClient(timeout=120.0) as ai_client:
                            ai_resp = await ai_client.post(
                                f"{HERMES_ILINK}/v1/chat/completions",
                                json={
                                    "model": "hermes-agent",
                                    "messages": [{"role": "user", "content": content}],
                                    "stream": False,
                                },
                                headers={
                                    "Content-Type": "application/json",
                                    "Authorization": f"Bearer {HERMES_API_KEY}",
                                },
                            )
                        print(f"[ilink poll #{_poll_iteration}] Hermes AI status={ai_resp.status_code}")
                        if ai_resp.status_code == 200:
                            ai_data = ai_resp.json()
                            choices = ai_data.get("choices", [])
                            print(f"[ilink poll #{_poll_iteration}] Hermes AI choices={len(choices)} finish_reason={choices[0].get('finish_reason') if choices else 'N/A'}")
                            ai_reply = choices[0].get("message", {}).get("content", "") if choices else ""
                            if ai_reply:
                                # ★ 存储 AI 回复（Hermes 已配置 Weixin 平台，会自动推送到微信，
                                #   后端无需再手动调用 _ilink_send_message，避免重复回复）
                                _add_ilink_message("assistant", ai_reply, from_user=from_user)
                                print(f"[ilink poll #{_poll_iteration}] Hermes AI reply stored (Weixin outbound handled by Hermes gateway)")
                            else:
                                print(f"[ilink poll #{_poll_iteration}] Hermes AI returned empty content")
                        else:
                            print(f"[ilink poll #{_poll_iteration}] Hermes AI error: {ai_resp.status_code} body={ai_resp.text[:200]}")
                    except Exception as e:
                        print(f"[ilink poll #{_poll_iteration}] AI request error: {e}")
                elif msg_type == 2:
                    # outbound 确认消息（我们的回复回声），跳过
                    print(f"[ilink poll #{_poll_iteration}] Skipping outbound echo: client_id={client_msg_id}")
                else:
                    print(f"[ilink poll #{_poll_iteration}] Skipping non-text or system msg: type={msg_type}")

        except httpx.TimeoutException:
            # 长轮询超时是正常的（35秒无新消息）
            continue
        except Exception as e:
            print(f"[ilink poll #{_poll_iteration}] Error: {e}, retry in 5s...")
            await asyncio.sleep(5)

    _ilink_state["running"] = False
    print("[ilink poll] Loop stopped.")


def start_ilink_poll():
    """启动 iLink 长轮询（替代 Hermes weixin adapter）"""
    if _ilink_state.get("running") or _ilink_state.get("poll_task"):
        return False
    _init_ilink_state_from_hermes()
    if not _ilink_state.get("bot_token"):
        print("[ilink] No bot_token, cannot start poll")
        return False
    loop = asyncio.get_running_loop()
    _ilink_state["poll_task"] = loop.create_task(_ilink_poll_loop())
    return True


def stop_ilink_poll():
    """停止 iLink 长轮询"""
    _ilink_state["running"] = False
    if _ilink_state.get("poll_task"):
        _ilink_state["poll_task"].cancel()
        _ilink_state["poll_task"] = None
    return True


@router.post("/api/wechat/ilink/start")
async def ilink_start():
    """启动自建 iLink Bot 长轮询（替代 Hermes weixin adapter）"""
    ok = start_ilink_poll()
    return {"ok": ok, "running": _ilink_state["running"], "bot_id": _ilink_state.get("bot_id", "")}


@router.post("/api/wechat/ilink/stop")
async def ilink_stop():
    """停止自建 iLink Bot 长轮询"""
    ok = stop_ilink_poll()
    return {"ok": ok, "running": _ilink_state["running"]}


@router.get("/api/wechat/ilink/status")
async def ilink_status():
    """查询 iLink Bot 长轮询状态"""
    return {
        "running": _ilink_state["running"],
        "bot_id": _ilink_state.get("bot_id", ""),
        "user_id": _ilink_state.get("user_id", ""),
        "has_context_token": bool(_ilink_state.get("context_tokens")),
    }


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

@router.get("/api/wechat/sessions")
async def wechat_sessions():
    """返回自建 iLink 长轮询的微信会话列表（与 Hermes session 格式兼容）

    Hermes Dashboard 中 weixin 已 disconnected，前端需要从自建接口获取微信会话。
    返回格式与 Hermes /api/hermes/dashboard/sessions 一致，便于前端统一处理。
    """
    user_id = _ilink_state.get("user_id", "")
    if not user_id:
        return {"sessions": [], "weixin_connected": False}

    # 计算数字时间戳
    last_ts = _ilink_messages[-1].get("timestamp", "") if _ilink_messages else ""
    last_active_num = 0
    if last_ts:
        try:
            last_active_num = datetime.datetime.fromisoformat(last_ts).timestamp()
        except Exception:
            pass

    # 构造与 Hermes session 格式兼容的微信会话
    session = {
        "id": user_id,
        "source": "weixin",
        "platform": "wechat",
        "title": "微信会话",
        "preview": _ilink_messages[-1]["content"][:40] if _ilink_messages else "",
        "message_count": len(_ilink_messages),
        "updated_at": last_ts,
        "last_active": last_active_num,
        "created_at": _ilink_messages[0].get("timestamp", "") if _ilink_messages else None,
        "is_live": True,
    }
    return {
        "sessions": [session],
        "weixin_connected": _ilink_state.get("running", False),
        "ilink_poll_running": _ilink_state.get("running", False),
    }


@router.get("/api/wechat/sync-messages")
async def wechat_sync_messages(since: float = 0, limit: int = 50):
    """从自建 iLink 消息存储拉取微信会话的最新消息

    Hermes weixin adapter 已禁用（disconnected），不再有 weixin 会话数据。
    自建 iLink 长轮询的消息存储在本地 ilink_messages.json 文件中。
    """
    try:
        # 从自建消息存储读取
        all_messages = _ilink_messages.copy()

        # 按时间过滤
        if since > 0:
            filtered = []
            for m in all_messages:
                ts = m.get("timestamp", "")
                if ts:
                    try:
                        m_ts = datetime.datetime.fromisoformat(ts).timestamp()
                        if m_ts <= since:
                            continue
                    except Exception:
                        pass
                filtered.append(m)
            all_messages = filtered

        # 按时间排序，限制数量
        all_messages.sort(key=lambda x: x.get("timestamp", "") or "")
        has_more = len(all_messages) > limit
        result_messages = all_messages[-limit:] if has_more else all_messages

        # ★ 为每条消息添加数字时间戳 ts_num（方便前端增量同步）
        for m in result_messages:
            ts = m.get("timestamp", "")
            if ts:
                try:
                    m["ts_num"] = datetime.datetime.fromisoformat(ts).timestamp()
                except Exception:
                    m["ts_num"] = 0
            else:
                m["ts_num"] = 0

        # 构造虚拟会话（用于前端显示）
        wx_session = {
            "id": _ilink_state.get("user_id", ""),
            "source": "weixin",
            "title": "微信对话",
        }

        return {
            "sessions": [wx_session],
            "messages": result_messages,
            "weixin_connected": _ilink_state.get("running", False),
            "has_more": has_more,
            "ilink_poll_running": _ilink_state.get("running", False),
        }
    except Exception as e:
        print(f"[wechat sync-messages error] {e}")
        return {"sessions": [], "messages": [], "weixin_connected": False, "has_more": False}


@router.post("/api/wechat/chat-to-weixin")
async def wechat_chat_to_weixin(body: dict):
    """通过 Hermes Agent 发送聊天消息到微信会话，让 Hermes 自动把 AI 回复推回微信

    策略：通过 Hermes /v1/chat/completions API 发消息并指定微信会话的 conversation ID。
    Hermes 的 weixin 平台只会对 inbound 触发的回复做 outbound 路由，
    但指定微信会话的 conversation 后，Hermes 会将回复写入该会话，
    weixin adapter 在下次 outbound 时会将消息推送到微信用户。
    """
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
                f"{HERMES_BASE}/v1/chat/completions",
                json=payload,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {HERMES_API_KEY}",
                },
            )
            if resp.status_code != 200:
                return {
                    "ok": False,
                    "reply": f"请求失败: {resp.status_code}",
                    "session_id": session_id or "",
                    "pushed_to_weixin": False,
                    "error": resp.text[:200],
                }

            data = resp.json()
            reply = data.get("choices", [{}])[0].get("message", {}).get("content", "")

            # ★ 推送到微信：通过 iLink Bot API 发送 AI 回复
            #    注意：iLink context_token 具有单次有效性，Hermes 的 weixin outbound
            #    会先消费它，所以此处推送可能静默失败。推送失败不影响网页端显示。
            push_result = await _ilink_send_message(reply)
            pushed = push_result.get("ok", False)

            return {
                "ok": True,
                "reply": reply,
                "session_id": session_id or "",
                "pushed_to_weixin": pushed,
                "push_note": "AI 回复已推送到微信用户" if pushed else "网页端显示正常，微信推送可能延迟或需要微信端发一条消息激活",
            }
    except Exception as e:
        return {
            "ok": False,
            "reply": "",
            "session_id": session_id or "",
            "pushed_to_weixin": False,
            "error": str(e),
        }


@router.post("/api/wechat/send")
async def wechat_direct_send(body: dict):
    """直接通过 iLink Bot API 向微信用户发送文本消息（网页端 AI 回复推送到微信）

    自建 iLink 长轮询独占 context_token，推送可靠。
    """
    text = body.get("text", body.get("message", ""))
    if not text:
        return {"ok": False, "error": "text 或 message 不能为空"}
    result = await _ilink_send_message(text)
    # ★ 不再存储推送的 AI 回复到 _ilink_messages
    #    网页端的 AI 回复已由前端本地状态管理（onDone 追加），
    #    若再存入同步库会导致前端 sync 轮询拉回同一条消息（ID 不同，去重失败），
    #    造成网页端 AI 回复重复显示。
    return result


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


