import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Server, Save, Download, X, Plus, Trash2, Code2, FileJson, FileText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { createMcpServer, updateMcpServer, fetchMcpServers, type MCPServerData, type MCPServerTool, type MCPServerFile } from "@/lib/api";
import { registerMcpInAgentConfig } from "@/lib/agentConfig";

interface Props {
  open: boolean;
  server: MCPServerData;
  isNew: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (saved: MCPServerData) => void;
}

export function MCPEditor({ open, server, isNew, onOpenChange, onSave }: Props) {
  const [draft, setDraft] = useState<MCPServerData | null>(null);
  const [activeTab, setActiveTab] = useState<"meta" | "tools" | "files">("meta");
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (server) {
      setDraft({ ...server, tools: server.tools ?? [], files: server.files ?? [] });
      setActiveTab("meta");
      setActiveFileIdx(0);
    } else {
      setDraft(null);
    }
  }, [server?.id]);

  if (!open || !draft) return null;

  const patch = (p: Partial<MCPServerData>) => setDraft({ ...draft, ...p });

  const addTool = () => {
    const tools = [...(draft.tools ?? [])];
    tools.push({ name: `new-tool-${tools.length + 1}`, description: "", inputSchema: { type: "object", properties: {}, required: [] } });
    patch({ tools });
  };

  const updateTool = (i: number, p: Partial<MCPServerTool>) => {
    const tools = [...(draft.tools ?? [])];
    tools[i] = { ...tools[i], ...p };
    patch({ tools });
  };

  const removeTool = (i: number) => {
    const tools = [...(draft.tools ?? [])];
    tools.splice(i, 1);
    patch({ tools });
  };

  const addFile = () => {
    const files = [...(draft.files ?? [])];
    const ext = draft.language === "javascript" ? "ts" : "py";
    files.push({ path: `src/new-file-${files.length + 1}.${ext}`, content: "", language: draft.language === "javascript" ? "typescript" : "python" });
    patch({ files });
    setActiveTab("files");
    setActiveFileIdx(files.length - 1);
  };

  const updateFile = (i: number, p: Partial<MCPServerFile>) => {
    const files = [...(draft.files ?? [])];
    files[i] = { ...files[i], ...p };
    patch({ files });
  };

  const removeFile = (i: number) => {
    const files = [...(draft.files ?? [])];
    files.splice(i, 1);
    patch({ files });
    if (activeFileIdx >= files.length) setActiveFileIdx(Math.max(0, files.length - 1));
  };

  const handleSave = async () => {
    if (!draft.name.trim()) {
      toast.error("请输入名称");
      return;
    }
    setSaving(true);
    try {
      let result: MCPServerData;
      if (isNew) {
        // 校验是否已存在同名
        try {
          const existing = await fetchMcpServers();
          if (existing.some((s) => s.name === draft.name.trim())) {
            toast.error(`MCP Server「${draft.name.trim()}」已存在，请更换名称`);
            setSaving(false);
            return;
          }
        } catch { /* 查询失败不阻塞保存 */ }
        result = await createMcpServer({
          name: draft.name,
          description: draft.description,
          language: draft.language,
          port: draft.port,
          enabled: draft.enabled,
          source: draft.source,
          tools: draft.tools,
          files: draft.files,
        });
        toast.success("MCP Server 已创建");
        // 自动注册到 Agent 配置
        try {
          const registered = registerMcpInAgentConfig({
            id: result.id,
            name: result.name,
            port: result.port,
            language: result.language,
          });
          if (registered) {
            toast.success("已自动注册到 Agent 配置");
          }
        } catch { /* 注册失败不阻塞 */ }
      } else {
        result = await updateMcpServer(draft.id, {
          name: draft.name,
          description: draft.description,
          language: draft.language,
          port: draft.port,
          enabled: draft.enabled,
          source: draft.source,
          tools: draft.tools,
          files: draft.files,
        });
        toast.success("MCP Server 已更新");
      }
      onSave(result);
    } catch {
      toast.error("保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const mainFile = draft.files?.[0];
    if (!mainFile) return;
    const ext = draft.language === "python" ? ".py" : ".js";
    const blob = new Blob([mainFile.content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draft.name}${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("已导出");
  };

  const tabs: { id: "meta" | "tools" | "files"; label: string }[] = [
    { id: "meta", label: "基本信息" },
    { id: "tools", label: `工具 (${draft.tools?.length ?? 0})` },
    { id: "files", label: `文件 (${draft.files?.length ?? 0})` },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[900px] w-[95vw] h-[85vh] p-0 flex flex-col gap-0">
        <DialogHeader className="px-5 py-3 border-b border-border flex-row items-center gap-3 space-y-0">
          <div className="w-8 h-8 rounded-md bg-blue-500/20 grid place-items-center text-blue-400 shrink-0">
            <Server className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <DialogTitle className="text-sm flex items-center gap-2">
              <Input
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                className="h-7 text-sm font-semibold flex-1 max-w-[280px]"
                placeholder="MCP Server 名称"
              />
              <Badge variant="secondary" className="text-[10px]">
                {draft.language === "python" ? "Python" : "JavaScript"}
              </Badge>
              {draft.source?.kind === "ai-generated" && (
                <Badge variant="outline" className="text-[10px]">AI 生成</Badge>
              )}
            </DialogTitle>
          </div>
          <Button size="sm" variant="outline" onClick={handleExport} className="h-8 gap-1" disabled={!draft.files?.[0]}>
            <Download className="w-3.5 h-3.5" />导出
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving} className="h-8 gap-1">
            <Save className="w-3.5 h-3.5" />{saving ? "保存中..." : "保存"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-8 gap-1 mr-[50px]">
            <X className="w-4 h-4" />取消
          </Button>
        </DialogHeader>

        {/* Tab bar */}
        <div className="flex items-center border-b border-border bg-[hsl(var(--surface))]">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "px-4 py-2 text-xs border-b-2 transition-colors",
                activeTab === t.id
                  ? "border-primary text-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0">
          {activeTab === "meta" && (
            <ScrollArea className="h-full">
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs">描述</Label>
                    <Input
                      value={draft.description ?? ""}
                      onChange={(e) => patch({ description: e.target.value })}
                      className="h-8 text-sm"
                      placeholder="简要描述此 MCP Server 的功能"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">编程语言</Label>
                    <Select value={draft.language} onValueChange={(v) => patch({ language: v as "python" | "javascript" })}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="python" className="text-sm">Python (FastAPI)</SelectItem>
                        <SelectItem value="javascript" className="text-sm">JavaScript (Node.js)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">建议端口</Label>
                    <Input
                      type="number"
                      value={draft.port}
                      onChange={(e) => patch({ port: Number(e.target.value) })}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">启用</Label>
                    <div className="flex items-center gap-2 h-8">
                      <Switch checked={draft.enabled} onCheckedChange={(v) => patch({ enabled: v })} />
                      <span className="text-xs text-muted-foreground">{draft.enabled ? "已启用" : "已禁用"}</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">来源</Label>
                  <Select value={draft.source?.kind ?? "manual"} onValueChange={(v) => patch({ source: { kind: v as "ai-generated" | "manual" } })}>
                    <SelectTrigger className="h-8 text-sm w-[200px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual" className="text-sm">手动创建</SelectItem>
                      <SelectItem value="ai-generated" className="text-sm">AI 生成</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </ScrollArea>
          )}

          {activeTab === "tools" && (
            <div className="flex flex-col h-full">
              <div className="flex items-center justify-between px-4 py-2 border-b border-border">
                <span className="text-xs text-muted-foreground">定义 MCP Server 提供的工具列表</span>
                <Button size="sm" variant="outline" onClick={addTool} className="h-7 gap-1 text-xs">
                  <Plus className="w-3 h-3" />添加工具
                </Button>
              </div>
              <ScrollArea className="flex-1">
                <div className="p-4 space-y-3">
                  {(!draft.tools || draft.tools.length === 0) && (
                    <div className="text-center py-8 text-xs text-subtle">暂无工具定义，点击上方按钮添加</div>
                  )}
                  {draft.tools?.map((t, i) => (
                    <div key={i} className="border border-border rounded-lg p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <Input
                          value={t.name}
                          onChange={(e) => updateTool(i, { name: e.target.value })}
                          className="h-7 text-xs flex-1 font-mono"
                          placeholder="工具名称"
                        />
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeTool(i)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                      <Input
                        value={t.description}
                        onChange={(e) => updateTool(i, { description: e.target.value })}
                        className="h-7 text-xs"
                        placeholder="工具描述（用于 AI 选择工具时的依据）"
                      />
                      <Textarea
                        value={JSON.stringify(t.inputSchema, null, 2)}
                        onChange={(e) => {
                          try {
                            const schema = JSON.parse(e.target.value);
                            updateTool(i, { inputSchema: schema });
                          } catch { /* 编辑中的 JSON 可能不完整，暂不更新 */ }
                        }}
                        className="text-xs font-mono resize-none min-h-[80px]"
                        placeholder='{"type":"object","properties":{"city":{"type":"string"}},"required":["city"]}'
                      />
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          )}

          {activeTab === "files" && (
            <div className="grid grid-cols-[200px_1fr] h-full min-h-0">
              {/* 文件列表侧边栏 */}
              <div className="border-r border-border bg-[hsl(var(--surface))] flex flex-col min-h-0">
                <div className="flex items-center justify-between px-3 py-2 border-b border-border">
                  <span className="text-[10px] text-muted-foreground">源文件</span>
                  <Button size="sm" variant="ghost" onClick={addFile} className="h-6 w-6 p-0">
                    <Plus className="w-3 h-3" />
                  </Button>
                </div>
                <ScrollArea className="flex-1">
                  <div className="p-1 space-y-0.5">
                    {draft.files?.map((f, i) => (
                      <button
                        key={i}
                        onClick={() => setActiveFileIdx(i)}
                        className={cn(
                          "w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors",
                          activeFileIdx === i ? "bg-[hsl(var(--accent))] text-primary" : "hover:bg-[hsl(var(--surface-2))] text-muted-foreground",
                        )}
                      >
                        {f.language === "python" ? <Code2 className="w-3 h-3 shrink-0" /> :
                         f.language === "javascript" ? <FileJson className="w-3 h-3 shrink-0" /> :
                         <FileText className="w-3 h-3 shrink-0" />}
                        <span className="truncate">{f.path}</span>
                      </button>
                    ))}
                  </div>
                </ScrollArea>
              </div>

              {/* 文件编辑区 */}
              <div className="min-h-0 flex flex-col">
                {draft.files?.[activeFileIdx] ? (
                  <>
                    <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border">
                      <Code2 className="w-3 h-3 text-muted-foreground" />
                      <Input
                        value={draft.files[activeFileIdx].path}
                        onChange={(e) => updateFile(activeFileIdx, { path: e.target.value })}
                        className="h-7 text-xs font-mono flex-1"
                      />
                      <Select
                        value={draft.files[activeFileIdx].language ?? "python"}
                        onValueChange={(v) => updateFile(activeFileIdx, { language: v })}
                      >
                        <SelectTrigger className="h-7 text-xs w-[100px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="python" className="text-xs">Python</SelectItem>
                          <SelectItem value="javascript" className="text-xs">JavaScript</SelectItem>
                          <SelectItem value="text" className="text-xs">Text</SelectItem>
                          <SelectItem value="json" className="text-xs">JSON</SelectItem>
                        </SelectContent>
                      </Select>
                      {draft.files.length > 1 && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeFile(activeFileIdx)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                    <Textarea
                      value={draft.files[activeFileIdx].content}
                      onChange={(e) => updateFile(activeFileIdx, { content: e.target.value })}
                      className="flex-1 font-mono text-xs resize-none rounded-none border-0 focus-visible:ring-0 p-4"
                      spellCheck={false}
                      placeholder="// 在此编辑源代码..."
                    />
                  </>
                ) : (
                  <div className="flex-1 grid place-items-center text-xs text-subtle">
                    暂无文件，点击 + 添加源文件
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
