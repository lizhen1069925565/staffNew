import { useState, useMemo } from "react";
import {
  Telescope, Compass, ListTree, PenLine, ShieldCheck, CheckCircle2,
  Search, Brain, FileSearch, BookOpen, Quote, ChevronDown, ChevronUp,
  Activity, Sparkles, Loader2, AlertCircle, ExternalLink, Clock,
  CircleDot, Layers, FileText,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import type {
  DeepResearchState, ResearchStage, ResearchTimelineEntry,
  ResearchOutlineNode, ResearchSubtask,
} from "@/data/mock";

/* ─── 阶段元数据 ─── */
const STAGE_META: Record<string, { label: string; Icon: typeof Telescope; color: string }> = {
  pending:        { label: "准备中",     Icon: Clock,        color: "text-muted-foreground" },
  research:       { label: "研究检索",   Icon: Telescope,    color: "text-cyan-500" },
  outline:        { label: "构建大纲",   Icon: Compass,      color: "text-violet-500" },
  outline_refine: { label: "打磨大纲",   Icon: ListTree,     color: "text-fuchsia-500" },
  write:          { label: "撰写正文",   Icon: PenLine,      color: "text-amber-500" },
  review:         { label: "审稿校验",   Icon: ShieldCheck,  color: "text-emerald-500" },
  finished:       { label: "研究完成",   Icon: CheckCircle2, color: "text-success" },
};

const STAGE_ORDER: ResearchStage[] = ["research", "outline", "outline_refine", "write", "review", "finished"];

/* ─── 时间线事件图标 ─── */
function timelineIcon(type: ResearchTimelineEntry["type"]) {
  switch (type) {
    case "stage_changed":     return Layers;
    case "plan_update":       return Compass;
    case "thinking":          return Brain;
    case "tool_call":         return Search;
    case "tool_result":       return FileSearch;
    case "outline_structure": return ListTree;
    case "chapter_start":     return PenLine;
    case "chapter_done":      return CheckCircle2;
    case "stats_update":      return Activity;
    case "report_content":    return BookOpen;
    case "report_stream":     return FileText;
    case "finished":          return Sparkles;
    case "error":             return AlertCircle;
    default:                  return CircleDot;
  }
}

function timelineColor(type: ResearchTimelineEntry["type"]) {
  switch (type) {
    case "stage_changed": return "text-primary";
    case "thinking":      return "text-amber-500";
    case "tool_call":
    case "tool_result":   return "text-cyan-500";
    case "plan_update":
    case "outline_structure": return "text-violet-500";
    case "chapter_start": return "text-warning";
    case "chapter_done":
    case "finished":      return "text-success";
    case "error":         return "text-destructive";
    default:              return "text-muted-foreground";
  }
}

function fmtTime(ts: number) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/* ─── 阶段进度条（科幻感） ─── */
function StageStrip({ stage, finished }: { stage: ResearchStage | "pending"; finished: boolean }) {
  const currentIdx = STAGE_ORDER.indexOf(stage as ResearchStage);
  return (
    <div className="relative px-3 pt-3 pb-2">
      {/* 背景连线 */}
      <div className="absolute left-3 right-3 top-[26px] h-px bg-gradient-to-r from-transparent via-border to-transparent" />
      <div className="relative flex items-center justify-between">
        {STAGE_ORDER.slice(0, 5).map((s, i) => {
          const meta = STAGE_META[s];
          const Icon = meta.Icon;
          const reached = currentIdx >= i || finished;
          const active = currentIdx === i && !finished;
          return (
            <div key={s} className="flex flex-col items-center gap-1 z-10">
              <div className={cn(
                "w-7 h-7 rounded-full grid place-items-center border-2 transition-all duration-500",
                reached
                  ? "border-primary bg-primary/15 shadow-[0_0_12px_-2px_hsl(var(--primary)/0.6)]"
                  : "border-border bg-background",
                active && "animate-pulse",
              )}>
                <Icon className={cn("w-3.5 h-3.5", reached ? meta.color : "text-subtle")} />
              </div>
              <span className={cn(
                "text-[10px] font-medium tracking-wide",
                reached ? "text-foreground" : "text-subtle",
              )}>
                {meta.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── 折叠卡片 ─── */
function Section({
  title, icon: Icon, count, defaultOpen = false, accent = "primary", children,
}: {
  title: string;
  icon: typeof Telescope;
  count?: number;
  defaultOpen?: boolean;
  accent?: "primary" | "ai" | "amber" | "cyan" | "violet" | "emerald";
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const accentMap: Record<string, string> = {
    primary: "text-primary",
    ai: "text-ai",
    amber: "text-amber-500",
    cyan: "text-cyan-500",
    violet: "text-violet-500",
    emerald: "text-emerald-500",
  };
  return (
    <div className="rounded-lg border border-border bg-background/60 backdrop-blur-sm overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[hsl(var(--surface-2))]/60 transition-colors"
      >
        <Icon className={cn("w-3.5 h-3.5", accentMap[accent])} />
        <span className="text-xs font-semibold tracking-wide">{title}</span>
        {count != null && (
          <span className={cn(
            "text-[10px] px-1.5 py-0.5 rounded-full font-medium tabular-nums",
            "bg-[hsl(var(--surface-2))] text-muted-foreground",
          )}>
            {count}
          </span>
        )}
        <div className="flex-1" />
        {open ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
      </button>
      {open && (
        <div className="px-3 pb-3 pt-1 border-t border-border/60 animate-in fade-in slide-in-from-top-1 duration-200">
          {children}
        </div>
      )}
    </div>
  );
}

/* ─── 计划与子任务 ─── */
function PlanCard({ plan }: { plan: NonNullable<DeepResearchState["plan"]> }) {
  const pct = plan.progress?.percentage ?? 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-foreground truncate">{plan.name}</span>
        <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
          {plan.progress?.completed ?? 0}/{plan.progress?.total ?? plan.subtasks.length}
        </span>
      </div>
      <div className="relative h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-primary to-ai transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
        {pct > 0 && pct < 100 && (
          <div className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-shimmer" style={{ marginLeft: `${Math.max(0, pct - 30)}%` }} />
        )}
      </div>
      <ul className="space-y-1 mt-2">
        {plan.subtasks.map((st) => <SubtaskRow key={st.index} st={st} />)}
      </ul>
    </div>
  );
}

function SubtaskRow({ st }: { st: ResearchSubtask }) {
  const isDone = st.state === "done";
  const isRunning = st.state === "in_progress";
  return (
    <li className="flex items-start gap-2 text-[11px] leading-relaxed">
      <span className="mt-0.5 shrink-0">
        {isDone ? <CheckCircle2 className="w-3 h-3 text-success" />
          : isRunning ? <Loader2 className="w-3 h-3 text-primary animate-spin" />
          : <CircleDot className="w-3 h-3 text-subtle" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn("font-medium truncate", isDone ? "text-muted-foreground line-through" : "text-foreground")}>
          {st.name}
        </div>
        {st.outcome && <div className="text-muted-foreground truncate">→ {st.outcome}</div>}
      </div>
    </li>
  );
}

/* ─── 大纲树 ─── */
function OutlineTree({ node, depth = 0 }: { node: ResearchOutlineNode; depth?: number }) {
  return (
    <div>
      <div
        className="text-[11px] flex items-center gap-1.5 py-0.5"
        style={{ paddingLeft: depth * 12 }}
      >
        <span className={cn(
          "w-1 h-1 rounded-full shrink-0",
          depth === 0 ? "bg-primary" : "bg-muted-foreground/50",
        )} />
        <span className={cn(depth === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
          {node.title}
        </span>
      </div>
      {node.children?.map((c, i) => (
        <OutlineTree key={`${depth}-${i}`} node={c} depth={depth + 1} />
      ))}
    </div>
  );
}

/* ─── 主组件 ─── */
export function DeepResearchView({ state }: { state: DeepResearchState }) {
  const stageMeta = STAGE_META[state.stage] ?? STAGE_META.pending;
  const StageIcon = stageMeta.Icon;
  const isRunning = !state.finished && !state.error;

  const elapsed = useMemo(() => {
    const end = state.finishedAt ?? Date.now();
    const sec = Math.max(0, Math.floor((end - state.startedAt) / 1000));
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  }, [state.finishedAt, state.startedAt]);

  return (
    <div className="w-full rounded-xl border border-border bg-gradient-to-br from-background via-background to-[hsl(var(--surface-2))]/40 shadow-soft overflow-hidden">
      {/* 顶部 hero */}
      <div className="relative px-4 pt-3 pb-2 border-b border-border bg-gradient-to-r from-primary/5 via-ai/5 to-transparent">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-primary to-ai grid place-items-center text-white shadow-soft">
            <Telescope className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-medium tracking-widest uppercase text-primary/80">Deep Research</div>
            <div className="text-sm font-semibold truncate">{state.query}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isRunning ? (
              <span className="flex items-center gap-1 text-[10px] text-primary">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                进行中
              </span>
            ) : state.error ? (
              <span className="flex items-center gap-1 text-[10px] text-destructive">
                <AlertCircle className="w-3 h-3" /> 失败
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] text-success">
                <CheckCircle2 className="w-3 h-3" /> 已完成
              </span>
            )}
            <span className="text-[10px] text-subtle tabular-nums ml-1">{elapsed}</span>
          </div>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
          <StageIcon className={cn("w-3 h-3", stageMeta.color, isRunning && "animate-pulse")} />
          <span className={cn("font-medium", stageMeta.color)}>{stageMeta.label}</span>
          {state.stats && (
            <span className="text-subtle">
              · 事实 <span className="text-foreground tabular-nums">{state.stats.fact_count ?? 0}</span>
              {state.stats.total_chapters != null && (
                <> · 章节 <span className="text-foreground tabular-nums">{state.stats.written_count ?? 0}/{state.stats.total_chapters}</span></>
              )}
            </span>
          )}
        </div>
      </div>

      {/* 阶段进度条 */}
      <StageStrip stage={state.stage} finished={state.finished} />

      {/* 错误 */}
      {state.error && (
        <div className="mx-3 mb-3 px-3 py-2 rounded-md bg-destructive/10 border border-destructive/30 text-xs text-destructive">
          {state.error}
        </div>
      )}

      {/* 内容区 */}
      <div className="px-3 pb-3 space-y-2">
        {/* 当前章节进度 */}
        {state.currentChapter && !state.finished && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs flex items-center gap-2">
            <PenLine className="w-3.5 h-3.5 text-amber-500 animate-pulse shrink-0" />
            <span className="font-medium text-foreground truncate">{state.currentChapter.title}</span>
            <span className="ml-auto text-[10px] text-muted-foreground tabular-nums shrink-0">
              {state.currentChapter.index}/{state.currentChapter.total}
            </span>
          </div>
        )}

        {/* 计划 */}
        {state.plan && (
          <Section
            title="研究计划"
            icon={Compass}
            count={state.plan.subtasks.length}
            accent="violet"
            defaultOpen={isRunning}
          >
            <PlanCard plan={state.plan} />
          </Section>
        )}

        {/* 思考 */}
        {state.thinkings.length > 0 && (
          <Section
            title="模型思考"
            icon={Brain}
            count={state.thinkings.length}
            accent="amber"
          >
            <div className="space-y-1.5 max-h-64 overflow-y-auto scrollbar-thin">
              {state.thinkings.slice(-12).map((t) => (
                <div key={t.id} className="text-[11px] leading-relaxed px-2 py-1.5 rounded bg-amber-500/5 border-l-2 border-amber-500/40">
                  {t.agent && <div className="text-[9px] uppercase tracking-wide text-amber-600/80 font-semibold mb-0.5">{t.agent}</div>}
                  <div className="text-muted-foreground whitespace-pre-wrap line-clamp-6">{t.content}</div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* 检索 */}
        {state.toolCalls.length > 0 && (
          <Section
            title="知识检索"
            icon={Search}
            count={state.toolCalls.reduce((n, t) => n + (t.results?.length ?? 0), 0)}
            accent="cyan"
          >
            <div className="space-y-2 max-h-72 overflow-y-auto scrollbar-thin">
              {state.toolCalls.slice(-8).map((tc) => (
                <div key={tc.id} className="rounded-md border border-cyan-500/20 bg-cyan-500/5 p-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-medium text-cyan-700 dark:text-cyan-400">
                    <Search className="w-3 h-3" />
                    <span className="truncate">{tc.tool}: "{tc.query}"</span>
                    <span className="ml-auto text-cyan-600/60 tabular-nums shrink-0">{tc.results?.length ?? 0} 条</span>
                  </div>
                  {tc.results && tc.results.length > 0 && (
                    <ul className="mt-1.5 space-y-1">
                      {tc.results.slice(0, 5).map((r, i) => (
                        <li key={r.id ?? i} className="text-[11px] leading-snug">
                          {r.url ? (
                            <a href={r.url} target="_blank" rel="noreferrer" className="text-foreground hover:text-primary inline-flex items-center gap-1 font-medium">
                              {r.title || r.url}
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          ) : (
                            <span className="text-foreground font-medium">{r.title}</span>
                          )}
                          {r.snippet && <div className="text-muted-foreground line-clamp-2">{r.snippet}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* 大纲 */}
        {state.outline && (
          <Section
            title="研究大纲"
            icon={ListTree}
            accent="violet"
            defaultOpen={state.stage === "outline" || state.stage === "outline_refine"}
          >
            <div className="max-h-64 overflow-y-auto scrollbar-thin">
              <OutlineTree node={state.outline} />
            </div>
          </Section>
        )}

        {/* 报告流式预览 */}
        {(state.reportContent || state.reportStream) && (
          <Section
            title="研究报告"
            icon={BookOpen}
            accent="primary"
            defaultOpen={state.finished || state.stage === "write"}
          >
            <div className="doc-prose !text-[12.5px] max-h-96 overflow-y-auto scrollbar-thin pr-1">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {state.reportContent || state.reportStream}
              </ReactMarkdown>
              {isRunning && state.stage === "write" && (
                <span className="inline-block w-1.5 h-3.5 align-middle bg-primary/70 rounded-sm ml-0.5 animate-pulse" />
              )}
            </div>
          </Section>
        )}

        {/* 引用 */}
        {state.citations.length > 0 && (
          <Section
            title="参考文献"
            icon={Quote}
            count={state.citations.length}
            accent="emerald"
          >
            <ol className="space-y-1.5 max-h-64 overflow-y-auto scrollbar-thin">
              {state.citations.map((c) => (
                <li key={c.id} className="text-[11px] leading-snug flex gap-1.5">
                  <span className="shrink-0 w-5 h-5 grid place-items-center rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold tabular-nums">
                    {c.id}
                  </span>
                  <div className="min-w-0 flex-1">
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noreferrer" className="font-medium text-foreground hover:text-primary inline-flex items-center gap-1">
                        {c.title || c.url}
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    ) : (
                      <span className="font-medium text-foreground">{c.title || c.source_id}</span>
                    )}
                    {c.source && <span className="text-muted-foreground"> · {c.source}</span>}
                    {c.confidence && (
                      <span className={cn(
                        "ml-1 text-[9px] px-1 rounded uppercase tracking-wide",
                        c.confidence === "high" ? "bg-success/15 text-success" :
                        c.confidence === "low" ? "bg-warning/15 text-warning" :
                        "bg-muted text-muted-foreground",
                      )}>
                        {c.confidence}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {/* 时间线（始终展示） */}
        <Section
          title="研究时间线"
          icon={Activity}
          count={state.timeline.length}
          accent="ai"
          defaultOpen={state.timeline.length < 8}
        >
          <Timeline entries={state.timeline} />
        </Section>
      </div>
    </div>
  );
}

/* ─── 时间线 ─── */
function Timeline({ entries }: { entries: ResearchTimelineEntry[] }) {
  if (entries.length === 0) {
    return <div className="text-[11px] text-muted-foreground py-2 text-center">尚无事件</div>;
  }
  return (
    <div className="relative max-h-80 overflow-y-auto scrollbar-thin pl-1">
      {/* 竖线 */}
      <div className="absolute left-[10px] top-1 bottom-1 w-px bg-gradient-to-b from-primary/40 via-border to-transparent" />
      <ul className="space-y-1.5">
        {entries.map((e) => {
          const Icon = timelineIcon(e.type);
          const color = timelineColor(e.type);
          return (
            <li key={e.id} className="relative flex items-start gap-2 pl-5">
              <span className={cn(
                "absolute left-0 top-0.5 w-[18px] h-[18px] rounded-full border-2 border-background grid place-items-center bg-background",
              )}>
                <Icon className={cn("w-3 h-3", color)} />
              </span>
              <div className="min-w-0 flex-1 pt-0">
                <div className="flex items-baseline gap-1.5">
                  <span className={cn("text-[11px] font-medium", color)}>{e.label}</span>
                  <span className="text-[9px] text-subtle tabular-nums shrink-0 ml-auto">{fmtTime(e.ts)}</span>
                </div>
                {e.detail && (
                  <div className="text-[10.5px] text-muted-foreground line-clamp-2 leading-snug">{e.detail}</div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
