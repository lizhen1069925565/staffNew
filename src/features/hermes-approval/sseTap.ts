/**
 * SSE 行级嗅探器:挂在 hermesChatStream 的逐行解析循环里
 *
 * 用法 (在 src/lib/api.ts 的循环中,每读到一行就调用):
 *   import { tapHermesSSE } from "@/features/hermes-approval/sseTap";
 *   ...
 *   for (const line of lines) {
 *     tapHermesSSE(line);   // 嗅探 hermes.approval.request
 *     ...原有逻辑
 *   }
 *
 * 本模块自带 event/data 配对状态机,且只关心
 * `event: hermes.approval.request`,其它事件零干扰。
 */

import { emitApprovalRequest } from "./bus";
import type { HermesApprovalRequest } from "./types";

let pendingEvent: string | null = null;

export function tapHermesSSE(rawLine: string): void {
  const line = rawLine.replace(/\r$/, "");

  // 空行表示一个 SSE 消息结束 -> 重置事件名
  if (line === "") {
    pendingEvent = null;
    return;
  }

  if (line.startsWith("event:")) {
    pendingEvent = line.slice(6).trim();
    return;
  }

  if (line.startsWith("data:") && pendingEvent === "hermes.approval.request") {
    const payload = line.slice(5).trim();
    if (!payload) return;
    try {
      const data = JSON.parse(payload) as HermesApprovalRequest;
      if (data && data.request_id) emitApprovalRequest(data);
    } catch (e) {
      console.warn("[hermes-approval] failed to parse approval payload", e, payload);
    }
  }
}

/** 测试或重置场景使用 */
export function resetHermesSSETap() {
  pendingEvent = null;
}
