import { Save, Clock, Type } from "lucide-react";

interface Props {
  words: number;
  chars: number;
  saveLabel: string;
}

export function StatusBar({ words, chars, saveLabel }: Props) {
  const minutes = Math.max(1, Math.round(words / 280));
  return (
    <footer className="h-7 flex items-center px-3 text-[11px] gap-4 border-t border-border bg-[hsl(var(--surface))] text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <Type className="w-3 h-3" /> {words} 字 · {chars} 字符
      </span>
      <span className="flex items-center gap-1.5">
        <Clock className="w-3 h-3" /> 约 {minutes} 分钟阅读
      </span>
      <div className="flex-1" />
      <span className="flex items-center gap-1.5 text-success">
        <Save className="w-3 h-3" /> {saveLabel}
      </span>
    </footer>
  );
}