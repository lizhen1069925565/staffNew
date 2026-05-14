/**
 * 调用后端审批接口 POST /api/hermes/approval
 *
 * 注意:必须在 SSE 连接保持打开的状态下调用。
 */

import { getApiBase } from "@/lib/apiBase";
import type { ApprovalChoice } from "./types";

export async function submitApproval(
  request_id: string,
  choice: ApprovalChoice,
): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/hermes/approval`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id, [choice]: true }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`审批接口 ${res.status}: ${text}`);
  }
}
