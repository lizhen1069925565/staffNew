import { X, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

export interface OpenTab {
  id: string;
  name: string;
  emoji?: string;
  dirty?: boolean;
}

interface Props {
  tabs: OpenTab[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}

export function EditorTabs({ tabs, activeId, onSelect, onClose }: Props) {
  if (tabs.length === 0) return null;
  return (
    <div className="flex items-stretch h-9 bg-[hsl(var(--surface-2))] border-b border-border overflow-x-auto scrollbar-thin">
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <button
            key={t.id}
            onClick={() => onSelect(t.id)}
            className={cn(
              "group flex items-center gap-1.5 pl-3 pr-2 text-xs border-r border-border transition-colors max-w-[220px] shrink-0",
              active ? "bg-background text-foreground" : "text-muted-foreground hover:bg-background/50",
            )}
          >
            <span className="text-sm">{t.emoji ?? <FileText className="w-3 h-3" />}</span>
            <span className="truncate">{t.name}</span>
            {t.dirty && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
            <span
              role="button"
              onClick={(e) => { e.stopPropagation(); onClose(t.id); }}
              className="ml-1 p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-[hsl(var(--surface-2))]"
            >
              <X className="w-3 h-3" />
            </span>
          </button>
        );
      })}
    </div>
  );
}