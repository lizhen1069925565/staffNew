import { useState, useMemo, useEffect, Fragment } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Brain, BookOpen, Loader2, AlertCircle, ExternalLink,
  ChevronRight, Globe, FileText, Sparkles, Search, Target,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import {
  HoverCard, HoverCardContent, HoverCardTrigger,
} from "@/components/ui/hover-card";
import type {
  DeepResearchState, ResearchStage, ResearchOutlineNode,
  ResearchThinking, ResearchToolResult, ResearchTimelineEntry,
} from "../types";

/* ─────────────────────────────────────────────────────────────
 *  Deep Research — "Single Spine" timeline
 *
 *  Design intent:
 *   • Optimized for narrow chat panels (no nested cards).
 *   • One vertical rail; every event hangs off it as a row.
 *   • Each stage groups its own plan / searches / thinking,
 *     bucketed from timeline timestamps.
 *   • Quiet typography, dense info, friendly copy.
 *  ──────────────────────────────────────────────────────────── */

type Phase = {
  key: ResearchStage;
  label: string;
  Icon: typeof Telescope;
  color: string;
  dot: string;
  tint: string;
};

const PHASES: Phase[] = [
  { key: "research",       label: "信息检索", Icon: Telescope,   color: "text-blue-600",    dot: "bg-blue-500",    tint: "bg-blue-50" },
  { key: "outline",        label: "构建大纲", Icon: Compass,     color: "text-violet-600",  dot: "bg-violet-500",  tint: "bg-violet-50" },
  { key: "outline_refine", label: "打磨大纲", Icon: ListTree,    color: "text-fuchsia-600", dot: "bg-fuchsia-500", tint: "bg-fuchsia-50" },
  { key: "write",          label: "深度撰写", Icon: PenLine,     color: "text-amber-600",   dot: "bg-amber-500",   tint: "bg-amber-50" },
  { key: "review",         label: "审稿校验", Icon: ShieldCheck, color: "text-emerald-600", dot: "bg-emerald-500", tint: "bg-emerald-50" },
];
const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return `${m}m ${String(sec % 60).padStart(2, "0")}s`;
}

function pickHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}
function domainOf(url?: string): string {
  if (!url) return "";
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/* ─── per-stage bucketing ────────────────────────────────── */
function useStageBuckets(state: DeepResearchState) {
  return useMemo(() => {
    // Build [stage, startTs, endTs] windows from timeline stage_changed events
    const stageEvents = state.timeline.filter((t) => t.type === "stage_changed");
    const windows: Array<{ stage: ResearchStage; start: number; end: number }> = [];
    stageEvents.forEach((ev, i) => {
      if (!ev.stage) return;
      const next = stageEvents[i + 1];
      windows.push({
        stage: ev.stage,
        start: ev.ts,
        end: next?.ts ?? Number.POSITIVE_INFINITY,
      });
    });
    // Fallback: if no stage_changed events yet, dump everything into current stage
    const find = (ts: number): ResearchStage | undefined => {
      const w = windows.find((w) => ts >= w.start && ts < w.end);
      if (w) return w.stage;
      // Before any window → first window's stage; after all → last window's stage
      if (windows.length) {
        if (ts < windows[0].start) return windows[0].stage;
        return windows[windows.length - 1].stage;
      }
      return state.stage !== "pending" ? (state.stage as ResearchStage) : undefined;
    };

    const thinkings: Record<string, ResearchThinking[]> = {};
    state.thinkings.forEach((t) => {
      const s = find(t.ts) ?? "research";
      (thinkings[s] ??= []).push(t);
    });

    const tools: Record<string, ResearchToolResult[]> = {};
    state.toolCalls.forEach((tc) => {
      const ts = tc.timestamp ?? 0;
      const s = find(ts) ?? "research";
      (tools[s] ??= []).push(tc);
    });

    return { thinkings, tools };
  }, [state.timeline, state.thinkings, state.toolCalls, state.stage]);
}

/* ─── rail row primitive ─────────────────────────────────── */
function Row({
  variant = "muted", children, indent = 0,
}: {
  variant?: "stage" | "active" | "done" | "muted";
  children: React.ReactNode;
  indent?: 0 | 1;
}) {
  return (
    <div
      className={cn(
        "relative flex gap-2.5",
        indent === 1 ? "pl-7" : "pl-0",
      )}
    >
      {children}
    </div>
  );
}

/* ─── stage section ──────────────────────────────────────── */
function StageSection({
  phase, status, isLast, children, badge,
}: {
  phase: Phase;
  status: "done" | "active" | "pending";
  isLast?: boolean;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(status === "active");
  const [userToggled, setUserToggled] = useState(false);
  useEffect(() => {
    if (userToggled) return;
    // auto-open when becoming active; auto-collapse when finished (done)
    if (status === "active") setOpen(true);
    else if (status === "done") setOpen(false);
    else setOpen(false);
  }, [status, userToggled]);

  const Icon = phase.Icon;

  return (
    <div className="relative">
      {/* spine segment */}
      {!isLast && (
        <span
          aria-hidden
          className={cn(
            "absolute left-[11px] top-7 bottom-0 w-px",
            status === "done" ? phase.dot : status === "active" ? "bg-gradient-to-b from-current to-border" : "bg-border",
            status === "active" && phase.color,
          )}
        />
      )}

      {/* stage header */}
      <button
        type="button"
        onClick={() => { setUserToggled(true); setOpen((v) => !v); }}
        className="relative flex items-center gap-2 w-full text-left py-1 group"
      >
        <span
          className={cn(
            "relative z-10 w-[22px] h-[22px] rounded-full grid place-items-center shrink-0 border-2 border-[hsl(var(--surface))]",
            status === "done" ? phase.dot : status === "active" ? phase.tint : "bg-[hsl(var(--surface))] ring-1 ring-border",
          )}
        >
          {status === "done" ? (
            <CheckCircle2 className="w-3 h-3 text-white" strokeWidth={3} />
          ) : status === "active" ? (
            <>
              <Icon className={cn("w-3 h-3", phase.color)} />
              <span className={cn("absolute inset-0 rounded-full animate-ping opacity-40", phase.dot)} />
            </>
          ) : (
            <span className="w-1.5 h-1.5 rounded-full bg-border" />
          )}
        </span>
        <span className={cn(
          "text-[13px] font-medium",
          status === "pending" ? "text-muted-foreground" : phase.color,
        )}>
          {phase.label}
        </span>
        {badge}
        {status === "active" && (
          <span className="text-[10.5px] text-muted-foreground inline-flex items-center gap-1">
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
          </span>
        )}
        <ChevronRight
          className={cn(
            "ml-auto w-3 h-3 text-muted-foreground/60 transition-transform shrink-0",
            open && "rotate-90",
          )}
        />
      </button>

      {/* stage content — hangs off rail with left padding */}
      {open && children && (
        <div className="pl-7 pr-1 pb-2 pt-0.5 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
          {children}
        </div>
      )}
    </div>
  );
}

/* ─── small leaves ─────────────────────────────────────── */
function OutcomeText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 48;
  return (
    <div className="ml-[3px] pl-2 pr-1 text-[10.5px] text-muted-foreground leading-snug border-l border-border/70 py-0.5">
      <div className="flex items-start gap-2">
        <p className={cn("flex-1 min-w-0", !expanded && "line-clamp-2")}>
          <span className="text-muted-foreground/50 mr-1">↳</span>{text}
        </p>
        {long && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="shrink-0 text-[10px] px-1.5 py-[1px] rounded text-muted-foreground/70 hover:text-foreground hover:bg-muted/60 transition-colors"
          >
            {expanded ? "收起" : "展开"}
          </button>
        )}
      </div>
    </div>
  );
}

