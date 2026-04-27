import { useState, useMemo, useEffect, useRef } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, BookOpen, Loader2, AlertCircle, ExternalLink,
  ChevronDown, Globe, FileText, Sparkles, HelpCircle, Layers,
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
 *  Calm, friendly research timeline.
 *  Inspired by reference: light blue accents, rounded cards,
 *  colored icon chips, soft dividers, easy to scan.
 *  ──────────────────────────────────────────────────────────── */

type Phase = {
  key: ResearchStage | "intake";
  label: string;
  Icon: typeof Telescope;
  /** tailwind text-* color */
  color: string;
  /** tailwind bg- tint (light) */
  tint: string;
};

const PHASES: Phase[] = [
  { key: "intake",         label: "问题拆解", Icon: HelpCircle,  color: "text-sky-500",     tint: "bg-sky-50"     },
  { key: "research",       label: "信息检索", Icon: Telescope,   color: "text-blue-500",    tint: "bg-blue-50"    },
  { key: "outline",        label: "构建大纲", Icon: Compass,     color: "text-violet-500",  tint: "bg-violet-50"  },
  { key: "outline_refine", label: "打磨大纲", Icon: ListTree,    color: "text-fuchsia-500", tint: "bg-fuchsia-50" },
  { key: "write",          label: "深度撰写", Icon: PenLine,     color: "text-amber-500",   tint: "bg-amber-50"   },
  { key: "review",         label: "审稿校验", Icon: ShieldCheck, color: "text-emerald-500", tint: "bg-emerald-50" },
];

const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

/* ════════════════════════════════════════════════════════════
 *  Phase Block — one section per phase, with icon chip header
 *  ═══════════════════════════════════════════════════════════ */
function PhaseBlock({
  phase,
  status,
  defaultOpen,
  children,
  badge,
}: {
  phase: Phase;
  status: "done" | "active" | "pending";
  defaultOpen?: boolean;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? status !== "pending");
  // auto-open when becoming active
  const wasActiveRef = useRef(status);
  useEffect(() => {
    if (status === "active" && wasActiveRef.current !== "active") setOpen(true);
    wasActiveRef.current = status;
  }, [status]);

  const Icon = phase.Icon;
  const isPending = status === "pending";

  return (
    <section className={cn("relative", isPending && "opacity-50")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="group w-full flex items-center gap-2.5 py-1 text-left"
      >
        <span
          className={cn(
            "relative w-7 h-7 rounded-full grid place-items-center shrink-0 transition-all",
            phase.tint,
          )}
        >
          <Icon className={cn("w-3.5 h-3.5", phase.color)} />
          {status === "active" && (
            <span className={cn("absolute inset-0 rounded-full ring-2 animate-pulse", phase.color.replace("text-", "ring-"))} style={{ opacity: 0.4 }} />
          )}
          {status === "done" && (
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[hsl(var(--surface))] grid place-items-center">
              <CheckCircle2 className="w-2 h-2 text-white" />
            </span>
          )}
        </span>
        <span className={cn("text-[13px] font-semibold", phase.color)}>{phase.label}</span>
        {badge}
        <ChevronDown
          className={cn(
            "ml-auto w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 shrink-0",
            open && "rotate-180",
          )}
        />
      </button>
      {open && children && (
        <div className="pl-9 pr-1 pb-2 pt-1 animate-in fade-in slide-in-from-top-1 duration-200">
          {children}
        </div>
      )}
    </section>
  );
}

/* ════════════════════════════════════════════════════════════
 *  Sub-components inside phases
 *  ═══════════════════════════════════════════════════════════ */
function QueryChip({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 border border-blue-100 text-blue-700 text-[12.5px] max-w-full">
      <span className="text-blue-400 font-semibold">#</span>
      <span className="truncate">{text}</span>
    </span>
  );
}

function SearchBar({ count }: { count: number }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-[hsl(var(--surface-2))]/60 border border-border w-fit max-w-full">
      <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
      <span className="text-[12.5px] text-foreground">
        搜索到了 <span className="font-semibold text-blue-600">{count}</span> 个网络观点
      </span>
      <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
    </div>
  );
}

