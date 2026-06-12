/**
 * 左侧文档区追加的「深度研究产物」分组。
 * 在 Index.tsx docs 视图里:
 *   <DocTree ... />
 *   <DeepResearchDocSection onOpen={openDoc} />
 *
 * 只在已配置 wsPath + userId 且已有 last sessionId 时拉取并展示。
 */
import { useEffect, useState, useCallback } from "react";
import { ChevronRight, Telescope, RefreshCw, AlertCircle, Loader2 } from "lucide-react";
import type { DocNode } from "@/data/mock";
import { getApiBase } from "@/lib/apiBase";
import { getCurrentUser } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDeepResearchTreeKey, EVT_TREE_REFRESH } from "../settings";

async function fetchAbsTree(path: string): Promise<{ tree: DocNode[] }> {
  const headers: Record<string, string> = {};
  const user = getCurrentUser();
  if (user) headers["X-User-ID"] = user;
  const res = await fetch(
    `${getApiBase()}/api/workspace/abs-tree?path=${encodeURIComponent(path)}`,
    { headers },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

interface Props {
  onOpen: (doc: DocNode) => void;
  activeId?: string | null;
}

export function DeepResearchDocSection({ onOpen, activeId }: Props) {
  const { wsKey, sessionId, ready, wsPath, userId } = useDeepResearchTreeKey();
  const [tree, setTree] = useState<DocNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setErr(null);
    try {
      const data = await fetchAbsTree(wsKey);
      setTree(data.tree ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setTree([]);
    } finally {
      setLoading(false);
    }
  }, [ready, wsKey]);

  useEffect(() => { load(); }, [load]);

  // 监听外部刷新事件(研究进行中 chapter_done / finished 等)
  useEffect(() => {
    const on = () => load();
    window.addEventListener(EVT_TREE_REFRESH, on);
    return () => window.removeEventListener(EVT_TREE_REFRESH, on);
  }, [load]);

  // 研究进行中(ready 且未出错)轮询刷新
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => load(), 8000);
    return () => clearInterval(t);
  }, [ready, load]);

  // 完全没配置:不显示分组,避免污染
  if (!wsPath && !userId && !sessionId) return null;

  return (
    <div className="border-t border-border h-full flex flex-col min-h-0">
      <div
        className="h-7 px-2 flex items-center gap-1 cursor-pointer hover:bg-[hsl(var(--surface-2))] text-xs uppercase tracking-wide text-muted-foreground shrink-0"
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight className={cn("w-3 h-3 transition-transform", open && "rotate-90")} />
        <Telescope className="w-3.5 h-3.5 text-primary" />
        <span className="flex-1 truncate">深度研究文件</span>
        {loading && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
        <button
          title="刷新"
          onClick={(e) => { e.stopPropagation(); load(); }}
          className="p-0.5 rounded hover:bg-background"
        >
          <RefreshCw className="w-3 h-3" />
        </button>
      </div>

      {open && (
        <div className="text-xs flex-1 min-h-0 overflow-auto">
          {!ready && (
            <div className="px-3 py-2 text-muted-foreground">
              {!wsPath || !userId
                ? "请在「后端 API 设置」中配置工作区路径与用户 ID。"
                : "尚未发起深度研究,完成后会自动加载目录。"}
            </div>
          )}
          {ready && err && (
            <div className="px-3 py-2 space-y-1 text-destructive">
              <div className="flex items-start gap-1.5">
                <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                <span className="font-medium">加载失败</span>
              </div>
              <pre className="text-[11px] whitespace-pre-wrap break-all max-h-40 overflow-auto bg-destructive/5 p-1.5 rounded">{err}</pre>
              {/工作区名称非法|403/.test(err) && (
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  当前后端 <code>/api/workspace/tree</code> 仅接受工作区名(白名单),不支持服务器绝对路径。
                  需在后端新增按绝对路径读目录的接口(如 <code>/api/workspace/abs-tree?path=...</code>),
                  前端再切换到该接口才能展示 <code>{`{wsPath}/{userId}/{sessionId}`}</code> 内容。
                </p>
              )}
            </div>
          )}
          {ready && !err && tree.length === 0 && !loading && (
            <div className="px-3 py-2 text-muted-foreground">目录为空</div>
          )}
          {ready && tree.length > 0 && (
            <div className="py-0.5">
              {tree.map((n) => (
                <DRNode key={n.id} node={n} depth={0} onOpen={onOpen} activeId={activeId ?? null} />
              ))}
            </div>
          )}
        </div>
      )}
      {ready && (
        <Tooltip delayDuration={200}>
          <TooltipTrigger asChild>
            <div className="mt-auto shrink-0 px-3 py-1 text-[10px] text-muted-foreground font-mono truncate border-t border-border bg-[hsl(var(--surface-2))]/40 cursor-help">
              {wsKey}
            </div>
          </TooltipTrigger>
          <TooltipContent side="top" align="start" className="max-w-[480px] break-all font-mono text-[11px]">
            {wsKey}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

function DRNode({
  node, depth, onOpen, activeId,
}: { node: DocNode; depth: number; onOpen: (d: DocNode) => void; activeId: string | null }) {
  const isFolder = node.type === "folder";
  const isLeafFolder = isFolder && !node.children?.some((c) => c.type === "folder");
  const [open, setOpen] = useState(!isLeafFolder);
  const isActive = node.id === activeId;
  return (
    <>
      <div
        onClick={() => (isFolder ? setOpen((v) => !v) : onOpen(node))}
        style={{ paddingLeft: 8 + depth * 12 }}
        className={cn(
          "flex items-center gap-1.5 h-6 pr-2 cursor-pointer text-xs",
          isActive ? "bg-[hsl(var(--accent))] text-foreground" : "hover:bg-[hsl(var(--surface-2))] text-foreground",
        )}
      >
        {isFolder ? (
          <ChevronRight className={cn("w-3 h-3 text-subtle transition-transform shrink-0", open && "rotate-90")} />
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <span className="text-sm leading-none shrink-0">{node.emoji ?? (isFolder ? "📁" : "📄")}</span>
        <span className="truncate">{node.name}</span>
      </div>
      {isFolder && open && node.children?.map((c) => (
        <DRNode key={c.id} node={c} depth={depth + 1} onOpen={onOpen} activeId={activeId} />
      ))}
    </>
  );
}