function PlanLine({
  plan,
  title = "研究计划",
  autoCollapseWhenSuperseded = false,
}: {
  plan: DeepResearchState["plan"];
  title?: string;
  /** 当存在更新的 plan 时,此 plan(无论是否完成)默认折叠 */
  autoCollapseWhenSuperseded?: boolean;
}) {
  if (!plan?.subtasks?.length) return null;
  const total = plan.subtasks.length;
  const done = plan.subtasks.filter((s) => s.state === "done").length;
  const isComplete = done >= total;
  const shouldAutoCollapse = autoCollapseWhenSuperseded;

  // 默认展开;若需自动折叠则默认折叠。用户手动操作后以用户为准。
  const [open, setOpen] = useState(!shouldAutoCollapse);
  const [userToggled, setUserToggled] = useState(false);
  useEffect(() => {
    if (!userToggled) setOpen(!shouldAutoCollapse);
  }, [shouldAutoCollapse, userToggled]);

  return (
    <div className="space-y-1.5">
      {/* header — inline, no card; clickable to toggle */}
      <button
        type="button"
        onClick={() => { setUserToggled(true); setOpen((v) => !v); }}
        className="flex items-center gap-1.5 text-[12px] w-full text-left hover:opacity-90"
      >
        <ChevronRight className={cn("w-3 h-3 text-muted-foreground/70 transition-transform shrink-0", open && "rotate-90")} />
        <Target className="w-3 h-3 text-indigo-500/80 shrink-0" />
        <span className="font-medium text-foreground/85 truncate">{title}</span>
        <span className="text-[10.5px] tabular-nums text-muted-foreground">
          {done}<span className="text-muted-foreground/50">/{total}</span>
        </span>
        {!open && isComplete && (
          <span className="text-[10px] text-emerald-600/80 ml-0.5">已完成</span>
        )}
      </button>
      {/* subtasks — indented past the title with a visible connector rail */}
      {open && (
      <ul className="relative ml-[5px] pl-4 space-y-1.5 border-l-[1.5px] border-indigo-200/80">
        {plan.subtasks.map((st) => {
          const isDone = st.state === "done";
          const isRunning = st.state === "in_progress";
          return (
            <li key={st.index} className="relative space-y-1">
              {/* short horizontal tick from rail to dot */}
              <span
                aria-hidden
                className="absolute -left-4 top-[7px] w-3 h-px bg-indigo-200/80"
              />
              <div className="flex items-baseline gap-1.5">
                <span className="relative shrink-0 translate-y-[-1px] inline-flex items-center justify-center w-2.5 h-2.5">
                  <span className={cn(
                    "w-1.5 h-1.5 rounded-full ring-2 ring-[hsl(var(--surface))]",
                    isDone && "bg-emerald-500",
                    isRunning && "bg-blue-500",
                    !isDone && !isRunning && "bg-muted-foreground/40",
                  )} />
                  {isRunning && (
                    <span className="absolute inset-0 rounded-full ring-2 ring-blue-400/40 animate-ping" />
                  )}
                </span>
                <span className={cn(
                  "text-[12px] flex-1 min-w-0 leading-snug",
                  isDone ? "text-muted-foreground/85 line-through decoration-muted-foreground/30" :
                  isRunning ? "text-foreground font-medium" :
                  "text-foreground/80",
                )}>
                  {st.name}
                </span>
              </div>
              {st.outcome && <OutcomeText text={st.outcome} />}
            </li>
          );
        })}
      </ul>
      )}
    </div>
  );
}

