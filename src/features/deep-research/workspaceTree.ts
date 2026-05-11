/**
 * 主工作区树「深度研究覆写」
 *
 * 行为:当 DR 设置(wsPath / userId / sessionId)全部就绪,fetchWorkspaceTree
 * 不再请求 /api/workspace/tree?ws=...,而是请求
 * /api/workspace/abs-tree?path={wsPath}/{userId}/{sessionId}
 *
 * 这样左侧主工作区文档树会直接显示当前深度研究产物,不需要单独分组。
 *
 * 在基调 Index.tsx 中只需把 `fetchWorkspaceTree` 的 import 来源
 * 从 "@/lib/api" 改成本文件即可。
 */
import { fetchWorkspaceTree as baselineFetch, type WorkspaceTreeResult } from "@/lib/api";
import {
  getDeepResearchWorkspacePath,
  getDeepResearchUserId,
  getActiveDeepResearchSessionId,
  EVT_TREE_REFRESH,
} from "./settings";
import { useEffect } from "react";

const EVT_SETTINGS = "dr-settings-changed";
const EVT_SESSION = "dr-session-changed";

function resolveDRPath(): string | null {
  const wsPath = getDeepResearchWorkspacePath();
  const userId = getDeepResearchUserId();
  const sid = getActiveDeepResearchSessionId();
  if (!wsPath || !userId || !sid) return null;
  // 后端 /api/workspace/tree 只接受相对名(WORKSPACES_ROOT 下),
  // 因此只传 {userId}/{sessionId},wsPath 仅作为前端开关用。
  return `${userId}/${sid}`;
}

/** 覆写版本:有 DR session 时走 abs-tree,否则回退基调 */
export async function fetchWorkspaceTree(ws?: string): Promise<WorkspaceTreeResult> {
  const drPath = resolveDRPath();
  if (drPath) {
    // 复用 api.ts 的 request:这里直接 fetch,加 X-User-ID
    const userId = getDeepResearchUserId();
    const url = `/api/workspace/tree?ws=${encodeURIComponent(drPath)}`;
    const res = await fetch(url, {
      headers: userId ? { "X-User-ID": userId } : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`API ${res.status} [GET ${url}]: ${text}`);
    }
    return res.json();
  }
  return baselineFetch(ws);
}

/** 在 Index.tsx 里调用一次,DR session/settings/产物 变化时自动刷新主工作区树 */
export function useDeepResearchAutoRefresh(refresh: () => void) {
  useEffect(() => {
    const on = () => refresh();
    window.addEventListener(EVT_SETTINGS, on);
    window.addEventListener(EVT_SESSION, on);
    window.addEventListener(EVT_TREE_REFRESH, on);
    return () => {
      window.removeEventListener(EVT_SETTINGS, on);
      window.removeEventListener(EVT_SESSION, on);
      window.removeEventListener(EVT_TREE_REFRESH, on);
    };
  }, [refresh]);
}
