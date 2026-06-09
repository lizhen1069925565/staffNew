import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { FileText, Sparkles, Languages, ListChecks, LayoutTemplate, Search } from "lucide-react";
import type { DocNode } from "@/data/mock";
import type { Template } from "@/lib/api";

interface Props {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  docs: DocNode[];
  templates: Template[];
  onPickDoc: (d: DocNode) => void;
  onPickTemplate: (t: Template) => void;
  onAICommand: (cmd: string) => void;
}

function flatten(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const n of nodes) {
    if (n.type === "doc") out.push(n);
    if (n.children) out.push(...flatten(n.children));
  }
  return out;
}

export function CommandPalette({ open, onOpenChange, docs, templates, onPickDoc, onPickTemplate, onAICommand }: Props) {
  const flat = flatten(docs);
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="搜索文档、模板，或输入 AI 指令…" />
      <CommandList>
        <CommandEmpty>无匹配结果</CommandEmpty>
        <CommandGroup heading="AI 指令">
          <CommandItem onSelect={() => { onAICommand("summarize"); onOpenChange(false); }}>
            <Sparkles className="text-ai" /> 为当前文档生成摘要
          </CommandItem>
          <CommandItem onSelect={() => { onAICommand("translate-en"); onOpenChange(false); }}>
            <Languages className="text-ai" /> 翻译当前文档为英文
          </CommandItem>
          {/* <CommandItem onSelect={() => { onAICommand("new-quest"); onOpenChange(false); }}>
            <ListChecks className="text-ai" /> 新建 Quest 任务
          </CommandItem> */}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="跳转文档">
          {flat.map((d) => (
            <CommandItem key={d.id} onSelect={() => { onPickDoc(d); onOpenChange(false); }}>
              <FileText /> <span>{d.emoji} {d.name}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="插入模板">
          {templates.map((t) => (
            <CommandItem key={t.id} onSelect={() => { onPickTemplate(t); onOpenChange(false); }}>
              <LayoutTemplate /> <span>{t.emoji} {t.name}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="其他">
          <CommandItem><Search /> 全局搜索</CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}