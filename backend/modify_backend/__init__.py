"""modify_backend — 全局源码补丁统一入口"""
from modify_backend.hermes_auth import apply as apply_hermes_auth
from modify_backend.linux_compat import apply as apply_linux_compat


def apply():
    apply_hermes_auth()
    apply_linux_compat()
