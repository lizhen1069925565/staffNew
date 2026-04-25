import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Sparkles } from "lucide-react";
import { useState } from "react";

interface Props {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  onSubmit: (data: { type: string; brief: string; targets: string }) => void;
}

const types = [
  { id: "generate", label: "生成", emoji: "✨" },
  { id: "rewrite", label: "重写", emoji: "🔄" },
  { id: "translate", label: "翻译", emoji: "🌐" },
  { id: "summarize", label: "摘要", emoji: "📌" },
  { id: "style", label: "风格统一", emoji: "🎨" },
];

export function QuestDrawer({ open, onOpenChange, onSubmit }: Props) {
  const [type, setType] = useState("translate");
  const [brief, setBrief] = useState("");
  const [targets, setTargets] = useState("docs/api/*.md");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[440px] sm:max-w-none flex flex-col">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-ai" /> 新建 Quest
          </SheetTitle>
          <SheetDescription>定义一次批量文档智能任务，Agent 会在后台执行并进入 Review 队列。</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 mt-4 flex-1 overflow-y-auto">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">任务类型</label>
            <div className="grid grid-cols-5 gap-1.5">
              {types.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setType(t.id)}
                  className={`h-16 rounded-md border text-xs flex flex-col items-center justify-center gap-1 transition ${
                    type === t.id ? "border-primary bg-primary/5 text-primary" : "border-border hover:bg-[hsl(var(--surface-2))]"
                  }`}
                >
                  <span className="text-lg">{t.emoji}</span>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">目标文档（glob / 标签 / 选择）</label>
            <input
              value={targets}
              onChange={(e) => setTargets(e.target.value)}
              className="w-full h-9 px-3 text-sm rounded-md border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">任务描述 / 风格指南</label>
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={6}
              placeholder="例如：把 docs/api/ 下所有 Markdown 翻译为简体中文，保留代码块原文，技术术语首次出现给中英对照…"
              className="w-full p-3 text-sm rounded-md border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <button onClick={() => onOpenChange(false)} className="h-9 px-3 text-sm rounded-md border border-border hover:bg-[hsl(var(--surface-2))]">取消</button>
          <button
            onClick={() => { onSubmit({ type, brief, targets }); onOpenChange(false); }}
            className="h-9 px-4 text-sm rounded-md ai-gradient text-white hover:opacity-95 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> 启动 Quest
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}