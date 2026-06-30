import { Plus, Loader2, CheckCircle2, ClipboardCheck } from "lucide-react";
import type { QuestData } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  quests: QuestData[];
  onNew: () => void;
  onOpen: (q: QuestData) => void;
}

const statusMeta = {
  running: { label: "进行中", cls: "bg-ai/10 text-ai", Icon: Loader2 },
  review: { label: "待审批", cls: "bg-warning/10 text-warning", Icon: ClipboardCheck },
  done: { label: "已完成", cls: "bg-success/10 text-success", Icon: CheckCircle2 },
};

export function QuestList({ quests, onNew, onOpen }: Props) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Quest 任务</span>
        <button onClick={onNew} className="text-xs flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[hsl(var(--surface-2))] text-primary">
          <Plus className="w-3.5 h-3.5" /> 新建
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-2">
        {quests.map((q) => {
          const m = statusMeta[q.status];
          const Icon = m.Icon;
          return (
            <button
              key={q.id}
              onClick={() => onOpen(q)}
              className="w-full text-left rounded-lg border border-border bg-[hsl(var(--surface))] hover:border-primary/40 hover:shadow-soft transition-all p-3"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="text-sm font-medium leading-snug">{q.title}</span>
                <span className={cn("shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1", m.cls)}>
                  <Icon className={cn("w-3 h-3", q.status === "running" && "animate-spin")} />
                  {m.label}
                </span>
              </div>
              <div className="h-1 rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    q.status === "done" ? "bg-success" : q.status === "review" ? "bg-warning" : "ai-gradient",
                  )}
                  style={{ width: `${(q.progress / q.total) * 100}%` }}
                />
              </div>
              <div className="flex items-center justify-between mt-1.5 text-[11px] text-subtle">
                <span>{q.progress}/{q.total} · {q.startedAt}</span>
                <span>#{q.id}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}