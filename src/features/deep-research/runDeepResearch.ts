/**
 * 深度研究主流程编排
 *
 * 从 src/pages/Index.tsx 抽离的核心逻辑:
 *   - 在会话中插入 user 消息和 assistant 占位消息
 *   - 调用 SSE / demo,逐事件累积深度研究状态
 *   - 处理 stage_changed / plan_update / tool_result / chapter_*
 *     / report_stream / report_content / finished / error 等事件
 *
 * Index.tsx 只需保留 1~2 行接入代码:
 *   const cancel = await runDeepResearch(query, { conv, setBusy, ... });
 */

import { toast } from "sonner";
import type { ChatMessage } from "@/data/mock";
import { deepResearchStream } from "./sse";
import { playDeepResearchDemo } from "./demo";
import { setActiveDeepResearchSessionId, requestDeepResearchTreeRefresh } from "./settings";
import type {
  DeepResearchState, ResearchStage, ResearchPlan, ResearchOutlineNode,
  ResearchCitation, ResearchToolResult, ResearchStats, ResearchTimelineEntry,
} from "./types";

export interface RunDeepResearchDeps {
  /** 会话操作:追加 / 更新消息 */
  conv: {
    appendMessage: (msg: ChatMessage) => void;
    updateMessage: (id: string, patch: Partial<ChatMessage>) => void;
  };
  /** 设置整体 busy 状态(影响输入框等 UI) */
  setBusy: (busy: boolean) => void;
  /** 用于让外部能 abort 当前流(传入一个可读写 ref) */
  abortRef: { current: AbortController | null };
  /** 是否走本地 demo(默认 false) */
  demo?: boolean;
  /** 透传给后端的会话 id */
  session_id?: string;
  /** 透传给后端的问题 id(每次提问唯一) */
  question_id?: string;
  /** 透传给后端的用户 id */
  user_id?: string;
}

