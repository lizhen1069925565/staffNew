import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import {
  FileCode2, FileText, Image as ImageIcon, FileType, Plus, Trash2, Download,
  Save, FolderTree, Sparkles, X, Eye, PenLine,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { Skill, SkillFile } from "@/lib/agentConfig";
import { serializeSkillMd, parseSkillMd, skillToZipBlob } from "@/lib/skillIO";
import { MarkdownPreview } from "@/components/ide/MarkdownPreview";

type Bucket = "scripts" | "references" | "assets";
type SelKey = "meta" | "instructions" | `${Bucket}:${number}`;

interface Props {
  open: boolean;
  skill: Skill | null;
  onOpenChange: (v: boolean) => void;
  onSave: (s: Skill) => void;
  /** 启用开关即时切换，不走 draft */
  onToggleEnabled?: (enabled: boolean) => void;
  /** 嵌入式模式：不弹 Dialog，嵌在父容器里，隐藏左侧文件树 */
  embedded?: boolean;
  /** 嵌入式模式下初始选中的文件（如 "scripts:0"） */
  initialSel?: SelKey;
}

export function SkillEditor({ open, skill, onOpenChange, onSave, onToggleEnabled, embedded, initialSel }: Props) {
  const [draft, setDraft] = useState<Skill | null>(null);
  const [sel, setSel] = useState<SelKey>(initialSel ?? "instructions");
  const [previewing, setPreviewing] = useState(true);

  // skill 变化时同步 draft（不依赖 key，直接同步）
  useEffect(() => {
    if (skill) {
      setDraft(skill);
      setSel(initialSel ?? "instructions");
      setPreviewing(true);
    } else {
      setDraft(null);
    }
  }, [skill?.id, initialSel]);

  // draft 为 null 时回退到 skill prop
  const d = draft ?? skill;
  if (!open || !d) return null;

  const patch = (p: Partial<Skill>) => setDraft({ ...d, ...p });

  const updateBucket = (b: Bucket, files: SkillFile[]) => patch({ [b]: files } as Partial<Skill>);

  const addFile = (b: Bucket) => {
    const files = [...(d[b] ?? [])];
    const defaultName: Record<Bucket, string> = {
      scripts: `scripts/new-${files.length + 1}.py`,
      references: `references/note-${files.length + 1}.md`,
      assets: `assets/file-${files.length + 1}.txt`,
    };
    const newFile: SkillFile = {
      path: defaultName[b],
      content: b === "scripts" ? "# 新脚本\n" : b === "references" ? "# 参考\n" : "",
      encoding: "utf8",
      language: b === "scripts" ? "python" : "markdown",
    };
    files.push(newFile);
    updateBucket(b, files);
    setSel(`${b}:${files.length - 1}`);
  };

  const removeFile = (b: Bucket, i: number) => {
    const files = [...(d[b] ?? [])];
    files.splice(i, 1);
    updateBucket(b, files);
    if (sel === `${b}:${i}`) setSel("instructions");
  };

  const updateFile = (b: Bucket, i: number, p: Partial<SkillFile>) => {
    const files = [...(d[b] ?? [])];
    files[i] = { ...files[i], ...p };
    updateBucket(b, files);
  };

  const handleSave = () => {
    onSave(d);
    toast.success("Skill 已保存");
  };

  const handleExportZip = async () => {
    const blob = await skillToZipBlob(d);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${d.name || "skill"}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("已导出 zip");
  };

  const skillMdPreview = serializeSkillMd(d);

  // ★ 嵌入式模式：无 Dialog、无左侧栏，直接渲染在父容器中
  if (embedded) {
    return (
      <div className="h-full flex flex-col bg-background">
        {/* 嵌入式顶栏 */}
        <div className="flex items-center gap-3 px-4 h-10 border-b border-border shrink-0">
          <Sparkles className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold truncate flex-1">{d.name}</span>
          {d.version && <Badge variant="secondary" className="text-[10px]">v{d.version}</Badge>}
          <Button size="sm" variant="outline" onClick={handleExportZip} className="h-7 gap-1 text-xs">
            <Download className="w-3 h-3" />导出
          </Button>
          <Button size="sm" onClick={handleSave} className="h-7 gap-1 text-xs">
            <Save className="w-3 h-3" />保存
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)} className="h-7 text-xs">
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
        {/* 嵌入式编辑区：无左侧栏，全宽 */}
        <div className="flex-1 min-h-0">
          {sel === "meta" && <MetaEditor skill={d} onChange={patch} onToggleEnabled={onToggleEnabled} sourceEnabled={skill?.enabled} preview={skillMdPreview} />}
          {sel === "instructions" && (
            <div className="flex-1 flex flex-col p-4 gap-2 h-full min-h-0">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground">SKILL.md</Label>
                <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setPreviewing(!previewing)}>
                  {previewing ? <><PenLine className="w-3.5 h-3.5" />编辑</> : <><Eye className="w-3.5 h-3.5" />预览</>}
                </Button>
              </div>
              {previewing ? (
                <div className="flex-1 min-h-0 border border-border rounded-md overflow-hidden">
                  <MarkdownPreview content={skillMdPreview} />
                </div>
              ) : (
                <Textarea
                  value={skillMdPreview}
                  onChange={(e) => {
                    const parsed = parseSkillMd(e.target.value);
                    patch({
                      name: parsed.name, description: parsed.description,
                      version: parsed.version, author: parsed.author,
                      license: parsed.license, tags: parsed.tags,
                      trigger: parsed.trigger, instructions: parsed.instructions,
                      prompt: parsed.prompt, frontmatter: parsed.frontmatter,
                    });
                  }}
                  className="flex-1 font-mono text-xs resize-none"
                  placeholder="---\nname: my-skill\ndescription: ...\n---\n\n# 指令正文\n..."
                />
              )}
            </div>
          )}
          {sel.includes(":") && (() => {
            const [b, idxStr] = sel.split(":") as [Bucket, string];
            const i = Number(idxStr);
            const file = d[b]?.[i];
            if (!file) return <div className="p-4 text-sm text-muted-foreground">文件不存在</div>;
            return (
              <FileEditor
                file={file}
                onChange={(p) => updateFile(b, i, p)}
                previewing={previewing}
                onTogglePreview={() => setPreviewing(!previewing)}
              />
            );
          })()}
        </div>
      </div>
    );
  }

  // ★ 弹窗模式（默认）
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[1100px] w-[95vw] h-[88vh] p-0 flex flex-col gap-0">
        <DialogHeader className="px-5 py-3 border-b border-border flex-row items-center gap-3 space-y-0">
          <div className="w-8 h-8 rounded-md ai-gradient grid place-items-center text-white shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <DialogTitle className="text-sm flex items-center gap-2">
              <Input
                value={d.name}
                onChange={(e) => patch({ name: e.target.value })}
                className="h-7 text-sm font-semibold flex-1 max-w-[320px]"
              />
              {d.version && <Badge variant="secondary" className="text-[10px]">v{d.version}</Badge>}
              {d.source && <Badge variant="outline" className="text-[10px]">{d.source.kind}{d.source.ref ? `:${d.source.ref}` : ""}</Badge>}
            </DialogTitle>
          </div>
          <Button size="sm" variant="outline" onClick={handleExportZip} className="h-8 gap-1">
            <Download className="w-3.5 h-3.5" />导出 zip
          </Button>
          <Button size="sm" onClick={handleSave} className="h-8 gap-1">
            <Save className="w-3.5 h-3.5" />保存
          </Button>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-8 gap-1 mr-[50px]">
            <X className="w-4 h-4" />取消
          </Button>
        </DialogHeader>

        <div className="flex-1 grid grid-cols-[260px_1fr] min-h-0">
          {/* 左侧文件树 */}
          <aside className="border-r border-border bg-[hsl(var(--surface))] flex flex-col min-h-0">
            <ScrollArea className="flex-1">
              <div className="p-2 space-y-3 text-sm">
                <TreeRow icon={FileType} label="元信息" active={sel === "meta"} onClick={() => setSel("meta")} />
                <TreeRow icon={FileText} label="SKILL.md" active={sel === "instructions"} onClick={() => setSel("instructions")} hint="完整" />

                <BucketSection
                  label="scripts/"
                  icon={FileCode2}
                  bucket="scripts"
                  files={d.scripts ?? []}
                  sel={sel}
                  setSel={setSel}
                  onAdd={() => addFile("scripts")}
                  onRemove={(i) => removeFile("scripts", i)}
                />
                <BucketSection
                  label="references/"
                  icon={FileText}
                  bucket="references"
                  files={d.references ?? []}
                  sel={sel}
                  setSel={setSel}
                  onAdd={() => addFile("references")}
                  onRemove={(i) => removeFile("references", i)}
                />
                <BucketSection
                  label="assets/"
                  icon={ImageIcon}
                  bucket="assets"
                  files={d.assets ?? []}
                  sel={sel}
                  setSel={setSel}
                  onAdd={() => addFile("assets")}
                  onRemove={(i) => removeFile("assets", i)}
                />
              </div>
            </ScrollArea>
            <div className="p-2 border-t border-border text-[10px] text-subtle">
              <FolderTree className="w-3 h-3 inline mr-1" />
              {(d.scripts?.length ?? 0) + (d.references?.length ?? 0) + (d.assets?.length ?? 0)} 个文件
            </div>
          </aside>

          {/* 右侧编辑区 */}
          <main className="min-h-0 flex flex-col">
            {sel === "meta" && <MetaEditor skill={d} onChange={patch} onToggleEnabled={onToggleEnabled} sourceEnabled={skill?.enabled} preview={skillMdPreview} />}
            {sel === "instructions" && (
              <div className="flex-1 flex flex-col p-4 gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground">SKILL.md（完整 Markdown，编辑时自由修改 frontmatter 和正文）</Label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setPreviewing(!previewing)}
                  >
                    {previewing ? <><PenLine className="w-3.5 h-3.5" />编辑</> : <><Eye className="w-3.5 h-3.5" />预览</>}
                  </Button>
                </div>
                {previewing ? (
                  <div className="flex-1 min-h-0 border border-border rounded-md overflow-hidden">
                    <MarkdownPreview content={skillMdPreview} />
                  </div>
                ) : (
                  <Textarea
                    value={skillMdPreview}
                    onChange={(e) => {
                      const parsed = parseSkillMd(e.target.value);
                      patch({
                        name: parsed.name,
                        description: parsed.description,
                        version: parsed.version,
                        author: parsed.author,
                        license: parsed.license,
                        tags: parsed.tags,
                        trigger: parsed.trigger,
                        instructions: parsed.instructions,
                        prompt: parsed.prompt,
                        frontmatter: parsed.frontmatter,
                      });
                    }}
                    className="flex-1 font-mono text-xs resize-none"
                    placeholder="---\nname: my-skill\ndescription: ...\n---\n\n# 指令正文\n..."
                  />
                )}
              </div>
            )}
            {sel.includes(":") && (() => {
              const [b, idxStr] = sel.split(":") as [Bucket, string];
              const i = Number(idxStr);
              const file = d[b]?.[i];
              if (!file) return null;
              return (
                <FileEditor
                  file={file}
                  onChange={(p) => updateFile(b, i, p)}
                  previewing={previewing}
                  onTogglePreview={() => setPreviewing(!previewing)}
                />
              );
            })()}
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TreeRow({ icon: Icon, label, hint, active, onClick }: { icon: typeof FileText; label: string; hint?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-left transition-colors",
        active ? "bg-primary/10 text-primary" : "hover:bg-[hsl(var(--surface-2))] text-foreground",
      )}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate flex-1">{label}</span>
      {hint && <span className="text-[10px] text-subtle">{hint}</span>}
    </button>
  );
}

