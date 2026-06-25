"""模型配置管理 — 加密存储 + Hermes 激活

存储路径：WORKSPACES_ROOT/<user_id>/model-config.json
加密：hashlib HMAC 流密码 + url-safe base64，密钥文件存储在 DATA_DIR/.model-config-key
"""

import json
import hashlib
import secrets
from pathlib import Path
from base64 import urlsafe_b64encode, urlsafe_b64decode

from fastapi import APIRouter, HTTPException
import httpx

from config import WORKSPACES_ROOT, DATA_DIR
from user_config import get_user_hermes_base, hermes_auth_headers

router = APIRouter()

# ─── 加密工具 ──────────────────────────────────────────────────────────

_KEY_PATH = DATA_DIR / ".model-config-key"
_NONCE_LEN = 16  # 随机 nonce 长度（字节）


def _derive_key() -> bytes:
    """获取或生成加密密钥（256-bit）"""
    if _KEY_PATH.exists():
        return _KEY_PATH.read_bytes()
    key = secrets.token_bytes(32)
    _KEY_PATH.parent.mkdir(parents=True, exist_ok=True)
    _KEY_PATH.write_bytes(key)
    return key


def _encrypt_value(value: str) -> str:
    """加密字符串 → url-safe base64"""
    key = _derive_key()
    nonce = secrets.token_bytes(_NONCE_LEN)
    plain_bytes = value.encode("utf-8")
    keystream = b""
    counter = 0
    while len(keystream) < len(plain_bytes):
        keystream += hashlib.sha256(key + nonce + counter.to_bytes(4, "big")).digest()
        counter += 1
    cipher_bytes = bytes(a ^ b for a, b in zip(plain_bytes, keystream[: len(plain_bytes)]))
    return urlsafe_b64encode(nonce + cipher_bytes).decode("utf-8")


def _decrypt_value(token: str) -> str:
    """解密 url-safe base64 → 明文"""
    key = _derive_key()
    raw = urlsafe_b64decode(token.encode("utf-8"))
    nonce, cipher_bytes = raw[:_NONCE_LEN], raw[_NONCE_LEN:]
    keystream = b""
    counter = 0
    while len(keystream) < len(cipher_bytes):
        keystream += hashlib.sha256(key + nonce + counter.to_bytes(4, "big")).digest()
        counter += 1
    plain_bytes = bytes(a ^ b for a, b in zip(cipher_bytes, keystream[: len(cipher_bytes)]))
    return plain_bytes.decode("utf-8")


def _model_config_path(user_id: str) -> Path:
    return WORKSPACES_ROOT / user_id / "model-config.json"


# ─── 模型配置数据结构 ──────────────────────────────────────────────────

class ModelConfigEntry(dict):
    """单个模型配置，方便存取"""

    @staticmethod
    def decrypt(config: dict) -> dict:
        """解密配置中的 api_key 字段（浅拷贝）"""
        out = {**config}
        if out.get("api_key"):
            try:
                out["api_key"] = _decrypt_value(out["api_key"])
            except Exception:
                out["api_key"] = ""
        return out

    @staticmethod
    def encrypt(config: dict) -> dict:
        """加密配置中的 api_key 字段（浅拷贝）"""
        out = {**config}
        if out.get("api_key"):
            out["api_key"] = _encrypt_value(out["api_key"])
        return out


def _load_configs(user_id: str) -> list[dict]:
    """加载用户的所有模型配置（解密后）"""
    path = _model_config_path(user_id)
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return [ModelConfigEntry.decrypt(c) for c in raw]
    except (json.JSONDecodeError, KeyError):
        return []


