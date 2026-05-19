from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request, WebSocket, WebSocketDisconnect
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
import time
import random


def _wsl_hermes(cmd: str, timeout: int = 15) -> subprocess.CompletedProcess:
    """在当前环境执行 Hermes 命令（自动处理 WSL/Linux 差异）"""
    return run_cmd(
        ["wsl", "--", "bash", "-c", f"{HERMES_BIN} {cmd}"],
        timeout=timeout,
    )


# user_id -> hermes profile name（运行时映射，由 auth.login 填充）
_user_profile_map: dict = {}


def set_user_profile(user_id: str, profile: str) -> None:
    """注册用户到 Hermes profile 的映射，供 auth.login 调用。"""
    if user_id and profile:
        _user_profile_map[user_id] = profile
        print(f"[wechat] set_user_profile: {user_id} -> {profile}")


def _get_hermes_profile() -> str:
    """根据当前活跃用户获取 Hermes profile 名称

    策略：
    1. 优先查 _user_profile_map（auth.login 成功后写入）
    2. 否则用户 ID 本身即为 profile 名
    """
    mapped = _user_profile_map.get(_active_user_id)
    if mapped:
        return mapped
    # 没有显式映射时，用户 ID 本身即为 profile 名
    return _active_user_id


def _kill_hermes_web_server() -> None:
    """杀掉占用 8642 的 hermes_cli.web_server 进程（为 api_server 让位）。

    Hermes dashboard 启动时会自启 web_server 占用 8642，
    导致 gateway 里的 api_server 启动时端口被抢 → V-Staff /api/hermes/* 失败。
    启动或重启 gateway 前必须清掉它。
    """
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             "pkill -f 'hermes_cli.web_server' 2>/dev/null; "
             "pkill -f 'web_server.*start_server' 2>/dev/null; "
             "sleep 1; echo killed"],
            capture_output=True, text=True, timeout=10,
        )
    except Exception as e:
        print(f"[gateway] kill web_server failed: {e}")


def inject_profile_env(profile: str) -> None:
    """向 ~/.hermes/profiles/<profile>/.env 注入必需的公共变量。

    新建 profile（含 clone）默认不含以下 secret，需要手动填充：
      - GATEWAY_ALLOW_ALL_USERS=true   避免 gateway 启动报 deny all users
      - API_SERVER_ENABLED=true        开启 OpenAI 兼容 api_server 平台
      - API_SERVER_PORT=8642           V-Staff HERMES_BASE 端口
      - API_SERVER_HOST=127.0.0.1
      - API_SERVER_KEY=hermes-local-key  与 V-Staff HERMES_API_KEY 一致
    """
    if not profile:
        return
    env_path = f"$HOME/.hermes/profiles/{profile}/.env"
    keys_to_remove = (
        "GATEWAY_ALLOW_ALL_USERS",
        "API_SERVER_ENABLED",
        "API_SERVER_PORT",
        "API_SERVER_HOST",
        "API_SERVER_KEY",
    )
    sed_expr = "; ".join(f"/^{k}=/d" for k in keys_to_remove)
    new_lines = (
        "GATEWAY_ALLOW_ALL_USERS=true\n"
        "API_SERVER_ENABLED=true\n"
        "API_SERVER_PORT=8642\n"
        "API_SERVER_HOST=127.0.0.1\n"
        "API_SERVER_KEY=hermes-local-key\n"
    )
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"mkdir -p $HOME/.hermes/profiles/{profile} && "
             f"touch {env_path} && "
             f"sed -i '{sed_expr}' {env_path} && "
             f"printf '%s' '{new_lines}' >> {env_path}"],
            capture_output=True, text=True, timeout=10,
        )
        print(f"[profile] injected env for profile={profile}")
    except Exception as e:
        print(f"[profile] inject env failed for {profile}: {e}")


def _save_weixin_account_to_wsl(bot_id: str, token: str, base_url: str, user_id: str):
    """保存微信账号到 WSL：
    1) ~/.hermes/weixin/accounts/{bot_id}.json
    2) ~/.hermes/profiles/{profile}/.env 环境变量（★ 之前写全局 .env 但 profile 模式下不生效）
    与 Hermes _setup_weixin() 的保存逻辑一致，确保 hermes gateway run --profile {profile} 能正确连接。
    """
    if not bot_id:
        return

    # 1) 保存账号 JSON 文件
    account_data = {
        "account_id": bot_id,
        "bot_id": bot_id,
        "token": token,
        "base_url": base_url,
        "user_id": user_id,
    }
    try:
        account_json = json.dumps(account_data, ensure_ascii=False, indent=2).replace("'", "'\\''")
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"mkdir -p ~/.hermes/weixin/accounts && cat > ~/.hermes/weixin/accounts/{bot_id}.json << 'HERMES_EOF'\n{account_json}\nHERMES_EOF"],
            capture_output=True, text=True, timeout=10,
        )
        print(f"[weixin] Saved account to WSL: {bot_id}.json")
    except Exception as e:
        print(f"[weixin] Failed to save account to WSL: {e}")

    # 2) 替换 profile .env 中的 WEIXIN 配置（★ 关键：用 sed 删除旧行再追加，避免重复）
    profile = _get_hermes_profile()
    env_lines = [
        f"WEIXIN_ACCOUNT_ID={bot_id}",
        f"WEIXIN_TOKEN={token}",
    ]
    if base_url:
        env_lines.append(f"WEIXIN_BASE_URL={base_url}")
    env_lines.append("WEIXIN_CDN_BASE_URL=https://novac2c.cdn.weixin.qq.com/c2c")
    env_lines.append("WEIXIN_DM_POLICY=open")
    env_lines.append("WEIXIN_ALLOW_ALL_USERS=true")
    env_lines.append("WEIXIN_ALLOWED_USERS=")
    # ★ Hermes 新版要求 gateway 级别白名单开关，否则启动日志报
    #   "No user allowlists configured. All unauthorized users will be denied"
    env_lines.append("GATEWAY_ALLOW_ALL_USERS=true")
    env_content = "\n".join(env_lines)
    try:
        # ★ 先用 sed 删除旧的 WEIXIN_ 行（避免追加导致重复）
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"sed -i '/^WEIXIN_ACCOUNT_ID=/d; /^WEIXIN_TOKEN=/d; /^WEIXIN_BASE_URL=/d; /^WEIXIN_CDN_BASE_URL=/d; /^WEIXIN_DM_POLICY=/d; /^WEIXIN_ALLOW_ALL_USERS=/d; /^WEIXIN_ALLOWED_USERS=/d; /^GATEWAY_ALLOW_ALL_USERS=/d' ~/.hermes/profiles/{profile}/.env"],
            capture_output=True, text=True, timeout=10,
        )
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"cat >> ~/.hermes/profiles/{profile}/.env << 'HERMES_ENV_EOF'\n{env_content}\nHERMES_ENV_EOF"],
            capture_output=True, text=True, timeout=10,
        )
        print(f"[weixin] Replaced WEIXIN env vars in ~/.hermes/profiles/{profile}/.env")
    except Exception as e:
        print(f"[weixin] Failed to update profile .env: {e}")


