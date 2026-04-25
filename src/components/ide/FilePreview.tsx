import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import mammoth from "mammoth";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Loader2, FileWarning, Quote } from "lucide-react";
import "react-pdf/dist/esm/Page/AnnotationLayer.css";
import "react-pdf/dist/esm/Page/TextLayer.css";
import { CodePreview } from "./CodePreview";

// Configure pdf.js worker from CDN matching installed version.
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

export type PreviewKind = "pdf" | "image" | "docx" | "doc" | "code" | "text" | "unknown";

const CODE_EXTS = new Set([
  "js","mjs","cjs","jsx","ts","tsx","py","rb","go","rs","java","kt","swift",
  "c","h","cpp","hpp","cc","cs","php","sh","bash","zsh","json","yaml","yml",
  "toml","ini","html","htm","xml","svg","vue","css","scss","less","sql",
  "graphql","gql","gradle","properties","tex","adoc","rst",
]);
const TEXT_EXTS_PREVIEW = new Set([
  "txt","log","csv","env","gitignore","conf","cfg","makefile","dockerfile",
]);

export function detectKind(name: string): PreviewKind {
  const n = name.toLowerCase();
  if (n.endsWith(".pdf")) return "pdf";
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/.test(n)) return "image";
  if (n.endsWith(".docx")) return "docx";
  if (n.endsWith(".doc")) return "doc";
  const base = n.split("/").pop() ?? n;
  if (base === "dockerfile" || base === "makefile") return "code";
  const ext = base.includes(".") ? base.split(".").pop()! : "";
  if (CODE_EXTS.has(ext)) return "code";
  if (TEXT_EXTS_PREVIEW.has(ext)) return "text";
  return "unknown";
}

interface Props {
  name: string;
  /** Either a data URL/blob URL for binary, or raw HTML/text for docx-converted content */
  src: string;
  kind: PreviewKind;
  onCite?: (text: string, page?: number) => void;
}

export function FilePreview({ name, src, kind, onCite }: Props) {
  if (kind === "image") return <ImagePreview name={name} src={src} onCite={onCite} />;
  if (kind === "pdf") return <PdfPreview name={name} src={src} onCite={onCite} />;
  if (kind === "docx") return <DocxPreview name={name} src={src} onCite={onCite} />;
  if (kind === "doc") return <UnsupportedDoc />;
  if (kind === "code") return <CodePreview name={name} content={src} mode="code" onCite={onCite ? (t) => onCite(t) : undefined} />;
  if (kind === "text") return <CodePreview name={name} content={src} mode="text" onCite={onCite ? (t) => onCite(t) : undefined} />;
  return <Unknown name={name} src={src} onCite={onCite} />;
}

function useSelectionCite(ref: React.RefObject<HTMLElement>, onCite: ((text: string, page?: number) => void) | undefined, page?: number) {
  const [pos, setPos] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const onUp = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) { setPos(null); return; }
      const text = sel.toString().trim();
      if (!text || !el.contains(sel.anchorNode)) { setPos(null); return; }
      const range = sel.getRangeAt(0);
      const r = range.getBoundingClientRect();
      const host = el.getBoundingClientRect();
      setPos({ x: r.left + r.width / 2 - host.left, y: r.top - host.top - 8, text });
    };
    const onDown = (e: MouseEvent) => {
      // Hide if clicking outside the popover
      if ((e.target as HTMLElement)?.closest("[data-cite-popover]")) return;
      setPos(null);
    };
    document.addEventListener("mouseup", onUp);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("mousedown", onDown);
    };
  }, [ref]);

  const popover = pos && onCite ? (
    <div
      data-cite-popover
      style={{ left: pos.x, top: pos.y }}
      className="absolute z-30 -translate-x-1/2 -translate-y-full"
    >
      <button
        onMouseDown={(e) => {
          e.preventDefault();
          onCite(pos.text, page);
          window.getSelection()?.removeAllRanges();
          setPos(null);
        }}
        className="h-7 px-2.5 text-xs rounded-md bg-foreground text-background shadow-pop flex items-center gap-1 hover:opacity-90"
      >
        <Quote className="w-3 h-3" /> 引用提问
      </button>
    </div>
  ) : null;

  return popover;
}

