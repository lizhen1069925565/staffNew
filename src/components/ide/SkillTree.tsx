import { useState } from "react";
import { ChevronRight, Sparkles, MoreHorizontal, Pencil, Trash2, Download, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Skill, SkillFile } from "@/lib/agentConfig";

interface Props {
  skills: Skill[];
  onOpenSkill: (skill: Skill) => void;
  onToggleEnabled?: (skill: Skill) => void;
  onImport?: () => void;
  onOpenFile?: (file: SkillFile, skill: Skill) => void;
}

/** 展开时显示的子文件分组标签 */
const BUCKET_LABELS: Record<string, string> = { scripts: "脚本", references: "参考", assets: "资源" };
const BUCKET_ICONS: Record<string, string> = { scripts: "📜", references: "📖", assets: "🖼️" };

function fileExt(path: string): string {
  const parts = path.split(".");
  return parts.length > 1 ? parts.pop()!.toLowerCase() : "";
}

function fileEmoji(path: string): string {
  const ext = fileExt(path);
  const map: Record<string, string> = {
    py: "🐍", js: "🟨", ts: "🔷", tsx: "⚛️", md: "📝",
    json: "📋", yaml: "🔧", yml: "🔧", sh: "💻", bat: "🪟",
    ps1: "💻", css: "🎨", html: "🌐", svg: "🖼️", png: "🖼️",
    jpg: "🖼️", jpeg: "🖼️", gif: "🖼️", webp: "🖼️",
  };
  return map[ext] ?? "📄";
}

function SkillRow({
  skill,
  onClick,
  onToggleEnabled,
  onOpenFile,
}: {
  skill: Skill;
  onClick: () => void;
  onToggleEnabled?: (skill: Skill) => void;
  onOpenFile?: (file: SkillFile, skill: Skill) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasChildren =
    (skill.scripts?.length ?? 0) > 0 ||
    (skill.references?.length ?? 0) > 0 ||
    (skill.assets?.length ?? 0) > 0;

  // 聚合子文件列表
  const bucketEntries: { bucket: string; label: string; files: SkillFile[] }[] = [];
  for (const b of ["scripts", "references", "assets"] as const) {
    const files = skill[b] ?? [];
    if (files.length > 0) {
      bucketEntries.push({ bucket: b, label: BUCKET_LABELS[b] ?? b, files });
    }
  }

  return (
    <>
      <div
        onClick={(e) => {
          if (hasChildren && (e.target as HTMLElement).closest("[data-action]")) return;
          if (hasChildren) {
            setExpanded(!expanded);
          } else {
            onClick();
          }
        }}
        className={cn(
          "group relative flex items-center gap-1.5 h-7 pr-2 pl-2 rounded-md text-sm cursor-pointer transition-colors",
          "hover:bg-[hsl(var(--surface-2))] text-foreground",
        )}
      >
        {hasChildren ? (
          <ChevronRight
            className={cn("w-3.5 h-3.5 text-subtle transition-transform shrink-0", expanded && "rotate-90")}
          />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <Sparkles className="w-3.5 h-3.5 text-primary/70 shrink-0" />
        <span className="truncate flex-1 text-xs">{skill.name}</span>
        {skill.trigger && (
          <span className="text-[10px] text-subtle font-mono shrink-0">/{skill.trigger}</span>
        )}
        {skill.enabled === false && (
          <span className="text-[10px] text-muted-foreground/50 shrink-0">已禁用</span>
        )}
        {/* 操作按钮 */}
        <button
          data-action="toggle"
          className="p-0.5 rounded hover:bg-background transition-opacity opacity-0 group-hover:opacity-100 shrink-0"
          onClick={(e) => { e.stopPropagation(); onToggleEnabled?.(skill); }}
          title={skill.enabled !== false ? "禁用" : "启用"}
        >
          {skill.enabled !== false ? (
            <Eye className="w-3 h-3 text-subtle" />
          ) : (
            <EyeOff className="w-3 h-3 text-muted-foreground/50" />
          )}
        </button>
        <button
          data-action="edit"
          className="p-0.5 rounded hover:bg-background transition-opacity opacity-0 group-hover:opacity-100 shrink-0"
          onClick={(e) => { e.stopPropagation(); onClick(); }}
          title="编辑"
        >
          <Pencil className="w-3 h-3 text-subtle" />
        </button>
      </div>
      {/* 展开的子文件 */}
      {hasChildren && expanded && (
        <div className="ml-5">
          {bucketEntries.map((entry) => (
            <div key={entry.bucket} className="mb-0.5">
              <div className="flex items-center gap-1 py-0.5 pl-1 text-[10px] text-subtle">
                <span>{BUCKET_ICONS[entry.bucket] ?? "📁"}</span>
                <span className="font-mono">{entry.bucket}/</span>
                <span className="text-muted-foreground">({entry.files.length})</span>
              </div>
              {entry.files.map((f, fi) => (
                <div
                  key={`${entry.bucket}-${fi}`}
                  onClick={(e) => { e.stopPropagation(); onOpenFile?.(f, skill); }}
                  title="点击打开文件"
                  className="flex items-center gap-1.5 pl-6 pr-2 h-6 text-[11px] text-muted-foreground cursor-pointer hover:bg-[hsl(var(--surface-2))] hover:text-foreground rounded"
                >
                  <span className="text-xs">{fileEmoji(f.path)}</span>
                  <span className="truncate font-mono">{f.path.replace(`${entry.bucket}/`, "")}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function SkillTree({ skills, onOpenSkill, onToggleEnabled, onImport, onOpenFile }: Props) {
  return (
    <>
      {skills.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
          <Sparkles className="w-8 h-8 mb-2 opacity-30" />
          <span className="text-xs">暂无技能</span>
        </div>
      ) : (
        skills.map((s) => (
          <SkillRow
            key={s.id}
            skill={s}
            onClick={() => onOpenSkill(s)}
            onToggleEnabled={onToggleEnabled}
            onOpenFile={onOpenFile}
          />
        ))
      )}
    </>
  );
}
