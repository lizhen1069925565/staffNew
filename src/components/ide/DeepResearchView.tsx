import { useState, useMemo, useEffect, useRef } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, BookOpen, Quote, Loader2, AlertCircle, ExternalLink,
  CircleDot, FileText, ChevronRight,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import {
  HoverCard, HoverCardContent, HoverCardTrigger,
} from "@/components/ui/hover-card";
import type {
  DeepResearchState, ResearchStage, ResearchOutlineNode,
} from "@/data/mock";

/* ─────────────────────────────────────────────────────────────
 *  NEURAL SPINE — Left vertical backbone inside chat bubble
 *  - Ice-blue gradient line (solid → flowing → dashed)
 *  - 4×4 geometric nodes (square/diamond), no chunky circles
 *  - Click-to-expand stage details (asymmetric reveal)
 *  - Process_ID footer for "AI is working" feel
 *  ──────────────────────────────────────────────────────────── */

type StageDef = { code: string; label: string; long: string; Icon: typeof Telescope };
const STAGE_DEFS: Record<ResearchStage, StageDef> = {
  research:       { code: "01_SRC", label: "SOURCE",  long: "知识检索",   Icon: Telescope },
  outline:        { code: "02_SKL", label: "SKELETAL", long: "构建大纲",  Icon: Compass },
  outline_refine: { code: "03_RFN", label: "REFINE",  long: "打磨大纲",   Icon: ListTree },
  write:          { code: "04_DFT", label: "DRAFT",   long: "撰写正文",   Icon: PenLine },
  review:         { code: "05_PLS", label: "POLISH",  long: "审稿校验",   Icon: ShieldCheck },
  finished:       { code: "06_END", label: "SEALED",  long: "研究完成",   Icon: CheckCircle2 },
};
const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${String(sec).padStart(2, "0")}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}m${String(s).padStart(2, "0")}s`;
}
function relTimestamp(ts: number, start: number) {
  return `T+${fmtElapsed(ts - start)}`;
}

/* deterministic pseudo-hash for process_id */
function pseudoHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h = (h ^ s.charCodeAt(i)) >>> 0;
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/* ════════════════════════════════════════════════════════════
 *  CORE SUMMARY — what AI surfaces above the spine
 *  ═══════════════════════════════════════════════════════════ */
function CoreSummary({ state }: { state: DeepResearchState }) {
  const stage = state.stage as ResearchStage;
  const def = STAGE_DEFS[stage];
  if (!def) return null;
  const isRunning = !state.finished && !state.error;
  const factCount = state.stats?.fact_count ?? state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0);
  const chapDone = state.stats?.written_count ?? state.doneChapters.length;
  const chapTotal = state.stats?.total_chapters ?? state.currentChapter?.total ?? 0;

  let line: string;
  if (state.error) line = `任务中止：${state.error}`;
  else if (state.finished) line = `已完成对「${state.query}」的深度研究，共采集 ${factCount} 条事实，撰写 ${chapDone} 个章节。`;
  else if (stage === "research") line = `正在围绕「${state.query}」执行知识检索，已采集 ${factCount} 条事实素材。`;
  else if (stage === "outline" || stage === "outline_refine") line = `已完成知识收集，正在构建报告大纲结构。`;
  else if (stage === "write") line = `正在逐章撰写正文（${chapDone}${chapTotal ? "/" + chapTotal : ""}）${state.currentChapter ? "· 当前：" + state.currentChapter.title : ""}。`;
  else if (stage === "review") line = `正文撰写完成，正在做最后的审稿与校验。`;
  else line = "深度研究启动中。";

  return (
    <div className="text-[13px] leading-relaxed text-foreground">
      {line}
      {isRunning && <span className="inline-block w-1 h-3.5 align-middle bg-primary ml-1 rounded-[1px] animate-pulse" />}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  SPINE NODE — geometric marker on the left rail
 *  ═══════════════════════════════════════════════════════════ */
function SpineNode({
  state, def, status, expanded, onClick,
}: {
  state: ResearchStage;
  def: StageDef;
  status: "done" | "active" | "pending";
  expanded: boolean;
  onClick: () => void;
}) {
  // Geometric marker: square for done, diamond (rotated square) for active, hollow square for pending
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex items-center gap-2 py-0.5 -ml-[3px] pr-2 select-none"
    >
      <span className="relative inline-flex w-[14px] h-[14px] items-center justify-center shrink-0">
        {status === "done" && (
          <span className="w-[7px] h-[7px] bg-primary shadow-[0_0_0_2px_hsl(var(--surface))]" />
        )}
        {status === "active" && (
          <>
            <span className="absolute w-[9px] h-[9px] rotate-45 bg-primary shadow-[0_0_0_2px_hsl(var(--surface)),0_0_8px_hsl(var(--primary)/0.6)]" />
            <span className="absolute w-[14px] h-[14px] rotate-45 border border-primary/40 animate-ping" />
          </>
        )}
        {status === "pending" && (
          <span className="w-[7px] h-[7px] border border-border bg-[hsl(var(--surface))]" />
        )}
      </span>
      <span
        className={cn(
          "font-mono text-[9.5px] tracking-[0.12em] tabular-nums transition-all",
          status === "done"    && "text-muted-foreground",
          status === "active"  && "text-primary font-semibold",
          status === "pending" && "text-subtle",
          "group-hover:text-foreground",
        )}
      >
        {def.code}
      </span>
      {/* hover-revealed long label */}
      <span
        className={cn(
          "font-mono text-[9.5px] tracking-wider transition-all overflow-hidden whitespace-nowrap",
          "max-w-0 opacity-0 group-hover:max-w-[140px] group-hover:opacity-100 group-hover:ml-1",
          status === "active" ? "text-primary/80" : "text-muted-foreground",
        )}
      >
        · {def.long}
      </span>
      <ChevronRight
        className={cn(
          "w-3 h-3 ml-auto transition-all text-subtle group-hover:text-foreground shrink-0",
          expanded && "rotate-90 text-primary",
        )}
      />
    </button>
  );
}

/* ════════════════════════════════════════════════════════════
 *  STAGE DETAIL PANEL — asymmetric expand
 *  ═══════════════════════════════════════════════════════════ */
function StageDetail({
  stage, state,
}: { stage: ResearchStage; state: DeepResearchState }) {
  // Pick relevant artifacts by stage
  if (stage === "research") {
    return (
      <div className="space-y-2.5">
        {state.thinkings.length > 0 && (
          <DetailGroup label="MODEL_TRACE" count={state.thinkings.length}>
            <div className="space-y-1.5">
              {state.thinkings.slice(-6).map((t) => (
                <div key={t.id} className="text-[11.5px] leading-snug pl-2 border-l-2 border-warning/40 text-foreground/85">
                  {t.agent && <span className="font-mono text-[9px] uppercase tracking-wider text-warning/90 mr-1.5">{t.agent}</span>}
                  <span className="whitespace-pre-wrap line-clamp-4">{t.content}</span>
                </div>
              ))}
            </div>
          </DetailGroup>
        )}
        {state.toolCalls.length > 0 && (
          <DetailGroup label="WEB_SEARCH" count={state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0)}>
            <div className="space-y-2">
              {state.toolCalls.slice(-6).map((tc) => (
                <div key={tc.id}>
                  <div className="font-mono text-[10px] text-muted-foreground mb-0.5 truncate">
                    <span className="text-primary">{tc.tool}</span>
                    {tc.query && <> · "{tc.query}"</>}
                  </div>
                  <ul className="space-y-0.5 pl-2">
                    {(tc.results ?? []).slice(0, 4).map((r, i) => (
                      <li key={r.id ?? i} className="text-[11px] leading-tight">
                        <HoverCard openDelay={150} closeDelay={50}>
                          <HoverCardTrigger asChild>
                            {r.url ? (
                              <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground hover:text-primary">
                                <span className="font-mono text-[9px] text-primary/70 tabular-nums">[{String(i + 1).padStart(2, "0")}]</span>
                                <span className="truncate max-w-[280px]">{r.title || r.url}</span>
                                <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-foreground truncate inline-block">{r.title}</span>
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
                  </ul>
                </div>
              ))}
            </div>
          </DetailGroup>
        )}
        {state.toolCalls.length === 0 && state.thinkings.length === 0 && (
          <EmptyHint>{"// awaiting source signals..."}</EmptyHint>
        )}
      </div>
    );
  }

  if (stage === "outline" || stage === "outline_refine") {
    return (
      <div className="space-y-2.5">
        {state.outline ? (
          <DetailGroup label="OUTLINE_TREE">
            <OutlineTree node={state.outline} />
          </DetailGroup>
        ) : <EmptyHint>{"// drafting structure..."}</EmptyHint>}
      </div>
    );
  }

  if (stage === "write") {
    const chapters = [...state.doneChapters];
    if (state.currentChapter && !state.finished) chapters.push({ ...state.currentChapter });
    return (
      <div className="space-y-2.5">
        <DetailGroup label="CHAPTERS" count={chapters.length}>
          <ul className="space-y-1">
            {chapters.map((c, i) => {
              const isCurrent = !state.finished && state.currentChapter?.index === c.index && i === chapters.length - 1;
              return (
                <li key={`${c.index}-${i}`} className="flex items-center gap-2 text-[11.5px]">
                  <span className="font-mono text-[9px] text-primary/70 tabular-nums">CH_{String(c.index).padStart(2, "0")}</span>
                  {isCurrent
                    ? <Loader2 className="w-3 h-3 text-warning animate-spin" />
                    : <CheckCircle2 className="w-3 h-3 text-success" />}
                  <span className={cn("truncate", isCurrent ? "text-foreground font-medium" : "text-muted-foreground")}>
                    {c.title}
                  </span>
                </li>
              );
            })}
          </ul>
        </DetailGroup>
      </div>
    );
  }

  if (stage === "review" || stage === "finished") {
    return (
      <div className="space-y-2.5">
        {state.citations.length > 0 ? (
          <DetailGroup label="CITATIONS" count={state.citations.length}>
            <ol className="space-y-1">
              {state.citations.slice(0, 12).map((c) => (
                <li key={c.id} className="text-[11px] leading-tight flex items-baseline gap-1.5">
                  <span className="font-mono text-[9px] text-success/80 tabular-nums shrink-0">§{c.id}</span>
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noreferrer" className="text-foreground hover:text-primary inline-flex items-center gap-1 min-w-0">
                      <span className="truncate">{c.title || c.url}</span>
                      <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-foreground truncate">{c.title || c.source_id}</span>
                  )}
                  {c.confidence && (
                    <span className={cn(
                      "ml-auto font-mono text-[8px] px-1 py-0.5 rounded-sm uppercase tracking-wider shrink-0",
                      c.confidence === "high" ? "bg-success/15 text-success" :
                      c.confidence === "low" ? "bg-warning/15 text-warning" :
                      "bg-muted text-muted-foreground",
                    )}>{c.confidence}</span>
                  )}
                </li>
              ))}
            </ol>
          </DetailGroup>
        ) : <EmptyHint>{"// finalizing references..."}</EmptyHint>}
      </div>
    );
  }

  return null;
}

function DetailGroup({ label, count, children }: { label: string; count?: number; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="font-mono text-[9px] tracking-[0.18em] text-primary/80 font-bold">{label}</span>
        {count != null && (
          <span className="font-mono text-[9px] tabular-nums text-subtle">[{String(count).padStart(2, "0")}]</span>
        )}
        <span className="flex-1 h-px bg-gradient-to-r from-border to-transparent ml-1" />
      </div>
      {children}
    </div>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return <div className="font-mono text-[10px] text-subtle py-1">{children}</div>;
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
 *  REPORT PANEL
 *  ═══════════════════════════════════════════════════════════ */
function ReportPanel({ state, isRunning }: { state: DeepResearchState; isRunning: boolean }) {
  const md = state.reportContent || state.reportStream;
  if (!md) return null;
  return (
    <div className="mt-3 rounded-[3px] bg-[hsl(var(--surface-2))]/50 border-l-2 border-primary/60 px-3 py-2.5">
      <div className="flex items-center gap-1.5 mb-1.5">
        <BookOpen className="w-3 h-3 text-primary" />
        <span className="font-mono text-[9px] tracking-[0.18em] text-primary/80 font-bold">FINAL_REPORT</span>
        <span className="flex-1 h-px bg-gradient-to-r from-border to-transparent ml-1" />
      </div>
      <div className="max-h-80 overflow-y-auto scrollbar-thin pr-1">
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
  const isRunning = !state.finished && !state.error;
  const activeIdx = STAGE_ORDER.indexOf(state.stage as ResearchStage);

  // live elapsed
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

  // expanded stages — auto-expand active stage; allow user to toggle others
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([state.stage]));
  const prevStageRef = useRef(state.stage);
  useEffect(() => {
    if (prevStageRef.current !== state.stage) {
      setExpanded((prev) => {
        const next = new Set(prev);
        // collapse the previous active stage automatically (focus the new one)
        next.delete(prevStageRef.current as string);
        next.add(state.stage);
        return next;
      });
      prevStageRef.current = state.stage;
    }
  }, [state.stage]);

  const toggle = (s: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(s) ? next.delete(s) : next.add(s);
      return next;
    });
  };

  // Determine which stages to render (skip finished marker, render visible 5 + finished as cap)
  const visibleStages: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review"];

  // process_id — deterministic from query + startedAt
  const procId = useMemo(() => pseudoHash(`${state.query}|${state.startedAt}`), [state.query, state.startedAt]);
  const factCount = state.stats?.fact_count ?? state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0);

  // Spine fill percentage based on active stage (5 visible stages)
  const spineFillPct = state.finished
    ? 100
    : Math.max(4, Math.min(96, ((Math.max(0, activeIdx) + 0.5) / visibleStages.length) * 100));

  return (
    <div className="w-full bg-[hsl(var(--surface))] border border-border rounded-[3px] shadow-[0_1px_2px_hsl(222_47%_11%/0.04),0_4px_16px_-8px_hsl(var(--primary)/0.18)] overflow-hidden">
      {/* HEADER strip */}
      <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-[hsl(var(--surface))]">
        <span className="font-mono text-[9px] tracking-[0.2em] text-primary font-bold">DEEP_RESEARCH</span>
        <span className="font-mono text-[9px] text-subtle">·</span>
        <span className="font-mono text-[9px] tracking-wider text-muted-foreground truncate min-w-0">{state.query}</span>
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          {state.error ? (
            <span className="flex items-center gap-1 font-mono text-[9px] text-destructive"><AlertCircle className="w-2.5 h-2.5" />ABORT</span>
          ) : isRunning ? (
            <span className="flex items-center gap-1 font-mono text-[9px] text-primary">
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shadow-[0_0_6px_hsl(var(--primary))]" />
              LIVE
            </span>
          ) : (
            <span className="flex items-center gap-1 font-mono text-[9px] text-success"><CheckCircle2 className="w-2.5 h-2.5" />DONE</span>
          )}
        </div>
      </div>

      {/* BODY — left spine + right content */}
      <div className="relative px-4 py-3 grid grid-cols-[120px_1fr] gap-3">
        {/* ─── LEFT NEURAL SPINE ─── */}
        <div className="relative">
          {/* Vertical line — gradient: solid (done) → flowing (active) → dashed (pending) */}
          <div className="absolute left-[3px] top-1 bottom-1 w-px pointer-events-none">
            {/* solid done part */}
            <div
              className="absolute left-0 top-0 w-full bg-gradient-to-b from-primary/70 to-primary/50"
              style={{ height: state.finished ? "100%" : `${Math.max(0, (activeIdx / visibleStages.length) * 100)}%` }}
            />
            {/* dashed pending part */}
            {!state.finished && (
              <div
                className="absolute left-0 w-full"
                style={{
                  top: `${spineFillPct}%`,
                  bottom: 0,
                  backgroundImage: "repeating-linear-gradient(to bottom, hsl(var(--primary) / 0.25) 0 3px, transparent 3px 6px)",
                }}
              />
            )}
            {/* flowing-stream active highlight */}
            {isRunning && (
              <div
                className="absolute left-[-1.5px] w-[4px] h-8 rounded-full bg-gradient-to-b from-transparent via-primary/80 to-transparent blur-[1px]"
                style={{ animation: "spine-flow 2.4s ease-in-out infinite" }}
              />
            )}
          </div>

          <div className="relative space-y-2">
            {visibleStages.map((s, i) => {
              const def = STAGE_DEFS[s];
              const status: "done" | "active" | "pending" =
                state.finished ? "done" :
                i < activeIdx ? "done" :
                i === activeIdx ? "active" : "pending";
              return (
                <div key={s}>
                  <SpineNode
                    state={s}
                    def={def}
                    status={status}
                    expanded={expanded.has(s)}
                    onClick={() => toggle(s)}
                  />
                </div>
              );
            })}
            {state.finished && (
              <div className="flex items-center gap-2 py-0.5 -ml-[3px]">
                <span className="inline-flex w-[14px] h-[14px] items-center justify-center">
                  <span className="w-[7px] h-[7px] bg-success shadow-[0_0_0_2px_hsl(var(--surface)),0_0_8px_hsl(var(--success)/0.5)]" />
                </span>
                <span className="font-mono text-[9.5px] tracking-[0.12em] text-success font-semibold">06_END</span>
              </div>
            )}
          </div>
        </div>

        {/* ─── RIGHT CONTENT ─── */}
        <div className="min-w-0">
          {/* Core conclusion line */}
          <CoreSummary state={state} />

          {/* Error */}
          {state.error && (
            <div className="mt-2 px-3 py-2 rounded-[2px] bg-destructive/10 border-l-2 border-destructive font-mono text-[11px] text-destructive">
              [ABORT] {state.error}
            </div>
          )}

          {/* Expanded stage details */}
          <div className="mt-3 space-y-2">
            {visibleStages.map((s) => {
              if (!expanded.has(s)) return null;
              // Only show panels for stages already reached (or active)
              const idx = STAGE_ORDER.indexOf(s);
              if (idx > activeIdx && !state.finished) return null;
              const def = STAGE_DEFS[s];
              return (
                <div
                  key={`detail-${s}`}
                  className={cn(
                    "relative rounded-[3px] bg-[hsl(var(--surface))]/70 backdrop-blur-sm",
                    "border border-border/70 px-3 py-2.5",
                    "shadow-[0_1px_2px_hsl(222_47%_11%/0.04)]",
                    "animate-in fade-in slide-in-from-left-2 duration-300",
                  )}
                  style={{
                    // Asymmetric stretch: slightly clipped corner top-left
                    clipPath: "polygon(8px 0, 100% 0, 100% 100%, 0 100%, 0 8px)",
                  }}
                >
                  <div className="flex items-center gap-1.5 mb-2 pb-1.5 border-b border-border/60">
                    <def.Icon className="w-3 h-3 text-primary" />
                    <span className="font-mono text-[10px] tracking-[0.15em] font-bold text-foreground">{def.code}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">· {def.long}</span>
                  </div>
                  <StageDetail stage={s} state={state} />
                </div>
              );
            })}
          </div>

          {/* Final Report */}
          <ReportPanel state={state} isRunning={isRunning} />
        </div>
      </div>

      {/* FOOTER — process_id status code */}
      <div className="px-4 py-1.5 border-t border-border/70 bg-[hsl(var(--surface-2))]/40 flex items-center gap-3 font-mono text-[9px] tracking-wider text-muted-foreground/80">
        <span><span className="opacity-60">PROCESS_ID:</span> <span className="text-foreground">0x{procId}</span></span>
        <span className="text-subtle">|</span>
        <span><span className="opacity-60">UPTIME:</span> <span className="text-foreground tabular-nums">{elapsed}</span></span>
        <span className="text-subtle">|</span>
        <span><span className="opacity-60">FACTS:</span> <span className="text-foreground tabular-nums">{String(factCount).padStart(3, "0")}</span></span>
        <span className="text-subtle">|</span>
        <span><span className="opacity-60">OPS:</span> <span className="text-foreground tabular-nums">{String(state.timeline.length).padStart(3, "0")}</span></span>
        <span className="ml-auto flex items-center gap-1">
          {isRunning ? (
            <>
              <span className="w-1 h-1 rounded-full bg-primary animate-pulse" />
              <span className="text-primary">RUNNING</span>
            </>
          ) : state.error ? (
            <span className="text-destructive">HALTED</span>
          ) : (
            <span className="text-success">SEALED</span>
          )}
        </span>
      </div>

      <style>{`
        @keyframes spine-flow {
          0%   { top: -10%; opacity: 0; }
          15%  { opacity: 1; }
          85%  { opacity: 1; }
          100% { top: 105%; opacity: 0; }
        }
      `}</style>
    </div>
  );
}
