/**
 * 极简事件总线: SSE 解析层 -> Provider 弹窗
 */

import type { HermesClarifyRequest } from "./types";

type Listener = (req: HermesClarifyRequest) => void;

const listeners = new Set<Listener>();

export function emitClarifyRequest(req: HermesClarifyRequest) {
  listeners.forEach((l) => {
    try { l(req); } catch (e) { console.error("[hermes-clarify] listener error", e); }
  });
}

export function onClarifyRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
