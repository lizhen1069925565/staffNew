"""Workspaces 目录树补丁 — 移除 max_depth 限制，支持任意深度的目录"""
from pathlib import Path
import routers.workspaces as ws_module


_orig_workspace_to_tree = ws_module._workspace_to_tree


def _patched_workspace_to_tree(dir_path: Path, ws: str = "default", max_depth: int = 5,
                                base_dir: Path = None, path_prefix: str = "") -> list:
    """无深度限制的目录树 —— 委托原实现但跳过深度限制"""
    return _orig_workspace_to_tree(dir_path, ws, max_depth=9999, base_dir=base_dir, path_prefix=path_prefix)


def apply():
    ws_module._workspace_to_tree = _patched_workspace_to_tree
