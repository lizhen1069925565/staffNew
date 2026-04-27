import { useState } from "react";
import { FileText, BookOpen, CheckSquare, LayoutTemplate, Search, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { BackendSettingsDialog } from "@/components/BackendSettingsDialog";

export type ActivityView = "docs" | "wiki" | "quests" | "templates" | "search" | "settings";

const items: { id: ActivityView; icon: typeof FileText; label: string }[] = [
  { id: "docs", icon: FileText, label: "文档" },
  { id: "wiki", icon: BookOpen, label: "知识库" },
  { id: "quests", icon: CheckSquare, label: "Quest" },
  { id: "templates", icon: LayoutTemplate, label: "模板" },
  { id: "search", icon: Search, label: "搜索" },
];

interface Props {
  active: ActivityView;
  onChange: (v: ActivityView) => void;
  questBadge?: number;
}

export function ActivityBar({ active, onChange, questBadge = 0 }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <nav className="w-14 shrink-0 flex flex-col items-center py-2 gap-1 bg-[hsl(var(--surface))] border-r border-border">
        {items.map((it) => {
          const Icon = it.icon;
          const isActive = active === it.id;
          return (
            <button
              key={it.id}
              onClick={() => onChange(it.id)}
              title={it.label}
              className={cn(
                "relative w-10 h-10 grid place-items-center rounded-md transition-colors group",
                isActive
                  ? "bg-[hsl(var(--accent))] text-primary"
                  : "text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--surface-2))]",
              )}
            >
              {isActive && (
                <span className="absolute -left-2 top-2 bottom-2 w-0.5 rounded-r bg-primary" />
              )}
              <Icon className="w-[18px] h-[18px]" />
              {it.id === "quests" && questBadge > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[14px] h-[14px] px-1 rounded-full bg-primary text-white text-[9px] grid place-items-center font-semibold">
                  {questBadge}
                </span>
              )}
            </button>
          );
        })}
        <div className="flex-1" />
        <button
          onClick={() => setSettingsOpen(true)}
          className="w-10 h-10 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--surface-2))] transition-colors"
          title="后端设置"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </nav>
      <BackendSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

export function ActivityBar({ active, onChange, questBadge = 0 }: Props) {
  return (
    <nav className="w-14 shrink-0 flex flex-col items-center py-2 gap-1 bg-[hsl(var(--surface))] border-r border-border">
      {items.map((it) => {
        const Icon = it.icon;
        const isActive = active === it.id;
        return (
          <button
            key={it.id}
            onClick={() => onChange(it.id)}
            title={it.label}
            className={cn(
              "relative w-10 h-10 grid place-items-center rounded-md transition-colors group",
              isActive
                ? "bg-[hsl(var(--accent))] text-primary"
                : "text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--surface-2))]",
            )}
          >
            {isActive && (
              <span className="absolute -left-2 top-2 bottom-2 w-0.5 rounded-r bg-primary" />
            )}
            <Icon className="w-[18px] h-[18px]" />
            {it.id === "quests" && questBadge > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[14px] h-[14px] px-1 rounded-full bg-primary text-white text-[9px] grid place-items-center font-semibold">
                {questBadge}
              </span>
            )}
          </button>
        );
      })}
      <div className="flex-1" />
      <button
        onClick={() => onChange("settings")}
        className="w-10 h-10 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--surface-2))] transition-colors"
        title="设置"
      >
        <Settings className="w-[18px] h-[18px]" />
      </button>
    </nav>
  );
}