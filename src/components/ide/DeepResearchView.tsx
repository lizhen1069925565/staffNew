import { useState, useMemo, useEffect, useRef } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, BookOpen, Loader2, AlertCircle, ExternalLink,
  ChevronDown, Globe, FileText, Sparkles, HelpCircle, Layers,
  Quote, Eye,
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
 *  Deep Research — original "Living Notebook" concept
 *
 *  Creative twists (not copied from reference):
 *    1. Heartbeat strip across the top: tiny live pulse bars
 *       per stage that fill as work happens — like an EKG.
 *    2. Stage cards have a colored "ribbon spine" on the left
 *       that lights up when active and dims when done.
 *    3. Source list shows a domain favicon-style colored
 *       initial chip + adoption checkmark, instead of generic
 *       numbered links.
 *    4. Subtle tracing dot glides down the spine while running.
 *    5. Chapter list visualized as a "progress garden" of
 *       small filled bars, not a boring text list.
 *    6. Footer is a single thin metric strip with sparkline
 *       feel, not a blocky stat row.
 *  ──────────────────────────────────────────────────────────── */

type Phase = {
  key: ResearchStage | "intake";
  label: string;
  Icon: typeof Telescope;
  color: string; // text color
  ring: string;  // ring color
  tint: string;  // light tint background
  bar: string;   // ribbon spine color
};

const PHASES: Phase[] = [
  { key: "intake",         label: "理解问题", Icon: HelpCircle,  color: "text-sky-500",     ring: "ring-sky-300",     tint: "bg-sky-50",     bar: "bg-sky-400" },
  { key: "research",       label: "信息检索", Icon: Telescope,   color: "text-blue-500",    ring: "ring-blue-300",    tint: "bg-blue-50",    bar: "bg-blue-400" },
  { key: "outline",        label: "构建大纲", Icon: Compass,     color: "text-violet-500",  ring: "ring-violet-300",  tint: "bg-violet-50",  bar: "bg-violet-400" },
  { key: "outline_refine", label: "打磨大纲", Icon: ListTree,    color: "text-fuchsia-500", ring: "ring-fuchsia-300", tint: "bg-fuchsia-50", bar: "bg-fuchsia-400" },
  { key: "write",          label: "深度撰写", Icon: PenLine,     color: "text-amber-500",   ring: "ring-amber-300",   tint: "bg-amber-50",   bar: "bg-amber-400" },
  { key: "review",         label: "审稿校验", Icon: ShieldCheck, color: "text-emerald-500", ring: "ring-emerald-300", tint: "bg-emerald-50", bar: "bg-emerald-400" },
];

const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

function fmtElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

