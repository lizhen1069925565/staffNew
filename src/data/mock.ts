export type DocStatus = "saved" | "unsaved" | "generating";

export interface DocNode {
  id: string;
  name: string;
  type: "folder" | "doc";
  /** Optional: when set to "file", the node is a binary preview-only asset */
  kind?: "markdown" | "file";
  /** MIME-ish hint for file kind nodes */
  fileKind?: "pdf" | "image" | "docx" | "doc" | "code" | "text" | "file";
  /** Data URL (or blob URL) for binary preview */
  dataUrl?: string;
  emoji?: string;
  status?: DocStatus;
  content?: string;
  children?: DocNode[];
  tags?: string[];
  updatedAt?: string;
  /** 本地文件绝对路径（从后端加载时填充） */
  localPath?: string;
  /** 工作区相对路径（从后端工作区加载时填充） */
  workspacePath?: string;
}

export interface QuestStep {
  label: string;
  state: "done" | "running" | "pending";
}

export interface Quest {
  id: string;
  title: string;
  type: "generate" | "rewrite" | "translate" | "summarize" | "style";
  status: "running" | "review" | "done";
  progress: number;
  total: number;
  startedAt: string;
  steps: QuestStep[];
}

export interface ChatAttachment {
  name: string;
  /** 文本内容（文本类文件） */
  content?: string;
  /** base64 data URL（图片等二进制文件） */
  dataUrl?: string;
  /** MIME 类型 */
  mimeType?: string;
  /** 文件大小（字节） */
  size?: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool" | "thinking";
  content: string;
  contextDocs?: string[];
  citations?: Citation[];
  attachments?: ChatAttachment[];
  time: string;
  /** 深度研究：本消息是深度研究产物，承载完整 SSE 事件状态 */
  deepResearch?: DeepResearchState;
}

/* ─── 深度研究类型已抽离到 src/features/deep-research/types.ts ─── */
export type {
  ResearchStage,
  ResearchSubtask,
  ResearchPlan,
  ResearchOutlineNode,
  ResearchCitation,
  ResearchToolResult,
  ResearchThinking,
  ResearchTimelineEntry,
  ResearchStats,
  DeepResearchState,
} from "@/features/deep-research/types";
import type { DeepResearchState } from "@/features/deep-research/types";

export interface Citation {
  id: string;
  docId?: string;
  docName: string;
  text: string;
  page?: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  /** 来源平台：quill 本地 | wechat | cli | telegram | discord 等 */
  platform?: string;
  /** 如果是 Hermes 远程会话，存储其 session id */
  hermesSessionId?: string;
}

export interface Template {
  id: string;
  name: string;
  emoji: string;
  description: string;
  body: string;
}


export const initialQuests: Quest[] = [];



export const knowledgeGroups = [
  {
    id: "g-product",
    name: "产品",
    color: "primary",
    docs: ["PRD · Quill v1.0", "Roadmap", "竞品对比 · 2025"],
  },
  {
    id: "g-eng",
    name: "工程",
    color: "ai",
    docs: ["架构设计", "API · /quests", "数据库 Schema"],
  },
  {
    id: "g-mkt",
    name: "市场",
    color: "success",
    docs: ["发布博客 · 草稿", "FAQ", "Pricing 页文案"],
  },
  {
    id: "g-meet",
    name: "会议",
    color: "warning",
    docs: ["2025-W42 · 周会", "Q4 OKR Review"],
  },
];