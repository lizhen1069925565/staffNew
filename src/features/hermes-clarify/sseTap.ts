/**
 * SSE 行级嗅探器: 捕获 hermes.clarify.request 事件
 *
 * 用法：在 src/lib/api.ts 的每一行循环中调用 tapHermesClarifySSE(line)
 */

import { emitClarifyRequest } from "./bus";
import type { HermesClarifyRequest } from "./types";

let pendingEvent: string | null = null;

function emitPayload(payload: string): void {
  if (!payload) return;
  try {
    const parsed = JSON.parse(payload);
    const data = (parsed?.event === "hermes.clarify.request" && parsed?.data)
      ? parsed.data
      : parsed;
    if (data?.clarify_id && (Array.isArray(data?.choices) || data?.choices === null)) {
      emitClarifyRequest(data as HermesClarifyRequest);
    }
  } catch (e) {
    console.warn("[hermes-clarify] failed to parse", e, payload);
  }
}

export function tapHermesClarifySSE(rawLine: string): void {
  const line = rawLine.replace(/\r$/, "");
  const trimmed = line.trim();

  if (trimmed === "") {
    pendingEvent = null;
    return;
  }

  if (trimmed.startsWith("event:")) {
    pendingEvent = trimmed.slice(6).trim();
    return;
  }

  if (trimmed.startsWith("hermes.clarify.request")) {
    const payload = trimmed.slice("hermes.clarify.request".length).trim();
    emitPayload(payload);
    return;
  }

  if (trimmed.startsWith("data:") && pendingEvent === "hermes.clarify.request") {
    emitPayload(trimmed.slice(5).trim());
  }
}

export function resetHermesClarifySSETap() {
  pendingEvent = null;
}
