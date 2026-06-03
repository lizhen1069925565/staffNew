"""
清理重复 skill 目录：同名 skill（去掉末尾 -xxxxxx hash）只保留最新一个
用法：python _cleanup_dup_skills.py [--dry-run]
"""
import sys
import re
import shutil
from pathlib import Path
from collections import defaultdict

DRY_RUN = "--dry-run" in sys.argv

# ── 读取 WORKSPACES_ROOT ──────────────────────────────
try:
    from config import WORKSPACES_ROOT
except Exception:
    WORKSPACES_ROOT = Path(r"\\192.168.23.161\share\data\workspaces")

print(f"WORKSPACES_ROOT = {WORKSPACES_ROOT}")
print(f"DRY_RUN = {DRY_RUN}\n")

def strip_hash_suffix(name: str) -> str:
    """去掉末尾 -xxxxxx (6位hex) 后缀，得到 skill 基础名"""
    return re.sub(r'-[0-9a-f]{6}$', '', name)

total_deleted = 0

# 遍历所有用户工作区
for user_dir in sorted(WORKSPACES_ROOT.iterdir()):
    if not user_dir.is_dir():
        continue
    for ws_dir in sorted(user_dir.iterdir()):
        if not ws_dir.is_dir():
            continue
        skills_dir = ws_dir / "skills"
        if not skills_dir.exists():
            continue

        # 收集所有 skill 目录（新格式：skills/<name>-xxxxxx/）
        groups: dict[str, list[Path]] = defaultdict(list)
        for entry in skills_dir.iterdir():
            if entry.is_dir():
                base = strip_hash_suffix(entry.name)
                groups[base].append(entry)

        for base, dirs in groups.items():
            if len(dirs) <= 1:
                continue
            # 按修改时间排序，保留最新
            dirs_sorted = sorted(dirs, key=lambda d: d.stat().st_mtime, reverse=True)
            keep = dirs_sorted[0]
            to_delete = dirs_sorted[1:]
            print(f"[{user_dir.name}/{ws_dir.name}] skill='{base}'")
            print(f"  ✅ keep:   {keep.name}  (mtime={keep.stat().st_mtime:.0f})")
            for d in to_delete:
                print(f"  🗑  delete: {d.name}")
                if not DRY_RUN:
                    shutil.rmtree(d)
                    total_deleted += 1
            print()

if DRY_RUN:
    print("=== DRY RUN 完成，未实际删除 ===")
else:
    print(f"=== 清理完成，共删除 {total_deleted} 个重复目录 ===")
