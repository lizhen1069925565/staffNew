import { Search, Sparkles, Loader2 } from "lucide-react";
import { useState, useRef, useCallback, useEffect } from "react";
import { cn } from "@/lib/utils";
import { searchWorkspace, semanticSearchWorkspace, type WorkspaceSearchResult } from "@/lib/api";

interface Props {
  ws?: string;
  onOpenFile?: (path: string) => void;
}

export function SearchPanel({ ws, onOpenFile }: Props) {
  const [mode, setMode] = useState<"text" | "semantic">("text");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<WorkspaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const doSearch = useCallback(async (query: string) => {
    if (!query.trim()) { setResults([]); return; }
    setLoading(true);
    try {
      const data = mode === "semantic"
        ? await semanticSearchWorkspace(query, ws)
        : await searchWorkspace(query, ws);
      setResults(data.results);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [ws, mode]);

  // 防抖搜索：输入 300ms 后触发
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!q.trim()) { setResults([]); return; }
    timerRef.current = setTimeout(() => doSearch(q), 300);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [q, doSearch]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">搜索</span>
      </div>
      <div className="p-3 space-y-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索全部文档…"
            className="w-full h-8 pl-8 pr-3 text-sm rounded-md border border-border bg-[hsl(var(--surface-2))] focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
        <div className="flex gap-1 p-0.5 bg-[hsl(var(--surface-2))] rounded-md">
          {(["text", "semantic"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={cn(
                "flex-1 h-7 text-xs rounded flex items-center justify-center gap-1 transition-colors",
                mode === m ? "bg-background shadow-soft text-foreground" : "text-muted-foreground",
              )}
            >
              {m === "semantic" && <Sparkles className="w-3 h-3 text-ai" />}
              {m === "text" ? "全文" : "语义"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-3 space-y-2">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> 搜索中…
          </div>
        )}
        {!loading && results.map((r, i) => (
          <div
            key={i}
            className="rounded-md border border-border p-2 hover:bg-[hsl(var(--surface-2))] cursor-pointer"
            onClick={() => onOpenFile?.(r.path)}
          >
            <div className="text-xs font-medium mb-1 text-primary">{r.path}</div>
            <div className="text-xs text-muted-foreground leading-relaxed">
              {r.snippets.length > 0 ? r.snippets[0] : `(${r.lineCount} 行)`}
            </div>
            {r.snippets.length > 1 && (
              <div className="text-[10px] text-subtle mt-1">+{r.snippets.length - 1} 处匹配</div>
            )}
          </div>
        ))}
        {!loading && q && results.length === 0 && (
          <p className="text-xs text-subtle text-center py-8">未找到匹配结果</p>
        )}
        {!q && (
          <p className="text-xs text-subtle text-center py-8">输入关键词以搜索工作区文档</p>
        )}
      </div>
    </div>
  );
}
