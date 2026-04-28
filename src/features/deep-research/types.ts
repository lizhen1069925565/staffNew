/**
 * 深度研究相关类型定义(从 src/data/mock.ts 抽离)
 *
 * mock.ts 中的 ChatMessage.deepResearch 字段引用本文件类型,
 * 详见 src/data/mock.ts 顶部 import。
 */

export type ResearchStage =
  | "research"
  | "outline"
  | "outline_refine"
  | "write"
  | "review"
  | "finished";

export interface ResearchSubtask {
  index: number;
  name: string;
  description?: string;
  state: "pending" | "in_progress" | "done" | string;
  expected_outcome?: string;
  outcome?: string;
}

export interface ResearchPlan {
  id: string;
  name: string;
  description?: string;
  state?: string;
  expected_outcome?: string;
  subtasks: ResearchSubtask[];
  progress?: { total: number; completed: number; current: number; percentage: number };
}

export interface ResearchOutlineNode {
  id?: string;
  title: string;
  node_type?: string;
  children?: ResearchOutlineNode[];
}

export interface ResearchCitation {
  id: string;
  source_type?: "fact" | "web_content" | string;
  source_id?: string;
  title?: string;
  source?: string;
  url?: string;
  content?: string;
  accessed_at?: string;
  confidence?: "high" | "medium" | "low" | string;
}

export interface ResearchToolResult {
  id: string;
  tool: string;
  query?: string;
  results?: Array<{ id?: string; title?: string; url?: string; snippet?: string }>;
  timestamp?: number;
}

export interface ResearchThinking {
  id: string;
  agent?: string;
  content: string;
  ts: number;
}

export interface ResearchTimelineEntry {
  id: string;
  ts: number;
  type:
    | "stage_changed"
    | "plan_update"
    | "thinking"
    | "tool_call"
    | "tool_result"
    | "outline_structure"
    | "chapter_start"
    | "chapter_done"
    | "stats_update"
    | "report_content"
    | "report_stream"
    | "finished"
    | "error";
  label: string;
  detail?: string;
  stage?: ResearchStage;
}

export interface ResearchStats {
  fact_count?: number;
  outline_node_count?: number;
  written_node_count?: number;
  review_rounds?: number;
  total_chapters?: number;
  written_count?: number;
}

export interface DeepResearchState {
  query: string;
  stage: ResearchStage | "pending";
  finished: boolean;
  error?: string;
  plan?: ResearchPlan;
  planHistory?: Partial<Record<ResearchStage, ResearchPlan[]>>;
  outline?: ResearchOutlineNode;
  outlineMarkdown?: string;
  stats?: ResearchStats;
  thinkings: ResearchThinking[];
  toolCalls: ResearchToolResult[];
  reportStream: string;
  reportContent?: string;
  citations: ResearchCitation[];
  timeline: ResearchTimelineEntry[];
  /** 当前正在写的章节 */
  currentChapter?: { title: string; index: number; total: number };
  /** 已完成章节列表 */
  doneChapters: Array<{ title: string; index: number; total: number }>;
  startedAt: number;
  finishedAt?: number;
}
