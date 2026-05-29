/**
 * 审批弹窗 UI
 */

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ShieldAlert, Check, ShieldCheck, X } from "lucide-react";
import type { HermesApprovalRequest, ApprovalChoice } from "./types";

interface Props {
  open: boolean;
  request: HermesApprovalRequest | null;
  onResolve: (choice: ApprovalChoice) => Promise<void> | void;
  onClose: () => void;
}

export function ApprovalDialog({ open, request, onResolve, onClose }: Props) {
  const [submitting, setSubmitting] = useState<ApprovalChoice | null>(null);

  const handle = async (choice: ApprovalChoice) => {
    setSubmitting(choice);
    try {
      await onResolve(choice);
      // 拒绝或批准后都关闭弹窗
      onClose();
    } catch {
      // 失败时保留弹窗让用户重试
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl flex flex-col max-h-[85vh]">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-500" />
            需要您的审批
          </DialogTitle>
          <DialogDescription>
            Agent 准备执行一个被拦截的工具调用，请确认是否放行。
          </DialogDescription>
        </DialogHeader>

        {request && (
          <div className="space-y-3 text-sm overflow-y-auto flex-1 min-h-0">
            <div>
              <div className="text-muted-foreground text-xs mb-1">工具</div>
              <div className="font-mono">{request.tool}</div>
            </div>

            {request.command && (
              <div>
                <div className="text-muted-foreground text-xs mb-1">命令</div>
                <pre className="bg-muted rounded p-2 text-xs overflow-x-auto whitespace-pre-wrap break-all">{request.command}</pre>
              </div>
            )}

            {request.description && (
              <div>
                <div className="text-muted-foreground text-xs mb-1">拦截原因</div>
                <div>{request.description}</div>
              </div>
            )}

            {request.pattern_keys && request.pattern_keys.length > 0 && (
              <div>
                <div className="text-muted-foreground text-xs mb-1">命中规则</div>
                <div className="flex flex-wrap gap-1">
                  {request.pattern_keys.map((k) => (
                    <span key={k} className="text-xs px-2 py-0.5 rounded bg-muted font-mono">{k}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 shrink-0 border-t">
          <Button variant="outline" disabled={!!submitting} onClick={() => handle("deny")}>
            <X className="w-4 h-4" /> 拒绝
          </Button>
          <Button variant="secondary" disabled={!!submitting} onClick={() => handle("approve_once")}>
            <Check className="w-4 h-4" /> 批准一次
          </Button>
          <Button disabled={!!submitting} onClick={() => handle("approve_always")}>
            <ShieldCheck className="w-4 h-4" /> 永久批准
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
