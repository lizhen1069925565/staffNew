"""wechat wsl 兼容补丁 + auth wsl 兼容补丁"""
import subprocess
import routers.wechat as wechat_module
import routers.auth as auth_module


# ── wechat ────────────────────────────────────────────────────────────────────

def _safe_get_hermes_profile() -> str:
    """原 _get_hermes_profile 在 Linux 上 wsl 不存在会抛 FileNotFoundError，
    此补丁在 try/except 中调用，并回退到 anonymous profile。"""
    profile_map = {
        "lizhen": "lizhen",
        "anonymous": "lizhen",
    }
    mapped = profile_map.get(wechat_module._active_user_id)
    if mapped:
        return mapped
    try:
        r = subprocess.run(
            ["wsl", "--", "bash", "-c", "cat $HOME/.hermes/active_profile 2>/dev/null || echo ''"],
            capture_output=True, text=True, timeout=5, encoding="utf-8", errors="replace",
        )
        profile = r.stdout.strip()
        if profile:
            return profile
    except FileNotFoundError:
        print("[wechat] wsl not found (Linux), skipping profile lookup")
    except Exception:
        pass
    return wechat_module._active_user_id


def _safe_get_wsl_accounts_dir() -> str:
    """安全版 _get_wsl_accounts_dir，同步原函数行为。"""
    profile = _safe_get_hermes_profile()
    if profile:
        return f"$HOME/.hermes/profiles/{profile}/weixin/accounts"
    return "$HOME/.hermes/weixin/accounts"


# ── auth ─────────────────────────────────────────────────────────────────────

def _safe_run_hermes_cmd(cmd: str, timeout: int = 10) -> subprocess.CompletedProcess:
    """安全版 _run_hermes_cmd：Linux 上 wsl 不存在时返回空成功结果，不阻断登录流程。"""
    try:
        return subprocess.run(
            ["wsl", "--", "bash", "-c", f"/home/lizhen/hermes-agent/.venv/bin/{cmd}"],
            capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace",
        )
    except FileNotFoundError:
        print("[auth] wsl not found (Linux), returning dummy result")
        return subprocess.CompletedProcess(args=[], returncode=0, stdout="", stderr="")


# ── apply ─────────────────────────────────────────────────────────────────────

def apply():
    # wechat
    wechat_module._get_hermes_profile = _safe_get_hermes_profile
    wechat_module._get_wsl_accounts_dir = _safe_get_wsl_accounts_dir
    # auth
    auth_module._run_hermes_cmd = _safe_run_hermes_cmd

