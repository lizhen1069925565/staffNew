import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  FileArchive, Github, Globe, Star, Download, FileText,
  Loader2, AlertCircle, CheckCircle2, Eye, X, Check,
} from "lucide-react";
import { toast } from "sonner";
import { type Skill, HUB_SKILLS, buildSkillFromHub, type HubSkillEntry } from "@/lib/agentConfig";
import { skillFromPaste, skillFromGithub, parseSkillMd, skillToZipBlob } from "@/lib/skillIO";
import { uploadSkillZip, fetchSkill, type UploadSkillResult } from "@/lib/api";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** skipSync=true 时 handleImport 不会再次调用 syncToBackend（适用于已由服务端创建的 skill） */
  onImport: (skills: Skill[], skipSync?: boolean) => void;
  workspace: string;
}

/* -------- Hub 预览小卡片 -------- */
function HubPreview({ entry, onClose, onInstall }: { entry: HubSkillEntry; onClose: () => void; onInstall: () => void }) {
  return (
    <div className="border border-primary/30 rounded-lg p-4 bg-primary/5 space-y-2 relative">
      <button onClick={onClose} className="absolute top-2 right-2 text-subtle hover:text-foreground">
        <X className="w-3.5 h-3.5" />
      </button>
      <div className="flex items-center gap-2">
        <span className="font-semibold text-sm">{entry.name}</span>
        <Badge variant="outline" className="text-[10px]">{entry.category}</Badge>
        <span className="ml-auto text-[10px] text-subtle flex items-center gap-1 pr-5">
          <Star className="w-3 h-3" />{entry.stars ?? 0}
        </span>
      </div>
      <p className="text-xs text-muted-foreground leading-relaxed">{entry.description}</p>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] font-mono text-subtle">{entry.source}</span>
        {entry.tags.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">#{t}</Badge>)}
      </div>
      <Button size="sm" className="w-full mt-1" onClick={onInstall}>
        <Download className="w-3.5 h-3.5 mr-1" />安装此 Skill
      </Button>
    </div>
  );
}

