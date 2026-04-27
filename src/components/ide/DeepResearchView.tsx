import { useState, useMemo, useEffect, useRef } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, FileSearch, BookOpen, Quote, Activity, Sparkles,
  Loader2, AlertCircle, ExternalLink, CircleDot, Layers, FileText,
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
 *  Precision-Tech Redesign
 *  - 0.5px hairline status bar with breathing dot
 *  - Cross-grid background (engineering coordinate feel)
 *  - Left: vertical logic-tree timeline (monospace ops)
 *  - Right: fact wall (masonry-style cards with REF_# index)
 *  - Floating bottom info dock (frosted glass, sharp 4px radius)
 *  ──────────────────────────────────────────────────────────── */

/* ─── Stage metadata (compressed codes) ─── */
const STAGE_META: Record<string, { code: string; label: string; Icon: typeof Telescope }> = {
  pending:        { code: "00", label: "INIT",    Icon: CircleDot },
  research:       { code: "01", label: "SEARCH",  Icon: Telescope },
  outline:        { code: "02", label: "SKETCH",  Icon: Compass },
  outline_refine: { code: "03", label: "REFINE",  Icon: ListTree },
  write:          { code: "04", label: "DRAFT",   Icon: PenLine },
  review:         { code: "05", label: "POLISH",  Icon: ShieldCheck },
  finished:       { code: "06", label: "DONE",    Icon: CheckCircle2 },
};
const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

/* ─── helpers ─── */
function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
function fmtClock(ts: number) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/* ─── Atomic op label for timeline (monospace) ─── */
function opLabel(e: ResearchTimelineEntry): string {
  switch (e.type) {
    case "stage_changed":     return `[STAGE] ${e.stage ?? ""}`.trim();
    case "plan_update":       return `[PLAN]  ${e.label}`;
    case "thinking":          return `[THINK] ${e.label}`;
    case "tool_call":         return `[CALL]  ${e.label}`;
    case "tool_result":       return `[RECV]  ${e.label}`;
    case "outline_structure": return `[TREE]  ${e.label}`;
    case "chapter_start":     return `[OPEN]  ${e.label}`;
    case "chapter_done":      return `[SEAL]  ${e.label}`;
    case "stats_update":      return `[STAT]  ${e.label}`;
    case "report_content":    return `[DOC]   ${e.label}`;
    case "report_stream":     return `[STRM]  ${e.label}`;
    case "finished":          return `[EXIT]  ${e.label}`;
    case "error":             return `[ERR]   ${e.label}`;
    default:                  return `[LOG]   ${e.label}`;
  }
}
function opTone(t: ResearchTimelineEntry["type"]) {
  switch (t) {
    case "error":         return "text-destructive";
    case "finished":
    case "chapter_done":  return "text-success";
    case "tool_call":
    case "tool_result":   return "text-primary";
    case "thinking":      return "text-warning";
    case "stage_changed": return "text-ai";
    default:              return "text-muted-foreground";
  }
}

/* ════════════════════════════════════════════════════════════
 *  TOP DASHBOARD — hairline status strip
 *  ═══════════════════════════════════════════════════════════ */
function StatusDashboard({
  stage, finished, elapsed, isRunning,
}: { stage: ResearchStage | "pending"; finished: boolean; elapsed: string; isRunning: boolean }) {
  const currentIdx = STAGE_ORDER.indexOf(stage as ResearchStage);
  const visible = STAGE_ORDER.slice(0, 5);

  return (
    <div className="relative px-5 pt-3 pb-3">
      {/* hairline rail */}
      <div className="absolute left-5 right-5 top-1/2 -translate-y-1/2 h-px bg-border" />
      {/* progress overlay */}
      <div
        className="absolute left-5 top-1/2 -translate-y-1/2 h-px bg-primary transition-all duration-700 ease-out"
        style={{
          width: `calc((100% - 2.5rem) * ${Math.max(0, Math.min(1, (currentIdx) / (visible.length - 1)))})`,
        }}
      />
      <div className="relative flex items-center justify-between">
        {visible.map((s, i) => {
          const meta = STAGE_META[s];
          const reached = currentIdx >= i || finished;
          const active = currentIdx === i && !finished;
          return (
            <div key={s} className="flex flex-col items-center gap-1.5 group">
              <div className="relative">
                <div className={cn(
                  "w-2 h-2 rounded-full transition-all",
                  reached ? "bg-primary" : "bg-border",
                  active && "ring-4 ring-primary/15",
                )} />
                {active && (
                  <span className="absolute inset-0 w-2 h-2 rounded-full bg-primary animate-ping opacity-60" />
                )}
              </div>
              <div className={cn(
                "font-mono text-[9px] tracking-[0.15em] tabular-nums transition-colors whitespace-nowrap",
                reached ? "text-foreground" : "text-subtle",
              )}>
                <span className="opacity-60">{meta.code}</span>
                <span className="ml-1 font-semibold">{meta.label}</span>
              </div>
            </div>
          );
        })}
      </div>
      {/* sys run indicator */}
      <div className="absolute right-5 -top-1 flex items-center gap-1.5 font-mono text-[9px] tracking-wider text-muted-foreground">
        <span className={cn("w-1 h-1 rounded-full", isRunning ? "bg-primary animate-pulse" : finished ? "bg-success" : "bg-subtle")} />
        <span className="opacity-70">SYS_RUN:</span>
        <span className="text-foreground tabular-nums">{elapsed}</span>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  LEFT — Vertical logic-tree timeline (atomic ops)
 *  ═══════════════════════════════════════════════════════════ */
function LogicTree({ entries, isRunning }: { entries: ResearchTimelineEntry[]; isRunning: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  return (
    <div className="h-full flex flex-col">
      <div className="px-3 pt-3 pb-2 flex items-center justify-between">
        <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground">
          <span className="opacity-60">// </span>EVOLUTION_TRACE
        </div>
        <span className="font-mono text-[9px] tabular-nums text-subtle">{entries.length} ops</span>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-3 relative">
        {entries.length === 0 ? (
          <div className="font-mono text-[10px] text-subtle py-4 text-center">{"// awaiting signal..."}</div>
        ) : (
          <div className="relative">
            {/* spine */}
            <div className="absolute left-[5px] top-1.5 bottom-2 w-px bg-border" />
            <ul className="space-y-[3px]">
              {entries.map((e, i) => {
                const isLast = i === entries.length - 1;
                const tone = opTone(e.type);
                return (
                  <li key={e.id} className="relative pl-5 group">
                    <span className={cn(
                      "absolute left-[1px] top-[5px] w-[9px] h-[9px] rounded-full border-2 border-background",
                      e.type === "error" ? "bg-destructive" :
                      e.type === "finished" || e.type === "chapter_done" ? "bg-success" :
                      isLast && isRunning ? "bg-primary" : "bg-muted-foreground/60",
                      isLast && isRunning && "ring-2 ring-primary/30 animate-pulse",
                    )} />
                    <div className="font-mono text-[10px] leading-snug">
                      <span className={cn("font-semibold", tone)}>{opLabel(e)}</span>
                    </div>
                    <div className="font-mono text-[9px] text-subtle tabular-nums leading-tight">
                      {fmtClock(e.ts)}
                      {e.detail && <span className="text-muted-foreground/70 ml-1.5 truncate inline-block max-w-[180px] align-bottom">{e.detail}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  RIGHT — Fact wall (masonry-style)
 *  ═══════════════════════════════════════════════════════════ */
type FactCard =
  | { kind: "thinking"; id: string; agent?: string; content: string; ts: number; ref: number }
  | { kind: "tool"; id: string; tool: string; query?: string; results?: any[]; ts?: number; ref: number }
  | { kind: "outline"; id: string; outline: ResearchOutlineNode; ref: number }
  | { kind: "citation"; id: string; data: any; ref: number };

function FactWall({ state }: { state: DeepResearchState }) {
  const cards = useMemo<FactCard[]>(() => {
    const arr: FactCard[] = [];
    let ref = 1;
    state.thinkings.forEach((t) => arr.push({ kind: "thinking", id: t.id, agent: t.agent, content: t.content, ts: t.ts, ref: ref++ }));
    state.toolCalls.forEach((tc) => arr.push({ kind: "tool", id: tc.id, tool: tc.tool, query: tc.query, results: tc.results, ts: tc.timestamp, ref: ref++ }));
    if (state.outline) arr.push({ kind: "outline", id: "outline", outline: state.outline, ref: ref++ });
    state.citations.forEach((c) => arr.push({ kind: "citation", id: c.id, data: c, ref: ref++ }));
    return arr;
  }, [state.thinkings, state.toolCalls, state.outline, state.citations]);

  return (
    <div className="h-full flex flex-col">
      <div className="px-3 pt-3 pb-2 flex items-center justify-between">
        <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground">
          <span className="opacity-60">// </span>FACT_DEPOSITION
        </div>
        <span className="font-mono text-[9px] tabular-nums text-subtle">{cards.length} refs</span>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-3">
        {cards.length === 0 ? (
          <div className="font-mono text-[10px] text-subtle py-8 text-center">{"// no facts deposited"}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 auto-rows-min">
            {cards.map((c) => <FactCardItem key={`${c.kind}-${c.id}`} card={c} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function FactCardItem({ card }: { card: FactCard }) {
  const refTag = (
    <div className="absolute top-1.5 right-2 font-mono text-[8px] tracking-wider text-subtle/80 tabular-nums">
      REF_#{String(card.ref).padStart(2, "0")}
    </div>
  );
  const baseCls = "relative bg-[hsl(var(--surface))] p-2.5 pt-5 shadow-[0_1px_2px_hsl(222_47%_11%/0.06),0_4px_8px_-4px_hsl(222_47%_11%/0.08)] rounded-[3px] hover:shadow-[0_2px_4px_hsl(222_47%_11%/0.08),0_8px_16px_-4px_hsl(var(--primary)/0.15)] transition-shadow animate-in fade-in zoom-in-95 duration-300";

  if (card.kind === "thinking") {
    return (
      <div className={cn(baseCls, "border-l-2 border-warning/60")}>
        {refTag}
        <div className="flex items-center gap-1 mb-1">
          <Brain className="w-2.5 h-2.5 text-warning" />
          <span className="font-mono text-[9px] uppercase tracking-wider text-warning/90 font-semibold">
            {card.agent || "THOUGHT"}
          </span>
        </div>
        <p className="text-[11px] leading-snug text-foreground/90 line-clamp-4 whitespace-pre-wrap">{card.content}</p>
      </div>
    );
  }

  if (card.kind === "tool") {
    const results = card.results ?? [];
    return (
      <div className={cn(baseCls, "border-l-2 border-primary/60 md:col-span-2")}>
        {refTag}
        <div className="flex items-center gap-1.5 mb-1.5">
          <Search className="w-2.5 h-2.5 text-primary" />
          <span className="font-mono text-[9px] uppercase tracking-wider text-primary font-semibold">{card.tool}</span>
          {card.query && (
            <code className="font-mono text-[10px] text-foreground bg-[hsl(var(--surface-2))] px-1.5 py-0.5 rounded-sm truncate max-w-[60%]">
              "{card.query}"
            </code>
          )}
          <span className="ml-auto font-mono text-[9px] text-subtle tabular-nums">{results.length} hits</span>
        </div>
        {results.length > 0 && (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {results.slice(0, 6).map((r, i) => (
              <li key={r.id ?? i} className="text-[10.5px] leading-tight">
                <HoverCard openDelay={150} closeDelay={50}>
                  <HoverCardTrigger asChild>
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-foreground hover:text-primary font-medium truncate max-w-full">
                        <span className="truncate">{r.title || r.url}</span>
                        <ExternalLink className="w-2 h-2 opacity-50 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-foreground font-medium truncate inline-block max-w-full">{r.title}</span>
                    )}
                  </HoverCardTrigger>
                  {(r.snippet || r.url) && (
                    <HoverCardContent side="left" className="w-80 p-3 bg-[hsl(var(--surface))]/95 backdrop-blur-md border border-border rounded-[4px] shadow-pop">
                      <div className="font-mono text-[9px] text-primary tracking-wider mb-1 truncate">{r.url}</div>
                      <div className="text-[11px] font-semibold mb-1 text-foreground">{r.title}</div>
                      {r.snippet && <p className="text-[11px] text-muted-foreground leading-snug line-clamp-6">{r.snippet}</p>}
                    </HoverCardContent>
                  )}
                </HoverCard>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (card.kind === "outline") {
    return (
      <div className={cn(baseCls, "border-l-2 border-ai/60 md:col-span-2")}>
        {refTag}
        <div className="flex items-center gap-1 mb-1.5">
          <ListTree className="w-2.5 h-2.5 text-ai" />
          <span className="font-mono text-[9px] uppercase tracking-wider text-ai font-semibold">OUTLINE_TREE</span>
        </div>
        <OutlineTree node={card.outline} />
      </div>
    );
  }

  // citation
  const c = card.data;
  return (
    <div className={cn(baseCls, "border-l-2 border-success/60")}>
      {refTag}
      <div className="flex items-center gap-1 mb-1">
        <Quote className="w-2.5 h-2.5 text-success" />
        <span className="font-mono text-[9px] uppercase tracking-wider text-success font-semibold">CITE_{c.id}</span>
        {c.confidence && (
          <span className={cn(
            "ml-auto font-mono text-[8px] px-1 py-0.5 rounded-sm uppercase tracking-wider",
            c.confidence === "high" ? "bg-success/15 text-success" :
            c.confidence === "low" ? "bg-warning/15 text-warning" :
            "bg-muted text-muted-foreground",
          )}>{c.confidence}</span>
        )}
      </div>
      {c.url ? (
        <a href={c.url} target="_blank" rel="noreferrer" className="text-[11px] font-medium text-foreground hover:text-primary inline-flex items-center gap-1 leading-tight">
          <span className="line-clamp-2">{c.title || c.url}</span>
          <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
        </a>
      ) : (
        <div className="text-[11px] font-medium text-foreground line-clamp-2">{c.title || c.source_id}</div>
      )}
      {c.source && <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{c.source}</div>}
    </div>
  );
}

/* ─── outline tree (tech style) ─── */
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
 *  REPORT — final document panel
 *  ═══════════════════════════════════════════════════════════ */
function ReportPanel({ state, isRunning }: { state: DeepResearchState; isRunning: boolean }) {
  const md = state.reportContent || state.reportStream;
  if (!md) return null;
  return (
    <div className="border-t border-border bg-[hsl(var(--surface))]">
      <div className="px-5 pt-3 pb-2 flex items-center gap-2">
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
 *  MAIN COMPONENT
 *  ═══════════════════════════════════════════════════════════ */
export function DeepResearchView({ state }: { state: DeepResearchState }) {
  const stageMeta = STAGE_META[state.stage] ?? STAGE_META.pending;
  const isRunning = !state.finished && !state.error;

  // live-tick elapsed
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

  return (
    <div
      className="w-full rounded-[6px] border border-border bg-[hsl(var(--surface))] overflow-hidden shadow-soft relative"
      style={{
        // Cross-grid engineering background
        backgroundImage: `
          linear-gradient(hsl(var(--border) / 0.35) 1px, transparent 1px),
          linear-gradient(90deg, hsl(var(--border) / 0.35) 1px, transparent 1px)
        `,
        backgroundSize: "24px 24px",
        backgroundPosition: "-1px -1px",
      }}
    >
      {/* HEADER — meta strip */}
      <div className="relative px-5 pt-3 pb-2 border-b border-border bg-[hsl(var(--surface))]/95 backdrop-blur-sm">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[9px] tracking-[0.2em] text-primary font-semibold">DEEP_RESEARCH</span>
          <span className="font-mono text-[9px] text-subtle">·</span>
          <span className="font-mono text-[9px] tracking-wider text-muted-foreground">
            {stageMeta.code}_{stageMeta.label}
          </span>
          <div className="ml-auto flex items-center gap-3 font-mono text-[9px] tracking-wider tabular-nums text-muted-foreground">
            <span><span className="opacity-60">FACTS:</span> <span className="text-foreground">{String(factCount).padStart(3, "0")}</span></span>
            {chapTotal > 0 && (
              <span><span className="opacity-60">CHAP:</span> <span className="text-foreground">{String(chapDone).padStart(2, "0")}/{String(chapTotal).padStart(2, "0")}</span></span>
            )}
            {state.error ? (
              <span className="flex items-center gap-1 text-destructive"><AlertCircle className="w-2.5 h-2.5" /> ERR</span>
            ) : isRunning ? (
              <span className="flex items-center gap-1 text-primary"><Loader2 className="w-2.5 h-2.5 animate-spin" /> LIVE</span>
            ) : (
              <span className="flex items-center gap-1 text-success"><CheckCircle2 className="w-2.5 h-2.5" /> OK</span>
            )}
          </div>
        </div>
        <div className="mt-1 text-[13px] font-semibold text-foreground tracking-tight truncate">
          {state.query}
        </div>
      </div>

      {/* TOP DASHBOARD — hairline status */}
      <div className="border-b border-border bg-[hsl(var(--surface))]/80">
        <StatusDashboard
          stage={state.stage}
          finished={state.finished}
          elapsed={elapsed}
          isRunning={isRunning}
        />
      </div>

      {/* ERROR */}
      {state.error && (
        <div className="mx-5 mt-3 px-3 py-2 rounded-[3px] bg-destructive/10 border-l-2 border-destructive font-mono text-[11px] text-destructive">
          [ERROR] {state.error}
        </div>
      )}

      {/* DUAL PANE — logic tree (30%) + fact wall (70%) */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] min-h-[280px] max-h-[440px] divide-y md:divide-y-0 md:divide-x divide-border bg-[hsl(var(--surface))]/70 backdrop-blur-[1px]">
        <LogicTree entries={state.timeline} isRunning={isRunning} />
        <FactWall state={state} />
      </div>

      {/* REPORT */}
      <ReportPanel state={state} isRunning={isRunning} />

      {/* BOTTOM DOCK — floating frosted info bar */}
      <div className="relative">
        <div className="px-5 py-2 border-t border-border bg-[hsl(var(--surface))]/85 backdrop-blur-md">
          <div className="flex items-center gap-3 font-mono text-[9px] tracking-wider text-muted-foreground">
            <div className="flex items-center gap-1">
              <span className={cn(
                "w-1.5 h-1.5 rounded-full",
                isRunning ? "bg-primary animate-pulse shadow-[0_0_6px_hsl(var(--primary))]" :
                state.error ? "bg-destructive shadow-[0_0_6px_hsl(var(--destructive))]" :
                "bg-success shadow-[0_0_6px_hsl(var(--success))]",
              )} />
              <span className="opacity-70">STATUS:</span>
              <span className="text-foreground">{isRunning ? "STREAMING" : state.error ? "HALTED" : "COMPLETE"}</span>
            </div>
            <span className="text-subtle">|</span>
            <span><span className="opacity-70">UPTIME:</span> <span className="text-foreground tabular-nums">{elapsed}</span></span>
            <span className="text-subtle">|</span>
            <span><span className="opacity-70">OPS:</span> <span className="text-foreground tabular-nums">{String(state.timeline.length).padStart(3, "0")}</span></span>
            <span className="text-subtle">|</span>
            <span><span className="opacity-70">CITES:</span> <span className="text-foreground tabular-nums">{String(state.citations.length).padStart(2, "0")}</span></span>
            <div className="ml-auto flex items-center gap-1.5">
              <Sparkles className="w-2.5 h-2.5 text-ai" />
              <span className="opacity-70">VWRITER</span>
              <span className="text-foreground">·</span>
              <span className="text-primary">v1.0</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
