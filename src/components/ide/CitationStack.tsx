import { useState } from "react";
import { Quote, X, ChevronDown, ChevronUp, FileText, ExternalLink } from "lucide-react";
import type { Citation } from "@/data/mock";

interface Props {
  citations: Citation[];
  onRemove: (id: string) => void;
  onClear: () => void;
  /** 点击引用跳转到对应文档 */
  onNavigate?: (docId?: string, docName?: string) => void;
}

export function CitationStack({ citations, onRemove, onClear, onNavigate }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (citations.length === 0) return null;
  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-primary flex items-center gap-1">
          <Quote className="w-3 h-3" /> 引用 {citations.length} 段
        </span>
        <button onClick={onClear} className="text-[10px] text-subtle hover:text-foreground">清空</button>
      </div>
      <div className="space-y-1 max-h-48 overflow-y-auto scrollbar-thin">
        {citations.map((c, idx) => {
          const isExpanded = expandedId === c.id;
          return (
            <div
              key={c.id}
              className="group rounded bg-background border border-border overflow-hidden"
            >
              {/* 头部：文档名 + 操作按钮 */}
              <div className="flex items-center gap-1 px-2 py-1.5">
                <FileText className="w-3 h-3 text-primary shrink-0" />
                <span className="text-[10px] text-primary font-medium truncate flex-1">
                  {c.docName}{c.page ? ` · 第 ${c.page} 页` : ""}
                </span>
                {/* 引用序号 */}
                <span className="text-[9px] text-muted-foreground bg-muted px-1 rounded shrink-0">#{idx + 1}</span>
                {/* 展开/收起 */}
                <button
                  onClick={() => setExpandedId(isExpanded ? null : c.id)}
                  className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))] opacity-60 group-hover:opacity-100 shrink-0"
                  title={isExpanded ? "收起" : "查看全文"}
                >
                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {/* 跳转到文档 */}
                {onNavigate && c.docId && (
                  <button
                    onClick={() => onNavigate(c.docId, c.docName)}
                    className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))] opacity-0 group-hover:opacity-100 shrink-0"
                    title="跳转到文档"
                  >
                    <ExternalLink className="w-3 h-3 text-primary" />
                  </button>
                )}
                {/* 删除 */}
                <button
                  onClick={() => onRemove(c.id)}
                  className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))] opacity-0 group-hover:opacity-100 shrink-0"
                  title="移除引用"
                >
                  <X className="w-3 h-3 text-subtle" />
                </button>
              </div>
              {/* 引用摘要（始终显示前2行） */}
              <div className="px-2 pb-1.5 text-[11px] text-muted-foreground leading-snug">
                {isExpanded ? (
                  <div className="whitespace-pre-wrap">{c.text}</div>
                ) : (
                  <div className="line-clamp-2">{c.text}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
