import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Upload, FileArchive, Github, Globe, Star, Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { type Skill, HUB_SKILLS, buildSkillFromHub } from "@/lib/agentConfig";
import { skillFromZip, skillFromPaste } from "@/lib/skillIO";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImport: (skills: Skill[]) => void;
}

export function SkillImportDialog({ open, onOpenChange, onImport }: Props) {
  const [tab, setTab] = useState("hub");
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasteText, setPasteText] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [filter, setFilter] = useState("");

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const skills: Skill[] = [];
    for (const f of Array.from(files)) {
      try {
        const skill = await skillFromZip(f);
        skills.push(skill);
        toast.success(`已导入：${skill.name}`);
      } catch (e) {
        toast.error(`${f.name} 导入失败`, { description: (e as Error).message });
      }
    }
    if (skills.length) {
      onImport(skills);
      onOpenChange(false);
    }
  };

  const handlePaste = () => {
    if (!pasteText.trim()) {
      toast.error("请粘贴 SKILL.md 内容");
      return;
    }
    const skill = skillFromPaste(pasteText);
    onImport([skill]);
    toast.success(`已创建：${skill.name}`);
    setPasteText("");
    onOpenChange(false);
  };

  const handleHub = (slug: string) => {
    const entry = HUB_SKILLS.find((h) => h.slug === slug);
    if (!entry) return;
    onImport([buildSkillFromHub(entry)]);
    toast.success(`已安装：${entry.name}`);
    onOpenChange(false);
  };

  const filtered = HUB_SKILLS.filter((h) => {
    const q = filter.toLowerCase();
    return !q || h.name.toLowerCase().includes(q) || h.description.toLowerCase().includes(q) || h.tags.some((t) => t.includes(q));
  });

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

          <TabsContent value="hub" className="space-y-3 mt-4">
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="搜索 Skill 名称、描述或标签…"
              className="h-8 text-sm"
            />
            <div className="max-h-[420px] overflow-y-auto scrollbar-thin space-y-2 pr-1">
              {filtered.map((h) => (
                <button
                  key={h.slug}
                  onClick={() => handleHub(h.slug)}
                  className="w-full text-left p-3 rounded-lg border border-border hover:border-primary/40 hover:bg-primary/5 transition-colors"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-sm font-semibold">{h.name}</span>
                    <Badge variant="outline" className="text-[10px]">{h.category}</Badge>
                    <span className="ml-auto text-[10px] text-subtle flex items-center gap-1">
                      <Star className="w-3 h-3" />{h.stars ?? 0}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mb-1.5">{h.description}</div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-mono text-subtle">{h.source}</span>
                    {h.tags.map((t) => (
                      <Badge key={t} variant="secondary" className="text-[10px]">#{t}</Badge>
                    ))}
                  </div>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="text-center text-xs text-subtle py-8">没有匹配的 Skill</div>
              )}
            </div>
            <p className="text-[10px] text-subtle">
              Hub 数据为内置精选示例。后续可接入 anthropics/skills、claudeskills.info、lobehub 真实索引。
            </p>
          </TabsContent>

          <TabsContent value="zip" className="mt-4">
            <div
              className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary/40 transition-colors cursor-pointer"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); handleFiles(e.dataTransfer.files); }}
            >
              <Upload className="w-8 h-8 text-subtle mx-auto mb-2" />
              <div className="text-sm font-medium mb-1">点击选择或拖入压缩包</div>
              <div className="text-xs text-subtle">支持 .zip · 包内须包含 SKILL.md</div>
              <input
                ref={fileRef}
                type="file"
                accept=".zip"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>
            <p className="mt-3 text-[10px] text-subtle">
              结构会自动按目录分类：scripts/、references/、assets/。
            </p>
          </TabsContent>

          <TabsContent value="github" className="space-y-3 mt-4">
            <Input
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="https://github.com/anthropics/skills/tree/main/document-skills/pdf"
              className="h-9 text-xs font-mono"
            />
            <Button
              className="w-full"
              size="sm"
              onClick={() => toast.info("GitHub 直链导入将在下一轮接入", { description: "需要 Edge Function 代理避免 CORS。可先用「下载 zip 后上传」流程。" })}
            >
              <Github className="w-4 h-4 mr-1" />从 GitHub 拉取
            </Button>
            <p className="text-[10px] text-subtle">
              支持指向仓库内某个 skill 目录的 URL。当前为占位实现，下一轮通过 Edge Function 拉取 SKILL.md 与子文件。
            </p>
          </TabsContent>

          <TabsContent value="paste" className="space-y-3 mt-4">
            <Textarea
              rows={14}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              className="font-mono text-xs resize-none"
              placeholder={`---\nname: my-skill\ndescription: ...\nversion: 0.1.0\n---\n\n# My Skill\n\n## 何时使用\n...`}
            />
            <Button onClick={handlePaste} size="sm" className="w-full">
              <FileText className="w-4 h-4 mr-1" />从粘贴内容创建
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}