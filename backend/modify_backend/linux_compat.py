"""wechat wsl 兼容补丁"""
import routers.wechat as wechat_module


# ── wechat ────────────────────────────────────────────────────────────────────

def _safe_get_wsl_accounts_dir() -> str:
    """安全版 _get_wsl_accounts_dir，使用固定 default profile。"""
    return "$HOME/.hermes/profiles/default/weixin/accounts"


# ── apply ─────────────────────────────────────────────────────────────────────

def apply():
    # wechat
    wechat_module._get_wsl_accounts_dir = _safe_get_wsl_accounts_dir