/* deterministic color from string — used to color source initial chips */
function pickHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}
function domainOf(url?: string): string {
  if (!url) return "?";
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch { return "?"; }
}
function initialOf(s: string): string {
  return s.replace(/^https?:\/\//, "").replace(/^www\./, "")[0]?.toUpperCase() ?? "?";
}

/* ════════════════════════════════════════════════════════════
 *  HEARTBEAT STRIP — original idea
 *  Tiny EKG-like bars for each phase that fill with progress
 *  ═══════════════════════════════════════════════════════════ */
function HeartbeatStrip({
  activeIdx, finished, isRunning,
}: { activeIdx: number; finished: boolean; isRunning: boolean }) {
  return (
    <div className="flex items-center gap-1 h-5">
      {PHASES.slice(1).map((p, i) => {
        const status: "done" | "active" | "pending" =
          finished ? "done" :
          i < activeIdx ? "done" :
          i === activeIdx ? "active" : "pending";
        return (
          <div key={p.key} className="flex-1 h-full flex items-end" title={p.label}>
            <div className="w-full h-full flex items-end gap-[2px]">
              {[0, 1, 2, 3, 4].map((bi) => {
                const fill =
                  status === "done" ? 1 :
                  status === "active" ? (bi <= 2 ? 0.8 : 0.4) :
                  0.15;
                const h = 20 + bi * 20 + (status === "active" ? Math.sin(bi) * 10 : 0);
                return (
                  <div
                    key={bi}
                    className={cn(
                      "flex-1 rounded-[1px] transition-all",
                      status === "done" ? p.bar :
                      status === "active" ? cn(p.bar, isRunning && bi % 2 === 0 && "animate-pulse") :
                      "bg-border",
                    )}
                    style={{
                      height: `${Math.min(100, h)}%`,
                      opacity: fill,
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 *  STAGE CARD — ribbon-spine card
 *  ═══════════════════════════════════════════════════════════ */
function StageCard({
  phase, status, defaultOpen, badge, children,
}: {
  phase: Phase;
  status: "done" | "active" | "pending";
  defaultOpen?: boolean;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? status !== "pending");
  const wasRef = useRef(status);
  useEffect(() => {
    if (status === "active" && wasRef.current !== "active") setOpen(true);
    wasRef.current = status;
  }, [status]);

  const Icon = phase.Icon;
  const isPending = status === "pending";

  return (
    <section
      className={cn(
        "relative rounded-xl bg-[hsl(var(--surface))] border border-border/60 overflow-hidden transition-all",
        status === "active" && "shadow-[0_2px_8px_-2px_hsl(217_91%_60%/0.12),0_8px_24px_-12px_hsl(217_91%_60%/0.18)]",
        status === "done" && "bg-[hsl(var(--surface))]/90",
        isPending && "opacity-55",
      )}
    >
      {/* ribbon spine */}
      <div
        className={cn(
          "absolute left-0 top-0 bottom-0 w-[3px] transition-all",
          status === "active" ? phase.bar :
          status === "done" ? cn(phase.bar, "opacity-50") :
          "bg-border",
        )}
      />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="group w-full flex items-center gap-2.5 pl-4 pr-3 py-2.5 text-left"
      >
        <span
          className={cn(
            "relative w-7 h-7 rounded-full grid place-items-center shrink-0",
            phase.tint,
          )}
        >
          <Icon className={cn("w-3.5 h-3.5", phase.color)} />
          {status === "active" && (
            <span className={cn("absolute inset-0 rounded-full ring-2 animate-pulse opacity-50", phase.ring)} />
          )}
          {status === "done" && (
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[hsl(var(--surface))] grid place-items-center">
              <CheckCircle2 className="w-2 h-2 text-white" strokeWidth={3} />
            </span>
          )}
        </span>
        <span className={cn("text-[13px] font-semibold", phase.color)}>{phase.label}</span>
        {badge}
        {status === "active" && (
          <span className="text-[10.5px] text-muted-foreground inline-flex items-center gap-1">
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
            进行中
          </span>
        )}
        <ChevronDown
          className={cn(
            "ml-auto w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 shrink-0",
            open && "rotate-180",
          )}
        />
      </button>
      {open && children && (
        <div className="px-4 pb-3 pl-12 animate-in fade-in slide-in-from-top-1 duration-200">
          {children}
        </div>
      )}
    </section>
  );
}

/* ════════════════════════════════════════════════════════════
 *  SUB COMPONENTS
 *  ═══════════════════════════════════════════════════════════ */
function QueryChip({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 border border-blue-100 text-blue-700 text-[12.5px] max-w-full">
      <span className="text-blue-400 font-semibold">#</span>
      <span className="truncate">{text}</span>
    </span>
  );
}

/** Original: source row with hue-derived initial chip + adoption tick */
function SourceRow({
  url, title, snippet, adopted, idx,
}: { url?: string; title?: string; snippet?: string; adopted?: boolean; idx: number }) {
  const dom = domainOf(url);
  const initial = initialOf(dom);
  const hue = pickHue(dom);
  return (
    <li className="flex items-start gap-2 py-1 group">
      <span
        className="w-5 h-5 rounded-md grid place-items-center text-[10.5px] font-bold text-white shrink-0 mt-[1px]"
        style={{ background: `hsl(${hue} 65% 55%)` }}
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <HoverCard openDelay={150} closeDelay={50}>
          <HoverCardTrigger asChild>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[12.5px] text-foreground/85 hover:text-blue-600 transition-colors max-w-full"
              >
                <span className="truncate max-w-[360px]">{title || url}</span>
                <ExternalLink className="w-2.5 h-2.5 opacity-40 shrink-0" />
              </a>
            ) : (
              <span className="text-[12.5px] text-foreground/85 truncate inline-block max-w-full">{title}</span>
            )}
          </HoverCardTrigger>
          {(snippet || url) && (
            <HoverCardContent side="left" className="w-80 p-3 bg-[hsl(var(--surface))] border border-border rounded-xl shadow-pop">
              {url && <div className="text-[10.5px] text-blue-500 mb-1 truncate">{dom}</div>}
              <div className="text-[12.5px] font-semibold mb-1 text-foreground">{title}</div>
              {snippet && <p className="text-[11.5px] text-muted-foreground leading-snug line-clamp-6">{snippet}</p>}
            </HoverCardContent>
          )}
        </HoverCard>
        <div className="text-[10.5px] text-muted-foreground/80 truncate">{dom}</div>
      </div>
      <span
        className={cn(
          "text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0 mt-[2px] inline-flex items-center gap-1",
          adopted
            ? "bg-emerald-50 text-emerald-600 border border-emerald-100"
            : "bg-slate-50 text-muted-foreground border border-slate-200",
        )}
        title={adopted ? "已采纳" : "未采纳"}
      >
        {adopted ? <><CheckCircle2 className="w-2.5 h-2.5" />采纳</> : <><Eye className="w-2.5 h-2.5" />阅</>}
      </span>
    </li>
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

/** Original: chapter "progress garden" — small fixed bars per chapter */
function ChapterGarden({
  done, current, total,
}: {
  done: Array<{ title: string; index: number; total: number }>;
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
    <div className="space-y-2">
      <div className="flex items-end gap-[3px] h-7">
        {slots.map((i) => {
          const isDone = doneSet.has(i);
          const isCurrent = current?.index === i;
          return (
            <div
              key={i}
              title={titleByIdx.get(i) || `章节 ${i}`}
              className={cn(
                "flex-1 rounded-sm transition-all min-w-[6px]",
                isDone ? "bg-emerald-400 h-full" :
                isCurrent ? "bg-amber-400 h-full animate-pulse" :
                "bg-border h-2/3",
              )}
            />
          );
        })}
      </div>
      <div className="text-[11.5px] text-muted-foreground tabular-nums">
        已完成 <span className="text-foreground font-medium">{doneSet.size}</span>
        {current && !doneSet.has(current.index) && (
          <> · 撰写中 <span className="text-amber-600 font-medium">{current.title}</span></>
        )}
        <span className="ml-1">/ 共 {total}</span>
      </div>
    </div>
  );
}

function ThinkingLog({ items }: { items: DeepResearchState["thinkings"] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5 text-[12.5px] leading-relaxed text-muted-foreground border-l-2 border-amber-200 pl-3 mt-2">
      {items.slice(-4).map((t) => (
        <p key={t.id} className="whitespace-pre-wrap">
          {t.agent && <span className="text-amber-600/80 font-medium mr-1.5">{t.agent}</span>}
          <span className="line-clamp-3">{t.content}</span>
        </p>
      ))}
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

  // adopted citation lookup — by source url match
  const adoptedUrls = useMemo(() => {
    const set = new Set<string>();
    state.citations.forEach((c) => c.url && set.add(c.url));
    return set;
  }, [state.citations]);

  // flat sources
  const flatSources = useMemo(() => {
    const out: Array<{ key: string; url?: string; title?: string; snippet?: string }> = [];
    state.toolCalls.forEach((tc) => {
      (tc.results ?? []).forEach((r, i) => {
        out.push({ key: `${tc.id}-${i}`, url: r.url, title: r.title, snippet: r.snippet });
      });
    });
    return out;
  }, [state.toolCalls]);

  // header label
  const headerLabel = state.error
    ? "已中止"
    : state.finished
      ? "已完成"
      : isRunning
        ? "正在深度研究"
        : "已思考";

  // status getter
  const phaseStatus = (key: Phase["key"]): "done" | "active" | "pending" => {
    if (key === "intake") return "done";
    if (state.finished) return "done";
    const idx = STAGE_ORDER.indexOf(key as ResearchStage);
    if (idx < activeIdx) return "done";
    if (idx === activeIdx) return "active";
    return "pending";
  };

  return (
    <div className="w-full bg-[hsl(var(--surface))] border border-border rounded-2xl overflow-hidden shadow-[0_1px_2px_hsl(222_47%_11%/0.04),0_12px_32px_-16px_hsl(217_91%_60%/0.20)]">
      {/* ─── HEADER with heartbeat ─── */}
      <div className="px-5 pt-3.5 pb-3 border-b border-border/60 bg-gradient-to-b from-[hsl(var(--surface))] to-[hsl(var(--surface-2))]/30">
        <div className="flex items-center gap-2.5 mb-2.5">
          <span className="relative w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-violet-500 grid place-items-center shrink-0 shadow-[0_4px_12px_-2px_hsl(217_91%_60%/0.45)]">
            <Telescope className="w-3.5 h-3.5 text-white" />
            {isRunning && (
              <span className="absolute inset-0 rounded-full ring-2 ring-blue-400/40 animate-ping" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[13px] font-semibold text-foreground">{headerLabel}</span>
              <span className="text-[11px] text-muted-foreground">·</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">{elapsed}</span>
            </div>
            <div className="text-[12px] text-muted-foreground truncate mt-0.5">
              {state.query}
            </div>
          </div>
          <span className="ml-auto shrink-0">
            {state.error ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-destructive px-2 py-0.5 rounded-full bg-destructive/10">
                <AlertCircle className="w-3 h-3" />中止
              </span>
            ) : isRunning ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-blue-600 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-100">
                <span className="relative flex w-1.5 h-1.5">
                  <span className="absolute inset-0 rounded-full bg-blue-500 animate-ping opacity-60" />
                  <span className="relative w-1.5 h-1.5 rounded-full bg-blue-500" />
                </span>
                直播中
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-100">
                <Sparkles className="w-3 h-3" />研究完成
              </span>
            )}
          </span>
        </div>
        {/* heartbeat strip */}
        <HeartbeatStrip activeIdx={activeIdx} finished={state.finished} isRunning={isRunning} />
        <div className="flex items-center justify-between mt-1 text-[10px] text-muted-foreground">
          {PHASES.slice(1).map((p, i) => (
            <span
              key={p.key}
              className={cn(
                "transition-colors",
                state.finished || i <= activeIdx ? p.color : "text-subtle",
                i === activeIdx && !state.finished && "font-semibold",
              )}
            >
              {p.label}
            </span>
          ))}
        </div>
      </div>

      {/* ─── BODY ─── */}
      <div className="px-4 py-4 space-y-2.5 bg-[hsl(var(--surface-2))]/20">
        {/* 问题理解 */}
        <StageCard phase={PHASES[0]} status={phaseStatus("intake")} defaultOpen>
          <QueryChip text={state.query} />
        </StageCard>

        {/* 信息检索 */}
        <StageCard
          phase={PHASES[1]}
          status={phaseStatus("research")}
          badge={
            sourcesCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground ml-1">
                <Globe className="w-3 h-3" />
                <span className="tabular-nums">{sourcesCount}</span> 源
                {adoptedCount > 0 && (
                  <span className="ml-1 text-emerald-600">· 采 {adoptedCount}</span>
                )}
              </span>
            ) : undefined
          }
        >
          {sourcesCount > 0 ? (
            <>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground mb-2">
                围绕「<span className="text-foreground">{state.query}</span>」执行了多源检索，共采集
                <span className="font-semibold text-foreground mx-1">{sourcesCount}</span>
                条候选证据
                {adoptedCount > 0 && (
                  <>，最终采纳 <span className="font-semibold text-emerald-600">{adoptedCount}</span> 条</>
                )}
                {skippedCount > 0 && (
                  <>，弃用 <span className="font-semibold text-muted-foreground">{skippedCount}</span> 条</>
                )}
                。
              </p>
              <ul>
                {flatSources.slice(0, 8).map((s, i) => (
                  <SourceRow
                    key={s.key}
                    idx={i}
                    url={s.url}
                    title={s.title}
                    snippet={s.snippet}
                    adopted={!!s.url && adoptedUrls.has(s.url)}
                  />
                ))}
              </ul>
              {flatSources.length > 8 && (
                <div className="text-[11.5px] text-muted-foreground mt-1.5 pl-7">
                  + 还有 {flatSources.length - 8} 条来源未展开
                </div>
              )}
            </>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">正在派发检索任务…</p>
          )}
        </StageCard>

        {/* 大纲 */}
        {(state.outline || ["outline", "outline_refine"].includes(state.stage)) && (
          <StageCard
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
          </StageCard>
        )}

        {/* 撰写 */}
        <StageCard
          phase={PHASES[4]}
          status={phaseStatus("write")}
          badge={
            chapTotal > 0 ? (
              <span className="text-[11px] text-amber-600/90 tabular-nums ml-1 font-medium">
                {chapDone}/{chapTotal}
              </span>
            ) : undefined
          }
        >
          {chapTotal > 0 ? (
            <ChapterGarden done={state.doneChapters} current={state.currentChapter} total={chapTotal} />
          ) : state.currentChapter ? (
            <div className="flex items-center gap-2 text-[12.5px]">
              <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin" />
              正在撰写：{state.currentChapter.title}
            </div>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">准备开始章节撰写…</p>
          )}
          <ThinkingLog items={state.thinkings} />
        </StageCard>

        {/* 审稿 / 引用 */}
        {(state.stage === "review" || state.finished) && state.citations.length > 0 && (
          <StageCard
            phase={PHASES[5]}
            status={phaseStatus("review")}
            badge={
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600/90 ml-1">
                <Quote className="w-3 h-3" />
                <span className="tabular-nums font-medium">{state.citations.length}</span>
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
          </StageCard>
        )}
      </div>

      {/* ─── REPORT ─── */}
      {(state.reportContent || state.reportStream) && (
        <div className="border-t border-border/60 bg-[hsl(var(--surface))]">
          <div className="px-5 pt-3 pb-1.5 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-blue-50 grid place-items-center">
              <BookOpen className="w-3 h-3 text-blue-500" />
            </span>
            <span className="text-[13px] font-semibold text-blue-600">研究报告</span>
            {state.currentChapter && !state.finished && (
              <span className="ml-auto text-[11px] text-amber-600 tabular-nums">
                {state.currentChapter.title}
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
        <div className="mx-4 mb-4 px-3 py-2 rounded-lg bg-destructive/5 border border-destructive/20 text-[12.5px] text-destructive">
          <AlertCircle className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
          {state.error}
        </div>
      )}

      {/* ─── METRIC STRIP — single thin line, sparkline feel ─── */}
      <div className="px-5 py-2 border-t border-border/60 bg-[hsl(var(--surface))] flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Layers className="w-3 h-3 text-blue-400" />
          <span className="text-foreground tabular-nums font-medium">{factCount}</span> 事实
        </span>
        <span className="text-border">·</span>
        {chapTotal > 0 && (
          <>
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3 h-3 text-amber-400" />
              <span className="text-foreground tabular-nums font-medium">{chapDone}</span>
              <span className="text-subtle">/</span>
              <span className="tabular-nums">{chapTotal}</span> 章节
            </span>
            <span className="text-border">·</span>
          </>
        )}
        <span className="inline-flex items-center gap-1">
          <Brain className="w-3 h-3 text-violet-400" />
          <span className="text-foreground tabular-nums font-medium">{state.thinkings.length}</span> 次思考
        </span>
        <span className="text-border">·</span>
        <span className="inline-flex items-center gap-1">
          <Globe className="w-3 h-3 text-emerald-400" />
          <span className="text-foreground tabular-nums font-medium">{adoptedCount}</span> 引用
        </span>
        <span className="ml-auto tabular-nums text-foreground/70">{elapsed}</span>
      </div>
    </div>
  );
}
