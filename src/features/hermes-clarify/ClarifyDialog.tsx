/**
 * 澄清选择弹窗 — 展示问题 + 可选菜单卡片
 */

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MessageCircle, SendHorizontal } from "lucide-react";
import type { HermesClarifyRequest } from "./types";

interface Props {
  open: boolean;
  request: HermesClarifyRequest | null;
  onSubmit: (answer: string) => Promise<void> | void;
  onClose: () => void;
}

export function ClarifyDialog({ open, request, onSubmit, onClose }: Props) {
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [customText, setCustomText] = useState("");

  const handleChoice = async (answer: string) => {
    setSubmitting(answer);
    try {
      await onSubmit(answer);
      onClose();
    } catch {
    } finally {
      setSubmitting(null);
    }
  };

  const handleCustomSubmit = async () => {
    const text = customText.trim();
    if (!text) return;
    setSubmitting(text);
    try {
      await onSubmit(text);
      setCustomText("");
      onClose();
    } catch {
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-blue-400" />
            Agent 需要你的选择
          </DialogTitle>
        </DialogHeader>

        {request && (
          <div className="space-y-4">
            <p className="text-base font-medium text-foreground leading-relaxed">
              {request.question}
            </p>

            {/* 预定义选项 */}
            <div className="flex flex-col gap-2">
              {request.choices.map((choice, idx) => (
                <Button
                  key={idx}
                  variant="outline"
                  className="justify-start h-auto py-3 px-4 text-left text-sm font-normal 
                             hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700
                             dark:hover:bg-blue-950 dark:hover:border-blue-700 dark:hover:text-blue-300
                             transition-colors"
                  disabled={!!submitting}
                  onClick={() => handleChoice(choice)}
                >
                  <span className="text-xs text-muted-foreground mr-3 font-mono">
                    {String.fromCharCode(65 + idx)}.
                  </span>
                  <span>{choice}</span>
                  {submitting === choice && (
                    <span className="ml-auto text-xs text-muted-foreground animate-pulse">
                      提交中...
                    </span>
                  )}
                </Button>
              ))}
            </div>

            {/* 自定义输入 */}
            <div className="pt-2 border-t">
              <p className="text-xs text-muted-foreground mb-2">或输入自定义回复：</p>
              <div className="flex gap-2">
                <Input
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleCustomSubmit(); }}
                  placeholder="输入你想说的..."
                  disabled={!!submitting}
                  className="h-9 text-sm"
                />
                <Button
                  size="sm"
                  disabled={!!submitting || !customText.trim()}
                  onClick={handleCustomSubmit}
                  className="h-9 px-3"
                >
                  <SendHorizontal className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
