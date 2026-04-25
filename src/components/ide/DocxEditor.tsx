import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Typography from "@tiptap/extension-typography";
import { useEffect, useRef, useState } from "react";
import {
  Bold, Italic, List, ListOrdered, Quote, Heading1, Heading2, Heading3,
  Loader2, Save, Download, FileWarning, RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { convertDoc, base64ToDataUrl, dataUrlToBase64 } from "@/lib/docConverter";
import { toast } from "sonner";

interface Props {
  name: string;
  /** data URL of the docx/doc binary */
  dataUrl: string;
  fileKind: "doc" | "docx";
  /** Persist a new docx data URL back to the parent (e.g. after save) */
  onSave: (newDataUrl: string) => void;
  onCite?: (text: string) => void;
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function DocxEditor({ name, dataUrl, fileKind, onSave, onCite }: Props) {
  const [phase, setPhase] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const lastLoadedKey = useRef<string>("");
  const wrapRef = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Typography,
      Link.configure({ openOnClick: false }),
    ],
    content: "",
    onUpdate: () => setDirty(true),
    editorProps: {
      attributes: { class: "doc-prose max-w-3xl mx-auto px-12 py-10 min-h-full focus:outline-none" },
    },
  });

  // Load HTML from cloud LibreOffice whenever the source binary changes
  useEffect(() => {
    if (!editor) return;
    const key = `${name}::${dataUrl.length}`;
    if (key === lastLoadedKey.current) return;
    let cancelled = false;
    (async () => {
      setPhase("loading");
      setErrorMsg("");
      try {
        const res = await convertDoc({
          filename: name,
          from: fileKind,
          to: "html",
          source: dataUrl,
        });
        if (cancelled) return;
        editor.commands.setContent(res.text || "<p></p>");
        setDirty(false);
        lastLoadedKey.current = key;
        setPhase("ready");
      } catch (e: any) {
        if (cancelled) return;
        setErrorMsg(e?.message || "无法加载文档");
        setPhase("error");
      }
    })();
    return () => { cancelled = true; };
  }, [editor, dataUrl, name, fileKind]);

  // Selection → cite popover
  const [floating, setFloating] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    if (!editor || !onCite) return;
    const onUp = () => {
      const { from, to } = editor.state.selection;
      if (from === to) { setFloating(null); return; }
      const text = editor.state.doc.textBetween(from, to, " ").trim();
      if (!text) { setFloating(null); return; }
      const view = editor.view;
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to);
      const host = wrapRef.current?.getBoundingClientRect();
      if (!host) return;
      setFloating({
        x: (start.left + end.right) / 2 - host.left,
        y: start.top - host.top - 8,
        text,
      });
    };
    editor.on("selectionUpdate", onUp);
    return () => { editor.off("selectionUpdate", onUp); };
  }, [editor, onCite]);

  const handleSave = async () => {
    if (!editor) return;
    setPhase("saving");
    try {
      const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${editor.getHTML()}</body></html>`;
      const b64 = btoa(unescape(encodeURIComponent(html)));
      const res = await convertDoc({
        filename: name.replace(/\.(docx?|html?)$/i, "") + ".html",
        from: "html",
        to: "docx",
        source: b64,
      });
      onSave(base64ToDataUrl(res.data, DOCX_MIME));
      setDirty(false);
      setPhase("ready");
      toast.success("已保存为 docx");
    } catch (e: any) {
      setPhase("ready");
      toast.error("保存失败", { description: e?.message });
    }
  };

  const handleDownload = () => {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = name.endsWith(".docx") ? name : name.replace(/\.[^.]+$/, "") + ".docx";
    link.click();
  };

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

  if (phase === "loading") {
    return (
      <div className="h-full grid place-items-center bg-[hsl(var(--surface-2))]">
        <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          云端 LibreOffice 正在解析 {name}…
        </div>
      </div>
    );
  }
  if (phase === "error") {
    const isMissingService = errorMsg.includes("LIBREOFFICE_URL");
    return (
      <div className="h-full grid place-items-center bg-[hsl(var(--surface-2))] p-6">
        <div className="max-w-md text-center space-y-2">
          <FileWarning className="w-7 h-7 mx-auto text-warning" />
          <h3 className="text-sm font-semibold">无法加载 {name}</h3>
          <p className="text-xs text-muted-foreground whitespace-pre-line">{errorMsg}</p>
          {isMissingService && (
            <p className="text-xs text-muted-foreground">
              请按 <code className="bg-[hsl(var(--surface-2))] px-1 rounded">infra/libreoffice-service/</code> 中的说明部署 LibreOffice 服务，并在 Lovable Cloud 设置 <code className="bg-[hsl(var(--surface-2))] px-1 rounded">LIBREOFFICE_URL</code>。
            </p>
          )}
          <button
            onClick={() => { lastLoadedKey.current = ""; setPhase("loading"); }}
            className="mt-2 h-8 px-3 text-xs rounded-md border border-border hover:bg-background flex items-center gap-1 mx-auto"
          >
            <RefreshCw className="w-3 h-3" /> 重试
          </button>
        </div>
      </div>
    );
  }
  if (!editor) return null;

  return (
    <div ref={wrapRef} className="flex flex-col h-full bg-background relative">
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
        <div className="flex-1" />
        <span className="text-[11px] text-subtle mr-2">{dirty ? "未保存" : "已同步"}</span>
        <button
          onClick={handleDownload}
          className="h-7 px-2 text-xs rounded-md border border-border text-muted-foreground hover:bg-[hsl(var(--surface-2))] flex items-center gap-1"
        >
          <Download className="w-3 h-3" /> 下载 docx
        </button>
        <button
          onClick={handleSave}
          disabled={phase === "saving" || !dirty}
          className="ml-1 h-7 px-2.5 text-xs rounded-md ai-gradient text-white flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
        >
          {phase === "saving" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} 保存
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <EditorContent editor={editor} />
      </div>
      {floating && onCite && (
        <div
          style={{ left: floating.x, top: floating.y }}
          className="absolute z-30 -translate-x-1/2 -translate-y-full"
        >
          <button
            onMouseDown={(e) => { e.preventDefault(); onCite(floating.text); setFloating(null); }}
            className="h-7 px-2.5 text-xs rounded-md bg-foreground text-background shadow-pop hover:opacity-90"
          >
            引用提问
          </button>
        </div>
      )}
    </div>
  );
}