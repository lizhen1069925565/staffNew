"""modify_backend — 全局源码补丁统一入口"""
from modify_backend.hermes_auth import apply as apply_hermes_auth
from modify_backend.hermes_approval import apply as apply_hermes_approval
from modify_backend.hermes_clarify import apply as apply_hermes_clarify
from modify_backend.linux_compat import apply as apply_linux_compat
from modify_backend.modify_hermes import apply as apply_modify_hermes
from modify_backend.modify_workspaces import apply as apply_modify_workspaces


def apply():
    apply_hermes_auth()
    apply_hermes_approval()
    apply_hermes_clarify()
    apply_linux_compat()
    apply_modify_hermes()
    apply_modify_workspaces()
