export type DocStatus = "saved" | "unsaved" | "generating";

export interface DocNode {
  id: string;
  name: string;
  type: "folder" | "doc";
  /** Optional: when set to "file", the node is a binary preview-only asset */
  kind?: "markdown" | "file";
  /** MIME-ish hint for file kind nodes */
  fileKind?: "pdf" | "image" | "docx" | "doc" | "xlsx" | "pptx" | "code" | "text" | "file";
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
  /** 思考过程（DeepSeek R1 / OpenAI o1 等模型的推理输出） */
  reasoning?: string;
  contextDocs?: string[];
  citations?: Citation[];
  attachments?: ChatAttachment[];
  /** 该消息引用的工作区文件路径（由 @ 引用或自动引用产生） */
  referencedDocs?: string[];
  /** 深度研究状态(由 features/deep-research 注入) */
  deepResearch?: import("@/features/deep-research").DeepResearchState;
  /** hermes.tool.process 工具调用 JSON 数组（嵌入助手回复中展示） */
  toolProcesses?: string[];
  /** tool process 在 content 中的文本偏移量（与 toolProcesses 一一对应） */
  toolProcessOffsets?: number[];
  /** 流式渲染顺序（保存 SSE 到达次序，历史消息按此渲染而非强制 reasoning 顶置） */
  streamItems?: Array<{ type: string; content: string }>;
  time: string;
}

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
  /** 来源平台：V-Staffl 本地 | wechat | cli | telegram | discord 等 */
  platform?: string;
  /** 如果是 Hermes 远程会话，存储其 session id */
  hermesSessionId?: string;
  /** 当前会话的引用文件列表（与会话绑定） */
  referencedDocs?: string[];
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
    docs: ["PRD · V-Staffl v1.0", "Roadmap", "竞品对比 · 2025"],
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