def _restart_hermes_gateway(profile: str = None):
    """重启 Hermes gateway run（使微信配置生效）

    ★ 使用 --profile 参数确保读取正确的 profile .env
    ★ 使用 nohup + setsid 后台启动；tmux 在某些 WSL/headless 环境下静默失败
    ★ 重启前先清掉 web_server，避免抢占 8642 导致 api_server 启不来
    """
    if not profile:
        profile = _get_hermes_profile()

    # ★ 先清掉占 8642 的 web_server，让 api_server 能启动
    _kill_hermes_web_server()

    log_file = f"/tmp/hermes_gw_{profile}.log"

    # 1. 杀掉所有现有 hermes gateway 进程
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"tmux kill-session -t hermes_{profile} 2>/dev/null; "
             "tmux kill-session -t hermes_default 2>/dev/null; "
             "pkill -f 'hermes.*gateway run' 2>/dev/null; "
             "pkill -f 'hermes_cli.main.*gateway' 2>/dev/null; "
             "sleep 1; echo 'killed'"],
            capture_output=True, text=True, timeout=15,
        )
    except Exception as e:
        print(f"[gateway] Kill existing failed: {e}")

    # 2. nohup + setsid 后台启动
    start_cmd = (
        f"cd $HOME && "
        f"nohup setsid {HERMES_PYTHON} -m hermes_cli.main "
        f"--profile {profile} gateway run --replace "
        f"> {log_file} 2>&1 < /dev/null & "
        f"echo started_pid=$!"
    )
    try:
        r = run_cmd(
            ["wsl", "--", "bash", "-c", start_cmd],
            capture_output=True, text=True, timeout=15,
        )
        print(f"[gateway] Started hermes gateway --profile {profile}: {r.stdout.strip()}")
    except Exception as e:
        print(f"[gateway] Start failed: {e}")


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

# ══════════════════════════════════════════════
#  iLink Bot 状态 — 按用户隔离
# ══════════════════════════════════════════════

# 当前活跃用户 ID
_active_user_id: str = "anonymous"

# 每个用户的 iLink 状态（内存缓存）
_user_ilink_states: Dict[str, Dict[str, Any]] = {}

# 每个用户的微信消息存储（内存缓存）
_user_ilink_messages: Dict[str, List[Dict[str, Any]]] = {}

# 每个用户的已处理消息 client_id 集合（内存缓存）
_user_processed_ids: Dict[str, set] = {}

# 当前活跃用户的全局变量（切换用户时更新）
_ilink_state: Dict[str, Any] = {
    "bot_token": "",
    "user_id": "",
    "bot_id": "",
    "base_url": ILINK_BASE_URL,
    "context_tokens": {},
    "get_updates_buf": "",
    "running": False,
    "poll_task": None,
}
_ilink_messages: List[Dict[str, Any]] = []
_ilink_processed_client_ids: set = set()


def _state_file(user_id: str) -> Path:
    return Path(__file__).parent.parent / "data" / f"ilink_state.{user_id}.json"


def _messages_file(user_id: str) -> Path:
    return Path(__file__).parent.parent / "data" / f"ilink_messages.{user_id}.json"


def _save_user_state(user_id: str):
    """持久化指定用户的 iLink 状态（含凭证，刷新/重启后不丢失）"""
    state = _user_ilink_states.get(user_id)
    if not state:
        return
    _state_file(user_id).parent.mkdir(parents=True, exist_ok=True)
    save_data = {
        "bot_token": state.get("bot_token", ""),
        "bot_id": state.get("bot_id", ""),
        "base_url": state.get("base_url", ILINK_BASE_URL),
        "user_id": state.get("user_id", ""),
        "running": state.get("running", False),
        "get_updates_buf": state.get("get_updates_buf", ""),
        "context_tokens": state.get("context_tokens", {}),
        "bound_at": state.get("bound_at", 0),
    }
    with open(_state_file(user_id), "w", encoding="utf-8") as f:
        json.dump(save_data, f, ensure_ascii=False)


def _load_user_state(user_id: str):
    """加载指定用户的 iLink 状态到内存（含凭证，刷新/重启后恢复）"""
    file = _state_file(user_id)
    if file.exists():
        try:
            with open(file, "r", encoding="utf-8") as f:
                data = json.load(f)
            _user_ilink_states[user_id] = {
                "bot_token": data.get("bot_token", ""),
                "bot_id": data.get("bot_id", ""),
                "base_url": data.get("base_url", ILINK_BASE_URL),
                "user_id": data.get("user_id", ""),
                "running": data.get("running", False),
                "context_tokens": data.get("context_tokens", {}),
                "get_updates_buf": data.get("get_updates_buf", ""),
                "bound_at": float(data.get("bound_at", 0) or 0),
                "poll_task": None,
            }
            print(f"[ilink] Loaded state for user={user_id}, bot_id={data.get('bot_id', '')}")
        except Exception as e:
            print(f"[ilink] Failed to load state for {user_id}: {e}")
            _user_ilink_states[user_id] = {
                "bot_token": "", "bot_id": "", "base_url": ILINK_BASE_URL,
                "user_id": "", "running": False, "context_tokens": {},
                "get_updates_buf": "", "poll_task": None,
            }
    else:
        # 初始化空状态
        _user_ilink_states[user_id] = {
            "bot_token": "", "user_id": "", "bot_id": "",
            "base_url": ILINK_BASE_URL, "context_tokens": {},
            "get_updates_buf": "", "running": False, "poll_task": None,
        }


def _save_user_messages(user_id: str):
    """持久化指定用户的微信消息"""
    msgs = _user_ilink_messages.get(user_id, [])
    if not msgs:
        return
    _messages_file(user_id).parent.mkdir(parents=True, exist_ok=True)
    with open(_messages_file(user_id), "w", encoding="utf-8") as f:
        json.dump(msgs[-500:], f, ensure_ascii=False)


def _load_user_messages(user_id: str):
    """加载指定用户的微信消息到内存"""
    file = _messages_file(user_id)
    if file.exists():
        try:
            with open(file, "r", encoding="utf-8") as f:
                _user_ilink_messages[user_id] = json.load(f)
            print(f"[ilink] Loaded messages for user={user_id}: {len(_user_ilink_messages[user_id])}")
        except Exception as e:
            print(f"[ilink] Failed to load messages for {user_id}: {e}")
            _user_ilink_messages[user_id] = []
    else:
        _user_ilink_messages[user_id] = []


def _sync_globals_to_user(user_id: str):
    """将全局变量同步到指定用户的内存缓存"""
    global _ilink_state, _ilink_messages, _ilink_processed_client_ids
    _user_ilink_states[user_id] = _ilink_state.copy()
    _user_ilink_messages[user_id] = _ilink_messages.copy()
    _user_processed_ids[user_id] = _ilink_processed_client_ids.copy()


def _sync_user_to_globals(user_id: str):
    """将指定用户的内存缓存同步到全局变量"""
    global _ilink_state, _ilink_messages, _ilink_processed_client_ids
    _ilink_state = _user_ilink_states.get(user_id, {
        "bot_token": "", "user_id": "", "bot_id": "",
        "base_url": ILINK_BASE_URL, "context_tokens": {},
        "get_updates_buf": "", "running": False, "poll_task": None,
    }).copy()
    _ilink_messages = (_user_ilink_messages.get(user_id, []) or []).copy()
    _ilink_processed_client_ids = (_user_processed_ids.get(user_id, set()) or set()).copy()


def switch_user(user_id: str):
    """切换当前活跃用户，保存旧用户状态并加载新用户状态
    
    ★ 每个用户的微信状态独立隔离：
    - 用户 A 扫码连接微信后，凭证只存入 A 的状态文件
    - 切换到用户 B 时，B 不会继承 A 的微信连接
    - B 需要自己扫码才能连接微信
    """
    global _active_user_id
    if _active_user_id == user_id:
        return
    
    print(f"[ilink] Switching user: {_active_user_id} -> {user_id}")
    
    # 保存当前用户状态
    _sync_globals_to_user(_active_user_id)
    _save_user_state(_active_user_id)
    _save_user_messages(_active_user_id)
    
    # 停止当前轮询
    stop_ilink_poll()
    
    # 切换用户
    _active_user_id = user_id
    
    # 加载新用户状态（只从该用户自己的状态文件读取）
    _load_user_state(user_id)
    _load_user_messages(user_id)
    _sync_user_to_globals(user_id)

    # ★ 始终切换 active_profile + 重启 gateway，确保 hermes_chat 走对 profile
    profile = _get_hermes_profile()
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"mkdir -p $HOME/.hermes && echo '{profile}' > $HOME/.hermes/active_profile"],
            capture_output=True, timeout=5,
        )
    except Exception:
        pass
    try:
        _restart_hermes_gateway(profile)
        print(f"[ilink] Restarted gateway for profile={profile}")
    except Exception as e:
        print(f"[ilink] Gateway restart failed: {e}")

    # 如果新用户已绑定微信，启动轮询
    if _ilink_state.get("bot_token"):
        start_ilink_poll()
        print(f"[ilink] Started poll for user={user_id}")
    else:
        print(f"[ilink] No bot_token for user={user_id}, poll not started")


