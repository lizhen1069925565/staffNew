import { AlertTriangle, Bell, Check, ChevronDown, Command, Download, FolderKanban, FolderPlus, History, LayoutGrid, LogOut, MessageCircle, MoreHorizontal, Pencil, Plus, Search, Sparkles, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useState, useEffect, useMemo } from "react";

interface Props {
  currentWs: string;
  wsList: string[];
  onSwitchWorkspace: (ws: string) => void;
  onCreateWorkspace: (name: string) => void;
  onRenameWorkspace?: (oldName: string, newName: string) => void | Promise<void>;
  onDeleteWorkspace?: (name: string) => void | Promise<void>;
  onDownloadWorkspace?: (name: string) => void;
  onOpenCommand: () => void;
  questBadge?: number;
  currentUser?: string;
  onLogout?: () => void;
  uiMode?: "solo" | "ide";
  onChangeUiMode?: (mode: "solo" | "ide") => void;
}

const RECENTS_KEY = "V-Staffl-ws-recents";
const PROTECTED_WS = "default";

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function pushRecent(ws: string) {
  const list = loadRecents().filter((x) => x !== ws);
  list.unshift(ws);
  localStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0, 5)));
}

export function TopBar({ currentWs, wsList, onSwitchWorkspace, onCreateWorkspace, onRenameWorkspace, onDeleteWorkspace, onDownloadWorkspace, onOpenCommand, questBadge = 0, currentUser, onLogout, uiMode, onChangeUiMode }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { pushRecent(currentWs); setRecents(loadRecents()); }, [currentWs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? wsList.filter((w) => w.toLowerCase().includes(q)) : wsList;
  }, [wsList, query]);

  const recentList = recents.filter((r) => r !== currentWs && wsList.includes(r)).slice(0, 3);

  const handleSwitch = (ws: string) => {
    onSwitchWorkspace(ws);
    setOpen(false);
    setQuery("");
  };

  const handleCreate = () => {
    const name = newWsName.trim();
    if (!name) return;
    onCreateWorkspace(name);
    setNewWsName("");
    setCreateOpen(false);
    setOpen(false);
  };

  const openRename = (ws: string) => {
    setRenameTarget(ws);
    setRenameValue(ws);
    setOpen(false);
  };

  const submitRename = async () => {
    if (!renameTarget || !onRenameWorkspace) return;
    const next = renameValue.trim();
    if (!next || next === renameTarget) { setRenameTarget(null); return; }
    setBusy(true);
    try {
      await onRenameWorkspace(renameTarget, next);
      setRenameTarget(null);
    } finally { setBusy(false); }
  };

  const openDelete = (ws: string) => {
    setDeleteTarget(ws);
    setDeleteConfirm("");
    setOpen(false);
  };

  const submitDelete = async () => {
    if (!deleteTarget || !onDeleteWorkspace) return;
    if (deleteConfirm !== deleteTarget) return;
    setBusy(true);
    try {
      await onDeleteWorkspace(deleteTarget);
      setDeleteTarget(null);
      setDeleteConfirm("");
    } finally { setBusy(false); }
  };

  return (
    <header className="h-12 flex items-center px-3 gap-3 border-b border-border bg-[hsl(var(--surface))]">
      <div className="flex items-center gap-2 pr-3 border-r border-border h-full">
        <div className="w-7 h-7 rounded-md ai-gradient grid place-items-center text-white shadow-soft">
          <Sparkles className="w-4 h-4" />
        </div>
        {onChangeUiMode && (
          <div className="flex items-center gap-0.5 p-0.5 rounded-md border border-border bg-[hsl(var(--surface-2))] mr-1">
            <button
              onClick={() => onChangeUiMode("solo")}
              title="Solo 模式：沉浸式问答"
              className={`h-7 px-2.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
                uiMode === "solo" ? "bg-background shadow-soft text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" /> Solo
            </button>
            <button
              onClick={() => onChangeUiMode("ide")}
              title="IDE 模式：文档 + 编辑器 + AI"
              className={`h-7 px-2.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
                uiMode === "ide" ? "bg-background shadow-soft text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> IDE
            </button>
          </div>
        )}
      </div>

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            className="group flex items-center gap-2 h-8 pl-1.5 pr-2 rounded-md border border-transparent hover:border-border hover:bg-[hsl(var(--surface-2))] transition-all text-sm"
          >
            <span className="w-6 h-6 rounded-md bg-gradient-to-br from-primary/20 to-ai/20 grid place-items-center">
              <FolderKanban className="w-3.5 h-3.5 text-primary" />
            </span>
            <div className="flex flex-col items-start leading-tight">
              <span className="text-[10px] text-subtle uppercase tracking-wider">工作区</span>
              <span className="font-medium text-xs -mt-0.5">{currentWs}</span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-subtle ml-1 group-hover:text-foreground transition-colors" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-0 overflow-hidden" sideOffset={6}>
          <div className="px-3 py-2.5 border-b border-border bg-[hsl(var(--surface))]">
            <div className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-subtle" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索工作区…"
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
              {query && (
                <button onClick={() => setQuery("")} className="text-[10px] text-subtle hover:text-foreground">清除</button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto py-1.5">
            {recentList.length > 0 && !query && (
              <>
                <div className="px-3 pt-1.5 pb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-subtle font-medium">
                  <History className="w-3 h-3" /> 最近使用
                </div>
                {recentList.map((ws) => (
                  <WsRow key={`r-${ws}`} ws={ws} active={false} onClick={() => handleSwitch(ws)} />
                ))}
                <div className="my-1.5 mx-3 h-px bg-border" />
              </>
            )}

            <div className="px-3 pt-1 pb-1 text-[10px] uppercase tracking-wider text-subtle font-medium">
              所有工作区 · {filtered.length}
            </div>
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-subtle">未找到匹配的工作区</div>
            ) : (
              filtered.map((ws) => (
                <WsRow
                  key={ws}
                  ws={ws}
                  active={ws === currentWs}
                  onClick={() => handleSwitch(ws)}
                  onRename={onRenameWorkspace ? () => openRename(ws) : undefined}
                  onDelete={onDeleteWorkspace ? () => openDelete(ws) : undefined}
                  onDownload={onDownloadWorkspace ? () => onDownloadWorkspace(ws) : undefined}
                />
              ))
            )}
          </div>

          <div className="border-t border-border p-1.5 bg-[hsl(var(--surface))]">
            <button
              onClick={() => { setCreateOpen(true); setOpen(false); }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-sm hover:bg-[hsl(var(--surface-2))] text-foreground transition-colors"
            >
              <span className="w-6 h-6 rounded-md border border-dashed border-border grid place-items-center">
                <FolderPlus className="w-3.5 h-3.5 text-primary" />
              </span>
              <span className="font-medium">新建工作区</span>
              <span className="ml-auto text-[10px] text-subtle">⌘N</span>
            </button>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary/20 to-ai/20 grid place-items-center mb-2">
              <FolderPlus className="w-5 h-5 text-primary" />
            </div>
            <DialogTitle>新建工作区</DialogTitle>
            <DialogDescription>
              工作区相互独立，拥有各自的文档树、对话历史与 Agent 配置。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <label className="text-xs font-medium text-muted-foreground">名称</label>
            <Input
              autoFocus
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
              placeholder="例如：研究 Lab、客户项目…"
              className="h-9"
            />
            <p className="text-[11px] text-subtle">仅支持字母、数字、中文、连字符与下划线。</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setCreateOpen(false); setNewWsName(""); }}>取消</Button>
            <Button onClick={handleCreate} disabled={!newWsName.trim()}>
              <Plus className="w-3.5 h-3.5 mr-1" /> 创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 重命名工作区 */}
      <Dialog open={!!renameTarget} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary/20 to-ai/20 grid place-items-center mb-2">
              <Pencil className="w-5 h-5 text-primary" />
            </div>
            <DialogTitle>重命名工作区</DialogTitle>
            <DialogDescription>
              将 <span className="font-medium text-foreground">{renameTarget}</span> 重命名为新名称。已打开的标签将关闭。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <label className="text-xs font-medium text-muted-foreground">新名称</label>
            <Input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") submitRename(); }}
              className="h-9"
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>取消</Button>
            <Button onClick={submitRename} disabled={busy || !renameValue.trim() || renameValue.trim() === renameTarget}>
              确认重命名
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除工作区（GitHub 风格：输入工作区名确认） */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="w-10 h-10 rounded-lg bg-destructive/10 grid place-items-center mb-2">
              <AlertTriangle className="w-5 h-5 text-destructive" />
            </div>
            <DialogTitle>删除工作区</DialogTitle>
            <DialogDescription>
              此操作 <span className="font-semibold text-destructive">无法撤销</span>，将永久删除工作区
              <span className="font-medium text-foreground"> {deleteTarget} </span>
              及其全部文档、对话与配置。
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 space-y-2">
            <div className="text-xs text-muted-foreground">
              请输入工作区名称 <code className="px-1 py-0.5 rounded bg-background border border-border text-foreground font-mono text-[11px]">{deleteTarget}</code> 以确认：
            </div>
            <Input
              autoFocus
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && deleteConfirm === deleteTarget) submitDelete(); }}
              placeholder={deleteTarget ?? ""}
              className="h-9 font-mono"
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>取消</Button>
            <Button
              variant="destructive"
              onClick={submitDelete}
              disabled={busy || deleteConfirm !== deleteTarget}
            >
              <Trash2 className="w-3.5 h-3.5 mr-1" /> 我已了解，永久删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex-1 flex justify-center">
        <button
          onClick={onOpenCommand}
          className="group flex items-center gap-2 w-full max-w-md h-8 px-3 rounded-md border border-border bg-[hsl(var(--surface-2))] hover:bg-background transition-colors text-sm text-muted-foreground"
        >
          <Command className="w-3.5 h-3.5" />
          <span className="flex-1 text-left">搜索文档、跳转、触发 AI…</span>
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-background border border-border text-subtle">⌘K</kbd>
        </button>
      </div>

      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" className="relative h-8 w-8">
          <Bell className="w-4 h-4" />
          {questBadge > 0 && (
            <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary pulse-dot" />
          )}
        </Button>
        {currentUser && onLogout && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1.5 h-8 pl-1.5 pr-2 rounded-md hover:bg-[hsl(var(--surface-2))] transition-colors ml-1">
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-primary to-ai grid place-items-center text-white text-[10px] font-medium">
                  {currentUser.slice(0, 2).toUpperCase()}
                </div>
                <span className="text-xs font-medium">{currentUser}</span>
                <ChevronDown className="w-3 h-3 text-subtle" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem disabled className="text-xs text-subtle">
                <User className="w-3.5 h-3.5 mr-2" /> 用户: {currentUser}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout} className="text-destructive focus:text-destructive">
                <LogOut className="w-3.5 h-3.5 mr-2" /> 退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {!currentUser && (
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary to-ai grid place-items-center text-white text-xs font-medium ml-1">
            Q
          </div>
        )}
      </div>
    </header>
  );
}

