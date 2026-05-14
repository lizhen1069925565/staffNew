/**
 * 全局审批 Provider
 *
 * 在 App 根节点挂载一次,即可监听所有 Hermes SSE 流推送的
 * `hermes.approval.request` 事件并弹窗。
 *
 * 多个请求按队列顺序逐个处理。
 */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApprovalDialog } from "./ApprovalDialog";
import { onApprovalRequest } from "./bus";
import { submitApproval } from "./api";
import type { HermesApprovalRequest, ApprovalChoice } from "./types";

export function HermesApprovalProvider() {
  const [queue, setQueue] = useState<HermesApprovalRequest[]>([]);

  useEffect(() => {
    return onApprovalRequest((req) => {
      setQueue((q) => (q.some((x) => x.request_id === req.request_id) ? q : [...q, req]));
    });
  }, []);

  const current = queue[0] ?? null;

  const handleResolve = async (choice: ApprovalChoice) => {
    if (!current) return;
    try {
      await submitApproval(current.request_id, choice);
      const labels: Record<ApprovalChoice, string> = {
        approve_once: "已批准本次执行",
        approve_always: "已加入白名单",
        deny: "已拒绝执行",
      };
      toast.success(labels[choice]);
    } catch (e) {
      toast.error("审批提交失败", { description: (e as Error).message });
      return; // 保留弹窗让用户重试
    }
    setQueue((q) => q.slice(1));
  };

  return <ApprovalDialog open={!!current} request={current} onResolve={handleResolve} />;
}