def _save_configs(user_id: str, configs: list[dict]) -> None:
    """保存用户模型配置（加密 api_key 后存储）"""
    path = _model_config_path(user_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    encrypted = [ModelConfigEntry.encrypt(c) for c in configs]
    path.write_text(json.dumps(encrypted, ensure_ascii=False, indent=2), encoding="utf-8")


# ─── 路由 ──────────────────────────────────────────────────────────────


@router.get("/api/model-config/{user_id}")
async def get_model_config(user_id: str):
    """GET /api/model-config/{user_id} — 获取用户模型配置列表（api_key 已解密）"""
    configs = _load_configs(user_id)
    return {"models": configs}


@router.put("/api/model-config/{user_id}")
async def save_model_config(user_id: str, body: dict):
    """PUT /api/model-config/{user_id} — 保存用户模型配置列表

    请求体: { "models": [ { "id": "gpt-4o", "name": "GPT-4o", "model_id": "gpt-4o",
        "provider": "openai", "base_url": "https://api.openai.com/v1",
        "api_key": "sk-...", "api_mode": "chat_completions",
        "context_length": 128000, "temperature": 0.7, "max_tokens": 8192,
        "reasoning_effort": null, "fallback": null }, ... ] }

    api_key 字段会加密后存储。
    """
    models = body.get("models", [])
    if not isinstance(models, list):
        raise HTTPException(400, "models 必须是数组")
    _save_configs(user_id, models)
    return {"ok": True}


@router.post("/api/model-config/{user_id}/activate/{model_id}")
async def activate_model(user_id: str, model_id: str):
    """POST /api/model-config/{user_id}/activate/{model_id}
    
    激活指定模型：加载用户配置 → 调用 Hermes PUT /v1/model/config
    请求体格式对齐 Hermes 接口：
    { "model": "...", "provider": "...", "base_url": "...", "api_key": "...",
      "api_mode": "...", "reasoning_effort": "...", "temperature": 0.7,
      "max_tokens": 8192, "context_length": 200000, "fallback": {...} }
    """
    configs = _load_configs(user_id)
    target = next((c for c in configs if c.get("id") == model_id), None)
    if not target:
        raise HTTPException(404, f"模型配置 {model_id} 不存在")

    # 构建 Hermes PUT /v1/model/config 请求体
    hermes_body: dict = {
        "model": target.get("model_id", target.get("model", "")),
        "provider": target.get("provider", ""),
        "base_url": target.get("base_url"),
        "api_key": target.get("api_key", ""),
        "api_mode": target.get("api_mode", "chat_completions"),
        "reasoning_effort": target.get("reasoning_effort"),
        "temperature": target.get("temperature"),
        "max_tokens": target.get("max_tokens"),
        "context_length": target.get("context_length"),
    }
    if target.get("fallback"):
        hermes_body["fallback"] = target["fallback"]

    # 清理 None 值
    hermes_body = {k: v for k, v in hermes_body.items() if v is not None}

    base = get_user_hermes_base(user_id)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.put(
                f"{base}/v1/model/config",
                json=hermes_body,
                headers=hermes_auth_headers(user_id, content_type=True),
            )
            if resp.status_code >= 400:
                detail = ""
                try:
                    detail = resp.text[:500]
                except Exception:
                    pass
                raise HTTPException(502, f"Hermes 返回 {resp.status_code}: {detail}")
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 模型激活超时")
    except Exception as e:
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(502, f"模型激活失败: {str(e)}")


@router.post("/api/model-config/{user_id}/reset")
async def reset_model(user_id: str):
    """POST /api/model-config/{user_id}/reset

    重置 Hermes 为默认模型（hermes provider），清空自定义 base_url / api_key。
    用于用户从自定义模型切回 Hermes 默认模型时。
    """
    hermes_body: dict = {
        "model": "qwen3.7-max",
        "provider": "alibaba",
        "base_url": "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        "api_key": "sk-sp-D.LEHRI.62le.MEUCIB96LzA327oQhHmMkoq8BaUqnL/MhQb/S/pyLn1tagjFAiEA+vuH9Q0nJtQmkeF13/k4TAjjRsTbhevvotQoyt134Vs=",
    }
    # hermes_body: dict = {
    #     "model": "qwen3.7-max",
    #     "provider": "alibaba",
    #     "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    #     "api_key": "sk-6bb6cf7b0f6b45799d3d215289afe39d",
    # }
    hermes_body = {k: v for k, v in hermes_body.items() if v is not None}

    base = get_user_hermes_base(user_id)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.put(
                f"{base}/v1/model/config",
                json=hermes_body,
                headers=hermes_auth_headers(user_id, content_type=True),
            )
            if resp.status_code >= 400:
                detail = ""
                try:
                    detail = resp.text[:500]
                except Exception:
                    pass
                raise HTTPException(502, f"Hermes 返回 {resp.status_code}: {detail}")
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "Hermes 模型重置超时")
    except Exception as e:
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(502, f"模型重置失败: {str(e)}")
