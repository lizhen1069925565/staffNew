/**
 * Hermes 审批功能 - 独立模块
 *
 * 与业务源码解耦,挂载方式:
 *   1. 在 src/lib/api.ts 的 hermesChatStream SSE 行循环里调用 tapHermesSSE(line)
 *   2. 在 App 根节点渲染 <HermesApprovalProvider />
 *
 * 仅这两处接入,其它逻辑全部在本目录内。
 */

export { tapHermesSSE } from "./sseTap";
export { HermesApprovalProvider } from "./ApprovalProvider";
export { onApprovalRequest, emitApprovalRequest } from "./bus";
export { submitApproval } from "./api";
export type { HermesApprovalRequest, ApprovalChoice } from "./types";