def _save_ilink_state():
    """持久化当前活跃用户的 iLink 状态到本地文件"""
    _save_user_state(_active_user_id)


def _load_ilink_state():
    """从本地文件加载当前活跃用户的 iLink 状态"""
    _load_user_state(_active_user_id)
    _sync_user_to_globals(_active_user_id)


def _save_ilink_messages():
    """持久化当前活跃用户的微信消息到本地文件"""
    _save_user_messages(_active_user_id)


def _load_ilink_messages():
    """从本地文件加载当前活跃用户的微信消息"""
    _load_user_messages(_active_user_id)
    _sync_user_to_globals(_active_user_id)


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


def _get_wsl_accounts_dir() -> str:
    """返回 WSL 中 weixin accounts 目录的完整路径（支持 profile 隔离）"""
    profile = _get_hermes_profile()
    if profile:
        return f"$HOME/.hermes/profiles/{profile}/weixin/accounts"
    return "$HOME/.hermes/weixin/accounts"


def _parse_iso_ts(ts) -> float:
    """把 ISO 字符串 / 数字时间戳转为 unix 秒；失败返回 0"""
    if not ts:
        return 0.0
    if isinstance(ts, (int, float)):
        return float(ts)
    try:
        return datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


async def _get_weixin_messages_from_dashboard() -> List[Dict[str, Any]]:
    """从 Hermes Dashboard API 拉取微信会话消息
    
    Hermes gateway 独占 iLink getUpdates，自建 _ilink_poll_loop 无法获取消息。
    改为从 Dashboard API 读取 Hermes 已处理的微信会话消息。
    """
    messages = []
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # 1. 获取所有会话
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            if resp.status_code != 200:
                print(f"[wechat dashboard] Sessions API HTTP {resp.status_code}")
                return messages
            
            sessions_data = resp.json()
            sessions = sessions_data.get("sessions", [])
            
            # 2. 查找 weixin 相关会话（多种匹配策略）
            weixin_sessions = []
            for s in sessions:
                platform = str(s.get("platform") or "").lower()
                source = str(s.get("source") or "").lower()
                sid = str(s.get("id") or "").lower()
                title = str(s.get("title") or "").lower()
                if any(k in v for k in ["weixin", "wechat", "微信"] for v in [platform, source, sid, title]):
                    weixin_sessions.append(s)

            # ★ 按扫码绑定时刻过滤：重新扫码后的新 bot 不应看到历史 session
            bound_at = float(_ilink_state.get("bound_at") or 0)
            if bound_at > 0:
                before = len(weixin_sessions)
                weixin_sessions = [
                    s for s in weixin_sessions
                    if float(s.get("last_active") or 0) >= bound_at
                    or _parse_iso_ts(s.get("created_at")) >= bound_at
                ]
                print(f"[wechat dashboard] bound_at={bound_at} filtered {before}->{len(weixin_sessions)}")
            
            if not weixin_sessions:
                print(f"[wechat dashboard] No weixin sessions in {len(sessions)} sessions")
                # 调试：打印前几个 session
                for s in sessions[:5]:
                    print(f"  session: id={s.get('id')} platform={s.get('platform')} source={s.get('source')} title={str(s.get('title',''))[:40]}")
                return messages
            
            print(f"[wechat dashboard] Found {len(weixin_sessions)} weixin sessions")
            
            # 3. 按最后活跃时间排序
            weixin_sessions.sort(key=lambda s: s.get("last_active", 0) or 0, reverse=True)
            
            # 4. 获取最新会话的消息
            for session in weixin_sessions[:3]:
                session_id = session.get("id", "")
                try:
                    msg_resp = await client.get(
                        f"{HERMES_DASHBOARD}/api/sessions/{session_id}/messages",
                        timeout=10.0,
                    )
                    if msg_resp.status_code != 200:
                        continue
                    
                    msg_data = msg_resp.json()
                    raw_messages = msg_data.get("messages", [])
                    
                    for m in raw_messages:
                        role = m.get("role", "")
                        content = m.get("content", "")
                        
                        # 只保留 user 和 assistant 消息
                        if role not in ("user", "assistant"):
                            continue
                        # 跳过空内容
                        if not content or not isinstance(content, str):
                            continue
                        # 跳过 JSON 格式的内部消息（工具调用结果等）
                        stripped = content.strip()
                        if stripped.startswith("{") and stripped.endswith("}"):
                            try:
                                json.loads(stripped)
                                continue
                            except:
                                pass
                        
                        # 转换时间戳为 ISO 格式
                        ts = m.get("timestamp", "")
                        if ts and isinstance(ts, (int, float)):
                            ts = datetime.datetime.fromtimestamp(ts).isoformat()
                        
                        messages.append({
                            "id": f"{session_id}:{m.get('id', uuid.uuid4())}",
                            "role": role,
                            "content": content,
                            "from_user_id": "",
                            "session_id": session_id,
                            "timestamp": ts or "",
                        })
                except Exception as e:
                    print(f"[wechat dashboard] Error reading session {session_id}: {e}")
                    continue
            
            print(f"[wechat dashboard] Returning {len(messages)} weixin messages")
    except httpx.ConnectError:
        print("[wechat dashboard] Dashboard API 不可用（连接被拒绝）")
    except Exception as e:
        print(f"[wechat dashboard] Error: {e}")
    
    return messages