interface WsRowProps {
  ws: string;
  active: boolean;
  onClick: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onDownload?: () => void;
}

function WsRow({ ws, active, onClick, onRename, onDelete, onDownload }: WsRowProps) {
  const initial = ws.slice(0, 1).toUpperCase();
  const isProtected = ws === PROTECTED_WS;
  const hasMenu = !!(onRename || onDelete || onDownload);
  return (
    <div
      className={`group/row relative flex items-center gap-2.5 px-3 py-1.5 text-sm transition-colors ${
        active ? "bg-[hsl(var(--surface-2))]" : "hover:bg-[hsl(var(--surface-2))]"
      }`}
    >
      <button onClick={onClick} className="flex-1 flex items-center gap-2.5 min-w-0 text-left">
        <span className={`w-6 h-6 rounded-md grid place-items-center text-[11px] font-semibold shrink-0 ${
          active
            ? "bg-gradient-to-br from-primary to-ai text-white"
            : "bg-[hsl(var(--surface-2))] text-muted-foreground border border-border"
        }`}>
          {initial}
        </span>
        <span className={`flex-1 truncate ${active ? "font-medium text-foreground" : "text-foreground/90"}`}>
          {ws}
        </span>
        {isProtected && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[hsl(var(--surface-2))] border border-border text-subtle">默认</span>
        )}
        {active && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
      </button>
      {hasMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              onClick={(e) => e.stopPropagation()}
              className="opacity-0 group-hover/row:opacity-100 data-[state=open]:opacity-100 h-6 w-6 grid place-items-center rounded hover:bg-background transition-opacity"
              aria-label="更多操作"
            >
              <MoreHorizontal className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {onDownload && (
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onDownload(); }}>
                <Download className="w-3.5 h-3.5 mr-2" /> 下载为 zip
              </DropdownMenuItem>
            )}
            {onRename && !isProtected && (
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onRename(); }}>
                <Pencil className="w-3.5 h-3.5 mr-2" /> 重命名
              </DropdownMenuItem>
            )}
            {onDelete && !isProtected && <DropdownMenuSeparator />}
            {onDelete && !isProtected && (
              <DropdownMenuItem
                onClick={(e) => { e.stopPropagation(); onDelete(); }}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5 mr-2" /> 删除工作区
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}