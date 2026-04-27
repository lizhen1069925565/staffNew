import { diffLines } from "diff";
import { Check, X, RotateCcw } from "lucide-react";

interface Props {
  before: string;
  after: string;
  onApprove: () => void;
  onReject: () => void;
}

export function DiffView({ before, after, onApprove, onReject }: Props) {
  const parts = diffLines(before, after);
  return (
    <div className="flex flex-col h-full bg-background">
      <div className="flex items-center justify-between px-4 h-10 border-b border-border bg-[hsl(var(--surface-2))]">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium">AI 修改预览</span>
          <span className="text-subtle">·</span>
          <span className="text-success">+{parts.filter((p) => p.added).reduce((a, p) => a + (p.count ?? 0), 0)}</span>
          <span className="text-destructive">-{parts.filter((p) => p.removed).reduce((a, p) => a + (p.count ?? 0), 0)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={onReject} className="h-7 px-2.5 text-xs rounded-md border border-border hover:bg-background flex items-center gap-1">
            <X className="w-3 h-3" /> 拒绝
          </button>
          <button className="h-7 px-2.5 text-xs rounded-md border border-border hover:bg-background flex items-center gap-1">
            <RotateCcw className="w-3 h-3" /> 重新生成
          </button>
          <button onClick={onApprove} className="h-7 px-2.5 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 flex items-center gap-1">
            <Check className="w-3 h-3" /> Approve all
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin font-mono text-[13px] leading-6">
        {parts.map((p, i) => {
          const lines = p.value.split("\n");
          if (lines[lines.length - 1] === "") lines.pop();
          const cls = p.added ? "diff-add" : p.removed ? "diff-del" : "";
          const sign = p.added ? "+" : p.removed ? "-" : " ";
          return (
            <div key={i}>
              {lines.map((ln, j) => (
                <div key={j} className={`flex px-4 ${cls}`}>
                  <span className="w-6 text-subtle select-none">{sign}</span>
                  <span className="whitespace-pre-wrap break-all">{ln || " "}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}