export function SkillImportDialog({ open, onOpenChange, onImport, workspace }: Props) {
  const [tab, setTab] = useState("hub");
  const fileRef = useRef<HTMLInputElement>(null);

  /* ---- Hub ---- */
  const [filter, setFilter] = useState("");
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(new Set());
  const [previewEntry, setPreviewEntry] = useState<HubSkillEntry | null>(null);

  /* ---- GitHub ---- */
  const [githubUrl, setGithubUrl] = useState("");
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState("");

  /* ---- ZIP ---- */
  const [isDragging, setIsDragging] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);

  /* ---- Paste ---- */
  const [pasteText, setPasteText] = useState("");
  const [pasteParsed, setPasteParsed] = useState<ReturnType<typeof parseSkillMd> | null>(null);

  /* ==================== Handlers ==================== */

  /* Hub */
  const filtered = HUB_SKILLS.filter((h) => {
    const q = filter.toLowerCase();
    return !q || h.name.toLowerCase().includes(q) || h.description.toLowerCase().includes(q) || h.tags.some((t) => t.includes(q));
  });

  const toggleSelect = (slug: string) => {
    setSelectedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug); else next.add(slug);
      return next;
    });
  };

  const installSelected = () => {
    const skills = [...selectedSlugs].map((slug) => {
      const e = HUB_SKILLS.find((h) => h.slug === slug)!;
      return buildSkillFromHub(e);
    });
    if (!skills.length) return;
    onImport(skills);
    toast.success(`已安装 ${skills.length} 个 Skill`);
    setSelectedSlugs(new Set());
    onOpenChange(false);
  };

  const installOne = (slug: string) => {
    const entry = HUB_SKILLS.find((h) => h.slug === slug);
    if (!entry) return;
    onImport([buildSkillFromHub(entry)]);
    toast.success(`已安装：${entry.name}`);
    setPreviewEntry(null);
    onOpenChange(false);
  };

  /* ZIP */
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setZipLoading(true);
    const skills: Skill[] = [];
    let failed = 0;
    for (const f of Array.from(files)) {
      try {
        // 上传到服务端解析和持久化
        const raw: UploadSkillResult = await uploadSkillZip(f, workspace);

        // 判断是单技能还是多技能响应
        if ("imported" in raw && Array.isArray(raw.imported)) {
          // 多技能压缩包
          for (const item of raw.imported) {
            let skill: Skill;
            try {
              skill = await fetchSkill(item.id) as unknown as Skill;
            } catch {
              skill = item as unknown as Skill;
            }
            skills.push(skill);
          }
          toast.success(`已导入 ${raw.imported.length} 个技能`);
        } else {
          // 单技能
          const single = raw as Skill;
          let skill: Skill;
          try {
            skill = await fetchSkill(single.id) as unknown as Skill;
          } catch {
            skill = single;
          }
          skills.push(skill);
          toast.success(`已导入：${skill.name}`);
        }
      } catch (e) {
        failed++;
        toast.error(`${f.name} 导入失败`, { description: (e as Error).message || "请检查压缩包是否包含 SKILL.md" });
      }
    }
    setZipLoading(false);
    if (skills.length) {
      onImport(skills, true);
      if (failed > 0) {
        toast.warning(`${failed} 个文件导入失败，已成功 ${skills.length} 个`);
      }
    } else if (failed > 0) {
      toast.error("所有文件导入失败，请检查压缩包格式");
    }
    if (skills.length) onOpenChange(false);
  };

  /* GitHub */
  const handleGithub = async () => {
    if (!githubUrl.trim()) { setGithubError("请输入 GitHub 链接"); return; }
    setGithubError("");
    setGithubLoading(true);
    try {
      const skill = await skillFromGithub(githubUrl);
      // 转 ZIP 上传到后端，创建 skills/<name>/ 子目录结构
      const blob = await skillToZipBlob(skill);
      const file = new File([blob], `${skill.name}.zip`, { type: "application/zip" });
      const raw = await uploadSkillZip(file, workspace);
      // GitHub 导入始终是单技能
      const single = ("imported" in raw ? raw.imported[0] : raw) as Skill;
      let fullSkill: Skill;
      try {
        fullSkill = await fetchSkill(single.id) as unknown as Skill;
      } catch {
        fullSkill = single;
      }
      onImport([fullSkill], true); // skipSync=true，已由 uploadSkillZip 持久化
      toast.success(`已导入：${skill.name}`, {
        description: `脚本 ${skill.scripts?.length ?? 0} 个 · 参考 ${skill.references?.length ?? 0} 个`,
      });
      setGithubUrl("");
      onOpenChange(false);
    } catch (e) {
      setGithubError((e as Error).message);
    } finally {
      setGithubLoading(false);
    }
  };

  /* Paste */
  const handlePasteChange = (text: string) => {
    setPasteText(text);
    if (text.trim()) {
      try { setPasteParsed(parseSkillMd(text)); } catch { setPasteParsed(null); }
    } else {
      setPasteParsed(null);
    }
  };

  const handlePaste = () => {
    if (!pasteText.trim()) { toast.error("请粘贴 SKILL.md 内容"); return; }
    const skill = skillFromPaste(pasteText);
    onImport([skill]);
    toast.success(`已创建：${skill.name}`);
    setPasteText(""); setPasteParsed(null);
    onOpenChange(false);
  };

  /* ==================== Render ==================== */
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-base flex items-center gap-2">
            <Download className="w-4 h-4" />导入 Skill
          </DialogTitle>
          <DialogDescription className="text-xs">
            支持从 Hub 安装精选 Skill、上传压缩包、从 GitHub 拉取，或粘贴 SKILL.md 文本
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="hub" className="text-xs gap-1"><Globe className="w-3.5 h-3.5" />Hub</TabsTrigger>
            <TabsTrigger value="zip" className="text-xs gap-1"><FileArchive className="w-3.5 h-3.5" />压缩包</TabsTrigger>
            <TabsTrigger value="github" className="text-xs gap-1"><Github className="w-3.5 h-3.5" />GitHub</TabsTrigger>
            <TabsTrigger value="paste" className="text-xs gap-1"><FileText className="w-3.5 h-3.5" />粘贴</TabsTrigger>
          </TabsList>

          {/* ========== Hub ========== */}
          <TabsContent value="hub" className="space-y-3 mt-4">
            <div className="flex gap-2">
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="搜索 Skill 名称、描述或标签…"
                className="h-8 text-sm flex-1"
              />
              {selectedSlugs.size > 0 && (
                <Button size="sm" className="h-8 text-xs gap-1" onClick={installSelected}>
                  <Download className="w-3.5 h-3.5" />安装 {selectedSlugs.size} 个
                </Button>
              )}
            </div>

            {previewEntry && (
              <HubPreview
                entry={previewEntry}
                onClose={() => setPreviewEntry(null)}
                onInstall={() => installOne(previewEntry.slug)}
              />
            )}

            <div className="max-h-[340px] overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
              {filtered.map((h) => {
                const selected = selectedSlugs.has(h.slug);
                return (
                  <div
                    key={h.slug}
                    className={`flex items-start gap-2 p-2.5 rounded-lg border transition-colors cursor-pointer
                      ${selected ? "border-primary/50 bg-primary/8" : "border-border hover:border-primary/30 hover:bg-primary/4"}`}
                    onClick={() => toggleSelect(h.slug)}
                  >
                    <div className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors
                      ${selected ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                      {selected && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-sm font-medium">{h.name}</span>
                        <Badge variant="outline" className="text-[10px]">{h.category}</Badge>
                        <span className="ml-auto text-[10px] text-subtle flex items-center gap-1">
                          <Star className="w-3 h-3" />{h.stars ?? 0}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{h.description}</div>
                      <div className="flex items-center gap-1 mt-1 flex-wrap">
                        <span className="text-[10px] font-mono text-subtle">{h.source}</span>
                        {h.tags.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">#{t}</Badge>)}
                      </div>
                    </div>
                    <button
                      className="text-subtle hover:text-foreground mt-0.5 flex-shrink-0"
                      onClick={(e) => { e.stopPropagation(); setPreviewEntry(previewEntry?.slug === h.slug ? null : h); }}
                      title="预览"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              {filtered.length === 0 && (
                <div className="text-center text-xs text-subtle py-8">没有匹配的 Skill</div>
              )}
            </div>
            <p className="text-[10px] text-subtle">
              点击条目可勾选多个，再点「安装」批量导入。Hub 数据为内置精选示例。
            </p>
          </TabsContent>

          {/* ========== ZIP ========== */}
          <TabsContent value="zip" className="mt-4">
            <input
              type="file"
              ref={fileRef}
              accept=".zip,.tar.gz,.tgz"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <div
              className={`border-2 border-dashed rounded-xl p-10 text-center transition-all duration-200 cursor-pointer select-none
                ${isDragging ? "border-green-400 bg-green-500/10 scale-[1.02] shadow-lg shadow-green-500/10" : zipLoading ? "border-primary/40 bg-primary/5" : "border-border hover:border-green-400/60 hover:bg-green-50/30"}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => { e.preventDefault(); setIsDragging(false); handleFiles(e.dataTransfer.files); }}
            >
              {zipLoading ? (
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-full bg-primary/10 grid place-items-center mx-auto">
                    <Loader2 className="w-6 h-6 text-primary animate-spin" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-primary">正在解析并导入…</div>
                    <div className="text-xs text-muted-foreground">解压压缩包并提取 SKILL.md 及子文件</div>
                  </div>
                </div>
              ) : isDragging ? (
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-full bg-green-500/15 grid place-items-center mx-auto">
                    <Download className="w-6 h-6 text-green-500" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-green-600">松开即可导入</div>
                    <div className="text-xs text-muted-foreground">支持 .zip · .tar.gz · 批量导入</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-full bg-muted grid place-items-center mx-auto">
                    <FileArchive className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-medium">点击选择或拖入压缩包</div>
                    <div className="text-xs text-muted-foreground">支持 .zip · .tar.gz · 批量导入</div>
                  </div>
                </div>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground mt-2 text-center">
              根目录须包含 SKILL.md · 可选子目录 scripts/ · references/ · assets/
            </p>
          </TabsContent>

          {/* ========== GitHub ========== */}
          <TabsContent value="github" className="space-y-3 mt-4">
            <div className="space-y-1.5">
              <Input
                value={githubUrl}
                onChange={(e) => { setGithubUrl(e.target.value); setGithubError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") handleGithub(); }}
                placeholder="https://github.com/owner/repo/tree/main/skills/my-skill"
                className="h-9 text-xs font-mono"
                disabled={githubLoading}
              />
              {githubError && (
                <div className="flex items-start gap-1.5 text-xs text-destructive">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span>{githubError}</span>
                </div>
              )}
            </div>
            <Button
              className="w-full"
              size="sm"
              onClick={handleGithub}
              disabled={githubLoading || !githubUrl.trim()}
            >
              {githubLoading
                ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" />拉取中…</>
                : <><Github className="w-4 h-4 mr-1" />从 GitHub 拉取</>}
            </Button>
            <div className="rounded-md bg-muted/50 p-3 space-y-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">支持的链接格式：</p>
              <p className="text-[10px] font-mono text-subtle">github.com/owner/repo/tree/main/path/to/skill-dir</p>
              <p className="text-[10px] font-mono text-subtle">github.com/owner/repo/blob/main/path/SKILL.md</p>
              <p className="text-[10px] font-mono text-subtle">raw.githubusercontent.com/owner/repo/main/path/SKILL.md</p>
              <p className="text-[10px] text-subtle mt-1">目录模式会自动拉取 scripts/、references/、assets/ 子目录内的文件。</p>
            </div>
          </TabsContent>

          {/* ========== Paste ========== */}
          <TabsContent value="paste" className="space-y-3 mt-4">
            <Textarea
              rows={10}
              value={pasteText}
              onChange={(e) => handlePasteChange(e.target.value)}
              className="font-mono text-xs resize-none"
              placeholder={`---\nname: my-skill\ndescription: 帮助用户做 X\ntrigger: /my-skill\nversion: 0.1.0\n---\n\n# My Skill\n\n## 何时使用\n当用户需要...`}
            />

            {/* 实时解析预览 */}
            {pasteParsed && (
              <div className="rounded-md border border-border bg-muted/40 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400 mb-2">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span className="font-medium">解析成功</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px]">
                  <span className="text-subtle">名称</span>
                  <span className="font-medium truncate">{pasteParsed.name ?? "—"}</span>
                  {pasteParsed.trigger && <>
                    <span className="text-subtle">触发词</span>
                    <span className="font-mono">{pasteParsed.trigger}</span>
                  </>}
                  {pasteParsed.version && <>
                    <span className="text-subtle">版本</span>
                    <span>{pasteParsed.version}</span>
                  </>}
                  {pasteParsed.author && <>
                    <span className="text-subtle">作者</span>
                    <span>{pasteParsed.author}</span>
                  </>}
                  {pasteParsed.tags?.length && <>
                    <span className="text-subtle">标签</span>
                    <span>{pasteParsed.tags.join(", ")}</span>
                  </>}
                </div>
                {pasteParsed.description && (
                  <p className="text-[11px] text-muted-foreground mt-1">{pasteParsed.description}</p>
                )}
              </div>
            )}

            <Button onClick={handlePaste} size="sm" className="w-full" disabled={!pasteText.trim()}>
              <FileText className="w-4 h-4 mr-1" />
              {pasteParsed ? `创建「${pasteParsed.name ?? "Skill"}」` : "从粘贴内容创建"}
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
