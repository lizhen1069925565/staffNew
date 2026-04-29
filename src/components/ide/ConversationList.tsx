import { useState } from "react";
import { Plus, Search, MessageCircle, Trash2, Check, X, Pencil, Smartphone, Terminal, AlertTriangle, Wifi } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/data/mock";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

interface Props {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}

function fmtTime(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const diffDays = Math.floor((now.getTime() - ts) / 86400000);
  if (diffDays < 7) return `${diffDays} 天前`;
  return d.toLocaleDateString();
}

/* ─── 平台图标 ─── */
function PlatformIcon({ platform }: { platform?: string }) {
  const p = (platform ?? "").toLowerCase();
  if (p === "wechat" || p.includes("微信"))
    return <Smartphone className="w-3.5 h-3.5 mt-0.5 shrink-0 text-green-500" />;
  if (p.includes("wechat") || p.includes("微信") || p.includes("clawbot"))
    return <Smartphone className="w-3.5 h-3.5 mt-0.5 shrink-0 text-green-500" />;
  if (p.includes("cli") || p.includes("tui"))
    return <Terminal className="w-3.5 h-3.5 mt-0.5 shrink-0 text-muted-foreground" />;
  if (p !== "quill" && p)
    return <MessageCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-blue-400" />;
  return <MessageCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" />;
}

export function ConversationList({ conversations, activeId, onSelect, onNew, onRename, onDelete }: Props) {
  const [q, setQ] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);

  const filtered = conversations
    .filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      // ★ 微信会话置顶
      if (a.platform === "wechat" && b.platform !== "wechat") return -1;
      if (a.platform !== "wechat" && b.platform === "wechat") return 1;
      return b.updatedAt - a.updatedAt;
    });

  return (
    <div className="flex flex-col h-full">
      <div className="p-2 border-b border-border space-y-2">
        <button
          onClick={onNew}
          className="w-full h-8 rounded-md ai-gradient text-white text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-95 shadow-soft"
        >
          <Plus className="w-3.5 h-3.5" /> 新建对话
        </button>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索对话…"
            className="w-full h-7 pl-7 pr-2 text-xs rounded-md bg-[hsl(var(--surface-2))] border border-transparent focus:border-primary/40 focus:outline-none"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-1.5 space-y-0.5">
        {filtered.length === 0 && (
          <div className="text-center text-xs text-subtle py-8">暂无匹配对话</div>
        )}
        {filtered.map((c) => {
          const active = c.id === activeId;
          const editing = editingId === c.id;
          const preview = c.messages[c.messages.length - 1]?.content?.slice(0, 40) ?? "暂无消息";
          const isWechat = c.platform === "wechat";
          return (
            <div
              key={c.id}
              onClick={() => !editing && onSelect(c.id)}
              className={cn(
                "group rounded-md p-2 cursor-pointer transition-colors",
                active ? "bg-[hsl(var(--accent))] text-foreground" : "hover:bg-[hsl(var(--surface-2))]",
              )}
            >
              <div className="flex items-start gap-1.5">
                <PlatformIcon platform={c.platform} />
                <div className="flex-1 min-w-0">
                  {editing ? (
                    <div className="flex items-center gap-1">
                      <input
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { onRename(c.id, draft.trim() || c.title); setEditingId(null); }
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="flex-1 h-6 px-1.5 text-xs rounded bg-background border border-primary/40 focus:outline-none"
                      />
                      <button onClick={(e) => { e.stopPropagation(); onRename(c.id, draft.trim() || c.title); setEditingId(null); }} className="p-0.5 rounded hover:bg-background"><Check className="w-3 h-3 text-success" /></button>
                      <button onClick={(e) => { e.stopPropagation(); setEditingId(null); }} className="p-0.5 rounded hover:bg-background"><X className="w-3 h-3 text-subtle" /></button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-1">
                        <div className="text-xs font-medium truncate flex items-center gap-1">
                          {c.title}
                          {isWechat && (
                            <span className="text-[8px] px-1 py-0.5 rounded border border-green-300 text-green-600 flex items-center gap-0.5">
                              <Wifi className="w-2 h-2" /> 同步
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-subtle shrink-0">{fmtTime(c.updatedAt)}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">{preview}</div>
                    </>
                  )}
                </div>
                {!editing && !isWechat && (
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditingId(c.id); setDraft(c.title); }}
                      title="重命名"
                      className="p-1 rounded hover:bg-background"
                    >
                      <Pencil className="w-3 h-3 text-subtle" />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}
                      title="删除"
                      className="p-1 rounded hover:bg-background"
                    >
                      <Trash2 className="w-3 h-3 text-destructive" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 删除确认弹窗 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base">
              <div className="w-8 h-8 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4 text-destructive" />
              </div>
              删除对话
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm pl-10">
              确定删除对话「<span className="font-medium text-foreground">{deleteTarget?.title}</span>」吗？{deleteTarget?.hermesSessionId ? "此对话来自远程服务，删除后无法恢复。" : "删除后无法恢复。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 text-xs">取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) onDelete(deleteTarget.id);
                setDeleteTarget(null);
              }}
              className="h-8 text-xs bg-destructive text-white hover:bg-destructive/90"
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}