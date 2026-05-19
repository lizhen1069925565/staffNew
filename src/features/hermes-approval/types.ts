/**
 * Hermes 审批拦截事件类型 (后端 SSE 推送)
 *
 * 后端在执行高危工具(如 terminal)前会暂停 Agent 线程,
 * 通过 SSE 发送 `event: hermes.approval.request`,
 * 前端弹窗让用户选择「批准一次 / 永久批准 / 拒绝」,
 * 然后 POST /v1/approvals 唤醒后端。
 */

export type ApprovalChoice = "approve_once" | "approve_always" | "deny";

export interface HermesApprovalRequest {
  request_id: string;
  tool: string;
  command?: string;
  description?: string;
  pattern_keys?: string[];
  session_id?: string;
}
