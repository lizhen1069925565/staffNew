/**
 * 微信桥接健康检查 Hook — 按需轮询（仅连接后启动，断开后停止）
 *
 * AIPanel 和 WechatPanel 共用同一轮询实例，避免重复调用 /api/wechat/health
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { wechatHealth } from "@/lib/api";

export interface WechatHealthState {
  connected: boolean;
  account_id: string;
  error?: string;
}

/* ─── 模块级共享轮询引擎 ─── */
let globalState: WechatHealthState = { connected: false, account_id: "" };
const globalListeners = new Set<() => void>();
let globalTimer: ReturnType<typeof setInterval> | null = null;
let globalSynced = false;
let globalOnBound: (() => void) | undefined;
let globalUnboundCheck: (() => boolean) = () => false;

function notifyAll() {
  globalListeners.forEach((fn) => fn());
}

function doCheck() {
  wechatHealth().then((h) => {
    globalState = { connected: h.connected, account_id: h.account_id, error: h.error };
    notifyAll();
    if (h.connected && !globalSynced && globalUnboundCheck()) {
      globalSynced = true;
      globalOnBound?.();
    }
    // ★ 检测到断连 → 自动停止轮询
    if (!h.connected) {
      stopGlobalPolling();
    }
  }).catch(() => {});
}

function startGlobalPolling() {
  if (globalTimer) return;
  globalSynced = false;
  doCheck();
  globalTimer = setInterval(doCheck, 8000);
}

export function stopGlobalPolling() {
  if (globalTimer) { clearInterval(globalTimer); globalTimer = null; }
  globalState = { connected: false, account_id: "" };
  notifyAll();
}

/* ─── Hook ─── */
export function useWechatHealth(onBound?: () => void) {
  const [, forceUpdate] = useState(0);
  const isUnboundRef = useRef<() => boolean>(() => false);

  // 注册 onBound 回调
  useEffect(() => { globalOnBound = onBound; }, [onBound]);

  /** 注册未绑定判定函数（仅 AIPanel 使用） */
  const setUnboundCheck = useCallback((fn: () => boolean) => {
    isUnboundRef.current = fn;
    globalUnboundCheck = fn;
  }, []);

  // 订阅全局状态
  useEffect(() => {
    const listener = () => forceUpdate((n) => n + 1);
    globalListeners.add(listener);
    return () => { globalListeners.delete(listener); };
  }, []);

  const startPolling = useCallback(() => startGlobalPolling(), []);
  const stopPolling = useCallback(() => stopGlobalPolling(), []);

  return {
    wechatHealthState: globalState,
    setUnboundCheck,
    startPolling,
    stopPolling,
  };
}