function BucketSection({ label, icon: Icon, bucket, files, sel, setSel, onAdd, onRemove }: {
  label: string; icon: typeof FileText; bucket: Bucket; files: SkillFile[];
  sel: SelKey; setSel: (s: SelKey) => void; onAdd: () => void; onRemove: (i: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between px-2 mb-1">
        <div className="text-[10px] uppercase tracking-wider text-subtle font-semibold flex items-center gap-1">
          <Icon className="w-3 h-3" />{label}
          <span className="text-subtle">({files.length})</span>
        </div>
        <Button size="icon" variant="ghost" className="h-5 w-5" onClick={onAdd}><Plus className="w-3 h-3" /></Button>
      </div>
      <div className="space-y-0.5">
        {files.map((f, i) => {
          const key: SelKey = `${bucket}:${i}`;
          const active = sel === key;
          return (
            <div
              key={i}
              className={cn(
                "group flex items-center gap-1 pl-5 pr-1 py-1 rounded text-xs cursor-pointer",
                active ? "bg-primary/10 text-primary" : "hover:bg-[hsl(var(--surface-2))]",
              )}
              onClick={() => setSel(key)}
            >
              <span className="truncate flex-1 font-mono text-[11px]">{f.path.replace(`${bucket}/`, "")}</span>
              <button
                className="opacity-0 group-hover:opacity-100 text-destructive p-0.5"
                onClick={(e) => { e.stopPropagation(); onRemove(i); }}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          );
        })}
        {files.length === 0 && (
          <div className="pl-5 text-[10px] text-subtle">空，点 + 新建</div>
        )}
      </div>
    </div>
  );
}

function MetaEditor({ skill, onChange, onToggleEnabled, sourceEnabled, preview }: { skill: Skill; onChange: (p: Partial<Skill>) => void; onToggleEnabled?: (enabled: boolean) => void; sourceEnabled?: boolean; preview: string }) {
  return (
    <div className="p-4 space-y-3 overflow-y-auto">
      <div className="grid grid-cols-2 gap-3">
        <Field label="名称"><Input value={skill.name} onChange={(e) => onChange({ name: e.target.value })} className="h-8 text-sm" /></Field>
        <Field label="触发词"><Input value={skill.trigger ?? ""} onChange={(e) => onChange({ trigger: e.target.value })} className="h-8 text-sm font-mono" placeholder="summarize" /></Field>
        <Field label="版本"><Input value={skill.version ?? ""} onChange={(e) => onChange({ version: e.target.value })} className="h-8 text-sm" placeholder="0.1.0" /></Field>
        <Field label="作者"><Input value={skill.author ?? ""} onChange={(e) => onChange({ author: e.target.value })} className="h-8 text-sm" /></Field>
        <Field label="License"><Input value={skill.license ?? ""} onChange={(e) => onChange({ license: e.target.value })} className="h-8 text-sm" placeholder="MIT" /></Field>
        <Field label="标签（逗号分隔）">
          <Input
            value={(skill.tags ?? []).join(", ")}
            onChange={(e) => onChange({ tags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
            className="h-8 text-sm"
          />
        </Field>
      </div>
      <Field label="启用">
        <div className="flex items-center gap-2 h-8">
          <Switch
            checked={sourceEnabled ?? skill.enabled}
            onCheckedChange={(v) => {
              if (onToggleEnabled) onToggleEnabled(v);
              else onChange({ enabled: v });
            }}
          />
          <span className="text-xs text-muted-foreground">{(sourceEnabled ?? skill.enabled) ? "已启用，可被自主调用" : "未启用"}</span>
        </div>
      </Field>
      <Field label="描述">
        <Textarea rows={2} value={skill.description ?? ""} onChange={(e) => onChange({ description: e.target.value })} className="text-sm resize-none" />
      </Field>
      <div>
        <Label className="text-[11px] text-muted-foreground mb-1 block">SKILL.md 预览（自动生成）</Label>
        <pre className="p-3 bg-[hsl(var(--surface-2))] rounded text-[11px] font-mono whitespace-pre-wrap overflow-auto max-h-72 border border-border">{preview}</pre>
      </div>
    </div>
  );
}

function FileEditor({ file, onChange, previewing, onTogglePreview }: { file: SkillFile; onChange: (p: Partial<SkillFile>) => void; previewing: boolean; onTogglePreview: () => void }) {
  const isBinary = file.encoding === "base64";
  const isMarkdown = file.language === "markdown" || file.path.endsWith(".md");
  return (
    <div className="flex-1 flex flex-col p-4 gap-2 min-h-0">
      <div className="flex items-center gap-2">
        <Input
          value={file.path}
          onChange={(e) => onChange({ path: e.target.value })}
          className="h-8 text-xs font-mono flex-1"
        />
        {file.language && <Badge variant="outline" className="text-[10px]">{file.language}</Badge>}
        {isBinary && <Badge variant="secondary" className="text-[10px]">二进制 base64</Badge>}
        {isMarkdown && !isBinary && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 text-xs"
            onClick={onTogglePreview}
          >
            {previewing ? <><PenLine className="w-3.5 h-3.5" />编辑</> : <><Eye className="w-3.5 h-3.5" />预览</>}
          </Button>
        )}
      </div>
      {isBinary ? (
        <div className="flex-1 grid place-items-center text-xs text-subtle border border-dashed border-border rounded">
          二进制文件不支持在此编辑（{Math.round(file.content.length * 0.75)} bytes）
        </div>
      ) : isMarkdown && previewing ? (
        <div className="flex-1 min-h-0 border border-border rounded-md overflow-hidden">
          <MarkdownPreview content={file.content} />
        </div>
      ) : (
        <Textarea
          value={file.content}
          onChange={(e) => onChange({ content: e.target.value })}
          className="flex-1 font-mono text-xs resize-none"
          spellCheck={false}
        />
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-[11px] text-muted-foreground mb-1 block">{label}</Label>
      {children}
    </div>
  );
}