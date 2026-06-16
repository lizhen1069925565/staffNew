import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronRight, FilePlus, FolderPlus, MoreHorizontal, Sparkles, Upload,
  Pencil, Trash2, Download, Check, X, FolderOpen, Folder, Import, FileIcon,
  MessageSquare, Loader2, RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DocNode } from "@/data/mock";
import { importDirectory, uploadToWorkspace, uploadToWorkspaceWithProgress, createWorkspaceFile, createWorkspaceFolder } from "@/lib/api";
import { UploadProgressOverlay, type UploadItem } from "./UploadProgressOverlay";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";

interface Props {
  tree: DocNode[];
  loading?: boolean;
  activeId: string | null;
  ws: string;
  onOpen: (doc: DocNode) => void;
  onUpload?: (file: File) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onDownload?: (node: DocNode) => void;
  onImportDirectory?: (nodes: DocNode[], rootName: string) => void;
  onCreateFile?: (parentNode?: DocNode) => void;
  onCreateFolder?: (parentNode?: DocNode) => void;
  /** 引用文件到对话 */
  onAddToChat?: (doc: DocNode) => void;
  /** 刷新文件树 */
  onRefresh?: () => void;
}

interface RowProps {
  node: DocNode;
  depth: number;
  activeId: string | null;
  expanded: boolean;
  onToggleExpand: (id: string) => void;
  onOpen: (d: DocNode) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onRequestDelete?: (node: DocNode) => void;
  onDownload?: (node: DocNode) => void;
  onCreateFile?: (parentNode?: DocNode) => void;
  onCreateFolder?: (parentNode?: DocNode) => void;
  onAddToChat?: (doc: DocNode) => void;
  menuOpenId: string | null;
  setMenuOpenId: (id: string | null) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  expandedIds: Set<string>;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onClearSelect: () => void;
}