# 从 Hermes 的 weixin accounts 文件初始化 iLink 状态
def _init_ilink_state_from_hermes():
    """启动时从本地持久化文件恢复状态，再用 WSL ~/.hermes/weixin/accounts/ 凭证补充。
    顺序：先加载磁盘缓存（含凭证） → 如果磁盘无凭证则从 WSL 读取 → 保存
    """
    try:
        # 1. 先加载本地持久化状态（现在含凭证，刷新后不丢失）
        _load_ilink_state()
        _load_ilink_messages()

        # 2. 如果本地已有凭证，直接使用（不覆盖）
        if _ilink_state.get("bot_token"):
            print(f"[ilink] Using cached credentials: bot_id={_ilink_state['bot_id']}")
        else:
            # 3. 本地无凭证 → 尝试从 WSL ~/.hermes/profiles/{profile}/.env 读取
            profile = _get_hermes_profile()
            env_path = f"$HOME/.hermes/profiles/{profile}/.env" if profile else "$HOME/.hermes/.env"
            try:
                r_env = run_cmd(
                    ["wsl", "--", "bash", "-c", f"cat {env_path}"],
                    capture_output=True, text=True, timeout=5,
                )
                env_vars = {}
                for line in r_env.stdout.splitlines():
                    line = line.strip()
                    if line.startswith("#") or "=" not in line:
                        continue
                    k, _, v = line.partition("=")
                    if k.startswith("#"):
                        continue
                    env_vars[k.strip()] = v.strip()
                token_val = env_vars.get("WEIXIN_TOKEN", "")
                account_id = env_vars.get("WEIXIN_ACCOUNT_ID", "")
                base_url_val = env_vars.get("WEIXIN_BASE_URL", ILINK_BASE_URL)
                home_channel = env_vars.get("WEIXIN_HOME_CHANNEL", "")
                if token_val:
                    _ilink_state["bot_token"] = token_val
                    _ilink_state["bot_id"] = account_id or (token_val.split(":")[0] if ":" in token_val else "")
                    _ilink_state["base_url"] = base_url_val
                    _ilink_state["user_id"] = home_channel
                    _save_ilink_state()
                    print(f"[ilink] Loaded credentials from .env: bot_id={_ilink_state['bot_id']}")
            except Exception as e:
                print(f"[ilink] Failed to read .env: {e}")

            # 3b. 如果 .env 也没有凭证 → 从 weixin/accounts/ 读取（兼容 iLink API 流程）
            if not _ilink_state.get("bot_token"):
                try:
                    r_ls = run_cmd(
                        ["wsl", "--", "bash", "-c", f"ls {_get_wsl_accounts_dir()}/"],
                        capture_output=True, text=True, timeout=5,
                    )
                    for f in r_ls.stdout.strip().split():
                        if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                            r1 = run_cmd(
                                ["wsl", "--", "bash", "-c", f"cat {_get_wsl_accounts_dir()}/" + f],
                                capture_output=True, text=True, timeout=5,
                            )
                            if r1.stdout.strip():
                                obj = json.loads(r1.stdout.strip())
                                _ilink_state["bot_token"] = obj.get("token", "")
                                _ilink_state["bot_id"] = obj.get("token", "").split(":")[0] if ":" in obj.get("token", "") else obj.get("account_id", "")
                                _ilink_state["base_url"] = obj.get("base_url", ILINK_BASE_URL)
                                _ilink_state["user_id"] = obj.get("user_id", "")
                                _save_ilink_state()
                                print(f"[ilink] Loaded credentials from accounts/: bot_id={_ilink_state['bot_id']}")
                            break
                except Exception:
                    pass

            # 3c. 从 WSL sync 文件读取 get_updates_buf
            if not _ilink_state.get("get_updates_buf"):
                try:
                    r_ls2 = run_cmd(
                        ["wsl", "--", "bash", "-c", f"ls {_get_wsl_accounts_dir()}/"],
                        capture_output=True, text=True, timeout=5,
                    )
                    for f in r_ls2.stdout.strip().split():
                        if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                            sync_json_name = f.replace(".json", ".sync.json")
                            r3 = run_cmd(
                                ["wsl", "--", "bash", "-c", f"cat {_get_wsl_accounts_dir()}/" + sync_json_name],
                                capture_output=True, text=True, timeout=5,
                            )
                            if r3.stdout.strip():
                                sync = json.loads(r3.stdout.strip())
                                _ilink_state["get_updates_buf"] = sync.get("get_updates_buf", "")
                            break
                except Exception:
                    pass

        # 4. 无论本地是否有凭证，都从 WSL context-tokens.json 读取最新的 token（Hermes 可能已更新）
        if not _ilink_state.get("context_tokens"):
            try:
                r_ls3 = run_cmd(
                    ["wsl", "--", "bash", "-c", f"ls {_get_wsl_accounts_dir()}/"],
                    capture_output=True, text=True, timeout=5,
                )
                for f in r_ls3.stdout.strip().split():
                    if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                        ctx_tokens_name = f.replace(".json", ".context-tokens.json")
                        r4 = run_cmd(
                            ["wsl", "--", "bash", "-c", f"cat {_get_wsl_accounts_dir()}/" + ctx_tokens_name],
                            capture_output=True, text=True, timeout=5,
                        )
                        if r4.stdout.strip():
                            ctx_tokens = json.loads(r4.stdout.strip())
                            if ctx_tokens:
                                _ilink_state["context_tokens"] = ctx_tokens
                                _save_ilink_state()
                                print(f"[ilink] Loaded context_tokens from WSL: {list(ctx_tokens.keys())}")
                        break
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


def _refresh_context_token_from_wsl() -> tuple:
    """从 WSL context-tokens.json 读取最新的 context_token（Hermes gateway 每次 sendMessage 后会更新此文件）
    
    返回 (uid, ctx_token) 或 ("", "")。同时更新内存缓存。
    """
    try:
        bot_id = _ilink_state.get("bot_id", "")
        r_ls = run_cmd(
            ["wsl", "--", "bash", "-c", f"ls {_get_wsl_accounts_dir()}/"],
            capture_output=True, text=True, timeout=5,
        )
        candidates = []
        for f in r_ls.stdout.strip().split():
            if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                candidates.append(f)
        # 排序：优先匹配当前 bot_id 的文件
        candidates.sort(key=lambda x: 0 if bot_id and bot_id in x else 1)
        for f in candidates:
            ctx_file = f.replace(".json", ".context-tokens.json")
            r = run_cmd(
                ["wsl", "--", "bash", "-c", f"cat {_get_wsl_accounts_dir()}/" + ctx_file],
                capture_output=True, text=True, timeout=5,
            )
            if r.stdout.strip():
                wsl_ctx = json.loads(r.stdout.strip())
                if isinstance(wsl_ctx, dict) and wsl_ctx:
                    uid, ctx_token = next(iter(wsl_ctx.items()))
                    # 更新内存缓存
                    _ilink_state["context_tokens"][uid] = ctx_token
                    _save_ilink_state()
                    print(f"[ilink] Refreshed context_token from WSL for {uid} (token_len={len(ctx_token)})")
                    return uid, ctx_token
    except Exception as e:
        print(f"[ilink] Failed to refresh context_token from WSL: {e}")
    return "", ""


def _write_context_token_to_wsl(uid: str, ctx_token: str):
    """将新的 context_token 写回 WSL context-tokens.json（让 Hermes gateway 能使用最新 token）"""
    try:
        bot_id = _ilink_state.get("bot_id", "")
        if not bot_id or not uid or not ctx_token:
            return
        accounts_dir = _get_wsl_accounts_dir()
        ctx_file = f"{bot_id}.context-tokens.json"
        # 读取现有文件（可能包含多个用户的 token）
        r = run_cmd(
            ["wsl", "--", "bash", "-c", f"cat {accounts_dir}/{ctx_file}"],
            capture_output=True, text=True, timeout=5,
        )
        existing = {}
        if r.stdout.strip():
            try:
                existing = json.loads(r.stdout.strip())
            except:
                pass
        existing[uid] = ctx_token
        # 写回
        content = json.dumps(existing, ensure_ascii=False).replace("'", "'\\''")
        run_cmd(
            ["wsl", "--", "bash", "-c",
             f"cat > {accounts_dir}/{ctx_file} << 'CTX_EOF'\n{content}\nCTX_EOF"],
            capture_output=True, text=True, timeout=5,
        )
        print(f"[ilink] Wrote context_token to WSL for {uid}")
    except Exception as e:
        print(f"[ilink] Failed to write context_token to WSL: {e}")


