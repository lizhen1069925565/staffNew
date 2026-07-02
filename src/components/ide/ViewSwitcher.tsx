import { FileEdit, Code, Columns, GitCompare, Eye } from "lucide-react";
import { cn } from "@/lib/utils";

export type ViewMode = "edit" | "source" | "split" | "preview" | "diff";

interface Props {
  mode: ViewMode;
  onChange: (m: ViewMode) => void;
  hasDiff?: boolean;
}

export function ViewSwitcher({ mode, onChange, hasDiff }: Props) {
  const items: { id: ViewMode; label: string; Icon: typeof FileEdit; disabled?: boolean }[] = [
    { id: "edit", label: "编辑", Icon: FileEdit },
    { id: "source", label: "源码", Icon: Code },
    { id: "split", label: "对照", Icon: Columns },
    { id: "preview", label: "预览", Icon: Eye },
    { id: "diff", label: "Diff", Icon: GitCompare, disabled: !hasDiff },
  ];
  return (
    <div className="flex gap-0.5 p-0.5 bg-[hsl(var(--surface-2))] rounded-md border border-border">
      {items.map((it) => {
        const Ic = it.Icon;
        const active = mode === it.id;
        return (
          <button
            key={it.id}
            disabled={it.disabled}
            onClick={() => onChange(it.id)}
            className={cn(
              "h-6 px-2 text-[11px] rounded flex items-center gap-1 transition-colors",
              active ? "bg-background shadow-soft text-foreground" : "text-muted-foreground hover:text-foreground",
              it.disabled && "opacity-40 cursor-not-allowed",
            )}
          >
            <Ic className="w-3 h-3" />
            {it.label}
            {it.id === "diff" && hasDiff && <span className="w-1 h-1 rounded-full bg-warning ml-0.5" />}
          </button>
        );
      })}
    </div>
  );
}