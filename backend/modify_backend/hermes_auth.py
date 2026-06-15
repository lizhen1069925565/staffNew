"""Hermes Auth Header Patch — 拦截 AsyncClient HTTP 方法，自动注入 Authorization: Bearer header，
同时透传 X-Hermes-Session-Key 请求头到 Hermes 后端，
并将从 SSE 响应头中捕获的 session key 通过 contextvar 暴露给外部。
同时 patch FastAPI StreamingResponse，在 SSE 响应头中注入 X-Hermes-Session-Key。"""
from __future__ import annotations
import httpx as _httpx
from contextvars import ContextVar
import fastapi.responses

from config import HERMES_API_KEY, HERMES_BASE

HERMES_AUTH_HEADER = f"Bearer {HERMES_API_KEY}"

_hermes_resp_session_key: ContextVar[str] = ContextVar("hermes_resp_session_key", default="")
_hermes_resp_session_id: ContextVar[str] = ContextVar("hermes_resp_session_id", default="")


def get_resp_session_key() -> str:
    """获取当前请求上下文中 Hermes 后端 SSE 响应头返回的 X-Hermes-Session-Key。"""
    return _hermes_resp_session_key.get("")


def get_resp_session_id() -> str:
    """获取当前请求上下文中 Hermes 后端 SSE 响应头返回的 X-Hermes-Session-Id。"""
    return _hermes_resp_session_id.get("")


def _url_matches(url) -> bool:
    if url is None:
        return False
    s = str(url)
    if s.startswith("http://127.0.0.1:8642") or s.startswith("http://127.0.0.1:9119"):
        return True
    # 也匹配 .env 中配置的 HERMES_BASE（避免因 IP 不匹配导致 auth header 漏注）
    if HERMES_BASE and s.startswith(HERMES_BASE.rstrip("/")):
        return True
    return False


class _StreamContextWrapper:
    """
    包装 client.stream()，透传 Hermes 流式 SSE 流。
    若流式请求异常则直接抛出，不做 fallback，
    避免把非流式响应切成大量小 chunk 导致前端渲染异常。
    在 __aenter__ 中（httpx 连接建立后）立即从响应头捕获 X-Hermes-Session-Key，
    存入 contextvar，供 StreamingResponse 生成透传到前端。
    """

    def __init__(self, client, method, url, **kw):
        self._client = client
        self._method = method
        self._url = url
        self._kw = kw
        self._ctx = None

    async def __aenter__(self):
        self._ctx = _original_stream(
            self._client, self._method, self._url, **self._kw
        )
        resp = await self._ctx.__aenter__()
        if hasattr(resp, "headers"):
            session_key = resp.headers.get("x-hermes-session-key", "")
            if session_key:
                _hermes_resp_session_key.set(session_key)
            session_id = resp.headers.get("x-hermes-session-id", "")
            if session_id:
                _hermes_resp_session_id.set(session_id)
        return resp

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        if self._ctx is not None:
            await self._ctx.__aexit__(exc_type, exc_val, exc_tb)


_original_get = _httpx.AsyncClient.get
_original_post = _httpx.AsyncClient.post
_original_delete = _httpx.AsyncClient.delete
_original_put = _httpx.AsyncClient.put
_original_patch = _httpx.AsyncClient.patch
_original_request = _httpx.AsyncClient.request
_original_stream = _httpx.AsyncClient.stream

_orig_sr_init = fastapi.responses.StreamingResponse.__init__


def _sr_init_wrapper(self, *args, **kwargs):
    headers = kwargs.get("headers") or {}
    session_key = _hermes_resp_session_key.get("")
    if session_key:
        headers["X-Hermes-Session-Key"] = session_key
    session_id = _hermes_resp_session_id.get("")
    if session_id:
        headers["X-Hermes-Session-Id"] = session_id
    kwargs["headers"] = headers
    _orig_sr_init(self, *args, **kwargs)


async def _hermes_get(self, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_get(self, url, **kw)


async def _hermes_post(self, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_post(self, url, **kw)


async def _hermes_delete(self, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_delete(self, url, **kw)


async def _hermes_put(self, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_put(self, url, **kw)


async def _hermes_patch(self, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_patch(self, url, **kw)


async def _hermes_request(self, method, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
    return await _original_request(self, method, url, **kw)


def _hermes_stream(self, method, url, **kw):
    if _url_matches(url):
        kw.setdefault("headers", {})
        kw["headers"]["Authorization"] = HERMES_AUTH_HEADER
        # 透传前端传入的 X-Hermes-Session-Key / X-Hermes-Session-Id（如有）
        for hdr in ("X-Hermes-Session-Key", "X-Hermes-Session-Id"):
            incoming = kw["headers"].get(hdr)
            if incoming:
                kw["headers"][hdr] = incoming
    return _StreamContextWrapper(self, method, url, **kw)


def apply():
    _httpx.AsyncClient.get = _hermes_get  # type: ignore
    _httpx.AsyncClient.post = _hermes_post  # type: ignore
    _httpx.AsyncClient.delete = _hermes_delete  # type: ignore
    _httpx.AsyncClient.put = _hermes_put  # type: ignore
    _httpx.AsyncClient.patch = _hermes_patch  # type: ignore
    _httpx.AsyncClient.request = _hermes_request  # type: ignore
    _httpx.AsyncClient.stream = _hermes_stream  # type: ignore
    # patch FastAPI StreamingResponse：注入 X-Hermes-Session-Key 响应头
    fastapi.responses.StreamingResponse.__init__ = _sr_init_wrapper  # type: ignore