async def _ilink_send_message(text: str, context_token: str = None, to_user_id: str = None) -> Dict[str, Any]:
    """通过 iLink Bot API 向微信用户发送文本消息

    ★ context_token 是单次有效的，Hermes gateway 和本后端共享同一套 token。
    发送前强制从 WSL 刷新最新 token，发送后回写 WSL 让 Hermes gateway 能继续使用。
    """
    bot_token = _ilink_state.get("bot_token", "")
    base_url = _ilink_state.get("base_url", ILINK_BASE_URL)

    # 确定目标用户和 token
    ctx_token = context_token or ""
    uid = to_user_id or ""

    # 1. 优先用显式传入的 context_token
    if ctx_token:
        pass  # 已有 token，直接使用
    else:
        # 2. ★ 强制从 WSL 刷新最新 context_token（Hermes gateway 每次 sendMessage 后会更新此文件）
        wsl_uid, wsl_token = _refresh_context_token_from_wsl()
        if wsl_token:
            ctx_token = wsl_token
            uid = wsl_uid
            print(f"[ilink send] Using WSL-refreshed token for {uid}")
        elif to_user_id and to_user_id in _ilink_state.get("context_tokens", {}):
            # 3. 用显式传入的 to_user_id 查找内存中的 token
            ctx_token = _ilink_state["context_tokens"][to_user_id]
            uid = to_user_id
        else:
            # 4. 兜底：遍历 context_tokens 取第一个可用 token
            tokens = _ilink_state.get("context_tokens", {})
            if tokens:
                uid, ctx_token = next(iter(tokens.items()))
                print(f"[ilink send] Using first available token for user={uid}")

    # 5. 最后的兜底：用 HOME_CHANNEL 作为 uid
    if not uid:
        uid = _ilink_state.get("user_id", "")

    print(f"[ilink send] bot_token={'有' if bot_token else '无'} ctx_token={'有' if ctx_token else '无'} uid={uid}")

    if not bot_token or not ctx_token or not uid:
        missing = []
        if not bot_token: missing.append("bot_token")
        if not ctx_token: missing.append("context_token")
        if not uid: missing.append("uid")
        hint = "请先在微信上发一条消息激活会话" if not ctx_token else ""
        return {"ok": False, "error": f"iLink Bot 未登录或 context_token 缺失（缺少: {', '.join(missing)}）{hint}"}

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
                    # ★ 保存 sendMessage 返回的新 context_token（单次有效，必须替换）
                    new_ctx_token = data.get("context_token", "")
                    if new_ctx_token and uid:
                        _ilink_state["context_tokens"][uid] = new_ctx_token
                        _save_ilink_state()
                        # ★ 回写 WSL 文件，让 Hermes gateway 能使用新 token
                        _write_context_token_to_wsl(uid, new_ctx_token)
                        print(f"[ilink send] Updated context_token for {uid} (memory + WSL)");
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

def _build_wechat_system_prompt(user_id: str = "") -> str:
    """为微信 inbound 消息构建包含 skills 的 system prompt

    微信消息通过 iLink 长轮询直达 Hermes，绕过了 hermes_chat 的 _inject_system_prompt，
    因此需要在此单独扫描用户 skills 目录并注入 skills 指令。
    """
    parts = []
    skill_count = 0
    user_root = get_user_skills_root(user_id) if user_id else get_user_skills_root()
    if user_root.exists():
        skill_dirs = sorted([d for d in user_root.iterdir() if d.is_dir()])
        skill_count = len(skill_dirs)
        if skill_dirs:
            parts.append("## 可用 Skills")
            parts.append("你可以根据用户意图自主调用以下 Skill。每个 Skill 的触发词和指令如下：")
            parts.append("")
            for skill_dir in skill_dirs:
                try:
                    meta_path = skill_dir / "meta.json"
                    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
                except Exception:
                    continue
                name = meta.get("name", skill_dir.name)
                trigger = meta.get("trigger", "")
                desc = meta.get("description", "")
                parts.append(f"### Skill：{name}")
                if trigger:
                    parts.append(f"- 触发词：/{trigger}")
                if desc:
                    parts.append(f"- 描述：{desc}")
                skill_md_path = skill_dir / "SKILL.md"
                if skill_md_path.exists():
                    try:
                        skill_md = skill_md_path.read_text(encoding="utf-8")
                        parts.append("- 指令：")
                        parts.append(skill_md)
                    except Exception:
                        pass
                parts.append("")

    if not parts:
        return ""

    prompt = "你是 V-Staffl Studio 的智能助手。\n\n"
    prompt += "\n".join(parts)
    # ★ 强化技能调用：末尾强调，确保微信场景下也不忘
    prompt += (
        "\n\n## ⚠️ 技能调用强制规则（最高优先级）\n"
        "- 在回复任何用户消息之前，必须先扫描上方的「可用 Skills」列表。\n"
        "- 如果用户意图明显匹配某个 Skill 的描述，必须立即按该 Skill 的指令执行，不要忽略。\n"
        "- 回复开头必须明确标注你使用了哪个 Skill，格式：`[调用技能：Skill名称]`\n"
        "- 即使消息来自微信群聊，也必须遵循此规则调用 Skill。\n"
        "- 禁止以「不需要」为由跳过技能调用，除非用户输入与所有 Skill 完全不相关。\n"
    )
    print(f"[wechat] _build_wechat_system_prompt: found {skill_count} skill dirs, prompt len={len(prompt)}")
    return prompt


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
                        # ★ 构建包含 skills 的 system prompt（微信路径绕过 hermes_chat 注入）
                        system_prompt = _build_wechat_system_prompt(from_user)
                        messages = []
                        if system_prompt:
                            messages.append({"role": "system", "content": system_prompt})
                        # ★ 技能提醒：用户消息前插入简短提示，防止网关覆盖 system prompt
                        user_skill_root = get_user_skills_root(from_user)
                        if user_skill_root.exists():
                            skill_dirs = sorted([d for d in user_skill_root.iterdir() if d.is_dir() and (d / "meta.json").exists()])
                            if skill_dirs:
                                try:
                                    names = []
                                    for sd in skill_dirs:
                                        try:
                                            m = json.loads((sd / "meta.json").read_text(encoding="utf-8"))
                                            if m.get("enabled", True):
                                                names.append(m.get("name", sd.name))
                                        except Exception:
                                            pass
                                    if names:
                                        reminder = "⚠️ 当前可用 Skills：" + "、".join(names) + "。如用户意图匹配，必须立即调用！"
                                        messages.append({"role": "system", "content": reminder})
                                except Exception:
                                    pass
                        messages.append({"role": "user", "content": content})
                        async with httpx.AsyncClient(timeout=120.0) as ai_client:
                            ai_resp = await ai_client.post(
                                f"{HERMES_ILINK}/v1/chat/completions",
                                json={
                                    "model": "hermes-agent",
                                    "messages": messages,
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
async def ilink_start(request: Request):
    """启动自建 iLink Bot 长轮询（替代 Hermes weixin adapter）"""
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)
    ok = start_ilink_poll()
    return {"ok": ok, "running": _ilink_state["running"], "bot_id": _ilink_state.get("bot_id", "")}


@router.post("/api/wechat/ilink/stop")
async def ilink_stop(request: Request):
    """停止自建 iLink Bot 长轮询"""
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)
    ok = stop_ilink_poll()
    return {"ok": ok, "running": _ilink_state["running"]}


@router.get("/api/wechat/ilink/status")
async def ilink_status(request: Request):
    """查询 iLink Bot 长轮询状态"""
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)
    return {
        "running": _ilink_state["running"],
        "bot_id": _ilink_state.get("bot_id", ""),
        "user_id": _ilink_state.get("user_id", ""),
        "has_context_token": bool(_ilink_state.get("context_tokens")),
    }


@router.post("/api/wechat/setup/force-stop")
async def wechat_setup_force_stop(request: Request):
    """强制停止残留的 hermes gateway setup 进程
    
    当 WebSocket 异常断开导致「已有 setup 进程在运行」时，调用此接口强制清理。
    """
    global _hermes_setup_process
    killed = False
    if _hermes_setup_process:
        if _hermes_setup_process.poll() is None:
            try:
                _hermes_setup_process.terminate()
                _hermes_setup_process.wait(timeout=3)
                killed = True
            except Exception:
                try:
                    _hermes_setup_process.kill()
                    killed = True
                except Exception:
                    pass
        _hermes_setup_process = None
    return {"ok": True, "killed": killed, "message": "已清理" if killed else "无需清理"}


