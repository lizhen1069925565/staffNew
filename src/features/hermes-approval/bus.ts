/**
 * 极简事件总线: SSE 解析层 -> Provider 弹窗
 *
 * 不依赖 React,任何模块都可以订阅或推送 approval.request 事件。
 */

import type { HermesApprovalRequest } from "./types";

type Listener = (req: HermesApprovalRequest) => void;

const listeners = new Set<Listener>();

export function emitApprovalRequest(req: HermesApprovalRequest) {
  listeners.forEach((l) => {
    try { l(req); } catch (e) { console.error("[hermes-approval] listener error", e); }
  });
}

export function onApprovalRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