function NodeRow(props: RowProps) {
  const { node, depth, activeId, expanded, onToggleExpand, onOpen, onRename, onDelete, onRequestDelete, onDownload, onCreateFile, onCreateFolder, onAddToChat, menuOpenId, setMenuOpenId, editingId, setEditingId, expandedIds, selectedIds, onToggleSelect, onClearSelect } = props;
  const open = expanded;
  const [draft, setDraft] = useState(node.name);
  const isFolder = node.type === "folder";
  const isActive = node.id === activeId;
  const isEditing = editingId === node.id;
  const isSelected = selectedIds.has(node.id);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (menuOpenId !== node.id) return;
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpenId(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpenId, node.id, setMenuOpenId]);

  const startRename = () => { setDraft(node.name); setEditingId(node.id); setMenuOpenId(null); };
  const commitRename = () => {
    const name = draft.trim();
    if (name && name !== node.name) onRename?.(node.id, name);
    setEditingId(null);
  };
  const handleDelete = () => {
    setMenuOpenId(null);
    if (onRequestDelete) {
      onRequestDelete(node);
    } else {
      onDelete?.(node.id);
    }
  };
  const handleDownload = () => { setMenuOpenId(null); onDownload?.(node); };
  const handleAddToChat = () => { setMenuOpenId(null); onAddToChat?.(node); };
  const handleContext = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenuOpenId(node.id);
  };

  return (
    <>
      <div
        onClick={(e) => {
          if (isEditing) return;
          if ((e.ctrlKey || e.metaKey) && !isFolder) {
            e.stopPropagation();
            onToggleSelect(node.id);
            return;
          }
          onClearSelect();
          isFolder ? onToggleExpand(node.id) : onOpen(node);
        }}
        onContextMenu={handleContext}
        style={{ paddingLeft: 8 + depth * 12 }}
        className={cn(
          "group relative flex items-center gap-1.5 h-7 pr-2 rounded-md text-sm cursor-pointer transition-colors",
          isActive
            ? "bg-[hsl(var(--accent))] text-foreground"
            : isSelected
              ? "bg-primary/10 text-foreground ring-1 ring-primary/30"
              : "hover:bg-[hsl(var(--surface-2))] text-foreground",
        )}
      >
        {isFolder ? (
          <ChevronRight className={cn("w-3.5 h-3.5 text-subtle transition-transform shrink-0", open && "rotate-90")} />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <span className="text-base leading-none shrink-0">{node.emoji ?? (isFolder ? "📁" : "📄")}</span>
        {isEditing ? (
          <input
            autoFocus
            value={draft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); commitRename(); }
              if (e.key === "Escape") { e.preventDefault(); setEditingId(null); }
            }}
            onBlur={commitRename}
            className="flex-1 h-6 px-1.5 text-xs rounded bg-background border border-primary/40 focus:outline-none"
          />
        ) : (
          <span className="truncate flex-1">{node.name}</span>
        )}
        {node.status === "unsaved" && <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />}
        {node.status === "generating" && (
          <span className="flex items-center gap-1 text-[10px] text-ai shrink-0">
            <Sparkles className="w-3 h-3 pulse-dot" /> AI
          </span>
        )}
        {!isEditing && (onRename || onDelete || onDownload) && (
          <button
            className={cn(
              "p-0.5 rounded hover:bg-background transition-opacity",
              menuOpenId === node.id ? "opacity-100" : "opacity-0 group-hover:opacity-100",
            )}
            onClick={(e) => { e.stopPropagation(); setMenuOpenId(menuOpenId === node.id ? null : node.id); }}
            title="更多操作"
          >
            <MoreHorizontal className="w-3.5 h-3.5 text-subtle" />
          </button>
        )}
        {menuOpenId === node.id && (
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-2 top-7 z-40 w-36 rounded-md border border-border bg-popover shadow-pop py-1 text-xs"
          >
            {onRename && (
              <button onClick={startRename} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[hsl(var(--surface-2))] text-foreground">
                <Pencil className="w-3 h-3" /> 重命名
              </button>
            )}
            {isFolder && onCreateFile && (
              <button onClick={() => { setMenuOpenId(null); onCreateFile(node); }} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[hsl(var(--surface-2))] text-foreground">
                <FilePlus className="w-3 h-3" /> 新建文件
              </button>
            )}
            {isFolder && onCreateFolder && (
              <button onClick={() => { setMenuOpenId(null); onCreateFolder(node); }} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[hsl(var(--surface-2))] text-foreground">
                <FolderPlus className="w-3 h-3" /> 新建文件夹
              </button>
            )}
            {onDownload && (
              <button onClick={handleDownload} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[hsl(var(--surface-2))] text-foreground">
                <Download className="w-3 h-3" /> {isFolder ? "下载为 zip" : "下载"}
              </button>
            )}
            {!isFolder && onAddToChat && (
              <button onClick={handleAddToChat} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[hsl(var(--surface-2))] text-foreground">
                <MessageSquare className="w-3 h-3" /> 引用到对话
              </button>
            )}
            {onDelete && (
              <>
                <div className="my-1 h-px bg-border" />
                <button onClick={handleDelete} className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-destructive/10 text-destructive">
                  <Trash2 className="w-3 h-3" /> 删除
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {isFolder && open && node.children?.map((c) => (
        <NodeRow
          key={c.id} node={c} depth={depth + 1}
          activeId={activeId} onOpen={onOpen}
          expanded={expandedIds.has(c.id)}
          onToggleExpand={onToggleExpand}
          onRename={onRename} onDelete={onDelete} onRequestDelete={onRequestDelete} onDownload={onDownload}
          onCreateFile={onCreateFile} onCreateFolder={onCreateFolder}
          onAddToChat={onAddToChat}
          menuOpenId={menuOpenId} setMenuOpenId={setMenuOpenId}
          editingId={editingId} setEditingId={setEditingId}
          expandedIds={expandedIds}
          selectedIds={selectedIds} onToggleSelect={onToggleSelect} onClearSelect={onClearSelect}
        />
      ))}
    </>
  );
}

/* ─── 导入对话框：选择文件 / 文件夹 + 导入 ─── */

interface PickedItem {
  file: File;
  relpath: string; // 相对路径（含文件名）；单文件选择时与文件名相同
}

function DirectoryPickerDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSubmit: (items: PickedItem[]) => void;
}) {
  const [picked, setPicked] = useState<PickedItem[]>([]);
  const [rootName, setRootName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dirInputRef = useRef<HTMLInputElement>(null);

  // 关闭时清空
  useEffect(() => {
    if (!open) {
      setPicked([]);
      setRootName(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (dirInputRef.current) dirInputRef.current.value = "";
    }
  }, [open]);

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setPicked(files.map((f) => ({ file: f, relpath: f.name })));
    setRootName(null);
  };

  const handlePickDir = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    // webkitRelativePath 形如 "my-proj/src/index.ts"
    type FileWithPath = File & { webkitRelativePath?: string };
    const items: PickedItem[] = files.map((f) => {
      const rel = (f as FileWithPath).webkitRelativePath || f.name;
      return { file: f, relpath: rel };
    });
    const firstRel = items[0].relpath;
    const root = firstRel.includes("/") ? firstRel.split("/")[0] : null;
    setPicked(items);
    setRootName(root);
  };

  const handleClear = () => {
    setPicked([]);
    setRootName(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (dirInputRef.current) dirInputRef.current.value = "";
  };

  const handleImport = () => {
    if (!picked.length) return toast.error("请先选择文件或文件夹");
    onSubmit(picked);
  };

  const handleRemove = (idx: number) => {
    setPicked((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) {
        setRootName(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (dirInputRef.current) dirInputRef.current.value = "";
      } else if (rootName) {
        // 如果剩余项已不再属于原根目录，则清掉 root 标签
        const stillUnderRoot = next.every((it) => it.relpath.startsWith(`${rootName}/`));
        if (!stillUnderRoot) setRootName(null);
      }
      return next;
    });
  };

  const totalSize = picked.reduce((acc, it) => acc + it.file.size, 0);
  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl w-full max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Import className="w-4 h-4" /> 导入到工作区
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {/* 选择按钮 */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-4 h-4 mr-1.5" /> 选择文件
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => dirInputRef.current?.click()}
            >
              <FolderOpen className="w-4 h-4 mr-1.5" /> 选择文件夹
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handlePickFiles}
            />
            <input
              ref={dirInputRef}
              type="file"
              multiple
              className="hidden"
              // @ts-expect-error 非标准属性，Chromium / Edge / Safari 支持
              webkitdirectory=""
              directory=""
              onChange={handlePickDir}
            />
          </div>

          {/* 选中预览 */}
          <div className="border border-border rounded-md bg-[hsl(var(--surface-2))]">
            <div className="px-3 h-8 flex items-center justify-between border-b border-border text-xs min-w-0">
              <span className="text-muted-foreground min-w-0 truncate">
                {picked.length === 0 ? (
                  "尚未选择"
                ) : (
                  <>
                    已选择 <span className="text-foreground font-medium">{picked.length}</span> 项
                    <span className="text-muted-foreground"> · {formatSize(totalSize)}</span>
                    {rootName && <> · 来自 <span className="text-foreground font-mono truncate max-w-[120px] inline-block align-bottom">{rootName}</span>/</>}
                  </>
                )}
              </span>
              {picked.length > 0 && (
                <button
                  onClick={handleClear}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  清空
                </button>
              )}
            </div>
            <div className="max-h-[40vh] overflow-y-auto overflow-x-hidden">
              {picked.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-[200px] text-[11px] text-muted-foreground gap-1">
                  <Folder className="w-5 h-5 opacity-40" />
                  点击上方按钮选择文件或整个文件夹
                </div>
              ) : (
                <div className="py-1">
                  {picked.map((it, idx) => (
                    <div
                      key={`${it.relpath}-${idx}`}
                      className="group flex items-center gap-2 px-3 py-1 text-xs hover:bg-[hsl(var(--surface-3))] min-w-0"
                    >
                      <FileIcon className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="truncate font-mono text-[11px] flex-1" title={it.relpath}>
                        {it.relpath}
                      </span>
                      <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
                        {formatSize(it.file.size)}
                      </span>
                      <button
                        onClick={() => handleRemove(idx)}
                        className="shrink-0 p-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-opacity"
                        title="移除"
                        aria-label="移除"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 操作 */}
          <div className="flex justify-end gap-2 shrink-0">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              size="sm"
              onClick={handleImport}
              disabled={picked.length === 0}
            >
              {`导入${picked.length ? ` (${picked.length})` : ""}`}
            </Button>
          </div>

          <p className="text-[10px] text-muted-foreground shrink-0">
            选择文件夹时会保留目录结构 · 单文件最大 100MB
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 递归收集树中所有文件夹的 ID */
function collectFolderIds(nodes: DocNode[]): string[] {
  const ids: string[] = [];
  for (const n of nodes) {
    if (n.type === "folder") {
      ids.push(n.id);
      if (n.children) ids.push(...collectFolderIds(n.children));
    }
  }
  return ids;
}

export function DocTree({ tree, loading, activeId, ws, onOpen, onUpload, onRename, onDelete, onDownload, onImportDirectory, onCreateFile, onCreateFolder, onAddToChat, onRefresh }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dirPickerOpen, setDirPickerOpen] = useState(false);
  const [manualDirPath, setManualDirPath] = useState("");
  const [opening, setOpening] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  // ★ Ctrl 多选引用
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // ★ 删除确认弹窗
  const [deleteConfirmNode, setDeleteConfirmNode] = useState<{ id: string; name: string; isFolder: boolean } | null>(null);

  // ★ 删除确认：拦截删除请求，弹窗确认后再执行
  const handleRequestDelete = useCallback((node: DocNode) => {
    setDeleteConfirmNode({ id: node.id, name: node.name, isFolder: node.type === "folder" });
  }, []);
  const handleConfirmDelete = useCallback(() => {
    if (deleteConfirmNode) {
      onDelete?.(deleteConfirmNode.id);
      setDeleteConfirmNode(null);
    }
  }, [deleteConfirmNode, onDelete]);

  // 文件夹展开状态：持久化在 DocTree 层面，不随 tree prop 刷新而重置
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(collectFolderIds(tree)));
  const prevTreeRef = useRef(tree);
  // 记录上一次树中所有的文件夹 ID，用于判断哪些是真正“新”出现的
  const lastAllFolderIdsRef = useRef<Set<string>>(new Set(collectFolderIds(tree)));

  // 当 tree 变化时，仅将新出现的文件夹设为展开，已有的保持原状
  useEffect(() => {
    if (tree === prevTreeRef.current) return;
    prevTreeRef.current = tree;

    const allFolderIds = collectFolderIds(tree);
    const allFolderIdsSet = new Set(allFolderIds);

    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const id of allFolderIds) {
        // 只有当这个 ID 在上一次的【整棵树】中都不存在时，才视作“新出现的”，默认展开
        if (!lastAllFolderIdsRef.current.has(id)) {
          next.add(id);
        }
      }
      // 移除已不存在的文件夹 ID（清理）
      for (const id of next) {
        if (!allFolderIdsSet.has(id)) next.delete(id);
      }
      return next;
    });

    // 更新记录，供下一次 tree 变化时对比
    lastAllFolderIdsRef.current = allFolderIdsSet;
  }, [tree]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clearSelect = useCallback(() => setSelectedIds(new Set()), []);
  const dragDepth = useRef(0);

  const handleOpenDir = async () => {
    // 优先使用手动输入路径，否则用目录选择器
    if (manualDirPath.trim()) {
      setOpening(true);
      try {
        const result = await importDirectory(manualDirPath.trim(), ws);
        onImportDirectory?.(result.tree, result.root);
        toast.success(`已导入目录「${result.root}」`);
      } catch (e: unknown) {
        toast.error("导入目录失败", { description: e instanceof Error ? e.message : String(e) });
      } finally {
        setOpening(false);
      }
    } else {
      setDirPickerOpen(true);
    }
  };

  // 上传文件到工作区
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await uploadToWorkspace(f, ws);
      onUpload?.(f);
      toast.success(`已上传「${f.name}」到工作区`);
    } catch (err) {
      toast.error("上传文件失败", { description: err instanceof Error ? err.message : String(err) });
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  // 查找当前活跃节点所属的文件夹
  const findActiveFolder = (): DocNode | undefined => {
    if (!activeId) return undefined;
    const findInTree = (nodes: DocNode[], parentId?: DocNode): DocNode | undefined => {
      for (const n of nodes) {
        if (n.id === activeId) {
          // 如果选中的是文件夹，返回它自身；否则返回父文件夹
          return n.type === "folder" ? n : parentId;
        }
        if (n.children) {
          const found = findInTree(n.children, n.type === "folder" ? n : parentId);
          if (found) return found;
        }
      }
      return undefined;
    };
    return findInTree(tree);
  };

  // 新建文件
  const [newFileName, setNewFileName] = useState("");
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileParent, setNewFileParent] = useState<DocNode | undefined>(undefined);

  const openCreateFileDialog = (parentFolder?: DocNode) => {
    setNewFileParent(parentFolder ?? findActiveFolder());
    setNewFileName("");
    setNewFileOpen(true);
  };

  const handleCreateFile = async () => {
    const name = newFileName.trim();
    if (!name) return toast.error("请输入文件名");
    const parentPath = newFileParent?.workspacePath ?? "";
    const path = parentPath ? `${parentPath}/${name}` : name;
    try {
      const node = await createWorkspaceFile(path, ws);
      onCreateFile?.(newFileParent);
      setNewFileOpen(false);
      setNewFileName("");
      onOpen(node);
      toast.success(`已新建文件「${name}」`);
    } catch (err) {
      toast.error("新建文件失败", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  // 新建文件夹
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState<DocNode | undefined>(undefined);

  const openCreateFolderDialog = (parentFolder?: DocNode) => {
    setNewFolderParent(parentFolder ?? findActiveFolder());
    setNewFolderName("");
    setNewFolderOpen(true);
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return toast.error("请输入文件夹名");
    const parentPath = newFolderParent?.workspacePath ?? "";
    const path = parentPath ? `${parentPath}/${name}` : name;
    try {
      await createWorkspaceFolder(path, ws);
      onCreateFolder?.(newFolderParent);
      setNewFolderOpen(false);
      setNewFolderName("");
      toast.success(`已新建文件夹「${name}」`);
    } catch (err) {
      toast.error("新建文件夹失败", { description: err instanceof Error ? err.message : String(err) });
    }
  };


  /* ─── 上传进度 / 取消 / 100MB 限制 ─── */
  const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB

  const [uploadItems, setUploadItems] = useState<UploadItem[]>([]);
  const [uploadVisible, setUploadVisible] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const updateItem = (idx: number, patch: Partial<UploadItem>) => {
    setUploadItems((prev) => {
      const next = prev.slice();
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const runUpload = async (collected: { file: File; relpath: string }[]) => {
    if (!collected.length) return;

    // 初始化项目列表（含大小校验）
    const initial: UploadItem[] = collected.map((c) => {
      if (c.file.size > MAX_FILE_SIZE) {
        return {
          relpath: c.relpath,
          size: c.file.size,
          loaded: 0,
          status: "skipped" as const,
          error: `超过 100MB 限制 (${(c.file.size / 1024 / 1024).toFixed(1)}MB)`,
        };
      }
      return { relpath: c.relpath, size: c.file.size, loaded: 0, status: "pending" as const };
    });
    setUploadItems(initial);
    setUploadVisible(true);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    let okCount = 0;
    let cancelled = false;

    for (let i = 0; i < collected.length; i++) {
      if (initial[i].status === "skipped") continue;
      if (controller.signal.aborted) {
        // 余下未完成的标记为 cancelled
        setUploadItems((prev) =>
          prev.map((it, j) =>
            j >= i && (it.status === "pending" || it.status === "uploading")
              ? { ...it, status: "cancelled" as const }
              : it,
          ),
        );
        cancelled = true;
        break;
      }
      const item = collected[i];
      updateItem(i, { status: "uploading", loaded: 0 });
      try {
        await uploadToWorkspaceWithProgress(item.file, ws, item.relpath, {
          signal: controller.signal,
          onProgress: (loaded) => updateItem(i, { loaded }),
        });
        updateItem(i, { status: "done", loaded: item.file.size });
        onUpload?.(item.file);
        okCount++;
      } catch (err) {
        const isAbort = (err as Error)?.name === "AbortError";
        updateItem(i, {
          status: isAbort ? "cancelled" : "error",
          error: isAbort ? "已取消" : err instanceof Error ? err.message : String(err),
        });
        if (isAbort) {
          // 把后续 pending 也置为 cancelled
          setUploadItems((prev) =>
            prev.map((it, j) =>
              j > i && (it.status === "pending" || it.status === "uploading")
                ? { ...it, status: "cancelled" as const }
                : it,
            ),
          );
          cancelled = true;
          break;
        }
      }
    }

    uploadAbortRef.current = null;

    if (cancelled) {
      toast.warning(`上传已取消${okCount > 0 ? `（已完成 ${okCount} 个）` : ""}`);
    } else if (okCount > 0) {
      const skipped = initial.filter((i) => i.status === "skipped").length;
      const failed = collected.length - okCount - skipped;
      const parts: string[] = [`成功 ${okCount}`];
      if (failed > 0) parts.push(`失败 ${failed}`);
      if (skipped > 0) parts.push(`跳过 ${skipped}`);
      toast.success(`上传完成：${parts.join(" · ")}`);
    } else if (initial.every((i) => i.status === "skipped")) {
      toast.error("所有文件都超过 100MB，未上传");
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  /* ─── 拖拽上传：支持文件 + 文件夹（保留目录结构） ─── */

  // 递归遍历 webkit FileSystemEntry，收集 { file, relpath }
  const collectEntries = async (
    entry: FileSystemEntry,
    pathPrefix: string,
  ): Promise<{ file: File; relpath: string }[]> => {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      const file = await new Promise<File>((resolve, reject) =>
        fileEntry.file(resolve, reject),
      );
      return [{ file, relpath: pathPrefix + entry.name }];
    }
    if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const all: { file: File; relpath: string }[] = [];
      // readEntries 一次最多返回 100 项，需循环读取
      const readBatch = (): Promise<FileSystemEntry[]> =>
        new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      while (true) {
        const batch = await readBatch();
        if (!batch.length) break;
        for (const child of batch) {
          const items = await collectEntries(child, pathPrefix + entry.name + "/");
          all.push(...items);
        }
      }
      return all;
    }
    return [];
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = 0;
    setIsDragOver(false);

    const items = e.dataTransfer.items;
    const collected: { file: File; relpath: string }[] = [];

    if (items && items.length && typeof items[0].webkitGetAsEntry === "function") {
      // 现代浏览器：可识别文件夹
      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
      try {
        for (const entry of entries) {
          const list = await collectEntries(entry, "");
          collected.push(...list);
        }
      } catch (err) {
        toast.error("读取拖入内容失败", {
          description: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    } else {
      // 兜底：仅平铺文件
      const files = Array.from(e.dataTransfer.files ?? []);
      collected.push(...files.map((f) => ({ file: f, relpath: f.name })));
    }

    if (!collected.length) return;
    await runUpload(collected);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragOver(false);
  };

  return (
    <div
      className={cn(
        "flex flex-col h-full relative transition-colors",
        isDragOver && "bg-primary/5",
      )}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">文档</span>
        <div className="flex items-center gap-0.5">
          {/* 刷新按钮 */}
          <button
            onClick={() => onRefresh?.()}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="更新目录文件"
          >
            <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          {/* 统一导入入口:文件 / 目录 */}
          <button
            onClick={() => setDirPickerOpen(true)}
            disabled={opening}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="导入文件或目录"
          >
            <Import className={cn("w-3.5 h-3.5 text-muted-foreground", opening && "animate-pulse")} />
          </button>
          <button
            onClick={() => openCreateFileDialog()}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="新建文件"
          >
            <FilePlus className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button
            onClick={() => openCreateFolderDialog()}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="新建文件夹"
          >
            <FolderPlus className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      </div>

      {/* 拖拽悬浮提示层 */}
      {isDragOver && (
        <div className="absolute inset-0 z-10 pointer-events-none flex items-center justify-center">
          <div className="border-2 border-dashed border-primary/60 bg-background/90 backdrop-blur-sm rounded-lg px-5 py-4 flex flex-col items-center gap-2 shadow-lg">
            <Upload className="w-6 h-6 text-primary" />
            <div className="text-xs font-medium">释放以导入到当前工作区</div>
            <div className="text-[10px] text-muted-foreground">支持文件与文件夹（保留目录结构）</div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin py-1 px-1">
        {/* ★ 有内容时在顶部显示细加载条 */}
        {loading && tree.length > 0 && (
          <div className="h-0.5 bg-primary/30 rounded-full mx-2 mb-1 animate-pulse" />
        )}
        {loading && tree.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : tree.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <FolderOpen className="w-8 h-8 mb-2 opacity-30" />
            <span className="text-xs">暂无文件</span>
          </div>
        ) : (
          tree.map((n) => (
            <NodeRow
            key={n.id} node={n} depth={0}
            activeId={activeId} onOpen={onOpen}
            expanded={expandedIds.has(n.id)}
            onToggleExpand={toggleExpand}
            onRename={onRename} onDelete={onDelete} onRequestDelete={handleRequestDelete} onDownload={onDownload}
            onCreateFile={openCreateFileDialog} onCreateFolder={openCreateFolderDialog}
            onAddToChat={onAddToChat}
            menuOpenId={menuOpenId} setMenuOpenId={setMenuOpenId}
            editingId={editingId} setEditingId={setEditingId}
            expandedIds={expandedIds}
            selectedIds={selectedIds} onToggleSelect={toggleSelect} onClearSelect={clearSelect}
          />
        )))}
      </div>

      {/* ★ Ctrl 多选：批量引用操作栏 */}
      {selectedIds.size > 0 && (
        <div className="shrink-0 px-2 py-1.5 border-t border-border bg-[hsl(var(--surface-2))] flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground truncate">
            已选择 <span className="text-foreground font-medium">{selectedIds.size}</span> 个文件
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                const collect = (nodes: DocNode[]): DocNode[] => {
                  const result: DocNode[] = [];
                  for (const n of nodes) {
                    if (selectedIds.has(n.id) && n.type !== "folder") result.push(n);
                    if (n.children) result.push(...collect(n.children));
                  }
                  return result;
                };
                const docs = collect(tree);
                docs.forEach((d) => onAddToChat?.(d));
                setSelectedIds(new Set());
              }}
              className="h-6 px-2 rounded text-[11px] bg-primary text-primary-foreground hover:bg-primary/90 flex items-center gap-1"
            >
              <MessageSquare className="w-3 h-3" /> 引用到对话
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="h-6 px-2 rounded text-[11px] text-muted-foreground hover:bg-[hsl(var(--surface-3))] flex items-center gap-1"
            >
              <X className="w-3 h-3" /> 取消
            </button>
          </div>
        </div>
      )}

      <DirectoryPickerDialog
        open={dirPickerOpen}
        onOpenChange={setDirPickerOpen}
        onSubmit={(items) => {
          setDirPickerOpen(false);
          runUpload(items);
        }}
      />

      <UploadProgressOverlay
        visible={uploadVisible}
        items={uploadItems}
        onCancel={handleCancelUpload}
        onClose={() => setUploadVisible(false)}
      />

      {/* 新建文件对话框 */}
      <Dialog open={newFileOpen} onOpenChange={setNewFileOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FilePlus className="w-4 h-4" /> 新建文件
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {newFileParent && (
              <p className="text-xs text-muted-foreground">在「{newFileParent.name}」下新建</p>
            )}
            <Input
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="untitled.md"
              className="h-8 text-sm font-mono"
              onKeyDown={(e) => { if (e.key === "Enter") handleCreateFile(); }}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setNewFileOpen(false)}>取消</Button>
              <Button size="sm" onClick={handleCreateFile}>创建</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 新建文件夹对话框 */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderPlus className="w-4 h-4" /> 新建文件夹
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {newFolderParent && (
              <p className="text-xs text-muted-foreground">在「{newFolderParent.name}」下新建</p>
            )}
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="new-folder"
              className="h-8 text-sm font-mono"
              onKeyDown={(e) => { if (e.key === "Enter") handleCreateFolder(); }}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setNewFolderOpen(false)}>取消</Button>
              <Button size="sm" onClick={handleCreateFolder}>创建</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {/* ★ 删除确认弹窗 */}
      <Dialog open={deleteConfirmNode !== null} onOpenChange={(v) => { if (!v) setDeleteConfirmNode(null); }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              {deleteConfirmNode?.isFolder
                ? `确定要删除文件夹「${deleteConfirmNode?.name}」及其全部内容？此操作不可撤销。`
                : `确定要删除「${deleteConfirmNode?.name}」？此操作不可撤销。`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmNode(null)}>取消</Button>
            <Button variant="destructive" onClick={handleConfirmDelete}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