# ══════════════════════════════════════════════
#  Hermes Gateway Setup — WebSocket 实时终端
# ══════════════════════════════════════════════

# 当前活跃的 setup 进程
_hermes_setup_process: subprocess.Popen | None = None

# 已处理的 QR URL（避免重复抓取）
_fetched_qr_urls: set = set()

# ANSI 转义序列剥离
_ANSI_RE = re.compile(
    r"\x1b\[[0-9;]*[a-zA-Z]"      # CSI 序列 (颜色/光标)
    r"|\x1b\].*?\x07"            # OSC 序列 (标题)
    r"|\x1b\[\?[0-9;]*[hl]"      # DEC 私有模式
    r"|\x1b\[.*?[a-zA-Z]"        # 其他 CSI
    r"|\r"                        # 回车
)

# URL 检测
_URL_RE = re.compile(r'https?://[^\s"\'\]]+')


@router.websocket("/ws/hermes/setup")
async def hermes_setup_ws(websocket: WebSocket):
    """WebSocket 端点：启动 hermes gateway setup，实时流式输出终端内容到前端。

    协议：
      → 前端发送纯文本作为 stdin 输入（如选择序号、回车确认等）
      ← 后端发送 JSON 消息：
          {"type": "output", "data": "终端输出文本"}
          {"type": "exit",   "data": "退出码", "setup_result": {...}}
          {"type": "error",  "data": "错误信息"}
    """
    global _hermes_setup_process

    # ★ 从 query 参数获取用户标识（WebSocket 没有 HTTP headers）
    user_id = websocket.query_params.get("user", "anonymous")
    switch_user(user_id)

    await websocket.accept()

    # 同时只允许一个 setup 进程
    # ★ 先杀掉所有旧的 setup 进程（包括 WebSocket 异常断开导致的孤儿进程）
    try:
        run_cmd(
            ["wsl", "--", "bash", "-c",
             "kill -9 $(pgrep -f 'hermes gateway setup') 2>/dev/null; kill -9 $(pgrep -f 'script -qf /dev/null') 2>/dev/null; echo 'cleaned'"],
            capture_output=True, timeout=5
        )
    except Exception:
        pass
    
    if _hermes_setup_process:
        if _hermes_setup_process.poll() is None:
            try:
                _hermes_setup_process.terminate()
                _hermes_setup_process.wait(timeout=3)
            except Exception:
                try:
                    _hermes_setup_process.kill()
                except Exception:
                    pass
        _hermes_setup_process = None

    # ── 启动 hermes gateway setup ──
    try:
        # ★ 平台适配：Windows 走 wsl；Linux/Ubuntu 原生 bash
        setup_cmd = (
            "script -qf /dev/null -c '"
            f"{HERMES_AGENT_VENV} gateway setup"
            "' 2>&1"
        )
        if PLATFORM_IS_WINDOWS:
            popen_args = ["wsl", "--", "bash", "-c", setup_cmd]
        else:
            popen_args = ["bash", "-c", setup_cmd]

        _hermes_setup_process = subprocess.Popen(
            popen_args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=0,
        )
    except Exception as e:
        await websocket.send_json({"type": "error", "data": f"启动失败: {e}"})
        await websocket.close()
        _hermes_setup_process = None
        return

    loop = asyncio.get_event_loop()
    _fetched_qr_urls.clear()
    
    def _generate_qr_base64(url: str) -> str | None:
        """用 qrcode 库将 URL 生成二维码 PNG，返回 base64 data URL。
        微信二维码页是 JS 渲染的，无法抓取，必须自己生成二维码图片。
        """
        try:
            import qrcode
            from io import BytesIO
            img = qrcode.make(url, box_size=8, border=2)
            buf = BytesIO()
            img.save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            return f"data:image/png;base64,{b64}"
        except Exception as e:
            print(f"[setup] Failed to generate QR for {url}: {e}")
            return None
    
    async def _on_url_detected(url: str):
        """终端输出检测到 URL 时的处理：生成二维码图片推送前端"""
        if url in _fetched_qr_urls:
            return
        _fetched_qr_urls.add(url)
        # 用 qrcode 库自己生成二维码图片（微信 URL 是 JS 渲染的，无法抓取）
        data_url = await loop.run_in_executor(None, _generate_qr_base64, url)
        if data_url:
            try:
                await websocket.send_json({
                    "type": "qrcode_img",
                    "url": url,
                    "src": data_url,
                })
            except Exception:
                pass

    async def _read_output():
        """后台线程读 stdout → 剥离 ANSI → 发 WebSocket"""
        while True:
            try:
                raw = await loop.run_in_executor(
                    None, _hermes_setup_process.stdout.read, 4096
                )
                if not raw:
                    break
                text = raw.decode("utf-8", errors="replace")
                clean = _ANSI_RE.sub("", text)
                if clean.strip():  # 跳过纯 ANSI 控制的空行
                    await websocket.send_json({"type": "output", "data": clean})
                    # ★ 检测 URL → 自己生成二维码图片
                    urls = _URL_RE.findall(clean)
                    for u in urls:
                        asyncio.create_task(_on_url_detected(u))
            except Exception:
                break

        # 进程退出
        exit_code = _hermes_setup_process.wait()
        try:
            if exit_code == 0:
                # ★ setup 成功完成 → 读取新凭证 + 启动 iLink 轮询
                setup_info = await _on_setup_complete()
                await websocket.send_json({
                    "type": "exit",
                    "data": str(exit_code),
                    **({"setup_result": setup_info} if setup_info else {}),
                })
            else:
                # ★ setup 进程退出码非零（如 systemd 启动失败），但凭证可能已就绪
                #    尝试直接以 nohup 方式启动 gateway 并初始化凭证
                print(f"[setup] hermes gateway setup exited with code {exit_code}, trying fallback…")
                setup_info = await _on_setup_complete()
                if setup_info:
                    # 凭证就绪，gateway 已通过 _restart_hermes_gateway 后台启动
                    setup_info["fallback"] = True
                    await websocket.send_json({
                        "type": "exit",
                        "data": "0",
                        "setup_result": setup_info,
                    })
                else:
                    # 确实失败了
                    await websocket.send_json({"type": "exit", "data": str(exit_code)})
        except Exception:
            pass

    async def _recv_input():
        """从前端接收用户输入 → 写入进程 stdin"""
        try:
            while True:
                text = await websocket.receive_text()
                proc = _hermes_setup_process
                if proc and proc.poll() is None:
                    try:
                        proc.stdin.write(text.encode())
                        proc.stdin.flush()
                    except (BrokenPipeError, OSError):
                        break
        except WebSocketDisconnect:
            pass
        except Exception:
            pass

    async def _on_setup_complete() -> dict | None:
        """hermes gateway setup 成功完成后：
        1) 从 WSL ~/.hermes/.env 读取新凭证
        2) 更新 _ilink_state
        3) 启动 iLink 长轮询
        4) 重启 hermes gateway
        返回凭证信息给前端
        """
        try:
            # 1. 从 ~/.hermes/profiles/{profile}/.env 读取凭证（hermes 按 profile 存储）
            bot_token = ""
            bot_id = ""
            base_url = ILINK_BASE_URL
            wx_user_id = ""
            home_channel = ""
            profile = _get_hermes_profile()
            env_path = f"$HOME/.hermes/profiles/{profile}/.env" if profile else "$HOME/.hermes/.env"
            try:
                r_env = run_cmd(
                    ["wsl", "--", "bash", "-c", f"cat {env_path}"],
                    capture_output=True, text=True, timeout=5,
                )
                env_vars = {}
                for line in r_env.stdout.splitlines():
                    line = line.strip()
                    if line.startswith("#") or "=" not in line:
                        continue
                    k, _, v = line.partition("=")
                    # 跳过被注释掉的行
                    if k.startswith("#"):
                        continue
                    env_vars[k.strip()] = v.strip()
                # 只取未被 DISABLED 的凭证
                token_val = env_vars.get("WEIXIN_TOKEN", "")
                account_id = env_vars.get("WEIXIN_ACCOUNT_ID", "")
                base_url = env_vars.get("WEIXIN_BASE_URL", ILINK_BASE_URL)
                wx_user_id = env_vars.get("WEIXIN_HOME_CHANNEL", "")
                home_channel = env_vars.get("WEIXIN_HOME_CHANNEL", "")

                if token_val:
                    bot_token = token_val
                    bot_id = account_id or (token_val.split(":")[0] if ":" in token_val else "")
            except Exception as e:
                print(f"[setup] Failed to read .env: {e}")

            # 2. 如果 .env 没有凭证，尝试从 weixin/accounts/ 读取（兼容 iLink API 流程）
            if not bot_token:
                try:
                    r_ls = run_cmd(
                        ["wsl", "--", "bash", "-c", f"ls {_get_wsl_accounts_dir()}/"],
                        capture_output=True, text=True, timeout=5,
                    )
                    for f in r_ls.stdout.strip().split():
                        if f.endswith(".json") and "context-tokens" not in f and "sync" not in f:
                            r1 = run_cmd(
                                ["wsl", "--", "bash", "-c", f"cat {_get_wsl_accounts_dir()}/" + f],
                                capture_output=True, text=True, timeout=5,
                            )
                            if r1.stdout.strip():
                                obj = json.loads(r1.stdout.strip())
                                bot_token = obj.get("token", "")
                                bot_id = obj.get("token", "").split(":")[0] if ":" in obj.get("token", "") else obj.get("account_id", "")
                                base_url = obj.get("base_url", ILINK_BASE_URL)
                                wx_user_id = obj.get("user_id", "")
                            break
                except Exception:
                    pass

            if not bot_token:
                print("[setup] No bot_token found after setup")
                return None

            print(f"[setup] Got credentials: bot_id={bot_id}, user={wx_user_id}")

            # 3. 直接更新 _ilink_state
            _ilink_state["bot_token"] = bot_token
            _ilink_state["bot_id"] = bot_id
            _ilink_state["base_url"] = base_url
            _ilink_state["user_id"] = wx_user_id
            _ilink_state["running"] = True
            _ilink_state["bound_at"] = time.time()  # 记录扫码绑定时刻，sync-messages 据此过滤历史 session
            _save_ilink_state()
            _sync_globals_to_user(user_id)

            # 4. 更新 active_profile + 重启 Hermes gateway（使用当前用户的 profile）
            profile = _get_hermes_profile()
            try:
                run_cmd(
                    ["wsl", "--", "bash", "-c",
                     f"mkdir -p $HOME/.hermes && echo '{profile}' > $HOME/.hermes/active_profile"],
                    capture_output=True, timeout=5,
                )
                print(f"[setup] Updated active_profile to {profile}")
            except Exception as e:
                print(f"[setup] Update active_profile failed: {e}")

            try:
                await asyncio.to_thread(_restart_hermes_gateway, profile)
            except Exception as e:
                print(f"[setup] Gateway restart failed: {e}")

            # 5. 启动 iLink 长轮询
            try:
                stop_ilink_poll()
                await asyncio.sleep(1)
                start_ilink_poll()
                print(f"[setup] iLink poll started: bot_id={bot_id}")
            except Exception as e:
                print(f"[setup] iLink poll start failed: {e}")

            return {
                "bot_id": bot_id,
                "bot_token": bot_token,
                "base_url": base_url,
                "wx_user_id": wx_user_id,
                "connected": True,
            }
        except Exception as e:
            print(f"[setup] _on_setup_complete error: {e}")
            return None

    read_task = asyncio.create_task(_read_output())
    recv_task = asyncio.create_task(_recv_input())

    try:
        done, pending = await asyncio.wait(
            [read_task, recv_task],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()
    finally:
        proc = _hermes_setup_process
        if proc and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
        _hermes_setup_process = None


# ══════════════════════════════════════════════
#  微信扫码登录 API（代理 Hermes iLink Bot）
# ══════════════════════════════════════════════


@router.post("/api/wechat/qrcode")
async def wechat_get_qrcode(request: Request, bot_type: str = "3"):
    """获取微信登录二维码（直接调用微信 iLink API，与 Hermes qr_login 一致）

    调用 https://ilinkai.weixin.qq.com/ilink/bot/get_bot_qrcode?bot_type=3
    Hermes 源码 weixin.py 中 bot_type 默认值为 "3"
    返回 { qrcode, qrcode_img_content }
    """
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)

    try:
        async with httpx.AsyncClient(timeout=35.0) as client:
            resp = await client.get(
                f"{ILINK_BASE_URL}/ilink/bot/get_bot_qrcode",
                params={"bot_type": bot_type},
            )
            data = resp.json()
            # 保存 qrcode_value 用于后续状态轮询
            if data.get("qrcode"):
                _ilink_state["_pending_qrcode"] = data["qrcode"]
            return JSONResponse(content=data)
    except httpx.ConnectError:
        raise HTTPException(502, "无法连接微信 iLink 服务")
    except Exception as e:
        raise HTTPException(500, f"获取二维码失败: {e}")


