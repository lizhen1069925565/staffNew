import { useEffect, useState, useRef } from "react";
import { fetchTemplates, uploadTemplateFile, deleteTemplate, type Template } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Upload, Plus, Trash2, FileText, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

export function TemplateList({ onPick }: { onPick: (t: Template) => void }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const data = await fetchTemplates();
      setTemplates(data);
    } catch (e) {
      console.error("加载模板失败", e);
      toast.error("加载模板失败", { description: "请确认后端服务已启动 (localhost:8000)" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) return;
    try {
      for (const file of Array.from(files)) {
        if (!file.name.toLowerCase().match(/\.(md|txt|markdown)$/)) {
          toast.error("仅支持 .md / .txt 文件", { description: file.name });
          continue;
        }
        await uploadTemplateFile(file);
        toast.success(`已导入「${file.name}」`);
      }
      await loadTemplates();
    } catch (err) {
      toast.error("上传模板文件失败");
    }
    // 重置 input
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDelete = async (id: string, name: string) => {
    try {
      await deleteTemplate(id);
      toast.success(`已删除「${name}」`);
      await loadTemplates();
    } catch {
      toast.error("删除模板失败");
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">模板库</span>
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-subtle">{templates.length}</span>
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={loadTemplates} title="刷新">
            <RefreshCw className="w-3 h-3" />
          </Button>
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setCreateOpen(true)} title="新建模板">
            <Plus className="w-3 h-3" />
          </Button>
          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => fileInputRef.current?.click()} title="导入本地文件">
            <Upload className="w-3 h-3" />
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.txt,.markdown"
            multiple
            className="hidden"
            onChange={handleUploadFile}
          />
        </div>
      </div>
      <ScrollArea className="flex-1">
        <div className="p-3 space-y-2">
          {loading && (
            <div className="text-xs text-muted-foreground text-center py-8">加载中…</div>
          )}
          {!loading && templates.length === 0 && (
            <div className="text-xs text-muted-foreground text-center py-8">
              暂无模板<br />
              <span className="text-[10px]">点击 + 新建或 ↑ 导入本地 .md 文件</span>
            </div>
          )}
          {templates.map((t) => (
            <div
              key={t.id}
              className="w-full rounded-lg border border-border bg-[hsl(var(--surface))] hover:border-primary/40 hover:shadow-soft transition-all p-3 group relative"
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-lg">{t.emoji}</span>
                <span className="font-medium text-sm">{t.name}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{t.description}</p>
              {/* hover 时显示创建按钮 */}
              <button
                onClick={() => onPick(t)}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 bg-primary text-primary-foreground p-1 rounded hover:bg-primary/90 transition"
                title="基于此模板创建文档"
              >
                <Sparkles className="w-3 h-3" />
              </button>
              <button
                className="absolute top-2 right-9 opacity-0 group-hover:opacity-100 text-destructive p-1 rounded hover:bg-destructive/10 transition"
                onClick={() => handleDelete(t.id, t.name)}
                title="删除"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </ScrollArea>

      <CreateTemplateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={loadTemplates}
      />
    </div>
  );
}

function CreateTemplateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("📄");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) return toast.error("请输入模板名称");
    setSaving(true);
    try {
      const { createTemplate } = await import("@/lib/api");
      await createTemplate({ name, emoji, description, body });
      toast.success(`模板「${name}」已创建`);
      setName("");
      setEmoji("📄");
      setDescription("");
      setBody("");
      onOpenChange(false);
      onCreated();
    } catch {
      toast.error("创建模板失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="w-4 h-4" /> 新建模板
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-3">
            <div className="w-20">
              <Label className="text-[11px] text-muted-foreground">Emoji</Label>
              <Input value={emoji} onChange={(e) => setEmoji(e.target.value)} className="h-8 text-sm" />
            </div>
            <div className="flex-1">
              <Label className="text-[11px] text-muted-foreground">名称</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-sm" placeholder="周报" />
            </div>
          </div>
          <div>
            <Label className="text-[11px] text-muted-foreground">描述</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} className="h-8 text-sm" placeholder="简要说明" />
          </div>
          <div>
            <Label className="text-[11px] text-muted-foreground">模板内容 (Markdown)</Label>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="font-mono text-xs min-h-[180px] resize-none"
              placeholder="# 标题&#10;&#10;模板正文..."
            />
          </div>
          <Button onClick={handleSave} disabled={saving} className="w-full">
            {saving ? "保存中…" : "创建模板"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
