import { useMemo, useRef, useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Copy, Check, WrapText, Quote } from "lucide-react";

const EXT_TO_LANG: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript",
  jsx: "jsx", ts: "typescript", tsx: "tsx",
  py: "python", rb: "ruby", go: "go", rs: "rust",
  java: "java", kt: "kotlin", swift: "swift",
  c: "c", h: "c", cpp: "cpp", hpp: "cpp", cc: "cpp",
  cs: "csharp", php: "php", sh: "bash", bash: "bash", zsh: "bash",
  json: "json", yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini",
  html: "markup", htm: "markup", xml: "markup", svg: "markup", vue: "markup",
  css: "css", scss: "scss", less: "less",
  sql: "sql", graphql: "graphql", gql: "graphql",
  dockerfile: "docker", makefile: "makefile", gradle: "groovy",
  md: "markdown", markdown: "markdown",
  csv: "text", log: "text", txt: "text", env: "bash",
};

export function detectLanguage(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "dockerfile") return "docker";
  if (lower === "makefile") return "makefile";
  const ext = lower.split(".").pop() ?? "";
  return EXT_TO_LANG[ext] ?? "text";
}

interface Props {
  name: string;
  /** Raw text content */
  content: string;
  /** "code" -> syntax highlight; "text" -> plain mono */
  mode?: "code" | "text";
  onCite?: (text: string) => void;
}

const MAX_CHARS = 1_000_000; // ~1MB
const MAX_LINES = 20_000;

export function CodePreview({ name, content, mode = "code", onCite }: Props) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const language = useMemo(() => detectLanguage(name), [name]);

  const { display, truncated, totalLines, totalChars } = useMemo(() => {
    const totalChars = content.length;
    const lines = content.split("\n");
    const totalLines = lines.length;
    let truncated = false;
    let body = content;
    if (totalChars > MAX_CHARS || totalLines > MAX_LINES) {
      body = lines.slice(0, MAX_LINES).join("\n").slice(0, MAX_CHARS);
      truncated = true;
    }
    return { display: body, truncated, totalLines, totalChars };
  }, [content]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {}
  };

  const handleCite = () => {
    const sel = window.getSelection()?.toString().trim();
    if (sel && onCite) onCite(sel);
  };

  return (
    <div className="h-full flex flex-col bg-background">
      <div className="h-9 px-3 border-b border-border bg-[hsl(var(--surface))] flex items-center gap-2 text-xs">
        <span className="truncate text-muted-foreground flex-1">{name}</span>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[hsl(var(--surface-2))] uppercase tracking-wide">
          {mode === "text" ? "TEXT" : language}
        </span>
        <span className="tabular-nums text-muted-foreground">
          {totalLines.toLocaleString()} 行 · {formatBytes(totalChars)}
        </span>
        <div className="w-px h-4 bg-border mx-1" />
        <button
          onClick={() => setWrap((v) => !v)}
          title={wrap ? "关闭自动换行" : "开启自动换行"}
          className={`p-1 rounded hover:bg-[hsl(var(--surface-2))] ${wrap ? "text-primary" : "text-muted-foreground"}`}
        >
          <WrapText className="w-3.5 h-3.5" />
        </button>
        {onCite && (
          <button
            onClick={handleCite}
            title="引用所选文本"
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))] text-muted-foreground"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          onClick={handleCopy}
          title="复制全部"
          className="p-1 rounded hover:bg-[hsl(var(--surface-2))] text-muted-foreground"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>

      {truncated && (
        <div className="px-3 py-1.5 text-[11px] bg-warning/10 text-warning border-b border-border">
          文件过大，仅预览前 {Math.min(MAX_LINES, totalLines).toLocaleString()} 行 / {formatBytes(MAX_CHARS)}
        </div>
      )}

      <div ref={wrapRef} className="flex-1 overflow-auto scrollbar-thin">
        {mode === "text" || language === "text" ? (
          <pre
            className={`m-0 p-4 text-[12.5px] leading-6 font-mono text-foreground ${wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}
          >
            {display}
          </pre>
        ) : (
          <SyntaxHighlighter
            language={language}
            style={oneLight}
            showLineNumbers
            wrapLongLines={wrap}
            customStyle={{
              margin: 0,
              padding: "1rem",
              background: "transparent",
              fontSize: "12.5px",
              lineHeight: "1.55",
            }}
            lineNumberStyle={{ color: "hsl(var(--muted-foreground))", opacity: 0.6, minWidth: "2.25rem" }}
          >
            {display}
          </SyntaxHighlighter>
        )}
      </div>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