@router.get("/api/wechat/qrcode-status")
async def wechat_qrcode_status(request: Request, qrcode: str):
    """轮询微信扫码状态（直接调用微信 iLink API）

    调用 https://ilinkai.weixin.qq.com/ilink/bot/get_qrcode_status?qrcode=...
    状态：waiting | scaned | scaned_but_redirect | confirmed | expired
    confirmed 时自动保存凭证到 ilink_state 并启动长轮询
    """
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)

    try:
        async with httpx.AsyncClient(timeout=35.0) as client:
            resp = await client.get(
                f"{ILINK_BASE_URL}/ilink/bot/get_qrcode_status",
                params={"qrcode": qrcode},
            )
            data = resp.json()
            status = data.get("status", "")

            # ★ 扫码确认后，自动执行 Hermes gateway setup 的剩余步骤
            if status == "confirmed":
                bot_id = str(data.get("ilink_bot_id", ""))
                bot_token = str(data.get("bot_token", ""))
                base_url = str(data.get("baseurl", ILINK_BASE_URL))
                wx_user_id = str(data.get("ilink_user_id", ""))

                if bot_id and bot_token:
                    # 步骤 1: 更新 ilink_state
                    _ilink_state["bot_id"] = bot_id
                    _ilink_state["bot_token"] = bot_token
                    _ilink_state["user_id"] = wx_user_id
                    _ilink_state["base_url"] = base_url
                    _ilink_state["running"] = True
                    _ilink_state["bound_at"] = time.time()  # 扫码绑定时刻
                    _save_ilink_state()
                    data["_setup_step"] = "credentials_saved"

                    # 步骤 2: 保存账号文件到 WSL + 写入 .env（与 Hermes _setup_weixin 一致）
                    await asyncio.to_thread(_save_weixin_account_to_wsl, bot_id, bot_token, base_url, wx_user_id)
                    data["_setup_step"] = "account_written"

                    # 步骤 3: 重启 iLink 长轮询
                    try:
                        stop_ilink_poll()
                        await asyncio.sleep(1)
                        start_ilink_poll()
                        print(f"[qrcode] iLink 长轮询已启动: bot_id={bot_id}")
                        data["_setup_step"] = "ilink_poll_started"
                    except Exception as e:
                        print(f"[qrcode] 启动 iLink 长轮询失败: {e}")

                    # 步骤 4: 自动重启 Hermes gateway（使配置生效）
                    try:
                        await asyncio.to_thread(_restart_hermes_gateway)
                        data["_setup_step"] = "gateway_restarted"
                    except Exception as e:
                        print(f"[qrcode] 重启 Hermes gateway 失败: {e}")
                        data["_setup_step"] = f"gateway_restart_failed: {e}"

                    # 同步全局状态到用户字典
                    _sync_globals_to_user(_active_user_id)

            return JSONResponse(content=data)
    except httpx.ConnectError:
        raise HTTPException(502, "无法连接微信 iLink 服务")
    except Exception as e:
        raise HTTPException(500, f"查询扫码状态失败: {e}")