function PillBadge({
  tone, children,
}: { tone: "primary" | "muted" | "success" | "warning"; children: React.ReactNode }) {
  const map = {
    primary: "bg-emerald-50 text-emerald-700 border-emerald-100",
    success: "bg-emerald-50 text-emerald-700 border-emerald-100",
    muted:   "bg-slate-50 text-slate-600 border-slate-200",
    warning: "bg-amber-50 text-amber-700 border-amber-100",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border font-medium", map[tone])}>
      {children}
    </span>
  );
}

function SourceList({ tools }: { tools: DeepResearchState["toolCalls"] }) {
  const flat = tools.flatMap((tc) =>
    (tc.results ?? []).map((r, i) => ({ ...r, _key: `${tc.id}-${i}`, _tool: tc.tool, _query: tc.query })),
  );
  if (flat.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1">
      {flat.slice(0, 8).map((r, i) => (
        <li key={r._key} className="text-[12px] leading-snug">
          <HoverCard openDelay={150} closeDelay={50}>
            <HoverCardTrigger asChild>
              {r.url ? (
                <a
                  href={r.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-baseline gap-1.5 text-foreground/85 hover:text-blue-600 transition-colors"
                >
                  <span className="text-[10.5px] tabular-nums text-blue-400 font-medium shrink-0">{String(i + 1).padStart(2, "0")}</span>
                  <span className="truncate max-w-[420px]">{r.title || r.url}</span>
                  <ExternalLink className="w-3 h-3 opacity-40 shrink-0 self-center" />
                </a>
              ) : (
                <span className="text-foreground/85">{r.title}</span>
              )}
            </HoverCardTrigger>
            {(r.snippet || r.url) && (
              <HoverCardContent side="left" className="w-80 p-3 bg-[hsl(var(--surface))] border border-border rounded-xl shadow-pop">
                {r.url && <div className="text-[10.5px] text-blue-500 mb-1 truncate">{r.url}</div>}
                <div className="text-[12.5px] font-semibold mb-1 text-foreground">{r.title}</div>
                {r.snippet && <p className="text-[11.5px] text-muted-foreground leading-snug line-clamp-6">{r.snippet}</p>}
              </HoverCardContent>
            )}
          </HoverCard>
        </li>
      ))}
      {flat.length > 8 && (
        <li className="text-[11.5px] text-muted-foreground pl-6">+ 还有 {flat.length - 8} 条来源</li>
      )}
    </ul>
  );
}

function OutlineTree({ node, depth = 0 }: { node: ResearchOutlineNode; depth?: number }) {
  return (
    <div>
      <div
        className={cn(
          "flex items-baseline gap-1.5 py-[2px] text-[12.5px]",
          depth === 0 ? "font-semibold text-foreground" : "text-muted-foreground",
        )}
        style={{ paddingLeft: depth * 14 }}
      >
        <span className="text-violet-400 select-none">{depth === 0 ? "▸" : "·"}</span>
        <span>{node.title}</span>
      </div>
      {node.children?.map((c, i) => <OutlineTree key={`${depth}-${i}`} node={c} depth={depth + 1} />)}
    </div>
  );
}

function ThinkingLog({ items }: { items: DeepResearchState["thinkings"] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
      {items.slice(-6).map((t) => (
        <p key={t.id} className="whitespace-pre-wrap">
          {t.agent && <span className="text-amber-600/80 font-medium mr-1.5">[{t.agent}]</span>}
          <span className="line-clamp-4">{t.content}</span>
        </p>
      ))}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  Main DeepResearchView
 *  ═══════════════════════════════════════════════════════════ */
export function DeepResearchView({ state }: { state: DeepResearchState }) {
  const isRunning = !state.finished && !state.error;
  const activeIdx = STAGE_ORDER.indexOf(state.stage as ResearchStage);

  // live-tick uptime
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

  // counts
  const sourcesCount = state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0);
  const adoptedCount = state.citations.length;
  const skippedCount = Math.max(0, sourcesCount - adoptedCount);
  const factCount = state.stats?.fact_count ?? sourcesCount;
  const chapDone = state.stats?.written_count ?? state.doneChapters.length;
  const chapTotal = state.stats?.total_chapters ?? state.currentChapter?.total ?? 0;

  // header status
  const headerLabel = state.error
    ? "已中止"
    : state.finished
      ? "已完成（深度研究）"
      : "已思考（完成检索与深度分析）";

  // map ResearchStage -> phase status
  const phaseStatus = (key: Phase["key"]): "done" | "active" | "pending" => {
    if (key === "intake") return state.error ? "done" : "done"; // always treated as done once started
    if (state.finished) return "done";
    const idx = STAGE_ORDER.indexOf(key as ResearchStage);
    if (idx < activeIdx) return "done";
    if (idx === activeIdx) return "active";
    return "pending";
  };

  return (
    <div
      className="w-full bg-[hsl(var(--surface))] border border-border rounded-2xl overflow-hidden"
      style={{
        boxShadow:
          "0 1px 2px hsl(222 47% 11% / 0.04), 0 8px 24px -12px hsl(217 91% 60% / 0.18)",
      }}
    >
      {/* ─── HEADER ─── */}
      <div className="flex items-center gap-2 px-5 py-3 border-b border-border/70">
        <span className="w-5 h-5 rounded-full bg-emerald-500/15 grid place-items-center shrink-0">
          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
        </span>
        <span className="text-[13px] font-medium text-foreground">{headerLabel}</span>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          {state.error ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-destructive"><AlertCircle className="w-3 h-3" />中止</span>
          ) : isRunning ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-blue-600">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
              进行中
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600"><Sparkles className="w-3 h-3" />完成</span>
          )}
          <span className="text-[11px] text-muted-foreground tabular-nums">{elapsed}</span>
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
        </div>
      </div>

      {/* ─── BODY — phase blocks with vertical guide ─── */}
      <div className="relative px-5 py-4">
        {/* Vertical guide line behind icon chips */}
        <div className="absolute left-[33px] top-6 bottom-6 w-px bg-gradient-to-b from-blue-100 via-border to-transparent pointer-events-none" />

        <div className="relative space-y-4">
          {/* 问题拆解 */}
          <PhaseBlock phase={PHASES[0]} status={phaseStatus("intake")} defaultOpen>
            <QueryChip text={state.query} />
          </PhaseBlock>

          {/* 信息检索 */}
          <PhaseBlock
            phase={PHASES[1]}
            status={phaseStatus("research")}
            defaultOpen={phaseStatus("research") !== "pending"}
          >
            {sourcesCount > 0 && <SearchBar count={sourcesCount} />}
            {(adoptedCount > 0 || skippedCount > 0 || sourcesCount > 0) && (
              <p className="mt-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
                本次共检索到 <span className="font-semibold text-foreground">{sourcesCount}</span> 个网络观点
                {adoptedCount > 0 && <>，其中 <span className="font-semibold text-emerald-600">{adoptedCount}</span> 个已采纳</>}
                {skippedCount > 0 && <>，<span className="font-semibold text-muted-foreground">{skippedCount}</span> 个未采纳</>}
                。
              </p>
            )}
            {state.toolCalls.length > 0 && (
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
                检索围绕「{state.query}」展开，覆盖多源资料并保留时效性较高的核心证据，作为后续大纲与撰写的事实依据。
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {adoptedCount > 0 && (
                <PillBadge tone="success">
                  <span className="w-1 h-1 rounded-full bg-emerald-500" />
                  网络观点 {adoptedCount}
                </PillBadge>
              )}
              {skippedCount > 0 && (
                <PillBadge tone="muted">
                  <span className="w-1 h-1 rounded-full bg-slate-400" />
                  网络观点 {skippedCount}
                </PillBadge>
              )}
            </div>
            <SourceList tools={state.toolCalls} />
          </PhaseBlock>

          {/* 构建大纲 / 打磨大纲 — 合并展示，避免重复 */}
          {(state.outline || ["outline", "outline_refine"].includes(state.stage)) && (
            <PhaseBlock
              phase={PHASES[2]}
              status={
                state.finished ? "done" :
                state.stage === "outline" || state.stage === "outline_refine" ? "active" :
                activeIdx > STAGE_ORDER.indexOf("outline_refine") ? "done" : "pending"
              }
            >
              {state.outline ? (
                <OutlineTree node={state.outline} />
              ) : (
                <p className="text-[12.5px] text-muted-foreground">正在搭建报告骨架…</p>
              )}
            </PhaseBlock>
          )}

          {/* 深度撰写 / 思考 */}
          <PhaseBlock
            phase={PHASES[4]}
            status={phaseStatus("write")}
            badge={
              chapTotal > 0 ? (
                <span className="text-[11px] text-muted-foreground tabular-nums ml-1">
                  {chapDone}/{chapTotal}
                </span>
              ) : undefined
            }
          >
            {state.currentChapter && !state.finished && (
              <div className="mb-2 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50/70 border border-amber-100">
                <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin shrink-0" />
                <span className="text-[12.5px] font-medium text-foreground truncate">
                  正在撰写：{state.currentChapter.title}
                </span>
                <span className="ml-auto text-[11px] text-amber-600/80 tabular-nums shrink-0">
                  CH {String(state.currentChapter.index).padStart(2, "0")}
                </span>
              </div>
            )}
            {state.doneChapters.length > 0 && (
              <ul className="mb-2 space-y-1">
                {state.doneChapters.map((c, i) => (
                  <li key={`${c.index}-${i}`} className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                    <span className="truncate">{c.title}</span>
                  </li>
                ))}
              </ul>
            )}
            <ThinkingLog items={state.thinkings} />
          </PhaseBlock>

          {/* 审稿 */}
          {(state.stage === "review" || state.finished) && state.citations.length > 0 && (
            <PhaseBlock
              phase={PHASES[5]}
              status={phaseStatus("review")}
              badge={
                <span className="text-[11px] text-muted-foreground tabular-nums ml-1">
                  {state.citations.length} 引用
                </span>
              }
            >
              <ol className="space-y-1">
                {state.citations.slice(0, 10).map((c) => (
                  <li key={c.id} className="flex items-baseline gap-2 text-[12px] leading-snug">
                    <span className="w-5 h-5 grid place-items-center rounded-md bg-emerald-50 text-emerald-600 text-[10.5px] tabular-nums font-semibold shrink-0">
                      {c.id}
                    </span>
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noreferrer" className="text-foreground/85 hover:text-blue-600 inline-flex items-center gap-1 min-w-0">
                        <span className="truncate">{c.title || c.url}</span>
                        <ExternalLink className="w-2.5 h-2.5 opacity-50 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-foreground/85 truncate">{c.title || c.source_id}</span>
                    )}
                  </li>
                ))}
              </ol>
            </PhaseBlock>
          )}
        </div>
      </div>

      {/* ─── REPORT ─── */}
      {(state.reportContent || state.reportStream) && (
        <div className="border-t border-border/70 bg-[hsl(var(--surface-2))]/40">
          <div className="px-5 pt-3 pb-1.5 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-blue-50 grid place-items-center">
              <BookOpen className="w-3 h-3 text-blue-500" />
            </span>
            <span className="text-[13px] font-semibold text-blue-600">研究报告</span>
            {state.currentChapter && !state.finished && (
              <span className="ml-auto text-[11px] text-amber-600 tabular-nums">
                CH {String(state.currentChapter.index).padStart(2, "0")}/{String(state.currentChapter.total).padStart(2, "0")} · {state.currentChapter.title}
              </span>
            )}
          </div>
          <div className="px-5 pb-4 max-h-96 overflow-y-auto scrollbar-thin">
            <div className="doc-prose !text-[13px]">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {state.reportContent || state.reportStream}
              </ReactMarkdown>
              {isRunning && state.stage === "write" && (
                <span className="inline-block w-1.5 h-3.5 align-middle bg-blue-500 rounded-[1px] ml-0.5 animate-pulse" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── ERROR ─── */}
      {state.error && (
        <div className="mx-5 mb-4 px-3 py-2 rounded-lg bg-destructive/5 border border-destructive/20 text-[12.5px] text-destructive">
          <AlertCircle className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
          {state.error}
        </div>
      )}

      {/* ─── FOOTER stats — soft, not techy ─── */}
      <div className="px-5 py-2 border-t border-border/70 bg-[hsl(var(--surface))] flex items-center gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Layers className="w-3 h-3 text-blue-400" />
          事实 <span className="text-foreground tabular-nums font-medium">{factCount}</span>
        </span>
        {chapTotal > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <FileText className="w-3 h-3 text-amber-400" />
            章节 <span className="text-foreground tabular-nums font-medium">{chapDone}/{chapTotal}</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Brain className="w-3 h-3 text-violet-400" />
          思考 <span className="text-foreground tabular-nums font-medium">{state.thinkings.length}</span>
        </span>
        <span className="ml-auto tabular-nums">{elapsed}</span>
      </div>
    </div>
  );
}
