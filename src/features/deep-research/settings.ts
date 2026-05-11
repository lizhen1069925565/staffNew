/**
 * Deep Research 全局设置(隔离层)
 *
 * 环境变量(构建期注入):
 *   - VITE_DR_WORKSPACE_PATH: 深度研究服务器上的工作区根路径(目录)
 *                             完整路径为 {VITE_DR_WORKSPACE_PATH}/{userId}/{sessionId}
 *   - VITE_DR_USER_ID:        默认 user_id(仅在用户尚未登录时回退使用)
 *
 * 实际 userId 优先取自登录态(localStorage 键 "v-staff-user",
 * 由 src/lib/api.ts 的 setCurrentUser 写入),登录后即覆盖默认值。
 *
 * 当前最近一次深度研究的 session_id 保存在 localStorage(dr_last_session_id),
 * 供左侧文档区订阅刷新。
 */

const KEY_LAST_SESSION = "dr_last_session_id";
const KEY_CURRENT_USER = "v-staff-user";

const ENV_WS_PATH = ((import.meta.env.VITE_DR_WORKSPACE_PATH as string | undefined) || "").trim().replace(/\/+$/, "");
const ENV_USER_ID_DEFAULT = ((import.meta.env.VITE_DR_USER_ID as string | undefined) || "").trim();

const EVT_SESSION = "dr-session-changed";
export const EVT_TREE_REFRESH = "dr-tree-refresh";

/** 通知左侧深度研究文件区刷新目录(研究进行中产生新文件时调用) */
export function requestDeepResearchTreeRefresh() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVT_TREE_REFRESH));
  }
}

export function getDeepResearchWorkspacePath(): string {
  return ENV_WS_PATH;
}

export function getDeepResearchUserId(): string {
  if (typeof window !== "undefined") {
    const u = window.localStorage.getItem(KEY_CURRENT_USER);
    if (u) return u;
  }
  return ENV_USER_ID_DEFAULT;
}

export function getActiveDeepResearchSessionId(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(KEY_LAST_SESSION) ?? "";
}

export function setActiveDeepResearchSessionId(value: string) {
  if (value) window.localStorage.setItem(KEY_LAST_SESSION, value);
  else window.localStorage.removeItem(KEY_LAST_SESSION);
  window.dispatchEvent(new Event(EVT_SESSION));
}

/* ─── React hooks ─── */
import { useEffect, useState, useCallback } from "react";

export function useDeepResearchSettings() {
  const [userId, setUserId] = useState(getDeepResearchUserId);
  useEffect(() => {
    const on = () => setUserId(getDeepResearchUserId());
    window.addEventListener("storage", on);
    window.addEventListener(EVT_SESSION, on);
    return () => {
      window.removeEventListener("storage", on);
      window.removeEventListener(EVT_SESSION, on);
    };
  }, []);
  return { wsPath: ENV_WS_PATH, userId };
}

export function useActiveDeepResearchSessionId() {
  const [sid, setSid] = useState(getActiveDeepResearchSessionId);
  useEffect(() => {
    const on = () => setSid(getActiveDeepResearchSessionId());
    window.addEventListener(EVT_SESSION, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(EVT_SESSION, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return sid;
}

export function useDeepResearchTreeKey() {
  const { wsPath, userId } = useDeepResearchSettings();
  const sessionId = useActiveDeepResearchSessionId();
  const ready = Boolean(wsPath && userId && sessionId);
  const wsKey = ready ? `${wsPath}/${userId}/${sessionId}` : "";
  const refresh = useCallback(() => {
    window.dispatchEvent(new Event(EVT_SESSION));
  }, []);
  return { wsPath, userId, sessionId, wsKey, ready, refresh };
}