function SearchGroup({ items, adoptedUrls }: { items: ResearchToolResult[]; adoptedUrls: Set<string> }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!items.length) return null;
  const totalResults = items.reduce((n, t) => n + (t.results?.length ?? 0), 0);
  const totalAdopted = items.reduce(
    (n, t) => n + (t.results ?? []).filter((r) => r.url && adoptedUrls.has(r.url)).length,
    0,
  );
  const active = items.find((t) => t.id === openId);
  return (
    <div className="space-y-1">
      {/* header — inline */}
      <div className="flex items-center gap-1.5 text-[12px]">
        <Search className="w-3 h-3 text-blue-500/80 shrink-0" />
        <span className="font-medium text-foreground/85">检索</span>
        <span className="text-[10.5px] tabular-nums text-muted-foreground">
          {items.length} 组 · {totalResults} 条 · 采 <span className="text-emerald-600 font-medium">{totalAdopted}</span>
        </span>
      </div>
      {/* query chips — flat */}
      <div className="flex flex-wrap gap-1">
        {items.map((tc) => {
          const cnt = tc.results?.length ?? 0;
          const adopted = (tc.results ?? []).filter((r) => r.url && adoptedUrls.has(r.url)).length;
          const isOpen = openId === tc.id;
          return (
            <button
              key={tc.id}
              type="button"
              onClick={() => setOpenId(isOpen ? null : tc.id)}
              className={cn(
                "max-w-full inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] transition-colors",
                isOpen
                  ? "text-blue-700 bg-blue-50"
                  : "text-foreground/70 hover:text-blue-700 hover:bg-blue-50/60",
              )}
              title={tc.query}
            >
              <span className="truncate max-w-[180px]">{tc.query || tc.tool}</span>
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                {cnt}{adopted > 0 && <span className="text-emerald-600">·{adopted}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {active && (active.results?.length ?? 0) > 0 && (
        <div className="mt-1 rounded-lg border border-border/70 bg-gradient-to-b from-[hsl(var(--surface))] to-[hsl(var(--surface-2))]/60 shadow-soft p-2 space-y-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-1.5 px-0.5 pb-1 mb-0.5 border-b border-border/50">
            <Search className="w-2.5 h-2.5 text-blue-500/70 shrink-0" />
            <span className="text-[10.5px] text-muted-foreground truncate flex-1 min-w-0">{active.query || active.tool}</span>
            <span className="text-[10px] tabular-nums text-muted-foreground/70 shrink-0">{active.results!.length} 条</span>
          </div>
          {active.results!.map((r, i) => {
            const dom = domainOf(r.url);
            const hue = pickHue(dom || r.title || "x");
            const isAdopted = !!r.url && adoptedUrls.has(r.url);
            return (
              <HoverCard key={i} openDelay={200} closeDelay={50}>
                <HoverCardTrigger asChild>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-baseline gap-1.5 group"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0 translate-y-[-1px]"
                      style={{ background: isAdopted ? `hsl(${hue} 60% 55%)` : "hsl(var(--border))" }}
                    />
                    <span className={cn(
                      "truncate text-[11.5px] flex-1 min-w-0 transition-colors",
                      isAdopted ? "text-foreground/85 group-hover:text-blue-600" : "text-muted-foreground/80",
                    )}>
                      {r.title || r.url}
                    </span>
                    {isAdopted && (
                      <CheckCircle2 className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                    )}
                  </a>
                </HoverCardTrigger>
                {(r.snippet || r.url) && (
                  <HoverCardContent side="left" className="w-72 p-2.5 rounded-lg shadow-pop">
                    {r.url && <div className="text-[10px] text-blue-500 mb-1 truncate">{dom}</div>}
                    <div className="text-[12px] font-semibold mb-1">{r.title}</div>
                    {r.snippet && <p className="text-[11px] text-muted-foreground leading-snug line-clamp-5">{r.snippet}</p>}
                  </HoverCardContent>
                )}
              </HoverCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ThinkingLine({ items }: { items: ResearchThinking[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const last = items[items.length - 1];
  const hasMore = items.length > 1;
  return (
    <div className="flex items-start gap-1.5 text-[12px]">
      <Brain className="w-3 h-3 text-violet-400 shrink-0 mt-[3px]" />
      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-muted-foreground mb-0.5 hover:text-foreground/80 transition-colors"
        >
          <span>思考</span>
          <span className="text-[10.5px] tabular-nums">· {items.length} 次</span>
          <ChevronRight className={cn("w-2.5 h-2.5 transition-transform", expanded && "rotate-90")} />
        </button>
        {!expanded ? (
          <p className="text-foreground/75 leading-snug line-clamp-2">
            {last.content}
          </p>
        ) : (
          <ol className="space-y-1.5">
            {items.map((t, i) => (
              <li key={i} className="text-foreground/75 leading-snug pl-2 border-l border-violet-200/60">
                {t.content}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function OutlineTree({ node, depth = 0 }: { node: ResearchOutlineNode; depth?: number }) {
  return (
    <div>
      <div
        className={cn(
          "flex items-baseline gap-1.5 py-[1px] text-[12px]",
          depth === 0 ? "font-medium text-foreground/90" : "text-muted-foreground",
        )}
        style={{ paddingLeft: depth * 12 }}
      >
        <span className="text-violet-400 select-none text-[10px]">{depth === 0 ? "▸" : "·"}</span>
        <span className="truncate">{node.title}</span>
      </div>
      {node.children?.map((c, i) => <OutlineTree key={`${depth}-${i}`} node={c} depth={depth + 1} />)}
    </div>
  );
}

function ChapterStrip({
  done, current, total,
}: {
  done: Array<{ title: string; index: number }>;
  current?: { title: string; index: number; total: number };
  total: number;
}) {
  if (total === 0) return null;
  const slots = Array.from({ length: total }, (_, i) => i + 1);
  const doneSet = new Set(done.map((c) => c.index));
  const titleByIdx = new Map<number, string>();
  done.forEach((c) => titleByIdx.set(c.index, c.title));
  if (current) titleByIdx.set(current.index, current.title);

  return (
    <div className="space-y-1">
      <div className="flex items-end gap-[2px] h-4">
        {slots.map((i) => {
          const isDone = doneSet.has(i);
          const isCurrent = current?.index === i && !isDone;
          return (
            <div
              key={i}
              title={titleByIdx.get(i) || `章节 ${i}`}
              className={cn(
                "flex-1 rounded-[1px] min-w-[4px] transition-all",
                isDone ? "bg-amber-400 h-full" :
                isCurrent ? "bg-amber-300 h-full animate-pulse" :
                "bg-border h-1/2",
              )}
            />
          );
        })}
      </div>
      <div className="text-[11px] text-muted-foreground tabular-nums">
        {doneSet.size}/{total}
        {current && !doneSet.has(current.index) && (
          <span className="ml-1.5">· 撰写中 <span className="text-amber-600">{current.title}</span></span>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  MAIN
 *  ═══════════════════════════════════════════════════════════ */
export function DeepResearchView({ state }: { state: DeepResearchState }) {
  const isRunning = !state.finished && !state.error;
  const activeIdx = STAGE_ORDER.indexOf(state.stage as ResearchStage);

  // live tick
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isRunning]);
  const elapsed = useMemo(() => fmtElapsed((state.finishedAt ?? now) - state.startedAt),
    [state.finishedAt, state.startedAt, now]);

  const { thinkings: thinkByStage, tools: toolsByStage } = useStageBuckets(state);
  const plansByStage = state.planHistory ?? {};

  // adopted citation lookup
  const adoptedUrls = useMemo(() => {
    const set = new Set<string>();
    state.citations.forEach((c) => c.url && set.add(c.url));
    return set;
  }, [state.citations]);

  const sourcesCount = state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0);
  const adoptedCount = state.citations.length;
  const factCount = state.stats?.fact_count ?? 0;
  const chapDone = state.stats?.written_count ?? state.doneChapters.length;
  const chapTotal = state.stats?.total_chapters ?? state.currentChapter?.total ?? 0;

  const phaseStatus = (key: ResearchStage): "done" | "active" | "pending" => {
    if (state.finished) return "done";
    const idx = STAGE_ORDER.indexOf(key);
    if (idx < activeIdx) return "done";
    if (idx === activeIdx) return "active";
    return "pending";
  };

  const headerLabel = state.error ? "已中止" : state.finished ? "研究完成" : isRunning ? "正在深度研究" : "已思考";

  // Decide which phases to render: only those reached or active
  const visiblePhases = PHASES.filter((p, i) =>
    state.finished || i <= activeIdx ||
    (p.key === "outline" && state.outline) ||
    (p.key === "review" && state.citations.length > 0)
  );

  return (
    <div className="w-full bg-[hsl(var(--surface))] border border-border rounded-xl overflow-hidden shadow-[0_1px_2px_hsl(222_47%_11%/0.04),0_8px_24px_-12px_hsl(217_91%_60%/0.16)]">
      {/* ─── HEADER ─── */}
      <div className="px-4 pt-3 pb-2.5 border-b border-border/50">
        <div className="flex items-center gap-2">
          <span className="relative w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-violet-500 grid place-items-center shrink-0">
            <Telescope className="w-3 h-3 text-white" />
            {isRunning && <span className="absolute inset-0 rounded-full ring-2 ring-blue-400/40 animate-ping" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[13px] font-semibold text-foreground">{headerLabel}</span>
              <span className="text-[10.5px] text-muted-foreground">·</span>
              <span className="text-[10.5px] text-muted-foreground tabular-nums">{elapsed}</span>
            </div>
            <div className="text-[11.5px] text-muted-foreground truncate">{state.query}</div>
          </div>
          {state.error ? (
            <span className="text-[10.5px] text-destructive inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-destructive/10 shrink-0">
              <AlertCircle className="w-3 h-3" />中止
            </span>
          ) : isRunning ? (
            <span className="text-[10.5px] text-blue-600 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-blue-50 border border-blue-100 shrink-0">
              <span className="relative flex w-1 h-1">
                <span className="absolute inset-0 rounded-full bg-blue-500 animate-ping opacity-60" />
                <span className="relative w-1 h-1 rounded-full bg-blue-500" />
              </span>
              live
            </span>
          ) : (
            <span className="text-[10.5px] text-emerald-600 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-100 shrink-0">
              <Sparkles className="w-2.5 h-2.5" />完成
            </span>
          )}
        </div>
      </div>

      {/* ─── BODY: single timeline rail ─── */}
      <div className="px-4 py-3">
        {visiblePhases.map((phase, i) => {
          const status = phaseStatus(phase.key);
          const stageThinkings = thinkByStage[phase.key] ?? [];
          const stageTools = toolsByStage[phase.key] ?? [];
          const isLast = i === visiblePhases.length - 1;

          return (
            <StageSection
              key={phase.key}
              phase={phase}
              status={status}
              isLast={isLast}
              badge={
                <>
                  {phase.key === "research" && stageTools.length > 0 && (
                    <span className="text-[10.5px] text-muted-foreground inline-flex items-center gap-0.5 ml-1">
                      <Globe className="w-2.5 h-2.5" />
                      <span className="tabular-nums">{stageTools.reduce((n, t) => n + (t.results?.length ?? 0), 0)}</span>
                    </span>
                  )}
                  {phase.key === "write" && chapTotal > 0 && (
                    <span className="text-[10.5px] text-amber-600 tabular-nums ml-1 font-medium">
                      {chapDone}/{chapTotal}
                    </span>
                  )}
                  {phase.key === "review" && state.citations.length > 0 && (
                    <span className="text-[10.5px] text-emerald-600 tabular-nums ml-1 font-medium">
                      {state.citations.length} 引
                    </span>
                  )}
                </>
              }
            >
              {/* Per-stage: plan → searches → thinkings → stage-specific output */}

              {(() => {
                const stagePlans = plansByStage[phase.key] ?? [];
                return stagePlans.map((plan, planIndex) => (
                  <PlanLine
                    key={`${phase.key}-${plan.id ?? planIndex}`}
                    plan={plan}
                    title={plan.name || "研究计划"}
                    autoCollapseWhenSuperseded={planIndex < stagePlans.length - 1}
                  />
                ));
              })()}

              {stageTools.length > 0 && (
                <SearchGroup items={stageTools} adoptedUrls={adoptedUrls} />
              )}

              {stageThinkings.length > 0 && <ThinkingLine items={stageThinkings} />}

              {/* stage-specific outputs */}
              {(phase.key === "outline" || phase.key === "outline_refine") && state.outline && (
                <div className="pt-0.5">
                  <OutlineTree node={state.outline} />
                </div>
              )}

              {phase.key === "write" && (
                chapTotal > 0 ? (
                  <ChapterStrip done={state.doneChapters} current={state.currentChapter} total={chapTotal} />
                ) : state.currentChapter ? (
                  <div className="flex items-center gap-1.5 text-[12px] text-amber-600">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {state.currentChapter.title}
                  </div>
                ) : null
              )}

              {phase.key === "review" && state.citations.length > 0 && (
                <CitationList citations={state.citations} />
              )}

              {/* placeholder when nothing yet */}
              {status === "active" &&
                stageTools.length === 0 &&
                stageThinkings.length === 0 &&
                !(phase.key === "outline" && state.outline) &&
                !(phase.key === "write" && (chapTotal > 0 || state.currentChapter)) && (
                  <div className="text-[11.5px] text-muted-foreground/80 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    准备中…
                  </div>
                )}
            </StageSection>
          );
        })}
      </div>

      {/* ─── REPORT ─── */}
      {(state.reportContent || state.reportStream) && (
        <div className="border-t border-border/50">
          <div className="px-4 pt-2.5 pb-1 flex items-center gap-1.5">
            <BookOpen className="w-3 h-3 text-blue-500" />
            <span className="text-[12px] font-semibold text-blue-600">研究报告</span>
            {state.currentChapter && !state.finished && (
              <span className="ml-auto text-[10.5px] text-amber-600 truncate max-w-[50%]">
                {state.currentChapter.title}
              </span>
            )}
          </div>
          <div className="px-4 pb-3 max-h-80 overflow-y-auto scrollbar-thin">
            <ReportBody
              text={state.reportContent || state.reportStream}
              citations={state.citations}
              streaming={isRunning && state.stage === "write"}
            />
          </div>
        </div>
      )}

      {/* ─── ERROR ─── */}
      {state.error && (
        <div className="mx-4 mb-3 px-3 py-1.5 rounded-md bg-destructive/5 border border-destructive/20 text-[12px] text-destructive">
          <AlertCircle className="w-3 h-3 inline mr-1.5 -mt-0.5" />
          {state.error}
        </div>
      )}

      {/* ─── METRIC FOOTER ─── */}
      <div className="px-4 py-1.5 border-t border-border/50 flex items-center gap-2.5 text-[10.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Globe className="w-2.5 h-2.5 text-blue-400" />
          <span className="text-foreground tabular-nums">{sourcesCount}</span>源
          {adoptedCount > 0 && <span className="text-emerald-600">/{adoptedCount}</span>}
        </span>
        {factCount > 0 && (
          <>
            <span className="text-border">·</span>
            <span className="inline-flex items-center gap-1">
              <FileText className="w-2.5 h-2.5 text-violet-400" />
              <span className="text-foreground tabular-nums">{factCount}</span>事实
            </span>
          </>
        )}
        {chapTotal > 0 && (
          <>
            <span className="text-border">·</span>
            <span className="inline-flex items-center gap-1">
              <PenLine className="w-2.5 h-2.5 text-amber-400" />
              <span className="text-foreground tabular-nums">{chapDone}/{chapTotal}</span>章
            </span>
          </>
        )}
        <span className="text-border">·</span>
        <span className="inline-flex items-center gap-1">
          <Brain className="w-2.5 h-2.5 text-fuchsia-400" />
          <span className="text-foreground tabular-nums">{state.thinkings.length}</span>思考
        </span>
        <span className="ml-auto tabular-nums text-foreground/70">{elapsed}</span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
 *  CitationList — 引用列表（可展开/收起）
 *  ──────────────────────────────────────────────────────────── */
function CitationList({ citations }: { citations: DeepResearchState["citations"] }) {
  const [expanded, setExpanded] = useState(false);
  const INITIAL = 6;
  const visible = expanded ? citations : citations.slice(0, INITIAL);
  const remaining = citations.length - INITIAL;
  return (
    <ol className="space-y-0.5">
      {visible.map((c) => (
        <li key={c.id} className="flex items-baseline gap-1.5 text-[11.5px] leading-snug">
          <span className="w-3.5 h-3.5 grid place-items-center rounded-sm bg-emerald-50 text-emerald-600 text-[9.5px] tabular-nums font-semibold shrink-0">
            {c.id}
          </span>
          {c.url ? (
            <a href={c.url} target="_blank" rel="noreferrer" className="text-foreground/80 hover:text-blue-600 inline-flex items-center gap-1 min-w-0">
              <span className="truncate">{c.title || c.url}</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
            </a>
          ) : (
            <span className="text-foreground/80 truncate">{c.title || c.source_id}</span>
          )}
        </li>
      ))}
      {remaining > 0 && (
        <li className="pl-5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-[10.5px] text-muted-foreground hover:text-blue-600 transition-colors cursor-pointer"
          >
            {expanded ? "收起" : `+ 还有 ${remaining} 条引用，点击展开`}
          </button>
        </li>
      )}
    </ol>
  );
}

/* ─────────────────────────────────────────────────────────────
 *  ReportBody — 报告正文渲染
 *   • 段落规范化:把单换行升级为段落(双换行),markdown 才能渲染 <p>
 *   • 段落首行缩进(2 字符)
 *   • [N] 引用标记 → 高亮可点击,Hover 弹出引用详情
 *  ──────────────────────────────────────────────────────────── */
function ReportBody({
  text,
  citations,
  streaming,
}: {
  text: string;
  citations: DeepResearchState["citations"];
  streaming: boolean;
}) {
  // 把行内单 \n(连续中文/正文)规范成段落分隔(\n\n),保留已有的双换行与列表/标题/代码块
  const normalized = useMemo(() => {
    if (!text) return "";
    // 1) 把字面量 "\n" / "\r\n" 还原为真实换行
    const unescaped = text
      .replace(/\\r\\n/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t");
    const lines = unescaped.split("\n");
    const out: string[] = [];
    let inCode = false;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (/^```/.test(ln.trim())) inCode = !inCode;
      out.push(ln);
      if (inCode) continue;
      const next = lines[i + 1];
      if (next === undefined) continue;
      const isBlock = (s: string) =>
        !s.trim() ||
        /^(#{1,6}\s|[-*+]\s|\d+\.\s|>|\||\s{4}|\t|`{3})/.test(s);
      if (!isBlock(ln) && !isBlock(next)) {
        out.push("");
      }
    }
    return out.join("\n");
  }, [text]);

  const hasCitation = (n: number) => n >= 1 && n <= citations.length;

  // 把 [N] / [N,M] / 紧跟在中文或字母/标点后的裸数字 转成可点击的引用角标
  const renderWithCites = (children: React.ReactNode): React.ReactNode => {
    if (typeof children === "string") {
      const parts: React.ReactNode[] = [];
      // 匹配 1) [数字(,数字)*]  2) 词尾紧跟的 1-3 位数字(前面是中文/字母/常见标点,且后面不是数字/汉字)
      const re = /\[(\d+(?:\s*,\s*\d+)*)\]|(?<=[\u4e00-\u9fa5A-Za-z0-9。,;:!?、""'')\]])(\d{1,3})(?![\d\u4e00-\u9fa5])/g;
      let last = 0;
      let m: RegExpExecArray | null;
      let key = 0;
      while ((m = re.exec(children))) {
        if (m.index > last) parts.push(children.slice(last, m.index));
        const raw = m[1] ?? m[2];
        const nums = raw.split(/\s*,\s*/).map((s) => parseInt(s, 10)).filter(hasCitation);
        if (nums.length === 0) {
          parts.push(m[0]);
        } else {
          nums.forEach((n, i) => {
            const cite = citations[n - 1];
            parts.push(
              <HoverCard key={`c-${key++}-${m!.index}-${i}`} openDelay={80} closeDelay={120}>
                <HoverCardTrigger asChild>
                  <a
                    href={cite.url || "#"}
                    target={cite.url ? "_blank" : undefined}
                    rel="noreferrer"
                    className="text-blue-600 hover:text-blue-700 no-underline cursor-pointer align-super text-[10px] mx-[1px] tabular-nums"
                  >
                    [{n}]
                  </a>
                </HoverCardTrigger>
                <HoverCardContent side="top" className="w-96 p-0 text-[12px]">
                  <div className="px-3 pt-2.5 pb-1.5 border-b border-border/60 flex items-start gap-1.5">
                    <FileText className="w-3 h-3 text-blue-500 mt-0.5 shrink-0" />
                    <span className="font-medium text-foreground/90 leading-snug">
                      [{n}] {cite.title || cite.source || cite.url || `引用 ${n}`}
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto scrollbar-thin px-3 py-2 text-muted-foreground leading-[1.7] whitespace-pre-wrap">
                    {cite.content || "(无引用摘要)"}
                  </div>
                  {cite.url && (
                    <div className="px-3 py-1.5 border-t border-border/60 bg-[hsl(var(--surface-2))]/40">
                      <a
                        href={cite.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        {(() => { try { return new URL(cite.url!).hostname.replace(/^www\./, ""); } catch { return cite.url; } })()}
                      </a>
                    </div>
                  )}
                </HoverCardContent>
              </HoverCard>,
            );
          });
        }
        last = m.index + m[0].length;
      }
      if (last < children.length) parts.push(children.slice(last));
      return parts.length ? parts : children;
    }
    if (Array.isArray(children)) {
      return children.map((c, i) => <Fragment key={i}>{renderWithCites(c)}</Fragment>);
    }
    return children;
  };

  return (
    <div className="report-body !text-[12.5px] text-foreground/90 leading-[1.75]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="mb-2 indent-[2em]">{renderWithCites(children)}</p>
          ),
          li: ({ children }) => <li>{renderWithCites(children)}</li>,
          h1: ({ children }) => (
            <h1 className="mt-4 mb-2 pb-1.5 border-b-2 border-blue-500/70 text-[16px] font-bold text-foreground tracking-tight">
              {renderWithCites(children)}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3.5 mb-1.5 pl-2 border-l-[3px] border-blue-500 text-[14.5px] font-semibold text-blue-700">
              {renderWithCites(children)}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 mb-1 text-[13px] font-semibold text-foreground/85 before:content-['▍'] before:mr-1 before:text-blue-500/70">
              {renderWithCites(children)}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="mt-2 mb-0.5 text-[12.5px] font-semibold text-muted-foreground uppercase tracking-wide">
              {renderWithCites(children)}
            </h4>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
              {children}
            </a>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
      {streaming && (
        <span className="inline-block w-1 h-3 align-middle bg-blue-500 rounded-[1px] ml-0.5 animate-pulse" />
      )}
    </div>
  );
}
