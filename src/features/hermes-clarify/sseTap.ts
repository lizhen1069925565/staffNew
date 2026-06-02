/**
 * SSE 行级嗅探器: 捕获 hermes.clarify.request 事件
 *
 * 用法：在 src/lib/api.ts 的每一行循环中调用 tapHermesClarifySSE(line)
 */

import { emitClarifyRequest } from "./bus";
import type { HermesClarifyRequest } from "./types";

let pendingEvent: string | null = null;

export function tapHermesClarifySSE(rawLine: string): void {
  const line = rawLine.replace(/\r$/, "");

  if (line === "") {
    pendingEvent = null;
    return;
  }

  if (line.startsWith("event:")) {
    pendingEvent = line.slice(6).trim();
    return;
  }

  if (line.startsWith("data:") && pendingEvent === "hermes.clarify.request") {
    const payload = line.slice(5).trim();
    if (!payload) return;
    try {
      const data = JSON.parse(payload) as HermesClarifyRequest;
      if (data?.clarify_id && (data?.choices?.length > 0 || data?.choices === null)) {
        emitClarifyRequest(data);
      }
    } catch (e) {
      console.warn("[hermes-clarify] failed to parse", e, payload);
    }
  }
}

export function resetHermesClarifySSETap() {
  pendingEvent = null;
}