export async function runDeepResearch(query: string, deps: RunDeepResearchDeps): Promise<void> {
  const { conv, setBusy, abortRef, demo = false, session_id, question_id, user_id } = deps;
  if (session_id) setActiveDeepResearchSessionId(session_id);
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const userMsg: ChatMessage = {
    id: `m-${Date.now()}`,
    role: "user",
    content: query,
    time,
  };
  conv.appendMessage(userMsg);

  const startedAt = Date.now();
  const initState: DeepResearchState = {
    query,
    stage: "pending",
    finished: false,
    thinkings: [],
    toolCalls: [],
    planHistory: {},
    reportStream: "",
    citations: [],
    timeline: [{
      id: `tl-${startedAt}`,
      ts: startedAt,
      type: "stage_changed",
      label: "已发起深度研究",
      detail: query,
    }],
    doneChapters: [],
    startedAt,
  };
  const assistantId = `m-${Date.now() + 1}`;
  const assistantMsg: ChatMessage = {
    id: assistantId,
    role: "assistant",
    content: "",
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    deepResearch: initState,
  };
  conv.appendMessage(assistantMsg);

  setBusy(true);

  // 本地累积 state，每次事件后整体写回 message,避免闭包
  const ref: { state: DeepResearchState } = { state: initState };
  const tlPush = (entry: Omit<ResearchTimelineEntry, "id" | "ts">) => {
    const e: ResearchTimelineEntry = {
      ...entry,
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
    };
    ref.state = { ...ref.state, timeline: [...ref.state.timeline, e] };
  };
  const flush = () => conv.updateMessage(assistantId, { deepResearch: { ...ref.state } });

  const abort = new AbortController();
  abortRef.current = abort;

  const handleEvent = (evt: { type: string; content: unknown }) => {
    const c = evt.content as Record<string, unknown> | string | undefined;
    switch (evt.type) {
      case "stage_changed": {
        const stage = ((c as Record<string, unknown>)?.stage as ResearchStage) ?? "research";
        ref.state = { ...ref.state, stage };
        tlPush({ type: "stage_changed", label: `进入「${({
          research: "研究检索", outline: "构建大纲", outline_refine: "打磨大纲",
          write: "撰写正文", review: "审稿校验", finished: "完成",
        } as Record<string, string>)[stage] ?? stage}」阶段`, stage });
        const planRaw = (c as Record<string, unknown>)?.plan as ResearchPlan | undefined;
        if (planRaw) {
          const planHistory = ref.state.planHistory ?? {};
          const stagePlans = planHistory[stage] ?? [];
          const planKey = (p: ResearchPlan) => p.id || p.name;
          const existingIdx = stagePlans.findIndex((p) => planKey(p) === planKey(planRaw));
          const nextStagePlans = existingIdx >= 0
            ? stagePlans.map((p, i) => (i === existingIdx ? planRaw : p))
            : [...stagePlans, planRaw];
          ref.state = {
            ...ref.state,
            plan: planRaw,
            planHistory: { ...planHistory, [stage]: nextStagePlans },
          };
        }
        break;
      }
      case "plan_update": {
        const plan = (c as Record<string, unknown>)?.plan as ResearchPlan | undefined;
        if (plan) {
          const currentStage = ref.state.stage !== "pending" ? ref.state.stage : "research";
          const planHistory = ref.state.planHistory ?? {};
          const stagePlans = planHistory[currentStage] ?? [];
          const planKey = (p: ResearchPlan) => p.id || p.name;
          const existingIdx = stagePlans.findIndex((p) => planKey(p) === planKey(plan));
          const nextStagePlans = existingIdx >= 0
            ? stagePlans.map((p, i) => (i === existingIdx ? plan : p))
            : [...stagePlans, plan];
          ref.state = {
            ...ref.state,
            plan,
            planHistory: { ...planHistory, [currentStage]: nextStagePlans },
          };
          tlPush({
            type: "plan_update",
            label: `计划进度 ${plan.progress?.completed ?? 0}/${plan.progress?.total ?? plan.subtasks?.length ?? 0}`,
            detail: plan.name,
          });
        }
        break;
      }
      case "thinking": {
        const text = (c as Record<string, unknown>)?.content as string | undefined;
        const agent = (c as Record<string, unknown>)?.agent as string | undefined;
        if (text) {
          const t = { id: `th-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, agent, content: text, ts: Date.now() };
          ref.state = { ...ref.state, thinkings: [...ref.state.thinkings, t] };
          tlPush({ type: "thinking", label: agent ? `${agent} 思考` : "模型思考", detail: text.slice(0, 80) });
        }
        break;
      }
      case "tool_call": {
        const tc = (c as Record<string, unknown>)?.tool_call as { tool?: string; query?: string } | undefined;
        if (tc) tlPush({ type: "tool_call", label: `调用 ${tc.tool ?? "工具"}`, detail: tc.query });
        break;
      }
      case "tool_result": {
        const cc = c as Record<string, unknown>;
        const tool = cc?.tool as string | undefined;
        const query = cc?.query as string | undefined;
        const results = cc?.results as Array<{ id?: string; title?: string; url?: string; snippet?: string }> | undefined;
        const ts = (cc?.timestamp as number | undefined) ?? Date.now();
        const entry: ResearchToolResult = {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          tool: tool ?? "search",
          query, results, timestamp: ts,
        };
        ref.state = { ...ref.state, toolCalls: [...ref.state.toolCalls, entry] };
        tlPush({ type: "tool_result", label: `${tool ?? "工具"} 返回 ${results?.length ?? 0} 条`, detail: query });
        break;
      }
      case "outline_structure": {
        const cc = c as Record<string, unknown>;
        const outline = cc?.outline as ResearchOutlineNode | undefined;
        const stats = cc?.stats as ResearchStats | undefined;
        if (outline) ref.state = { ...ref.state, outline };
        if (stats) ref.state = { ...ref.state, stats: { ...(ref.state.stats ?? {}), ...stats } };
        tlPush({ type: "outline_structure", label: "更新大纲结构", detail: outline?.title });
        break;
      }
      case "chapter_start": {
        const ch = (c as Record<string, unknown>)?.chapter as { title: string; index: number; total: number } | undefined;
        if (ch) {
          ref.state = { ...ref.state, currentChapter: ch };
          tlPush({ type: "chapter_start", label: `开始撰写 ${ch.index}/${ch.total}`, detail: ch.title });
        }
        break;
      }
      case "chapter_done": {
        const ch = (c as Record<string, unknown>)?.chapter as { title: string; index: number; total: number } | undefined;
        if (ch) {
          ref.state = {
            ...ref.state,
            doneChapters: [...ref.state.doneChapters, ch],
            currentChapter: undefined,
          };
          tlPush({ type: "chapter_done", label: `完成 ${ch.index}/${ch.total}`, detail: ch.title });
          requestDeepResearchTreeRefresh();
        }
        break;
      }
      case "stats_update": {
        const stats = (c as Record<string, unknown>)?.stats as ResearchStats | undefined;
        if (stats) ref.state = { ...ref.state, stats: { ...(ref.state.stats ?? {}), ...stats } };
        break;
      }
      case "report_stream": {
        const piece = typeof c === "string" ? c : ((c as Record<string, unknown>)?.report_content as string | undefined) ?? "";
        if (piece) {
          ref.state = { ...ref.state, reportStream: ref.state.reportStream + piece };
        }
        break;
      }
      case "report_content": {
        const cc = c as Record<string, unknown>;
        const rc = cc?.report_content as string | undefined;
        const cits = cc?.citations as ResearchCitation[] | undefined;
        if (rc) ref.state = { ...ref.state, reportContent: rc };
        if (cits) ref.state = { ...ref.state, citations: cits };
        tlPush({ type: "report_content", label: "推送报告快照", detail: `${cits?.length ?? 0} 条引用` });
        break;
      }
      case "finished": {
        const cc = c as Record<string, unknown>;
        const report = cc?.report as string | undefined;
        const cits = cc?.citations as ResearchCitation[] | undefined;
        const outlineMd = cc?.outline as string | undefined;
        const outlineJson = cc?.outline_json as { root?: ResearchOutlineNode } | undefined;
        const stats = cc?.statistics as ResearchStats | undefined;
        ref.state = {
          ...ref.state,
          stage: "finished",
          finished: true,
          finishedAt: Date.now(),
          ...(report ? { reportContent: report } : {}),
          ...(cits ? { citations: cits } : {}),
          ...(outlineMd ? { outlineMarkdown: outlineMd } : {}),
          ...(outlineJson?.root ? { outline: outlineJson.root } : {}),
          ...(stats ? { stats: { ...(ref.state.stats ?? {}), ...stats } } : {}),
        };
        tlPush({ type: "finished", label: "深度研究完成" });
        requestDeepResearchTreeRefresh();
        break;
      }
      case "error": {
        const err = (c as Record<string, unknown>)?.error as string | undefined;
        ref.state = { ...ref.state, error: err ?? "研究过程中发生异常" };
        tlPush({ type: "error", label: "发生错误", detail: err });
        break;
      }
    }
    flush();
  };

  const handleStreamEnd = () => {
    if (!ref.state.finished) {
      ref.state = { ...ref.state, finished: true, finishedAt: Date.now() };
      tlPush({ type: "finished", label: "流结束" });
    }
    flush();
  };

  const handleStreamError = (err: Error) => {
    ref.state = {
      ...ref.state,
      error: err.message,
      finished: true,
      finishedAt: Date.now(),
    };
    tlPush({ type: "error", label: "请求失败", detail: err.message });
    flush();
    toast.error("深度研究失败", { description: err.message });
  };

  try {
    if (demo) {
      await new Promise<void>((resolve) => {
        const cancel = playDeepResearchDemo(
          query,
          handleEvent,
          () => { handleStreamEnd(); resolve(); },
          1.5,
        );
        abort.signal.addEventListener("abort", () => { cancel(); resolve(); });
      });
    } else {
      await deepResearchStream(
        query,
        handleEvent,
        handleStreamEnd,
        handleStreamError,
        { signal: abort.signal, session_id, question_id, user_id },
      );
    }
  } finally {
    setBusy(false);
    abortRef.current = null;
  }
}