function ImagePreview({ name, src, onCite }: { name: string; src: string; onCite?: (t: string, p?: number) => void }) {
  return (
    <div className="h-full w-full overflow-auto scrollbar-thin bg-[hsl(var(--surface-2))] grid place-items-center p-6 relative">
      <div className="bg-background rounded-lg shadow-pop p-3 max-w-full">
        <img src={src} alt={name} className="max-w-full max-h-[80vh] object-contain rounded" />
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="truncate">{name}</span>
          {onCite && (
            <button
              onClick={() => onCite(`[图片] ${name}`)}
              className="h-6 px-2 text-[11px] rounded bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1"
            >
              <Quote className="w-3 h-3" /> 引用此图
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PdfPreview({ name, src, onCite }: { name: string; src: string; onCite?: (t: string, p?: number) => void }) {
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popover = useSelectionCite(wrapRef, onCite, page);

  return (
    <div className="h-full flex flex-col bg-[hsl(var(--surface-2))]">
      <div className="h-9 px-3 border-b border-border bg-[hsl(var(--surface))] flex items-center gap-2 text-xs">
        <span className="truncate text-muted-foreground flex-1">{name}</span>
        <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="p-1 rounded hover:bg-[hsl(var(--surface-2))] disabled:opacity-40"><ChevronLeft className="w-3.5 h-3.5" /></button>
        <span className="tabular-nums">{page} / {pages || "-"}</span>
        <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} className="p-1 rounded hover:bg-[hsl(var(--surface-2))] disabled:opacity-40"><ChevronRight className="w-3.5 h-3.5" /></button>
        <div className="w-px h-4 bg-border mx-1" />
        <button onClick={() => setScale((s) => Math.max(0.5, s - 0.1))} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"><ZoomOut className="w-3.5 h-3.5" /></button>
        <span className="tabular-nums w-10 text-center">{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(2.5, s + 0.1))} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"><ZoomIn className="w-3.5 h-3.5" /></button>
      </div>
      <div ref={wrapRef} className="flex-1 overflow-auto scrollbar-thin grid place-items-start justify-center py-6 relative">
        {error ? (
          <div className="m-auto text-center text-sm text-destructive flex flex-col items-center gap-2 p-8">
            <FileWarning className="w-6 h-6" /> {error}
          </div>
        ) : (
          <Document
            file={src}
            onLoadSuccess={(d) => { setPages(d.numPages); setError(null); }}
            onLoadError={(e) => setError(e?.message ?? "无法加载 PDF")}
            loading={<div className="flex items-center gap-2 text-sm text-muted-foreground p-8"><Loader2 className="w-4 h-4 animate-spin" /> 加载 PDF…</div>}
          >
            <Page pageNumber={page} scale={scale} className="shadow-pop bg-white" renderAnnotationLayer={false} />
          </Document>
        )}
        {popover}
      </div>
    </div>
  );
}

function DocxPreview({ name, src, onCite }: { name: string; src: string; onCite?: (t: string, p?: number) => void }) {
  const [html, setHtml] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popover = useSelectionCite(wrapRef, onCite);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(src);
        const buf = await res.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer: buf });
        if (!cancelled) setHtml(result.value);
      } catch (e: any) {
        if (!cancelled) setErr(e?.message ?? "无法解析 docx");
      }
    })();
    return () => { cancelled = true; };
  }, [src]);

  return (
    <div className="h-full flex flex-col bg-background">
      <div className="h-9 px-3 border-b border-border bg-[hsl(var(--surface))] flex items-center text-xs text-muted-foreground">
        <span className="truncate">{name}</span>
      </div>
      <div ref={wrapRef} className="flex-1 overflow-auto scrollbar-thin relative">
        {err ? (
          <div className="text-center text-sm text-destructive flex flex-col items-center gap-2 p-8">
            <FileWarning className="w-6 h-6" /> {err}
          </div>
        ) : html ? (
          <div className="doc-prose max-w-3xl mx-auto px-12 py-10" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground p-8"><Loader2 className="w-4 h-4 animate-spin" /> 解析 docx…</div>
        )}
        {popover}
      </div>
    </div>
  );
}

function UnsupportedDoc() {
  return (
    <div className="h-full grid place-items-center bg-[hsl(var(--surface-2))]">
      <div className="text-center max-w-sm p-6">
        <FileWarning className="w-8 h-8 mx-auto text-warning" />
        <h3 className="mt-3 text-sm font-medium">.doc 旧格式不支持直接预览</h3>
        <p className="text-xs text-muted-foreground mt-1">请将文件另存为 .docx 后重新上传，或转换为 PDF。</p>
      </div>
    </div>
  );
}

function Unknown({ name, src, onCite }: { name?: string; src?: string; onCite?: (t: string, p?: number) => void }) {
  const [forceText, setForceText] = useState(false);
  const canForce = typeof src === "string" && src.length > 0 && !src.startsWith("data:") && !src.startsWith("blob:");
  if (forceText && canForce && name) {
    return <CodePreview name={name} content={src!} mode="text" onCite={onCite ? (t) => onCite(t) : undefined} />;
  }
  return (
    <div className="h-full grid place-items-center bg-[hsl(var(--surface-2))]">
      <div className="text-center max-w-sm p-6">
        <FileWarning className="w-8 h-8 mx-auto text-warning" />
        <h3 className="mt-3 text-sm font-medium">不支持的文件格式{name ? `：${name}` : ""}</h3>
        <p className="text-xs text-muted-foreground mt-1">
          {canForce
            ? "是否以纯文本（txt）方式强行预览？非文本文件可能显示为乱码。"
            : "该文件无法以文本方式预览，请下载后查看。"}
        </p>
        {canForce && (
          <button
            onClick={() => setForceText(true)}
            className="mt-4 h-8 px-3 text-xs rounded-md bg-primary text-primary-foreground hover:opacity-90"
          >
            以 txt 方式预览
          </button>
        )}
      </div>
    </div>
  );
}