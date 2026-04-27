import { useState, useMemo, useEffect, useRef } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, BookOpen, Quote, Sparkles, Loader2, AlertCircle,
  ExternalLink, CircleDot, FileText,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import {
  HoverCard, HoverCardContent, HoverCardTrigger,
} from "@/components/ui/hover-card";
import type {
  DeepResearchState, ResearchStage, ResearchTimelineEntry,
  ResearchOutlineNode,
} from "@/data/mock";

/* ─────────────────────────────────────────────────────────────
 *  MISSION CONTROL — Vertical Backbone Timeline
 *  ──────────────────────────────────────────────────────────── */

const STAGE_META: Record<string, { code: string; label: string; Icon: typeof Telescope }> = {
  pending:        { code: "T-00", label: "STANDBY",  Icon: CircleDot },
  research:       { code: "T+01", label: "SEARCH",   Icon: Telescope },
  outline:        { code: "T+02", label: "SKETCH",   Icon: Compass },
  outline_refine: { code: "T+03", label: "REFINE",   Icon: ListTree },
  write:          { code: "T+04", label: "DRAFT",    Icon: PenLine },
  review:         { code: "T+05", label: "POLISH",   Icon: ShieldCheck },
  finished:       { code: "T+06", label: "MISSION",  Icon: CheckCircle2 },
};
const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `T+${String(sec).padStart(2, "0")}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `T+${m}m${String(s).padStart(2, "0")}s`;
}
function relTimestamp(ts: number, start: number) {
  return fmtElapsed(ts - start);
}

/* ─── classify timeline events into "log line" vs "produced card" ─── */
type LogEntry = { kind: "log"; entry: ResearchTimelineEntry };
type StageMarker = { kind: "stage"; stage: ResearchStage; entry: ResearchTimelineEntry };
type ProducedCard =
  | { kind: "thinking"; id: string; ts: number; agent?: string; content: string }
  | { kind: "tool"; id: string; ts: number; tool: string; query?: string; results?: any[] }
  | { kind: "outline"; id: string; ts: number; outline: ResearchOutlineNode }
  | { kind: "chapter"; id: string; ts: number; title: string; index: number; total: number; done: boolean }
  | { kind: "citation"; id: string; ts: number; data: any };

type Stream = LogEntry | StageMarker | ProducedCard;

function logVerb(e: ResearchTimelineEntry): string {
  switch (e.type) {
    case "thinking":          return `THINKING ${e.label}`;
    case "tool_call":         return `SEARCHING "${e.label}"`;
    case "tool_result":       return `RECEIVED ${e.label}`;
    case "plan_update":       return `PLAN_TICK ${e.label}`;
    case "stats_update":      return `METRICS ${e.label}`;
    case "outline_structure": return `STRUCT ${e.label}`;
    case "chapter_start":     return `OPENING ${e.label}`;
    case "chapter_done":      return `SEALED ${e.label}`;
    case "report_content":    return `EMIT ${e.label}`;
    case "report_stream":     return `STREAM ${e.label}`;
    case "finished":          return `MISSION_OK`;
    case "error":             return `ABORT ${e.label}`;
    default:                  return e.label;
  }
}

/* ─── Build the unified vertical stream (chronological) ─── */
function buildStream(state: DeepResearchState): Stream[] {
  const items: Stream[] = [];

  // log events from timeline
  for (const e of state.timeline) {
    if (e.type === "stage_changed" && e.stage) {
      items.push({ kind: "stage", stage: e.stage, entry: e });
    } else if (
      e.type !== "thinking" &&
      e.type !== "tool_call" &&
      e.type !== "tool_result" &&
      e.type !== "outline_structure" &&
      e.type !== "chapter_start" &&
      e.type !== "chapter_done" &&
      e.type !== "report_stream" &&
      e.type !== "report_content"
    ) {
      items.push({ kind: "log", entry: e });
    } else {
      // Keep a lightweight log line for these too — actual card rendered separately
      items.push({ kind: "log", entry: e });
    }
  }

  // produced cards
  state.thinkings.forEach((t) =>
    items.push({ kind: "thinking", id: t.id, ts: t.ts, agent: t.agent, content: t.content }),
  );
  state.toolCalls.forEach((tc) =>
    items.push({
      kind: "tool", id: tc.id,
      ts: tc.timestamp ?? state.startedAt,
      tool: tc.tool, query: tc.query, results: tc.results,
    }),
  );
  if (state.outline) {
    const ts = state.timeline.find((t) => t.type === "outline_structure")?.ts ?? state.startedAt;
    items.push({ kind: "outline", id: "outline", ts, outline: state.outline });
  }
  state.doneChapters.forEach((c, i) =>
    items.push({
      kind: "chapter", id: `chap-${c.index}-${i}`,
      ts: state.startedAt + 1000 * (i + 1),
      title: c.title, index: c.index, total: c.total, done: true,
    }),
  );
  if (state.currentChapter && !state.finished) {
    items.push({
      kind: "chapter", id: `chap-current-${state.currentChapter.index}`,
      ts: Date.now(),
      title: state.currentChapter.title,
      index: state.currentChapter.index,
      total: state.currentChapter.total,
      done: false,
    });
  }
  state.citations.forEach((c) =>
    items.push({
      kind: "citation", id: `cit-${c.id}`,
      ts: state.finishedAt ?? Date.now(),
      data: c,
    }),
  );

  return items.sort((a, b) => {
    const ta = "entry" in a ? a.entry.ts : a.ts;
    const tb = "entry" in b ? b.entry.ts : b.ts;
    return ta - tb;
  });
}

/* ════════════════════════════════════════════════════════════
 *  STAGE NODE — geometric breakpoint on the backbone
 *  ═══════════════════════════════════════════════════════════ */
function StageNode({
  stage, active, reached, finished,
}: { stage: ResearchStage; active: boolean; reached: boolean; finished: boolean }) {
  const meta = STAGE_META[stage];
  const Icon = meta.Icon;
  return (
    <div className="relative my-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 animate-in fade-in slide-in-from-top-1 duration-300">
      {/* left rule */}
      <div className="h-px bg-gradient-to-l from-primary/40 to-transparent" />
      {/* node */}
      <div className="relative flex items-center gap-2 px-3 py-1.5 rounded-[3px] bg-[hsl(var(--surface))] shadow-[0_2px_4px_hsl(222_47%_11%/0.06),0_8px_16px_-6px_hsl(var(--primary)/0.18)]">
        <div className={cn(
          "relative w-5 h-5 grid place-items-center rounded-sm",
          reached ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
        )}>
          <Icon className="w-3 h-3" />
          {active && (
            <span className="absolute inset-0 rounded-sm bg-primary/40 animate-ping" />
          )}
        </div>
        <div className="font-mono text-[10px] tracking-[0.18em] font-bold">
          <span className="text-primary">{meta.code}</span>
          <span className="mx-1 text-subtle">·</span>
          <span className={cn(reached ? "text-foreground" : "text-muted-foreground")}>{meta.label}</span>
        </div>
        {active && (
          <span className="font-mono text-[9px] tracking-wider text-primary flex items-center gap-1">
            <span className="w-1 h-1 rounded-full bg-primary animate-pulse" />
            ACTIVE
          </span>
        )}
        {reached && !active && finished && (
          <CheckCircle2 className="w-3 h-3 text-success" />
        )}
      </div>
      {/* right rule */}
      <div className="h-px bg-gradient-to-r from-primary/40 to-transparent" />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  LEFT LOG LINE — mono backstage log
 *  ═══════════════════════════════════════════════════════════ */
function LogLine({ entry, startedAt }: { entry: ResearchTimelineEntry; startedAt: number }) {
  return (
    <div className="relative pr-4 grid grid-cols-[1fr_auto] items-start gap-2 animate-in fade-in slide-in-from-left-1 duration-300">
      <div className="font-mono text-[10px] leading-[1.7] text-muted-foreground/80 text-right">
        <span className="opacity-60 mr-1.5">{relTimestamp(entry.ts, startedAt)}</span>
        <span className={cn(
          entry.type === "error" ? "text-destructive" :
          entry.type === "tool_call" || entry.type === "tool_result" ? "text-primary/80" :
          entry.type === "thinking" ? "text-warning/90" :
          "text-muted-foreground",
        )}>
          {logVerb(entry)}
        </span>
      </div>
      {/* connector to backbone */}
      <Connector side="left" />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  RIGHT CARDS — produced artifacts
 *  ═══════════════════════════════════════════════════════════ */
function Connector({ side }: { side: "left" | "right" }) {
  // 45° elbow connector that hooks into the central backbone
  // Left side: card on left, line goes right then up; Right side: mirror
  const path = side === "right"
    ? "M 0 12 L 8 12 L 16 4"
    : "M 16 12 L 8 12 L 0 4";
  return (
    <svg width="20" height="16" viewBox="0 0 20 16" className="shrink-0 mt-1.5 overflow-visible">
      <path
        d={path}
        fill="none"
        stroke="hsl(var(--primary))"
        strokeOpacity="0.5"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={side === "right" ? 0 : 16} cy="12" r="1.5" fill="hsl(var(--primary))" fillOpacity="0.8" />
    </svg>
  );
}

const cardShell =
  "relative bg-[hsl(var(--surface))] rounded-[4px] " +
  "shadow-[2px_3px_0_hsl(var(--primary)/0.06),0_1px_2px_hsl(222_47%_11%/0.08),0_8px_24px_-8px_hsl(var(--primary)/0.18)] " +
  "hover:shadow-[2px_3px_0_hsl(var(--primary)/0.12),0_2px_4px_hsl(222_47%_11%/0.10),0_12px_28px_-8px_hsl(var(--primary)/0.28)] " +
  "transition-all duration-300 animate-in fade-in zoom-in-95 slide-in-from-right-2";

function CardWrap({
  children, ts, startedAt, accent, label,
}: {
  children: React.ReactNode;
  ts: number;
  startedAt: number;
  accent: "primary" | "warning" | "success" | "ai";
  label: string;
}) {
  const accentMap: Record<string, string> = {
    primary: "text-primary border-primary/60",
    warning: "text-warning border-warning/60",
    success: "text-success border-success/60",
    ai:      "text-ai border-ai/60",
  };
  return (
    <div className="grid grid-cols-[auto_1fr] items-start gap-0">
      <Connector side="right" />
      <div className={cn(cardShell, "p-2.5 border-l-2", accentMap[accent].split(" ")[1])}>
        <div className="flex items-center justify-between mb-1.5">
          <span className={cn("font-mono text-[9px] tracking-[0.15em] font-bold uppercase", accentMap[accent].split(" ")[0])}>
            {label}
          </span>
          <span className="font-mono text-[9px] text-subtle tabular-nums">{relTimestamp(ts, startedAt)}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function ThinkingCard({ c, startedAt }: { c: Extract<ProducedCard, { kind: "thinking" }>; startedAt: number }) {
  return (
    <CardWrap ts={c.ts} startedAt={startedAt} accent="warning" label={`◆ ${c.agent || "THOUGHT"}`}>
      <p className="text-[11.5px] leading-snug text-foreground/90 whitespace-pre-wrap line-clamp-5">{c.content}</p>
    </CardWrap>
  );
}

function ToolCard({ c, startedAt }: { c: Extract<ProducedCard, { kind: "tool" }>; startedAt: number }) {
  const results = c.results ?? [];
  return (
    <CardWrap ts={c.ts} startedAt={startedAt} accent="primary" label={`▸ ${c.tool}`}>
      {c.query && (
        <code className="block font-mono text-[10.5px] text-foreground bg-[hsl(var(--surface-2))] px-2 py-1 rounded-[2px] mb-1.5 truncate">
          QUERY: "{c.query}"
        </code>
      )}
      {results.length > 0 && (
        <ul className="space-y-1">
          {results.slice(0, 5).map((r, i) => (
            <li key={r.id ?? i} className="text-[11px] leading-tight">
              <HoverCard openDelay={150} closeDelay={50}>
                <HoverCardTrigger asChild>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground hover:text-primary font-medium">
                      <span className="font-mono text-[9px] text-primary/70 tabular-nums">[{String(i + 1).padStart(2, "0")}]</span>
                      <span className="truncate max-w-[260px]">{r.title || r.url}</span>
                      <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-foreground font-medium truncate inline-block">{r.title}</span>
                  )}
                </HoverCardTrigger>
                {(r.snippet || r.url) && (
                  <HoverCardContent side="left" className="w-80 p-3 bg-[hsl(var(--surface))]/95 backdrop-blur-md border border-border rounded-[4px] shadow-pop">
                    <div className="font-mono text-[9px] text-primary tracking-wider mb-1 truncate">{r.url}</div>
                    <div className="text-[12px] font-semibold mb-1 text-foreground">{r.title}</div>
                    {r.snippet && <p className="text-[11px] text-muted-foreground leading-snug line-clamp-6">{r.snippet}</p>}
                  </HoverCardContent>
                )}
              </HoverCard>
            </li>
          ))}
          {results.length > 5 && (
            <li className="font-mono text-[9px] text-subtle pl-1">+ {results.length - 5} more</li>
          )}
        </ul>
      )}
    </CardWrap>
  );
}

function OutlineCard({ c, startedAt }: { c: Extract<ProducedCard, { kind: "outline" }>; startedAt: number }) {
  return (
    <CardWrap ts={c.ts} startedAt={startedAt} accent="ai" label="▦ OUTLINE_TREE">
      <OutlineTree node={c.outline} />
    </CardWrap>
  );
}

function ChapterCard({ c, startedAt }: { c: Extract<ProducedCard, { kind: "chapter" }>; startedAt: number }) {
  return (
    <CardWrap
      ts={c.ts}
      startedAt={startedAt}
      accent={c.done ? "success" : "warning"}
      label={`${c.done ? "■" : "▶"} CH_${String(c.index).padStart(2, "0")}/${String(c.total).padStart(2, "0")}`}
    >
      <div className="flex items-center gap-2">
        <FileText className={cn("w-3 h-3", c.done ? "text-success" : "text-warning animate-pulse")} />
        <span className="text-[12px] font-medium text-foreground truncate">{c.title}</span>
        {!c.done && <Loader2 className="w-3 h-3 text-warning animate-spin ml-auto" />}
      </div>
    </CardWrap>
  );
}

function CitationCard({ c, startedAt }: { c: Extract<ProducedCard, { kind: "citation" }>; startedAt: number }) {
  const d = c.data;
  return (
    <CardWrap ts={c.ts} startedAt={startedAt} accent="success" label={`§ CITE_${d.id}`}>
      {d.url ? (
        <a href={d.url} target="_blank" rel="noreferrer" className="text-[11.5px] font-medium text-foreground hover:text-primary inline-flex items-start gap-1 leading-tight">
          <span className="line-clamp-2">{d.title || d.url}</span>
          <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0 mt-0.5" />
        </a>
      ) : (
        <div className="text-[11.5px] font-medium text-foreground line-clamp-2">{d.title || d.source_id}</div>
      )}
      <div className="flex items-center gap-2 mt-1">
        {d.source && <span className="font-mono text-[9px] text-muted-foreground truncate">{d.source}</span>}
        {d.confidence && (
          <span className={cn(
            "font-mono text-[8px] px-1 py-0.5 rounded-sm uppercase tracking-wider ml-auto",
            d.confidence === "high" ? "bg-success/15 text-success" :
            d.confidence === "low" ? "bg-warning/15 text-warning" :
            "bg-muted text-muted-foreground",
          )}>{d.confidence}</span>
        )}
      </div>
    </CardWrap>
  );
}

function OutlineTree({ node, depth = 0 }: { node: ResearchOutlineNode; depth?: number }) {
  return (
    <div>
      <div className="font-mono text-[10.5px] flex items-baseline gap-1 py-[1px]" style={{ paddingLeft: depth * 10 }}>
        <span className="text-subtle select-none">{depth === 0 ? "▸" : "·"}</span>
        <span className={cn(depth === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>{node.title}</span>
      </div>
      {node.children?.map((c, i) => <OutlineTree key={`${depth}-${i}`} node={c} depth={depth + 1} />)}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  MINI-MAP — right edge
 *  ═══════════════════════════════════════════════════════════ */
function MiniMap({
  stage, finished, scrollPct,
}: { stage: ResearchStage | "pending"; finished: boolean; scrollPct: number }) {
  const currentIdx = STAGE_ORDER.indexOf(stage as ResearchStage);
  return (
    <div className="hidden lg:flex absolute top-3 right-2 bottom-3 w-1.5 flex-col items-center pointer-events-none">
      <div className="font-mono text-[8px] text-subtle tracking-widest mb-1 [writing-mode:vertical-rl] rotate-180">MAP</div>
      <div className="relative flex-1 w-full">
        <div className="absolute inset-0 rounded-full bg-border/60" />
        {/* progress fill */}
        <div
          className="absolute top-0 left-0 right-0 rounded-full bg-gradient-to-b from-primary to-ai transition-all duration-700"
          style={{ height: `${finished ? 100 : Math.max(8, ((currentIdx + 1) / STAGE_ORDER.length) * 100)}%` }}
        />
        {/* stage ticks */}
        {STAGE_ORDER.slice(0, 5).map((s, i) => {
          const reached = currentIdx >= i || finished;
          return (
            <div
              key={s}
              className={cn(
                "absolute -left-1 w-3.5 h-px",
                reached ? "bg-primary" : "bg-border",
              )}
              style={{ top: `${(i / 4) * 100}%` }}
            />
          );
        })}
        {/* viewport indicator */}
        <div
          className="absolute -left-0.5 w-2.5 h-2.5 rounded-full bg-foreground border-2 border-[hsl(var(--surface))] shadow-soft transition-all"
          style={{ top: `calc(${Math.min(95, Math.max(0, scrollPct * 100))}% - 5px)` }}
        />
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  REPORT
 *  ═══════════════════════════════════════════════════════════ */
function ReportPanel({ state, isRunning }: { state: DeepResearchState; isRunning: boolean }) {
  const md = state.reportContent || state.reportStream;
  if (!md) return null;
  return (
    <div className="border-t border-border bg-[hsl(var(--surface))]/95">
      <div className="px-5 pt-3 pb-1.5 flex items-center gap-2">
        <BookOpen className="w-3 h-3 text-primary" />
        <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground">
          <span className="opacity-60">// </span>FINAL_REPORT
        </span>
        {state.currentChapter && !state.finished && (
          <span className="ml-auto font-mono text-[9px] tabular-nums text-warning">
            CH_{String(state.currentChapter.index).padStart(2, "0")}/{String(state.currentChapter.total).padStart(2, "0")} · {state.currentChapter.title}
          </span>
        )}
      </div>
      <div className="px-5 pb-4 max-h-96 overflow-y-auto scrollbar-thin">
        <div className="doc-prose !text-[12.5px]">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{md}</ReactMarkdown>
          {isRunning && state.stage === "write" && (
            <span className="inline-block w-1.5 h-3.5 align-middle bg-primary rounded-[1px] ml-0.5 animate-pulse" />
          )}
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  MAIN
 *  ═══════════════════════════════════════════════════════════ */
export function DeepResearchView({ state }: { state: DeepResearchState }) {
  const stageMeta = STAGE_META[state.stage] ?? STAGE_META.pending;
  const isRunning = !state.finished && !state.error;

  // live tick
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isRunning]);
  const elapsed = useMemo(() => {
    const end = state.finishedAt ?? now;
    return fmtElapsed(end - state.startedAt);
  }, [state.finishedAt, state.startedAt, now]);

  const factCount = state.stats?.fact_count ?? state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0);
  const chapDone = state.stats?.written_count ?? state.doneChapters.length;
  const chapTotal = state.stats?.total_chapters ?? state.currentChapter?.total ?? 0;

  // Build chronological stream
  const stream = useMemo(() => buildStream(state), [state]);

  // Determine "active" boundary — items before active stage get faded
  const activeStageIdx = STAGE_ORDER.indexOf(state.stage as ResearchStage);

  // Scroll tracking for minimap
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollPct, setScrollPct] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      setScrollPct(max > 0 ? el.scrollTop / max : 0);
    };
    el.addEventListener("scroll", onScroll);
    onScroll();
    return () => el.removeEventListener("scroll", onScroll);
  }, [stream.length]);

  // Auto-scroll while running
  useEffect(() => {
    if (!isRunning) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [stream.length, isRunning]);

  return (
    <div
      className="w-full rounded-[6px] border border-border bg-[hsl(var(--surface))] overflow-hidden shadow-soft relative"
      style={{
        backgroundImage: `
          linear-gradient(hsl(var(--border) / 0.30) 1px, transparent 1px),
          linear-gradient(90deg, hsl(var(--border) / 0.30) 1px, transparent 1px)
        `,
        backgroundSize: "28px 28px",
        backgroundPosition: "-1px -1px",
      }}
    >
      {/* HEADER */}
      <div className="relative px-5 pt-3 pb-2.5 border-b border-border bg-[hsl(var(--surface))]/95 backdrop-blur-sm">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[9px] tracking-[0.2em] text-primary font-bold">MISSION_CONTROL</span>
          <span className="font-mono text-[9px] text-subtle">·</span>
          <span className="font-mono text-[9px] tracking-wider text-muted-foreground">
            {stageMeta.code} {stageMeta.label}
          </span>
          <div className="ml-auto flex items-center gap-3 font-mono text-[9px] tracking-wider tabular-nums text-muted-foreground">
            <span><span className="opacity-60">FACTS:</span> <span className="text-foreground">{String(factCount).padStart(3, "0")}</span></span>
            {chapTotal > 0 && (
              <span><span className="opacity-60">CHAP:</span> <span className="text-foreground">{String(chapDone).padStart(2, "0")}/{String(chapTotal).padStart(2, "0")}</span></span>
            )}
            <span><span className="opacity-60">UPTIME:</span> <span className="text-foreground">{elapsed}</span></span>
            {state.error ? (
              <span className="flex items-center gap-1 text-destructive"><AlertCircle className="w-2.5 h-2.5" /> ABORT</span>
            ) : isRunning ? (
              <span className="flex items-center gap-1 text-primary">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shadow-[0_0_6px_hsl(var(--primary))]" />
                LIVE
              </span>
            ) : (
              <span className="flex items-center gap-1 text-success"><CheckCircle2 className="w-2.5 h-2.5" /> DONE</span>
            )}
          </div>
        </div>
        <div className="mt-1 text-[13px] font-semibold text-foreground tracking-tight truncate">
          {state.query}
        </div>
      </div>

      {state.error && (
        <div className="mx-5 mt-3 px-3 py-2 rounded-[3px] bg-destructive/10 border-l-2 border-destructive font-mono text-[11px] text-destructive">
          [ABORT] {state.error}
        </div>
      )}

      {/* MAIN BACKBONE AREA */}
      <div className="relative">
        <div
          ref={scrollRef}
          className="relative max-h-[520px] overflow-y-auto scrollbar-thin px-2 lg:pr-8 py-4"
        >
          {/* Central backbone — vertical glowing rail */}
          <div className="absolute left-1/2 top-0 bottom-0 -translate-x-1/2 w-px pointer-events-none">
            <div className="absolute inset-0 bg-gradient-to-b from-primary/20 via-primary/40 to-primary/10" />
            {/* moving glow while running */}
            {isRunning && (
              <div
                className="absolute left-[-2px] w-[5px] h-12 rounded-full bg-gradient-to-b from-transparent via-primary/60 to-transparent blur-[2px]"
                style={{
                  animation: "backbone-flow 3s ease-in-out infinite",
                }}
              />
            )}
          </div>

          {/* Initial node — START */}
          <div className="relative grid grid-cols-2 gap-0 mb-1">
            <div />
            <div className="flex justify-center">
              <div className="font-mono text-[9px] tracking-[0.2em] text-primary px-3 py-1 rounded-full bg-[hsl(var(--surface))] shadow-[0_0_0_1px_hsl(var(--primary)/0.3),0_2px_8px_-2px_hsl(var(--primary)/0.3)]">
                ◉ T+00 LAUNCH
              </div>
            </div>
          </div>

          {/* Stream items */}
          <div className="space-y-1.5">
            {stream.map((item, i) => {
              if (item.kind === "stage") {
                return <StageNode
                  key={`stage-${item.stage}-${i}`}
                  stage={item.stage}
                  active={item.stage === state.stage && !state.finished}
                  reached={STAGE_ORDER.indexOf(item.stage) <= activeStageIdx || state.finished}
                  finished={state.finished}
                />;
              }

              // determine fade — items from older stages get slightly faded
              const itemTs = "entry" in item ? item.entry.ts : item.ts;
              const isOld = isRunning && (now - itemTs > 8000);
              const fadeCls = isOld ? "opacity-55" : "opacity-100";

              if (item.kind === "log") {
                return (
                  <div key={`log-${item.entry.id}`} className={cn("grid grid-cols-2 gap-0 transition-opacity duration-500", fadeCls)}>
                    <LogLine entry={item.entry} startedAt={state.startedAt} />
                    <div />
                  </div>
                );
              }

              // Right-side cards
              return (
                <div key={`card-${item.kind}-${item.id}`} className={cn("grid grid-cols-2 gap-0 transition-opacity duration-500", fadeCls)}>
                  <div />
                  <div className="pl-0">
                    {item.kind === "thinking" && <ThinkingCard c={item} startedAt={state.startedAt} />}
                    {item.kind === "tool" && <ToolCard c={item} startedAt={state.startedAt} />}
                    {item.kind === "outline" && <OutlineCard c={item} startedAt={state.startedAt} />}
                    {item.kind === "chapter" && <ChapterCard c={item} startedAt={state.startedAt} />}
                    {item.kind === "citation" && <CitationCard c={item} startedAt={state.startedAt} />}
                  </div>
                </div>
              );
            })}
          </div>

          {/* End marker */}
          {state.finished && (
            <div className="relative grid grid-cols-2 gap-0 mt-3">
              <div />
              <div className="flex justify-center">
                <div className="font-mono text-[9px] tracking-[0.2em] text-success px-3 py-1 rounded-full bg-[hsl(var(--surface))] shadow-[0_0_0_1px_hsl(var(--success)/0.4),0_2px_8px_-2px_hsl(var(--success)/0.4)] flex items-center gap-1.5">
                  <Sparkles className="w-2.5 h-2.5" />
                  MISSION_COMPLETE
                </div>
              </div>
            </div>
          )}

          {isRunning && stream.length === 0 && (
            <div className="font-mono text-[10px] text-subtle py-8 text-center">
              {"// awaiting telemetry..."}
            </div>
          )}
        </div>

        {/* MiniMap */}
        <MiniMap stage={state.stage} finished={state.finished} scrollPct={scrollPct} />
      </div>

      {/* REPORT */}
      <ReportPanel state={state} isRunning={isRunning} />

      {/* keyframes for backbone flow */}
      <style>{`
        @keyframes backbone-flow {
          0%   { top: 0%; opacity: 0; }
          15%  { opacity: 1; }
          85%  { opacity: 1; }
          100% { top: 100%; opacity: 0; }
        }
      `}</style>
    </div>
  );
}
