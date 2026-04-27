import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Typography from "@tiptap/extension-typography";
import Link from "@tiptap/extension-link";
import { useEffect, useState } from "react";
import {
  Bold, Italic, List, ListOrdered, Quote, Code, Heading1, Heading2, Heading3,
  Sparkles, Wand2, Languages, AlignLeft, MessageSquare, Minimize2, Maximize2,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  content: string;
  onChange: (md: string) => void;
  onAIAction?: (action: string, selection: string) => void;
  onCite?: (text: string) => void;
}

export function Editor({ content, onChange, onAIAction, onCite }: Props) {
  const [floating, setFloating] = useState<{ x: number; y: number; text: string } | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Placeholder.configure({ placeholder: "输入 / 唤起命令，或开始书写…" }),
      Typography,
      Link.configure({ openOnClick: false }),
    ],
    content: mdToHtml(content),
    onUpdate: ({ editor }) => onChange(editor.getText()),
    onSelectionUpdate: ({ editor }) => {
      const { from, to } = editor.state.selection;
      if (from === to) { setFloating(null); return; }
      const text = editor.state.doc.textBetween(from, to, " ").trim();
      if (!text) { setFloating(null); return; }
      const view = editor.view;
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to);
      const editorRect = view.dom.parentElement?.getBoundingClientRect();
      if (!editorRect) return;
      setFloating({
        x: (start.left + end.right) / 2 - editorRect.left,
        y: start.top - editorRect.top - 8,
        text,
      });
    },
    onBlur: () => setTimeout(() => setFloating(null), 150),
    editorProps: {
      attributes: { class: "doc-prose max-w-3xl mx-auto px-12 py-10 min-h-full focus:outline-none" },
    },
  });

  useEffect(() => {
    if (editor && content !== editor.getText()) {
      editor.commands.setContent(mdToHtml(content));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);

  if (!editor) return null;

  const tool = (active: boolean, onClick: () => void, Icon: typeof Bold, title: string) => (
    <button
      onClick={onClick}
      title={title}
      className={cn(
        "h-7 w-7 grid place-items-center rounded-md transition-colors",
        active ? "bg-[hsl(var(--accent))] text-primary" : "text-muted-foreground hover:bg-[hsl(var(--surface-2))]",
      )}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  );

  return (
    <div className="flex flex-col h-full bg-background relative">
      <div className="flex items-center gap-0.5 px-3 h-10 border-b border-border bg-[hsl(var(--surface))]">
        {tool(editor.isActive("heading", { level: 1 }), () => editor.chain().focus().toggleHeading({ level: 1 }).run(), Heading1, "H1")}
        {tool(editor.isActive("heading", { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), Heading2, "H2")}
        {tool(editor.isActive("heading", { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), Heading3, "H3")}
        <div className="w-px h-4 bg-border mx-1" />
        {tool(editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), Bold, "加粗")}
        {tool(editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), Italic, "斜体")}
        <div className="w-px h-4 bg-border mx-1" />
        {tool(editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run(), List, "无序列表")}
        {tool(editor.isActive("orderedList"), () => editor.chain().focus().toggleOrderedList().run(), ListOrdered, "有序列表")}
        {tool(editor.isActive("blockquote"), () => editor.chain().focus().toggleBlockquote().run(), Quote, "引用")}
        {tool(editor.isActive("codeBlock"), () => editor.chain().focus().toggleCodeBlock().run(), Code, "代码块")}
        <div className="flex-1" />
        <button
          onClick={() => onAIAction?.("continue", "")}
          className="h-7 px-2.5 text-xs rounded-md ai-gradient text-white flex items-center gap-1.5 hover:opacity-90"
        >
          <Sparkles className="w-3 h-3" /> AI 续写
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <EditorContent editor={editor} />
      </div>
      {floating && (
        <div
          style={{ left: floating.x, top: floating.y }}
          className="absolute z-30 -translate-x-1/2 -translate-y-full flex items-center gap-0.5 p-1 rounded-lg bg-foreground text-background shadow-pop animate-in fade-in zoom-in-95 duration-100"
        >
            {[
              { icon: Wand2, label: "改写", action: "rewrite" },
              { icon: Maximize2, label: "扩写", action: "expand" },
              { icon: Minimize2, label: "缩写", action: "shrink" },
              { icon: Languages, label: "翻译", action: "translate" },
              { icon: AlignLeft, label: "调整语气", action: "tone" },
              { icon: MessageSquare, label: "解释", action: "explain" },
            ].map((b) => {
              const Ic = b.icon;
              return (
                <button
                  key={b.action}
                  onMouseDown={(e) => { e.preventDefault(); onAIAction?.(b.action, floating.text); setFloating(null); }}
                  className="h-7 px-2 text-xs flex items-center gap-1 rounded hover:bg-white/10"
                  title={b.label}
                >
                  <Ic className="w-3 h-3" />
                  {b.label}
                </button>
              );
            })}
            {onCite && (
              <>
                <div className="w-px h-4 bg-white/20 mx-0.5" />
                <button
                  onMouseDown={(e) => { e.preventDefault(); onCite(floating.text); setFloating(null); }}
                  className="h-7 px-2 text-xs flex items-center gap-1 rounded bg-primary text-primary-foreground hover:opacity-90"
                  title="引用提问"
                >
                  <MessageSquare className="w-3 h-3" /> 引用提问
                </button>
              </>
            )}
        </div>
      )}
    </div>
  );
}

// Lightweight markdown-ish to HTML conversion good enough for the demo.
function mdToHtml(md: string): string {
  if (!md) return "";
  const lines = md.split("\n");
  const html: string[] = [];
  let inList = false;
  let inCode = false;
  let codeBuf: string[] = [];
  for (const raw of lines) {
    const line = raw;
    if (line.startsWith("```")) {
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        if (inList) { html.push("</ul>"); inList = false; }
        inCode = true;
      }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }

    if (/^###\s/.test(line)) { if (inList) { html.push("</ul>"); inList = false; } html.push(`<h3>${inline(line.replace(/^###\s/, ""))}</h3>`); continue; }
    if (/^##\s/.test(line)) { if (inList) { html.push("</ul>"); inList = false; } html.push(`<h2>${inline(line.replace(/^##\s/, ""))}</h2>`); continue; }
    if (/^#\s/.test(line)) { if (inList) { html.push("</ul>"); inList = false; } html.push(`<h1>${inline(line.replace(/^#\s/, ""))}</h1>`); continue; }
    if (/^>\s/.test(line)) { if (inList) { html.push("</ul>"); inList = false; } html.push(`<blockquote><p>${inline(line.replace(/^>\s/, ""))}</p></blockquote>`); continue; }
    if (/^[-*]\s/.test(line)) {
      if (!inList) { html.push("<ul>"); inList = true; }
      html.push(`<li>${inline(line.replace(/^[-*]\s/, ""))}</li>`);
      continue;
    }
    if (inList) { html.push("</ul>"); inList = false; }
    if (line.trim() === "") { html.push(""); continue; }
    html.push(`<p>${inline(line)}</p>`);
  }
  if (inList) html.push("</ul>");
  return html.join("");
}
function inline(s: string): string {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}