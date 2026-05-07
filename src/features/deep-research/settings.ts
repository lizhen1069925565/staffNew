/**
 * Deep Research 全局设置(隔离层)
 *
 * 在 localStorage 中读写:
 *   - dr_workspace_path: 深度研究服务器上的工作区根路径(目录)
 *   - dr_user_id:        统一的用户 id(对话 session_id 也基于它)
 *
 * 同时维护"当前最近一次深度研究的 session_id",供左侧文档区订阅。
 */

const KEY_WS_PATH = "dr_workspace_path";
const KEY_USER_ID = "dr_user_id";
const KEY_LAST_SESSION = "dr_last_session_id";

/** 环境变量(构建期注入,优先级高于 localStorage) */
const ENV_WS_PATH = ((import.meta.env.VITE_DR_WORKSPACE_PATH as string | undefined) || "").trim().replace(/\/+$/, "");
const ENV_USER_ID = ((import.meta.env.VITE_DR_USER_ID as string | undefined) || "").trim();

const EVT_SETTINGS = "dr-settings-changed";
const EVT_SESSION = "dr-session-changed";
export const EVT_TREE_REFRESH = "dr-tree-refresh";

/** 通知左侧深度研究文件区刷新目录(研究进行中产生新文件时调用) */
export function requestDeepResearchTreeRefresh() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVT_TREE_REFRESH));
  }
}

export function getDeepResearchWorkspacePath(): string {
  if (ENV_WS_PATH) return ENV_WS_PATH;
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(KEY_WS_PATH)?.replace(/\/+$/, "") ?? "";
}

export function setDeepResearchWorkspacePath(value: string) {
  if (ENV_WS_PATH) return; // 环境变量锁定
  const v = value.trim().replace(/\/+$/, "");
  if (v) window.localStorage.setItem(KEY_WS_PATH, v);
  else window.localStorage.removeItem(KEY_WS_PATH);
  window.dispatchEvent(new Event(EVT_SETTINGS));
}

export function getDeepResearchUserId(): string {
  if (ENV_USER_ID) return ENV_USER_ID;
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(KEY_USER_ID) ?? "";
}

export function setDeepResearchUserId(value: string) {
  if (ENV_USER_ID) return;
  const v = value.trim();
  if (v) window.localStorage.setItem(KEY_USER_ID, v);
  else window.localStorage.removeItem(KEY_USER_ID);
  window.dispatchEvent(new Event(EVT_SETTINGS));
}

/** 是否由环境变量锁定(UI 应禁用编辑) */
export const DR_WS_PATH_LOCKED = Boolean(ENV_WS_PATH);
export const DR_USER_ID_LOCKED = Boolean(ENV_USER_ID);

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
  const [wsPath, setWsPath] = useState(getDeepResearchWorkspacePath);
  const [userId, setUserId] = useState(getDeepResearchUserId);
  useEffect(() => {
    const on = () => {
      setWsPath(getDeepResearchWorkspacePath());
      setUserId(getDeepResearchUserId());
    };
    window.addEventListener(EVT_SETTINGS, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(EVT_SETTINGS, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return { wsPath, userId };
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

/** 给非组件代码使用的订阅工具 */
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
