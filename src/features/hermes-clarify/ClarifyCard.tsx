/**
 * 内联澄清卡片 — 在会话中渲染（非弹窗）
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MessageCircle, Send, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HermesClarifyRequest } from "./types";

interface Props {
  request: HermesClarifyRequest;
  /** 已提交的答案（非空时置灰卡片不可再交互） */
  submittedAnswer?: string;
  /** 嵌入流式气泡内时不渲染头像 */
  inline?: boolean;
  onSubmit?: (answer: string) => Promise<void> | void;
}

export function ClarifyInlineCard({ request, submittedAnswer, inline, onSubmit }: Props) {
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [customText, setCustomText] = useState("");

  const isDone = !!submittedAnswer;

  const handleChoice = async (answer: string) => {
    setSubmitting(answer);
    try {
      await onSubmit?.(answer);
    } finally {
      setSubmitting(null);
    }
  };

  const handleCustomSubmit = async () => {
    const text = customText.trim();
    if (!text) return;
    setSubmitting(text);
    try {
      await onSubmit?.(text);
      setCustomText("");
    } finally {
      setSubmitting(null);
    }
  };

  const content = (
    <div className={cn(
      "rounded-2xl rounded-tl-sm bg-background border shadow-soft p-3.5 space-y-3",
      inline ? "w-full" : "max-w-[88%]",
      isDone ? "border-green-200 dark:border-green-800 opacity-75" : "border-blue-200 dark:border-blue-800"
    )}>
        <div className="flex items-center gap-1.5">
          {isDone ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
              <span className="text-xs font-medium text-green-600 dark:text-green-400">已回复</span>
            </>
          ) : (
            <>
              <MessageCircle className="w-3.5 h-3.5 text-blue-500" />
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Agent 需要确认</span>
            </>
          )}
        </div>
        <p className="text-sm font-medium text-foreground leading-relaxed">
          {request.question}
        </p>

        {/* 预定义选项 */}
        {request.choices && request.choices.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {request.choices.map((choice, idx) => {
            const isSelected = isDone && submittedAnswer === choice;
            return (
            <Button
              key={idx}
              variant={isSelected ? "default" : "outline"}
              className={cn(
                "justify-start h-auto py-2.5 px-3 text-left text-sm font-normal transition-colors",
                !isDone && "hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 dark:hover:bg-blue-950 dark:hover:border-blue-700 dark:hover:text-blue-300",
                isSelected && "bg-green-500/15 border-green-500/40 text-green-700 dark:text-green-300 hover:bg-green-500/20"
              )}
              disabled={!!submitting || isDone}
              onClick={() => handleChoice(choice)}
            >
              <span className="text-xs text-muted-foreground mr-2.5 font-mono shrink-0">
                {String.fromCharCode(65 + idx)}.
              </span>
              <span className="flex-1">{choice}</span>
              {isSelected && (
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0 ml-1" />
              )}
              {submitting === choice && (
                <span className="ml-auto text-[11px] text-muted-foreground animate-pulse shrink-0">
                  提交中...
                </span>
              )}
            </Button>
          )})}
        </div>
        )}

        {/* 自定义输入 */}
        {request.choices && request.choices.length > 0 && (
        <div className="pt-2 border-t border-border">
          <p className="text-[11px] text-muted-foreground mb-2">或输入自定义回复：</p>
          <div className="flex gap-2">
            <Input
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !isDone) handleCustomSubmit(); }}
              placeholder={isDone ? "已回复" : "输入你想说的..."}
              disabled={!!submitting || isDone}
              className="h-8 text-sm"
            />
            <Button
              size="sm"
              disabled={!!submitting || isDone || !customText.trim()}
              onClick={handleCustomSubmit}
              className="h-8 px-3"
            >
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
        )}
        {/* 开放式问题：仅输入框 */}
        {(!request.choices || request.choices.length === 0) && (
        <div className="flex gap-2">
          <Input
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !isDone) handleCustomSubmit(); }}
            placeholder={isDone ? "已回复" : "输入你的回答..."}
            disabled={!!submitting || isDone}
            className="h-8 text-sm"
          />
          <Button
            size="sm"
            disabled={!!submitting || isDone || !customText.trim()}
            onClick={handleCustomSubmit}
            className="h-8 px-3"
          >
            <Send className="w-3.5 h-3.5" />
          </Button>
        </div>
        )}
      </div>
  );

  if (inline) return <div className="animate-in fade-in slide-in-from-left-1 duration-200">{content}</div>;

  return (
    <div className="flex items-start gap-2 animate-in fade-in slide-in-from-left-1 duration-200">
      <div className="w-6 h-6 rounded-full ai-gradient grid place-items-center text-white shadow-soft shrink-0 mt-1">
        <MessageCircle className="w-3.5 h-3.5" />
      </div>
      {content}
    </div>
  );
}
