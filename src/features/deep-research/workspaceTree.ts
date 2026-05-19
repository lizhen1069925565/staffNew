/**
 * 主工作区树「深度研究薄壳」
 *
 * 默认行为:直接调用基调 fetchWorkspaceTree(ws=当前工作区名),
 * 即 GET /api/workspace/tree?ws={currentWs}。
 *
 * 深度研究产物的目录树由 DeepResearchDocSection 单独加载,
 * 不再覆写主工作区树,避免污染默认入参。
 *
 * 这里仍导出同名函数,方便将来需要时统一注入 DR 相关 header/逻辑。
 */
import { fetchWorkspaceTree as baselineFetch, type WorkspaceTreeResult } from "@/lib/api";
import { EVT_TREE_REFRESH } from "./settings";
import { useEffect } from "react";

const EVT_SETTINGS = "dr-settings-changed";
const EVT_SESSION = "dr-session-changed";

export async function fetchWorkspaceTree(ws?: string): Promise<WorkspaceTreeResult> {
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
