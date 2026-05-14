import { useEffect, useState } from "react";
import { Plus, Trash2, Pencil, Server, Loader2, RefreshCw, Code2, FileJson, Play, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchMcpServers, fetchMcpServer, deleteMcpServer, startMcpServer, stopMcpServer, statusMcpServer, type MCPServerData, type McpProcessStatus } from "@/lib/api";
import { toast } from "sonner";
import { MCPEditor } from "./MCPEditor";

export function MCPList() {
  const [servers, setServers] = useState<MCPServerData[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<MCPServerData | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [runningMap, setRunningMap] = useState<Record<string, McpProcessStatus>>({});
  const [startingMap, setStartingMap] = useState<Record<string, boolean>>({});

  const load = async () => {
    setLoading(true);
    try {
      const data = await fetchMcpServers();
      setServers(data);
    } catch {
      toast.error("加载 MCP Server 列表失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // 首次加载时轮询所有 server 状态
  useEffect(() => {
    if (servers.length === 0) return;
    const poll = async () => {
      const map: Record<string, McpProcessStatus> = {};
      for (const s of servers) {
        try {
          map[s.id] = await statusMcpServer(s.id);
        } catch { /* ignore */ }
      }
      setRunningMap(map);
    };
    poll();
  }, [servers.length]);

  const handleStart = async (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    setStartingMap((p) => ({ ...p, [id]: true }));
    try {
      const res = await startMcpServer(id);
      toast.success(`「${name}」已启动`, { description: `端口 ${res.port}，PID ${res.pid}` });
      setRunningMap((p) => ({ ...p, [id]: { running: true, pid: res.pid, port: res.port } }));
    } catch (err) {
      toast.error(`「${name}」启动失败`, { description: String(err) });
    } finally {
      setStartingMap((p) => ({ ...p, [id]: false }));
    }
  };

  const handleStop = async (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    setStartingMap((p) => ({ ...p, [id]: true }));
    try {
      await stopMcpServer(id);
      toast.success(`「${name}」已停止`);
      setRunningMap((p) => ({ ...p, [id]: { running: false, pid: null } }));
    } catch (err) {
      toast.error(`「${name}」停止失败`, { description: String(err) });
    } finally {
      setStartingMap((p) => ({ ...p, [id]: false }));
    }
  };

  const handleCreate = () => {
    const blank: MCPServerData = {
      id: "",
      name: "新 MCP Server",
      description: "",
      language: "python",
      port: 10501,
      enabled: true,
      source: { kind: "manual" },
      tools: [],
      files: [],
    };
    setEditing(blank);
    setIsNew(true);
    setEditorOpen(true);
  };

  const handleEdit = async (s: MCPServerData) => {
    try {
      const full = await fetchMcpServer(s.id);
      setEditing(full);
    } catch {
      toast.error("加载 MCP Server 详情失败");
      return;
    }
    setIsNew(false);
    setEditorOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("确定要删除此 MCP Server 吗？")) return;
    try {
      await deleteMcpServer(id);
      setServers((prev) => prev.filter((s) => s.id !== id));
      toast.success("已删除");
    } catch {
      toast.error("删除失败");
    }
  };

  const handleSaved = (saved: MCPServerData) => {
    if (isNew) {
      setServers((prev) => [...prev, saved]);
    } else {
      setServers((prev) => prev.map((s) => s.id === saved.id ? saved : s));
    }
    setEditorOpen(false);
    setEditing(null);
  };

  const langIcon = (lang: string) => {
    switch (lang) {
      case "python": return <Code2 className="w-3.5 h-3.5 text-blue-400" />;
      case "javascript": return <FileJson className="w-3.5 h-3.5 text-yellow-400" />;
      default: return <Server className="w-3.5 h-3.5" />;
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">MCP Servers</span>
        <div className="flex items-center gap-1">
          <button onClick={load} className="p-1 hover:bg-[hsl(var(--surface-2))] rounded" title="刷新">
            <RefreshCw className="w-3 h-3 text-muted-foreground" />
          </button>
          <button onClick={handleCreate} className="text-xs flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[hsl(var(--surface-2))] text-primary">
            <Plus className="w-3.5 h-3.5" /> 新建
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-2">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {!loading && servers.length === 0 && (
          <div className="text-center py-8 text-xs text-subtle">
            <Server className="w-8 h-8 mx-auto mb-2 opacity-30" />
            暂无 MCP Server<br />
            <button onClick={handleCreate} className="text-primary hover:underline mt-1">点击新建</button>
          </div>
        )}
        {servers.map((s) => (
          <button
            key={s.id}
            onClick={() => handleEdit(s)}
            className="w-full text-left rounded-lg border border-border bg-[hsl(var(--surface))] hover:border-primary/40 hover:shadow-soft transition-all p-3 group"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {langIcon(s.language)}
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{s.name}</div>
                  {s.description && (
                    <div className="text-[10px] text-subtle truncate mt-0.5">{s.description}</div>
                  )}
                </div>
              </div>
              <div className="flex items-center shrink-0 gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <span
                  role="button"
                  onClick={(e) => { e.stopPropagation(); handleDelete(s.id); }}
                  className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                  title="删除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-2 text-[10px] text-subtle">
              {(() => {
                const status = runningMap[s.id];
                const starting = startingMap[s.id];
                const isRunning = status?.running;
                if (starting) {
                  return <Loader2 className="w-3 h-3 animate-spin text-primary" />;
                }
                if (isRunning) {
                  return (
                    <button
                      onClick={(e) => handleStop(e, s.id, s.name)}
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/10 text-red-500 hover:bg-red-500/20"
                      title={`停止 (PID ${status?.pid})`}
                    >
                      <Square className="w-2.5 h-2.5" /> 停止
                    </button>
                  );
                }
                return (
                  <button
                    onClick={(e) => handleStart(e, s.id, s.name)}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-success/10 text-success hover:bg-success/20"
                    title="一键启动"
                  >
                    <Play className="w-2.5 h-2.5" /> 启动
                  </button>
                );
              })()}
              <span className={cn(
                "px-1.5 py-0.5 rounded text-[10px] font-medium",
                s.language === "python" ? "bg-blue-500/10 text-blue-500" : "bg-yellow-500/10 text-yellow-600",
              )}>
                {s.language === "python" ? "Python" : "JavaScript"}
              </span>
              <span>端口 {s.port}</span>
              <span>· {s.tools?.length ?? 0} 个工具</span>
              {s.source?.kind === "ai-generated" && (
                <span className="px-1.5 py-0.5 rounded bg-ai/10 text-ai text-[10px]">AI 生成</span>
              )}
              <span className={cn(
                "ml-auto px-1.5 py-0.5 rounded text-[10px]",
                s.enabled ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
              )}>
                {s.enabled ? "启用" : "禁用"}
              </span>
            </div>
          </button>
        ))}
      </div>

      {editing && (
        <MCPEditor
          open={editorOpen}
          server={editing}
          isNew={isNew}
          onOpenChange={(v) => {
            if (!v) { setEditorOpen(false); setEditing(null); }
          }}
          onSave={handleSaved}
        />
      )}
    </div>
  );
}
