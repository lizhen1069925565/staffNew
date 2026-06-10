import { useState } from "react";
import { Plus, Search, MessageCircle, Trash2, Check, X, Pencil, Smartphone, Terminal, AlertTriangle, Wifi, CheckSquare, Square } from "lucide-react";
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
  onDeleteMultiple?: (ids: string[]) => void;
  /** 微信连接状态（来自 Hermes health 转发） */
  wechatConnected?: boolean;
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
  if (p !== "V-Staffl" && p)
    return <MessageCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-blue-400" />;
  return <MessageCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" />;
}

export function ConversationList({ conversations, activeId, onSelect, onNew, onRename, onDelete, onDeleteMultiple, wechatConnected }: Props) {
  const [q, setQ] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  // ★ 勾选模式
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const filtered = conversations
    .filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      // ★ 微信会话置顶
      if (a.platform === "wechat" && b.platform !== "wechat") return -1;
      if (a.platform !== "wechat" && b.platform === "wechat") return 1;
      return b.updatedAt - a.updatedAt;
    });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const selectableCount = filtered.filter((c) => c.platform !== "wechat").length;
  const allSelected = selectableCount > 0 && selectedIds.size === selectableCount;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.filter((c) => c.platform !== "wechat").map((c) => c.id)));
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-2 border-b border-border space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onNew}
            className="flex-1 h-8 rounded-md ai-gradient text-white text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-95 shadow-soft"
          >
            <Plus className="w-3.5 h-3.5" /> 新建对话
          </button>
          {/* ★ 勾选模式切换按钮 */}
          {onDeleteMultiple && (
            <button
              onClick={() => { if (selectMode) exitSelectMode(); else setSelectMode(true); }}
              className={cn(
                "h-8 px-2 rounded-md text-xs font-medium flex items-center gap-1 border transition-colors",
                selectMode
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-[hsl(var(--surface-2))] text-muted-foreground border-border hover:border-primary/40"
              )}
              title={selectMode ? "取消勾选" : "批量删除"}
            >
              {selectMode ? <X className="w-3.5 h-3.5" /> : <CheckSquare className="w-3.5 h-3.5" />}
              {selectMode ? "" : ""}
            </button>
          )}
        </div>
        {!selectMode && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-subtle" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索对话…"
              className="w-full h-7 pl-7 pr-2 text-xs rounded-md bg-[hsl(var(--surface-2))] border border-transparent focus:border-primary/40 focus:outline-none"
            />
          </div>
        )}
        {/* ★ 勾选模式下的操作栏 */}
        {selectMode && (
          <div className="flex items-center justify-between">
            <button
              onClick={toggleSelectAll}
              className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              {allSelected ? <CheckSquare className="w-3.5 h-3.5 text-primary" /> : <Square className="w-3.5 h-3.5" />}
              {allSelected ? "取消全选" : "全选"}
            </button>
            <button
              onClick={() => { if (selectedIds.size > 0) setBatchDeleteOpen(true); }}
              disabled={selectedIds.size === 0}
              className={cn(
                "h-6 px-2.5 rounded text-[11px] font-medium flex items-center gap-1 transition-colors",
                selectedIds.size > 0
                  ? "bg-destructive text-white hover:bg-destructive/90"
                  : "bg-[hsl(var(--surface-2))] text-muted-foreground cursor-not-allowed"
              )}
            >
              <Trash2 className="w-3 h-3" />
              删除({selectedIds.size})
            </button>
          </div>
        )}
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
          const isSelected = selectedIds.has(c.id);
          return (
            <div
              key={c.id}
              onClick={() => {
                if (selectMode && !isWechat) { toggleSelect(c.id); return; }
                if (!editing) onSelect(c.id);
              }}
              className={cn(
                "group rounded-md p-2 cursor-pointer transition-colors",
                active ? "bg-[hsl(var(--accent))] text-foreground" : "hover:bg-[hsl(var(--surface-2))]",
                selectMode && isSelected && !isWechat && "ring-1 ring-primary/40 bg-primary/5",
              )}
            >
              <div className="flex items-start gap-1.5">
                {/* ★ 勾选模式下显示复选框（微信会话不显示） */}
                {selectMode && !isWechat && (
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleSelect(c.id); }}
                    className="mt-0.5 shrink-0"
                  >
                    {isSelected
                      ? <CheckSquare className="w-3.5 h-3.5 text-primary" />
                      : <Square className="w-3.5 h-3.5 text-muted-foreground" />
                    }
                  </button>
                )}
                {/* 勾选模式下微信会话显示禁用图标 */}
                {selectMode && isWechat && (
                  <span className="mt-0.5 shrink-0" title="微信会话不可删除">
                    <Square className="w-3.5 h-3.5 text-muted-foreground/40" />
                  </span>
                )}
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
                          {isWechat && wechatConnected && c.hermesSessionId !== "weixin-unbound" && (
                            <span className="text-[8px] px-1 py-0.5 rounded border border-green-300 text-green-600 flex items-center gap-0.5">
                              <Wifi className="w-2 h-2" /> 同步
                            </span>
                          )}
                          {isWechat && !wechatConnected && c.hermesSessionId !== "weixin-unbound" && (
                            <span className="text-[8px] px-1 py-0.5 rounded border border-orange-300 text-orange-600 flex items-center gap-0.5">
                              <Wifi className="w-2 h-2" /> 未连接
                            </span>
                          )}
                          {isWechat && c.hermesSessionId === "weixin-unbound" && !wechatConnected && (
                            <span className="text-[8px] px-1 py-0.5 rounded border border-orange-300 text-orange-600 flex items-center gap-0.5">
                              <Smartphone className="w-2 h-2" /> 未绑定
                            </span>
                          )}
                          {isWechat && c.hermesSessionId === "weixin-unbound" && wechatConnected && (
                            <span className="text-[8px] px-1 py-0.5 rounded border border-green-300 text-green-600 flex items-center gap-0.5">
                              <Wifi className="w-2 h-2" /> 已绑定
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-subtle shrink-0">{fmtTime(c.updatedAt)}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">{preview}</div>
                    </>
                  )}
                </div>
                {!editing && !isWechat && !selectMode && (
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

      {/* 删除确认弹窗（单条） */}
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

      {/* ★ 批量删除确认弹窗 */}
      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base">
              <div className="w-8 h-8 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4 text-destructive" />
              </div>
              批量删除
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm pl-10">
              确定删除选中的 <span className="font-medium text-foreground">{selectedIds.size}</span> 个对话吗？删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 text-xs">取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onDeleteMultiple?.(Array.from(selectedIds));
                exitSelectMode();
                setBatchDeleteOpen(false);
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