@router.get("/api/wechat/qrcode-image")
async def wechat_qrcode_image(url: str):
    """代理微信二维码图片（解决跨域问题）

    前端通过此端点获取二维码图片，避免直接访问微信域名的 CORS 限制。
    支持 follow_redirects 以兼容 hermes.dev 等短链接重定向。
    """
    try:
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
            resp = await client.get(url)
            content_type = resp.headers.get("content-type", "image/png")
            # 如果返回的是 HTML 页面而非图片，尝试从页面中提取 <img> src
            if "text/html" in content_type:
                html = resp.text
                import re as _re
                img_match = _re.search(r'<img[^>]+src=["\']([^"\']+)["\']', html)
                if img_match:
                    img_url = img_match.group(1)
                    img_resp = await client.get(img_url)
                    content_type = img_resp.headers.get("content-type", "image/png")
                    return StreamingResponse(
                        iter([img_resp.content]),
                        media_type=content_type,
                        headers={"Cache-Control": "no-cache"},
                    )
            return StreamingResponse(
                iter([resp.content]),
                media_type=content_type,
                headers={"Cache-Control": "no-cache"},
            )
    except Exception as e:
        raise HTTPException(500, f"获取二维码图片失败: {e}")

@router.get("/api/wechat/sessions")
async def wechat_sessions(request: Request):
    """返回微信会话列表（仅当用户已绑定微信时返回）

    每个用户的微信状态独立隔离：
    - 已绑定微信的用户 → 从 Dashboard API 获取微信会话信息
    - 未绑定微信的用户 → 返回空会话列表 + weixin_connected=false
    """
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)

    state = _ilink_state
    
    # ★ 如果当前用户没有微信凭证，直接返回空（用户隔离：不显示其他用户的微信会话）
    if not state.get("bot_token"):
        return {"sessions": [], "weixin_connected": False}
    
    # 从 Dashboard API 获取 weixin 会话
    dashboard_sessions = []
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{HERMES_DASHBOARD}/api/sessions")
            if resp.status_code == 200:
                sessions_data = resp.json()
                for s in sessions_data.get("sessions", []):
                    source = str(s.get("source") or "").lower()
                    platform = str(s.get("platform") or "").lower()
                    if "weixin" in source or "wechat" in source or "weixin" in platform:
                        dashboard_sessions.append(s)
    except Exception as e:
        print(f"[wechat sessions] Dashboard query failed: {e}")

    # ★ 按扫码绑定时刻过滤：重新扫码的新 bot 不应看到历史 session
    bound_at = float(state.get("bound_at") or 0)
    if bound_at > 0 and dashboard_sessions:
        dashboard_sessions = [
            s for s in dashboard_sessions
            if float(s.get("last_active") or 0) >= bound_at
            or _parse_iso_ts(s.get("created_at")) >= bound_at
        ]
    
    # 构造与 Hermes session 格式兼容的微信会话
    if dashboard_sessions:
        # 按最后活跃时间排序，取最新的
        dashboard_sessions.sort(key=lambda s: s.get("last_active", 0) or 0, reverse=True)
        latest = dashboard_sessions[0]
        session = {
            "id": latest.get("id", ""),
            "source": "weixin",
            "platform": "wechat",
            "title": "微信会话",
            "preview": latest.get("preview", ""),
            "message_count": latest.get("message_count", 0),
            "updated_at": latest.get("updated_at", ""),
            "last_active": latest.get("last_active", 0),
            "created_at": latest.get("created_at", ""),
            "is_live": True,
        }
    else:
        session = {
            "id": state.get("user_id", ""),
            "source": "weixin",
            "platform": "wechat",
            "title": "微信会话",
            "preview": "",
            "message_count": 0,
            "updated_at": "",
            "last_active": 0,
            "created_at": None,
            "is_live": True,
        }
    

    return {
        "sessions": [session],
        "weixin_connected": state.get("running", False),
        "ilink_poll_running": state.get("running", False),
    }


@router.get("/api/wechat/sync-messages")
async def wechat_sync_messages(request: Request, since: float = 0, limit: int = 50):
    """从 Hermes Dashboard 拉取微信会话的最新消息

    Hermes gateway 独占 iLink getUpdates，自建 _ilink_poll_loop 无法获取消息。
    改为从 Dashboard API 读取 Hermes 已处理的微信会话消息。
    兼容旧的 _ilink_messages 数据源（当 Dashboard 不可用时回退）。
    """
    try:
        user_id = request.state.user_id or "anonymous"
        switch_user(user_id)

        # ★ 不再以 V-Staffl 侧 bot_token 判断：Hermes CLI 绑定时凭证只在 Hermes .env，
        #   但 Dashboard API 已能返回当前 profile 的 weixin session。
        #   直接走 Dashboard 路径，凭证为空时也能拉取 Hermes 已处理的消息。

        # ★ 优先从 Hermes Dashboard API 拉取微信会话消息
        all_messages = await _get_weixin_messages_from_dashboard()
        
        # 如果 Dashboard 无消息，回退到自建消息存储
        if not all_messages and _ilink_messages:
            all_messages = _ilink_messages.copy()
            print(f"[wechat sync] Dashboard empty, using _ilink_messages: {len(all_messages)} msgs")

        # 按时间过滤
        if since > 0:
            filtered = []
            for m in all_messages:
                ts = m.get("timestamp", "")
                if ts:
                    try:
                        if isinstance(ts, (int, float)):
                            m_ts = ts
                        else:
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
                    if isinstance(ts, (int, float)):
                        m["ts_num"] = ts
                    else:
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

        # ★ 连接状态：V-Staffl 自己 iLink 在跑，或 Dashboard 能拉到消息/会话，都算已连接
        connected = bool(
            _ilink_state.get("running")
            or all_messages
            or result_messages
        )

        return {
            "sessions": [wx_session],
            "messages": result_messages,
            "weixin_connected": connected,
            "has_more": has_more,
            "ilink_poll_running": _ilink_state.get("running", False),
        }
    except Exception as e:
        print(f"[wechat sync-messages error] {e}")
        return {"sessions": [], "messages": [], "weixin_connected": False, "has_more": False}


@router.post("/api/wechat/chat-to-weixin")
async def wechat_chat_to_weixin(request: Request, body: dict):
    """通过 Hermes Agent 发送聊天消息到微信会话，让 Hermes 自动把 AI 回复推回微信

    策略：通过 Hermes /v1/chat/completions API 发消息并指定微信会话的 conversation ID。
    Hermes 的 weixin 平台只会对 inbound 触发的回复做 outbound 路由，
    但指定微信会话的 conversation 后，Hermes 会将回复写入该会话，
    weixin adapter 在下次 outbound 时会将消息推送到微信用户。
    """
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)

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
async def wechat_direct_send(request: Request, body: dict):
    """直接通过 iLink Bot API 向微信用户发送文本消息（网页端 AI 回复推送到微信）

    自建 iLink 长轮询独占 context_token，推送可靠。
    """
    user_id = request.state.user_id or "anonymous"
    switch_user(user_id)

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


