import React, { useState, useRef, useEffect, useLayoutEffect, memo, useCallback } from "react";
import { Sparkles, Send, Paperclip, AtSign, ChevronDown, ChevronUp, MessageCircle, Copy, Check, X, Plus, History, Quote, SlidersHorizontal, Zap, Eye, FileText, Image as ImageIcon, Square, Settings, Wand2, Loader2, Pencil, RotateCw, ThumbsUp, ThumbsDown, Brain, Smartphone, QrCode, Trash2, Terminal as TerminalIcon, Telescope, User, Save, FolderOpen, Wrench, CheckCircle2, XCircle, Clock, Shield, AlertTriangle, ChevronsUpDown } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { getCurrentUser, readWorkspaceFile, createSkill, wechatLoginStart, wechatLoginStatus, wechatLoginSSEUrl, wechatLoginCancel } from "@/lib/api";
import { useWechatHealth } from "@/hooks/useWechatHealth";
import type { OpenTab } from "./EditorTabs";
import type { Skill } from "@/lib/agentConfig";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { DeepResearchView } from "@/features/deep-research";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { WechatPanel } from "./WechatPanel";
import { ClarifyInlineCard } from "@/features/hermes-clarify/ClarifyCard";
import type { ChatMessage, ChatAttachment, Citation, Conversation, DocNode } from "@/data/mock";
import { ConversationList } from "./ConversationList";
import { CitationStack } from "./CitationStack";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

/* ─── 辅助：File 读取为 data URL ─── */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ─── 辅助：检测 AI 是否表达了生成 skill 的意图 ─── */
function detectSkillIntent(text: string): boolean {
  const intentPatterns = [
    /帮[你您]?写[了出个]*[了一个个]*\s*(?:skill|技能)/i,
    /帮[你您]?生[成成了]*[了一个个]*\s*(?:skill|技能)/i,
    /为[你您]?写[了出个]*[了一个个]*\s*(?:skill|技能)/i,
    /为[你您]?生[成成了]*[了一个个]*\s*(?:skill|技能)/i,
    /给[你您]?写[了出个]*[了一个个]*\s*(?:skill|技能)/i,
    /给[你您]?生[成成了]*[了一个个]*\s*(?:skill|技能)/i,
    /这[个是]*\s*(?:skill|技能)[是为给]?[你您]?/i,
    /以下[是这个]*\s*(?:skill|技能)/i,
    /(?:skill|技能)\s*已?[生成写成创建]*[好了]*[完了]*/i,
    /(?:skill|技能)\s*(?:定义|内容|说明|描述)/i,
    /(?:创建|新建|新增)[了出个]*[了一个个]*\s*(?:skill|技能)/i,
    /(?:这是|以下是)[我为给]?[你您]?[创建生成写]*[了]*\s*(?:skill|技能)/i,
  ];
  return intentPatterns.some((p) => p.test(text));
}

/* ─── 辅助：从消息内容中提取 SKILL.md ─── */
function extractSkillMd(text: string): { frontmatter: Record<string, string>; body: string; raw: string } | null {
  let source = text;

  // 1. 如果 AI 把 SKILL.md 包在 markdown code block 里，先提取 code block 内容
  //    支持 ```markdown、```yaml、``` 等标记
  const codeBlockPattern = new RegExp("```(?:markdown|yaml|md)?\\n([\\s\\S]*?)```");
  const codeBlockMatch = text.match(codeBlockPattern);
  if (codeBlockMatch) {
    source = codeBlockMatch[1];
  }

  // 2. 匹配 frontmatter：---
  //    key: value
  //    ---
  const fmPattern = new RegExp("(?:^|\\n)\\s*---\\s*\\n([\\s\\S]*?)\\n\\s*---\\s*(?:\\n|$)");
  const fmMatch = source.match(fmPattern);
  if (!fmMatch) return null;

  const rawFrontmatter = fmMatch[1].trim();
  const bodyStart = source.indexOf(fmMatch[0]) + fmMatch[0].length;
  const body = source.slice(bodyStart).trim();
  const raw = fmMatch[0].trim() + "\n\n" + body;

  const frontmatter: Record<string, string> = {};
  for (const line of rawFrontmatter.split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key && value) frontmatter[key] = value;
    }
  }
  // 支持 name、title、skill_name 等字段作为 skill 名称
  const name = frontmatter.name || frontmatter.title || frontmatter.skill_name;
  if (!name) return null;
  if (!frontmatter.name) frontmatter.name = name;
  return { frontmatter, body, raw };
}

/* ─── 辅助：从消息内容中提取代码块 ─── */
function extractCodeBlocks(text: string): { language: string; code: string }[] {
  const blocks: { language: string; code: string }[] = [];
  const re = /```(\w*)\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    blocks.push({ language: m[1] || "", code: m[2].trim() });
  }
  return blocks;
}

/** 流式渲染条目（按 SSE 到达顺序） */
export interface StreamItem {
  type: "reasoning" | "tool" | "content" | "clarify";
  content: string;
  /** SSE 事件携带的时间戳（毫秒），用于最终排序 */
  ts?: number;
}

/** ★ Hermes todo 工具返回的任务列表数据 */
export interface TodoData {
  todos: Array<{
    id: string;
    content: string;
    status: "pending" | "in_progress" | "completed" | "cancelled";
  }>;
  summary: {
    total: number;
    pending: number;
    in_progress: number;
    completed: number;
    cancelled: number;
  };
}

interface Props {
  messages: ChatMessage[];
  activeDoc: string;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  onDeleteMultipleConversations?: (ids: string[]) => void;
  citations: Citation[];
  onRemoveCitation: (id: string) => void;
  onClearCitations: () => void;
  /** 点击引用跳转到对应文档 */
  onNavigateCitation?: (docId?: string, docName?: string) => void;
  onSend: (text: string, attachments?: ChatAttachment[], referencedDocs?: string[], selectedSkillIds?: string[]) => void;
  onApplyToDoc: (snippet: string) => void;
  onClose?: () => void;
  onOpenAgentConfig?: () => void;
  activeAgentName?: string;
  hermesConnected?: boolean;
  agentBusy?: boolean;
  /** 流式输出内容，非 null 时表示正在流式输出 */
  streamingContent?: string | null;
  /** 流式推理内容 */
  streamingReasoning?: string | null;
  /** 流式工具调用（JSON 字符串数组，实时渲染） */
  streamingToolProcesses?: string[];
  /** ★ 流式条目（按到达顺序），替代分类渲染 */
  streamItems?: StreamItem[];
  /** 点击终止按钮 */
  onStop?: () => void;
  /** 重新生成某条 assistant 回复 */
  onRegenerate?: (assistantMsgId: string) => void;
  /** 编辑某条 user 消息：返回原文本，调用方负责删除该消息及之后内容 */
  onEditUserMessage?: (userMsgId: string) => string | null;
  /** 微信绑定成功后回调 */
  onWechatBound?: () => void;
  /** 已打开的文件标签页 */
  openTabs?: OpenTab[];
  /** 工作区文件树（用于读取文件内容） */
  tree?: DocNode[];
  /** 外部注入的引用文件路径（如从文件树右键引用） */
  extraReferences?: string[];
  /** 当前打开的文件路径（自动引用） */
  activeDocPath?: string;
  /** 当前会话 ID（用于切换会话时恢复引用） */
  conversationId?: string;
  /** 当前会话持久化的引用文件列表 */
  conversationReferencedDocs?: string[];
  /** 引用文件变化时回调，保存到会话 */
  onReferencedDocsChange?: (docs: string[]) => void;
  /** 删除引用时回调，同步清理外部注入状态 */
  onRemoveExtraReference?: (path: string) => void;
  /** 触发深度研究(features/deep-research 注入) */
  onDeepResearch?: (text: string) => void;
  /** Skill 创建/修改后刷新列表 */
  onRefreshSkills?: () => void;
  /** 当前已有的 skill 列表（用于保存时去重判断） */
  skills?: Skill[];
  /** 保存内容到当前工作区 */
  onSaveToWorkspace?: (filename: string, content: string) => Promise<void>;
  /** 当前工作区名称 */
  currentWs?: string;
  /** 可用模型列表（含 Hermes 内置 + 自定义） */
  availableModels?: { value: string; label: string }[];
  /** 当前选中的模型 ID */
  selectedModelId?: string;
  /** 切换模型 */
  onModelChange?: (modelId: string) => void;
  /** Hermes clarify 澄清请求（内联渲染） */
  clarifyRequest?: { clarify_id: string; session_key?: string; question: string; choices: string[] | null } | null;
  /** 已提交的答案（置灰保留卡片） */
  clarifySubmitted?: string | null;
  /** 提交 clarify 答案 */
  onSubmitClarify?: (answer: string) => Promise<void> | void;
  /** ★ Hermes todo 任务列表（会话级别，渲染在输入框上方） */
  todoData?: TodoData | null;
}

function findDocInTree(nodes: DocNode[], id: string): DocNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      const found = findDocInTree(n.children, id);
      if (found) return found;
    }
  }
  return undefined;
}

// ★ Markdown 渲染通用配置：所有链接新窗口打开
const markdownComponents = {
  a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  ),
};

/* ─── Todo 任务列表面板 ─── */
function TodoPanel({ data }: { data?: TodoData | null }) {
  const [expanded, setExpanded] = useState(false);

  if (!data || !data.todos || data.todos.length === 0) return null;

  const { todos, summary } = data;
  const doneCount = summary.completed + summary.cancelled;

  const statusIcon = (status: string) => {
    switch (status) {
      case "completed":
        return <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />;
      case "in_progress":
        return <Loader2 className="w-4 h-4 text-blue-500 animate-spin shrink-0" />;
      case "cancelled":
        return <XCircle className="w-4 h-4 text-muted-foreground/40 shrink-0" />;
      default:
        return <div className="w-4 h-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />;
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case "completed": return "已完成";
      case "in_progress": return "进行中";
      case "cancelled": return "已取消";
      default: return "待处理";
    }
  };

  return (
    <div className="rounded-lg border border-border bg-[hsl(var(--surface-2))] overflow-hidden animate-in fade-in slide-in-from-top-1 duration-200">
      {/* 摘要栏 — 始终可见，点击切换 */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-[hsl(var(--surface-1))] transition-colors"
        title={expanded ? "收起任务列表" : "展开任务列表"}
      >
        <span className="text-sm">📋</span>
        <span className="font-medium">任务列表</span>
        <span className="text-muted-foreground">
          {doneCount}/{summary.total}
        </span>
        {/* 进度条 */}
        <div className="flex-1 mx-2">
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-green-500 transition-all duration-500"
              style={{ width: `${summary.total > 0 ? (doneCount / summary.total) * 100 : 0}%` }}
            />
          </div>
        </div>
        {expanded
          ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        }
      </button>

      {/* 展开列表 */}
      {expanded && (
        <div className="border-t border-border px-3 py-2 space-y-1 max-h-[220px] overflow-y-auto">
          {todos.map((item) => (
            <div
              key={item.id}
              className={cn(
                "flex items-center gap-2.5 text-xs py-1.5 px-1 rounded hover:bg-[hsl(var(--surface-1))] transition-colors",
                item.status === "cancelled" && "opacity-50"
              )}
            >
              {statusIcon(item.status)}
              <span
                className={cn(
                  "flex-1",
                  item.status === "completed" && "text-green-700 line-through",
                  item.status === "cancelled" && "line-through",
                  item.status === "in_progress" && "font-semibold"
                )}
              >
                {item.content}
              </span>
              <span className={cn(
                "text-[10px] shrink-0",
                item.status === "completed" && "text-green-500",
                item.status === "in_progress" && "text-blue-500",
                item.status === "cancelled" && "text-muted-foreground/40",
                item.status === "pending" && "text-muted-foreground"
              )}>
                {statusLabel(item.status)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AIPanel(props: Props) {
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [previewAttach, setPreviewAttach] = useState<ChatAttachment | null>(null);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  // 单一数据源：引用文件完全由父组件通过 props 控制，AIPanel 不维护本地缓存
  const referencedDocs = props.conversationReferencedDocs ?? [];
  const processedExtraCount = useRef(0);
  // 切换会话时重置 extraReferences 处理计数，避免跨会话污染
  useEffect(() => {
    processedExtraCount.current = 0;
  }, [props.conversationId]);
  // 处理外部注入的引用（如文件树右键引用）
  useEffect(() => {
    const extras = props.extraReferences ?? [];
    if (extras.length < processedExtraCount.current) {
      processedExtraCount.current = extras.length;
    }
    if (extras.length > processedExtraCount.current) {
      const newRefs = extras.slice(processedExtraCount.current);
      const toAdd = newRefs.filter((ref) => !referencedDocs.includes(ref));
      if (toAdd.length > 0 && props.onReferencedDocsChange) {
        props.onReferencedDocsChange([...referencedDocs, ...toAdd]);
      }
      processedExtraCount.current = extras.length;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.extraReferences]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hermesConnected = props.hermesConnected ?? true;
  const busy = props.agentBusy ?? false;
  const [polishing, setPolishing] = useState(false);
  // P1：阶段化思考文案
  const [thinkSeconds, setThinkSeconds] = useState(0);
  // P9：智能跟随滚动
  const [autoFollow, setAutoFollow] = useState(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);
  // ★ 微信扫码状态
  const [wechatScanLoading, setWechatScanLoading] = useState(false);
  // ★ 微信连接健康状态（按需轮询：扫码成功后启动，断开后自动停止）
  const { wechatHealthState, setUnboundCheck, startPolling, stopPolling } = useWechatHealth(props.onWechatBound);
  const isUnboundRef = useRef(false);

  // ★ 微信扫码登录状态（新 REST API）
  const [wechatSessionId, setWechatSessionId] = useState("");
  const [wechatQrImg, setWechatQrImg] = useState("");
  const [wechatScanStatus, setWechatScanStatus] = useState<"" | "loading" | "waiting" | "scaned" | "confirmed" | "expired">("");
  const wechatSSERef = useRef<EventSource | null>(null);

  const activeConv = props.conversations.find((c) => c.id === props.activeConversationId);
  // ★ 微信会话判定：平台为 wechat 或 ID 匹配合并（含占位 + 历史会话）
  const isWechatSession = activeConv?.platform === "wechat"
    || props.activeConversationId === "hermes-weixin-unbound"
    || props.activeConversationId === "hermes-weixin-persist";
  // ★ 未绑定判定：微信会话 + 健康未连
  //    未绑定时历史微信会话也显示扫码入口，不显示对话内容
  //    扫码 confirmed 后清除状态，由 health 轮询接管
  const isUnboundWechat = isWechatSession && !wechatHealthState.connected;

  // ★ 启动微信扫码登录（新 REST API + SSE）
  const startWechatLogin = useCallback(async () => {
    setWechatScanStatus("loading");
    try {
      const data = await wechatLoginStart();
      setWechatSessionId(data.session_id);
      setWechatQrImg(data.qrcode_base64 ? `data:image/png;base64,${data.qrcode_base64}` : data.qrcode_url);
      setWechatScanStatus("waiting");

      // 启动 SSE 监听状态
      if (wechatSSERef.current) wechatSSERef.current.close();
      const es = new EventSource(wechatLoginSSEUrl(data.session_id, getCurrentUser() || undefined));
      wechatSSERef.current = es;
      const handleSSE = (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data);
          const st = payload.status === "pending" ? "waiting" : payload.status;
          setWechatScanStatus(st);
          if (st === "confirmed") {
            es.close();
            wechatSSERef.current = null;
            toast({ title: "微信绑定成功", description: `账号: ${payload.account_id || "已连接"}` });
            // ★ 清除扫码状态，由 health 轮询接管 → isUnboundWechat 自动变为 false
            setWechatScanStatus("");
            setWechatSessionId("");
            setWechatQrImg("");
            window.dispatchEvent(new Event("wechat-bound"));
            props.onWechatBound?.();
          } else if (st === "expired") {
            es.close();
            wechatSSERef.current = null;
          }
        } catch { /* ignore parse errors */ }
      };
      // 监听命名事件 "status" 和默认 message 事件（兼容两种格式）
      es.addEventListener("status", handleSSE);
      es.onmessage = handleSSE;
      es.onerror = () => {
        // SSE 断开后 fallback 静默，不影响已展示的二维码
        es.close();
        wechatSSERef.current = null;
      };
    } catch (err: any) {
      setWechatScanStatus("");
      toast({ title: "获取二维码失败", description: err.message, variant: "destructive" });
    }
  }, []);

  // ★ 停止扫码
  const stopWechatLogin = useCallback(() => {
    if (wechatSSERef.current) {
      wechatSSERef.current.close();
      wechatSSERef.current = null;
    }
    if (wechatSessionId) {
      wechatLoginCancel(wechatSessionId).catch(() => {});
    }
    setWechatScanStatus("");
    setWechatSessionId("");
    setWechatQrImg("");
  }, [wechatSessionId]);

  // 清理 SSE
  useEffect(() => {
    return () => {
      if (wechatSSERef.current) wechatSSERef.current.close();
    };
  }, []);

  // ★ 扫码成功后启动健康轮询
  useEffect(() => {
    const onBound = () => startPolling();
    window.addEventListener("wechat-bound", onBound);
    return () => window.removeEventListener("wechat-bound", onBound);
  }, [startPolling]);

  // ★ 重新扫码时重置扫描状态（避免旧 confirmed 残留）
  useEffect(() => {
    const onRebind = () => {
      setWechatScanStatus("");
      setWechatSessionId("");
      setWechatQrImg("");
    };
    window.addEventListener("wechat-rebind", onRebind);
    return () => window.removeEventListener("wechat-rebind", onRebind);
  }, []);

  // ★ 同步 isUnboundWechat 到 ref，供 setUnboundCheck 使用
  useEffect(() => { isUnboundRef.current = isUnboundWechat; }, [isUnboundWechat]);
  useEffect(() => { setUnboundCheck(() => isUnboundRef.current); }, [setUnboundCheck]);

  // ★ 绑定微信按钮
  const handleWechatScan = async () => {
    setWechatScanLoading(true);
    try {
      await startWechatLogin();
    } catch (err: any) {
      toast({
        title: "启动失败",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setWechatScanLoading(false);
    }
  };

  // P1：busy 期间计时
  useEffect(() => {
    if (!busy) { setThinkSeconds(0); return; }
    const start = Date.now();
    const t = setInterval(() => setThinkSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [busy]);

  // 阶段化文案 + 图标
  const thinkingStage = thinkSeconds < 2
    ? { key: "think", label: "正在思考", hint: "理解你的问题…", Icon: Sparkles, color: "text-ai" }
    : thinkSeconds < 8
      ? { key: "search", label: "检索上下文", hint: "正在查阅相关资料…", Icon: FileText, color: "text-primary" }
      : { key: "compose", label: "组织答案", hint: "马上就好，请稍候…", Icon: Wand2, color: "text-warning" };

  const handlePolish = async () => {
    const text = input.trim();
    if (!text || polishing) return;
    toast({
      title: "润色功能不可用",
      description: "请先启用 Lovable Cloud 才能调用 AI 润色",
      variant: "destructive",
    });
  };

  // P9：智能跟随滚动 —— 仅当用户停留在底部时才自动滚动
  const isAutoScrollingRef = React.useRef(false);

  const scrollToBottom = (force = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (force) setAutoFollow(true);
    isAutoScrollingRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    // smooth scroll 结束后解除标记（保守估计 600ms）
    setTimeout(() => { isAutoScrollingRef.current = false; }, 600);
  };

  useEffect(() => {
    if (!autoFollow) return;
    scrollToBottom();
  }, [props.messages, props.streamingContent, autoFollow]);

  // P9：监听用户滚动行为
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      // 程序触发的滚动不中断 autoFollow
      if (isAutoScrollingRef.current) return;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      setAutoFollow(atBottom);
      setShowJumpBtn(!atBottom);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const jumpToBottom = () => {
    scrollToBottom(true);
    setShowJumpBtn(false);
  };

  // P11：自动撑高 textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const max = 8 * 20; // 8 行 * 约 20px
    ta.style.height = `${Math.min(ta.scrollHeight, max)}px`;
  }, [input]);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const newAtts: ChatAttachment[] = [];
    for (const file of Array.from(files)) {
      const att: ChatAttachment = {
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
      };
      if (file.type.startsWith("image/")) {
        att.dataUrl = await readFileAsDataUrl(file);
      } else {
        try {
          att.content = await file.text();
        } catch {
          att.dataUrl = await readFileAsDataUrl(file);
        }
      }
      newAtts.push(att);
    }
    setAttachments((prev) => [...prev, ...newAtts]);
  };

  const insertAtMention = (tab: OpenTab) => {
    const doc = findDocInTree(props.tree ?? [], tab.id);
    const path = doc?.workspacePath ?? doc?.name ?? tab.name;
    if (!referencedDocs.includes(path) && props.onReferencedDocsChange) {
      props.onReferencedDocsChange([...referencedDocs, path]);
    }
    setInput((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${doc?.name ?? tab.name} `);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const send = () => {
    if (!input.trim() && attachments.length === 0 && referencedDocs.length === 0) return;
    if (busy) return;
    let text = input.trim();
    // ★ 将选中的技能 ID 列表传递给后端
    const skillToSend = selectedSkillIds.length > 0 ? selectedSkillIds : undefined;
    console.log(`📚 [AIPanel.send] 发送消息: selectedSkillIds=${selectedSkillIds.join(",")}, skillToSend=${skillToSend}`);
    props.onSend(
      text,
      attachments.length > 0 ? attachments : undefined,
      referencedDocs.length > 0 ? referencedDocs : undefined,
      skillToSend,
    );
    // 发送后清空选择框
    // if (selectedSkillId) {
    //   console.log(`📚 [AIPanel.send] 清空技能选择`);
    //   setSelectedSkillId(null);
    // }
    setInput("");
    setAttachments([]);
    // 引用保留，不清空，方便连续对话
    processedExtraCount.current = props.extraReferences?.length ?? 0;
    // ★ 发送后立即强制滚到底部，恢复自动跟随
    setTimeout(() => scrollToBottom(true), 0);
  };

  return (
    <div className="flex flex-col h-full bg-[hsl(var(--surface))]">
      <div className="flex items-center gap-2 h-10 px-2 border-b border-border">
        <div className="flex items-center gap-1.5 px-2 h-7 text-xs font-medium text-foreground">
          <MessageCircle className="w-3.5 h-3.5 text-primary" />
          Chat
        </div>
        {/* ★ Hermes 连接状态指示 */}
        <div className={cn("flex items-center gap-1 text-[10px] mr-1", hermesConnected ? "text-green-500" : "text-red-400")} title={hermesConnected ? "Hermes 已连接" : "Hermes 未连接"}>
          <span className={cn("w-1.5 h-1.5 rounded-full", hermesConnected ? "bg-green-500" : "bg-red-400")} />
          {hermesConnected ? "在线" : "离线"}
        </div>
        <div className="flex-1" />
        <button onClick={() => setHistoryOpen((v) => !v)} className={cn("p-1 rounded hover:bg-[hsl(var(--surface-2))]", historyOpen && "bg-[hsl(var(--surface-2))] text-primary")} title="对话历史">
          <History className="w-4 h-4 text-muted-foreground" />
        </button>
        <button onClick={() => { props.onNewConversation(); }} disabled={busy} className={cn("p-1 rounded hover:bg-[hsl(var(--surface-2))]", busy && "opacity-30 cursor-not-allowed pointer-events-none")} title="新建对话">
          <Plus className="w-4 h-4 text-muted-foreground" />
        </button>
        {props.onOpenAgentConfig && (
          <button onClick={props.onOpenAgentConfig} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="设置">
            <Settings className="w-4 h-4 text-muted-foreground" />
          </button>
        )}
        {props.onClose && (
          <button onClick={props.onClose} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="关闭面板">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        )}
      </div>

      <div className="flex-1 flex min-h-0 relative">
        {historyOpen && (
          <div className="w-[200px] shrink-0 border-r border-border bg-[hsl(var(--surface))] flex flex-col">
            <div className="flex items-center justify-between h-7 px-2 border-b border-border">
              <span className="text-[11px] font-medium text-muted-foreground">对话历史</span>
              <button
                onClick={() => setHistoryOpen(false)}
                className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))]"
                title="收起历史"
              >
                <X className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            </div>
            <ConversationList
              conversations={props.conversations}
              activeId={props.activeConversationId}
              onSelect={(id) => { props.onSelectConversation(id); }}
              onNew={() => { props.onNewConversation(); }}
              onRename={props.onRenameConversation}
              onDelete={props.onDeleteConversation}
              onDeleteMultiple={props.onDeleteMultipleConversations}
              wechatConnected={wechatHealthState.connected}
            />
          </div>
        )}
        <div className="flex-1 flex flex-col min-w-0 relative">
          <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3 space-y-3">
            {/* ★ 未绑定微信：始终显示扫码界面，不显示消息气泡 */}
            {isUnboundWechat ? (
              <div className="text-center py-8">
                {/* ── 未启动 / 无扫码流程时：显示入口按钮 ── */}
                {!wechatScanStatus && (
                  <>
                    <div className="w-12 h-12 rounded-xl bg-green-500/10 mx-auto grid place-items-center text-green-500 border border-green-500/20">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <div className="mt-3 text-sm font-medium">微信会话未绑定</div>

                    {/* ── 健康状态提示 ── */}
                    {/* {!wechatHealthState.connected ? (
                      <div className="mt-1.5 text-xs text-green-500 max-w-[260px] mx-auto">
                        ✓ Hermes 服务正常，请扫码绑定微信
                      </div>
                    ) : (
                      <div className="mt-1.5 text-xs text-muted-foreground max-w-[260px] mx-auto">
                        {hermesConnected
                          ? "微信桥接模块未检测到连接，请确认 Hermes 微信已启动"
                          : "Hermes 服务未就绪，请先启动 Hermes Agent"}
                      </div>
                    )} */}

                    {/* 扫码按钮 */}
                    <button
                      onClick={handleWechatScan}
                      disabled={wechatScanLoading}
                      className="mt-4 h-9 px-4 rounded-md bg-green-500 text-white text-xs font-medium flex items-center gap-1.5 mx-auto hover:bg-green-600 transition disabled:opacity-60"
                    >
                      {wechatScanLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
                      {wechatScanLoading ? "正在启动…" : "扫码绑定微信"}
                    </button>
                  </>
                )}

                {/* ── 扫码流程中：二维码 + 状态 ── */}
                {wechatScanStatus && wechatScanStatus !== "confirmed" && (
                  <div className="space-y-3 max-w-[320px] mx-auto">
                    <div className="flex items-center gap-2 justify-center">
                      <QrCode className="w-4 h-4 text-green-500" />
                      <span className="text-sm font-medium">微信扫码登录</span>
                      {(wechatScanStatus === "loading" || wechatScanStatus === "waiting") && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-green-500" />
                      )}
                    </div>

                    {/* 二维码图片 */}
                    {wechatQrImg && wechatScanStatus !== "expired" && (
                      <div className="w-48 h-48 mx-auto rounded-lg border border-border bg-white p-2">
                        <img src={wechatQrImg} alt="微信扫码" className="w-full h-full object-contain" />
                      </div>
                    )}

                    {/* 状态文本 */}
                    <div className="text-[11px] text-muted-foreground text-center">
                      {wechatScanStatus === "loading" && "正在获取二维码…"}
                      {wechatScanStatus === "waiting" && "请打开微信 → 扫一扫"}
                      {wechatScanStatus === "scaned" && (
                        <span className="text-green-500 font-medium">已扫码，请在手机上确认…</span>
                      )}
                      {wechatScanStatus === "expired" && (
                        <span className="text-red-500">二维码已过期</span>
                      )}
                    </div>

                    {/* 操作按钮 */}
                    <div className="flex items-center justify-center gap-2">
                      {wechatScanStatus === "expired" && (
                        <button
                          onClick={startWechatLogin}
                          className="h-8 px-3 rounded-md bg-green-500 text-white text-xs font-medium hover:bg-green-600 transition flex items-center gap-1"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          重新获取
                        </button>
                      )}
                      <button
                        onClick={stopWechatLogin}
                        className="h-8 px-3 rounded-md border border-border text-xs font-medium hover:bg-[hsl(var(--surface-2))] transition"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}

                {/* ── 绑定成功（不再展示，直接跳转对话） ── */}
              </div>
            ) : (
              <>
                {props.messages.length === 0 && (
                  <div className="text-center py-12">
                    <div className="w-10 h-10 rounded-xl ai-gradient mx-auto grid place-items-center text-white shadow-soft">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="mt-3 text-sm font-medium">开始新对话</div>
                    <div className="mt-1.5 text-xs space-y-0.5 text-muted-foreground">
                      {hermesConnected ? (
                        <div className="text-green-500">✓ Agent 已就绪，可上传附件让 AI 阅读</div>
                      ) : (
                        <div className="text-red-400 flex items-center justify-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Agent 未连接，请检查后端服务
                        </div>
                      )}
                      {/* ★ 微信连接状态提示 */}
                      {wechatHealthState.connected ? (
                        <div className="text-green-500">✓ 微信已连接，消息双向同步</div>
                      ) : (
                        <div className="text-muted-foreground/60">微信未绑定 · 选择「微信会话」扫码连接</div>
                      )}
                    </div>
                  </div>
                )}
                {props.messages
                  .filter((m) => m.role === "user" || m.role === "assistant")
                  .map((m) => (
              <ChatBubble
                key={m.id}
                msg={m}
                onApply={props.onApplyToDoc}
                onPreviewAttach={setPreviewAttach}
                onRegenerate={props.onRegenerate}
                onEdit={(id) => {
                  const text = props.onEditUserMessage?.(id);
                  if (text != null) {
                    setInput(text);
                    setTimeout(() => textareaRef.current?.focus(), 0);
                  }
                }}
                onSkillSaved={props.onRefreshSkills}
                existingSkills={props.skills}
                onSaveToWorkspace={props.onSaveToWorkspace}
                currentWs={props.currentWs}
                onRequestSkillFormat={() => {
                  setInput("请用标准 SKILL.md 格式重新输出刚才的 skill（包含 YAML frontmatter 和 markdown 正文）");
                  setTimeout(() => textareaRef.current?.focus(), 0);
                }}
              />
            ))}
            {((props.streamItems && props.streamItems.length > 0) || (props.clarifyRequest && !props.clarifySubmitted)) && (
              <div className="flex items-start gap-2 animate-in fade-in slide-in-from-left-1 duration-200">
                <div className="w-6 h-6 rounded-full ai-gradient grid place-items-center text-white shadow-soft shrink-0">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                </div>
                <div className="max-w-[88%] rounded-2xl rounded-tl-sm px-3.5 py-2 text-sm bg-background border border-border shadow-soft">
                  {/* ★ 按 SSE 到达顺序依次渲染；连续同类型自动合并 */}
                  {props.streamItems && props.streamItems.length > 0 && (() => {
                    const items = mergeToolUpdates(props.streamItems!);
                    const groups: { type: string; items: StreamItem[] }[] = [];
                    for (const item of items) {
                      const last = groups[groups.length - 1];
                      if (last && last.type === item.type) {
                        last.items.push(item);
                      } else {
                        groups.push({ type: item.type, items: [item] });
                      }
                    }
                    return (
                      <>
                        {groups.map((group, gi) => {
                          if (group.type === "reasoning") {
                            const text = group.items.map(it => it.content).join("");
                            // ★ 只有最后一组且还在流式中的思考才展开，已过的思考自动收起
                            const isActive = busy && gi === groups.length - 1;
                            return <ReasoningBlock key={`sg-${gi}`} content={text} streaming={isActive} />;
                          }
                          if (group.type === "tool") {
                            const parsed = group.items.map(item => parseToolProcess(item.content)).filter(Boolean) as ToolProcessData[];
                            if (parsed.length === 0) return null;
                            // ★ 分离内联工具（skill / MCP）与其他工具
                            const inlineItems = parsed.filter(d => d.tool && isInlineTool(d.tool));
                            const otherItems = parsed.filter(d => !d.tool || !isInlineTool(d.tool));
                            return (
                              <React.Fragment key={`sg-${gi}`}>
                                {inlineItems.length > 0 && <ToolResultInline items={inlineItems} streaming />}
                                {otherItems.map((data, ti) => (
                                  <ToolProcessCard key={`sg-${gi}-${ti}`} data={data} streaming />
                                ))}
                              </React.Fragment>
                            );
                          }
                          if (group.type === "clarify") {
                            const parsed = parseClarifyItem(group.items[0]?.content ?? "");
                            return parsed ? <ClarifyResultRow key={`sg-${gi}`} data={parsed} /> : null;
                          }
                          // content
                          const text = group.items.map(it => it.content).join("");
                          return (
                            <div key={`sg-${gi}`} className="doc-prose !text-sm">
                              <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{stripToolNarration(text)}</ReactMarkdown>
                              {busy && gi === groups.length - 1 && (
                                <span className="inline-block w-1.5 h-3.5 align-middle bg-ai/70 rounded-sm ml-0.5 animate-pulse" />
                              )}
                            </div>
                          );
                        })}
                      </>
                    );
                  })()}
                  {/* ★ Hermes Clarify 嵌入流式气泡（未提交时交互） */}
                  {props.clarifyRequest && !props.clarifySubmitted && (
                    <div className="mt-3 pt-3 border-t border-border/40">
                      <ClarifyInlineCard
                        inline
                        request={props.clarifyRequest}
                        submittedAnswer={props.clarifySubmitted ?? undefined}
                        onSubmit={props.onSubmitClarify}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
            {busy && !(props.streamItems && props.streamItems.length > 0) && !props.clarifyRequest && (
              <div className="flex items-start gap-2 animate-in fade-in slide-in-from-left-1 duration-200">
                <div className="w-6 h-6 rounded-full ai-gradient grid place-items-center text-white shadow-soft shrink-0">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                </div>
                <div className="min-w-[260px] max-w-[88%] rounded-2xl rounded-tl-sm bg-background border border-border shadow-soft overflow-hidden">
                  {/* 顶栏：Agent 名 + 阶段 + 计时 */}
                  <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
                    <div
                      key={thinkingStage.key}
                      className={cn("flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-300", thinkingStage.color)}
                    >
                      <thinkingStage.Icon className="w-3.5 h-3.5 animate-pulse" />
                      <span className="text-xs font-medium">{thinkingStage.label}</span>
                    </div>
                    <span className="text-[10px] text-subtle">·</span>
                    <span className="text-[10px] text-muted-foreground truncate">{props.activeAgentName ?? "AI Agent"}</span>
                    <div className="flex-1" />
                    <span className="text-[10px] text-subtle tabular-nums">{thinkSeconds}s</span>
                  </div>
                  {/* shimmer 进度条 */}
                  <div className="mx-3 h-1 rounded-full bg-muted overflow-hidden relative">
                    <div className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-ai to-transparent animate-shimmer" />
                  </div>
                  {/* 副提示 + 跳点 */}
                  <div className="flex items-center gap-2 px-3 py-2">
                    <div className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:300ms]" />
                    </div>
                    <span
                      key={`hint-${thinkingStage.key}`}
                      className="text-[11px] text-muted-foreground animate-in fade-in slide-in-from-left-1 duration-300"
                    >
                      {thinkingStage.hint}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
          </div>
          {showJumpBtn && (
            <button
              onClick={jumpToBottom}
              className="absolute bottom-[110px] right-4 w-8 h-8 rounded-full bg-background border border-border shadow-pop grid place-items-center hover:bg-[hsl(var(--surface-2))] transition-colors animate-in fade-in zoom-in-90 duration-150 z-10"
              title="滚动到底部"
            >
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            </button>
          )}
          {!isUnboundWechat && (
          <div className="border-t border-border p-2.5 space-y-2">
            <CitationStack citations={props.citations} onRemove={props.onRemoveCitation} onClear={props.onClearCitations} onNavigate={props.onNavigateCitation} />
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {attachments.map((f, i) => (
                  <AttachmentTag key={`att-${i}`} attachment={f} onPreview={() => setPreviewAttach(f)} onRemove={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))} />
                ))}
              </div>
            )}
            {referencedDocs.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {referencedDocs.map((path, i) => (
                  <ReferenceTag key={`ref-${i}`} path={path} onRemove={() => {
                    const next = referencedDocs.filter((_, idx) => idx !== i);
                    props.onReferencedDocsChange?.(next);
                    props.onRemoveExtraReference?.(path);
                  }} />
                ))}
              </div>
            )}
            {/* ★ Todo 任务列表（会话级别，默认收起） */}
            <TodoPanel data={props.todoData} />
            <div className="rounded-lg border border-border bg-background focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20 transition">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); return; }
                  // P11：↑ 在空输入框时召回上一条 user 消息
                  if (e.key === "ArrowUp" && input.length === 0) {
                    const lastUser = [...props.messages].reverse().find((m) => m.role === "user");
                    if (lastUser) { e.preventDefault(); setInput(lastUser.content); }
                  }
                }}
                rows={1}
                placeholder={busy ? "等待回复中…" : props.citations.length > 0 ? `针对 ${props.citations.length} 段引用提问…` : "问点什么，可上传附件让 AI 阅读… (↑ 召回上一条)"}
                className="w-full bg-transparent px-3 py-2 text-sm resize-none focus:outline-none placeholder:text-subtle disabled:opacity-50 min-h-[40px] max-h-[160px] overflow-y-auto"
                disabled={busy}
              />
              <div className="flex items-center gap-1 px-2 py-1.5 border-t border-border">
                {/* 模型选择 */}
                {props.availableModels && props.availableModels.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        title="切换模型"
                        disabled={busy}
                        className="h-7 px-2 rounded text-[11px] flex items-center gap-1 bg-[hsl(var(--surface-2))] hover:bg-[hsl(var(--surface-1))] transition-colors disabled:opacity-40 focus:outline-none focus-visible:ring-1 focus-visible:ring-primary/30"
                      >
                        <Brain className="w-3 h-3 text-primary shrink-0" />
                        <span className="max-w-[120px] truncate">
                          {(() => { const label = props.availableModels?.find((m) => m.value === props.selectedModelId)?.label ?? props.selectedModelId ?? "选择模型"; return label; })()}
                        </span>
                        <ChevronsUpDown className="w-3 h-3 opacity-50 shrink-0" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      <DropdownMenuLabel className="text-xs">选择模型</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {props.availableModels.map((m) => (
                        <DropdownMenuItem
                          key={m.value}
                          onClick={() => props.onModelChange?.(m.value)}
                          className={cn(
                            "text-xs cursor-pointer",
                            props.selectedModelId === m.value && "bg-primary/10 text-primary font-medium"
                          )}
                        >
                          <Brain className="w-3 h-3 mr-1.5" />
                          <span className="flex-1 truncate">{m.label}</span>
                          {props.selectedModelId === m.value && <Check className="w-3 h-3 ml-1" />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />
                {/* <button title="上传附件" onClick={() => fileInputRef.current?.click()} className="w-7 h-7 grid place-items-center rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] hover:text-foreground transition-colors">
                  <Paperclip className="w-3.5 h-3.5" />
                </button> */}
                {/* <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button title="@ 引用已打开文件" className="w-7 h-7 grid place-items-center rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] hover:text-foreground transition-colors">
                      <AtSign className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuLabel className="text-xs">引用已打开文件</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {props.openTabs && props.openTabs.length > 0 ? (
                      props.openTabs.map((tab) => (
                        <DropdownMenuItem key={tab.id} onClick={() => insertAtMention(tab)} className="text-xs cursor-pointer">
                          <FileText className="w-3 h-3 mr-1.5" />
                          {tab.name}
                        </DropdownMenuItem>
                      ))
                    ) : (
                      <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                        暂无已打开文件
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu> */}
                {/* <button
                  title="AI 润色当前输入"
                  onClick={handlePolish}
                  disabled={!input.trim() || polishing || busy}
                  className="h-7 px-2 rounded text-[11px] flex items-center gap-1 text-ai hover:bg-[hsl(var(--surface-2))] disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                >
                  {polishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                  润色
                </button> */}
                {props.onDeepResearch && (
                  <button
                    title="对当前问题发起深度研究(独立流程,不发送普通问答)"
                    onClick={() => {
                      const text = input.trim();
                      if (!text || busy) return;
                      props.onDeepResearch?.(text);
                      setInput("");
                    }}
                    disabled={!input.trim() || busy}
                    className="h-7 px-2 rounded text-[11px] flex items-center gap-1 text-violet-600 hover:bg-[hsl(var(--surface-2))] disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                  >
                    <Telescope className="w-3.5 h-3.5" />
                    深度研究
                  </button>
                )}
                {props.skills && props.skills.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        title="选择技能处理当前会话（可多选）"
                        disabled={busy}
                        className={cn(
                          "h-7 px-2 rounded text-[11px] flex items-center gap-1 transition-colors disabled:opacity-40 disabled:hover:bg-transparent",
                          selectedSkillIds.length > 0
                            ? "text-emerald-600 bg-emerald-50 hover:bg-emerald-100"
                            : "text-muted-foreground hover:bg-[hsl(var(--surface-2))]"
                        )}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {selectedSkillIds.length > 0
                          ? `技能 (${selectedSkillIds.length})`
                          : "技能"}
                        <ChevronsUpDown className="w-3 h-3 opacity-50" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      <DropdownMenuLabel className="text-xs">选择技能（可多选）</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {props.skills.filter((s) => s.enabled !== false).map((s) => {
                        const checked = selectedSkillIds.includes(s.id);
                        return (
                          <DropdownMenuCheckboxItem
                            key={s.id}
                            checked={checked}
                            onCheckedChange={() =>
                              setSelectedSkillIds((prev) =>
                                prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                              )
                            }
                            className="text-xs cursor-pointer"
                          >
                            <span className="flex-1 truncate">{s.name}</span>
                            {s.trigger && <span className="text-[10px] text-subtle ml-1">/{s.trigger}</span>}
                          </DropdownMenuCheckboxItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <div className="flex-1" />
                {input.length > 0 && (
                  <span className="text-[10px] text-subtle tabular-nums mr-1" title="字符数">
                    {input.length}
                  </span>
                )}
                {busy && props.onStop ? (
                  <button
                    onClick={props.onStop}
                    title="终止生成（已生成内容会保留）"
                    className="w-7 h-7 grid place-items-center rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90 shrink-0"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                ) : (
                  <button disabled={(!input.trim() && attachments.length === 0 && referencedDocs.length === 0) || busy} onClick={send} className="h-7 px-2.5 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 flex items-center gap-1">
                    发送 <Send className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
          )}
        </div>
      </div>

      {/* 附件预览 Dialog */}
      <AttachmentPreviewDialog attachment={previewAttach} onClose={() => setPreviewAttach(null)} />
    </div>
  );
}

/* ─── 附件标签组件 ─── */
function AttachmentTag({ attachment, onPreview, onRemove }: { attachment: ChatAttachment; onPreview: () => void; onRemove: () => void }) {
  const isImage = attachment.mimeType?.startsWith("image/");
  return (
    <span className="h-7 pl-1.5 pr-1 text-[11px] bg-[hsl(var(--surface-2))] text-foreground rounded-md flex items-center gap-1 border border-border group">
      {isImage ? <ImageIcon className="w-3 h-3 text-green-500" /> : <FileText className="w-3 h-3 text-blue-500" />}
      <span className="max-w-[100px] truncate">{attachment.name}</span>
      {attachment.size && <span className="text-[9px] text-muted-foreground">{formatFileSize(attachment.size)}</span>}
      <button onClick={onPreview} className="p-0.5 rounded hover:bg-background opacity-60 group-hover:opacity-100" title="查看内容">
        <Eye className="w-2.5 h-2.5" />
      </button>
      <button onClick={onRemove} className="p-0.5 rounded hover:bg-background" title="移除">
        <X className="w-2.5 h-2.5 text-subtle" />
      </button>
    </span>
  );
}

/* ─── 引用标签组件 ─── */
function ReferenceTag({ path, onRemove }: { path: string; onRemove: () => void }) {
  const name = path.split("/").pop() ?? path;
  return (
    <span className="h-7 pl-1.5 pr-1 text-[11px] bg-primary/10 text-primary rounded-md flex items-center gap-1 border border-primary/20 group">
      <AtSign className="w-3 h-3" />
      <span className="max-w-[120px] truncate">{name}</span>
      <button onClick={onRemove} className="p-0.5 rounded hover:bg-background" title="移除引用">
        <X className="w-2.5 h-2.5 text-subtle" />
      </button>
    </span>
  );
}

/* ─── 附件展示Dialog ─── */
function AttachmentPreviewDialog({ attachment, onClose }: { attachment: ChatAttachment | null; onClose: () => void }) {
  if (!attachment) return null;
  return (
    <Dialog open={!!attachment} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-6 py-4 border-b border-border bg-background/50 backdrop-blur shrink-0">
          <DialogTitle className="flex items-center gap-2">
            {attachment.mimeType?.startsWith("image/") ? <ImageIcon className="w-4 h-4 text-green-500" /> : <FileText className="w-4 h-4 text-blue-500" />}
            <span className="truncate">{attachment.name}</span>
            {attachment.size && <span className="text-xs font-normal text-muted-foreground ml-2">{formatFileSize(attachment.size)}</span>}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-auto p-6 bg-[hsl(var(--surface))]">
          {attachment.mimeType?.startsWith("image/") ? (
            <div className="flex items-center justify-center min-h-[200px]">
              <img src={attachment.dataUrl} alt={attachment.name} className="max-w-full h-auto rounded-lg shadow-lg border border-border" />
            </div>
          ) : (
            <div className="doc-prose whitespace-pre-wrap font-mono text-sm leading-relaxed">
              {attachment.content || "无法预览此文件内容"}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ─── 推理过程展示组件 ─── */
function ReasoningBlock({ content, streaming = false, defaultExpanded }: { content: string; streaming?: boolean; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded ?? streaming);
  const wasStreaming = useRef(streaming);

  // 流式期间展开，流式结束后自动收起
  useEffect(() => {
    if (streaming) {
      setExpanded(true);
    } else if (wasStreaming.current && !streaming) {
      setExpanded(false);
    }
    wasStreaming.current = streaming;
  }, [streaming]);

  if (!content) return null;

  return (
    <div className="w-full mb-2">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors py-1 px-1.5 rounded-md hover:bg-[hsl(var(--surface-2))] group"
      >
        <Brain className={cn("w-3.5 h-3.5", streaming ? "text-ai animate-pulse" : "text-amber-500")} />
        <span className="font-medium">思考</span>
        {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        {!expanded && (
          <span className="truncate max-w-[200px] opacity-60 ml-1">
            {content.slice(0, 50)}...
          </span>
        )}
      </button>
      {expanded && (
        <div className="mx-1 mt-1 px-3 py-2 bg-[hsl(var(--surface-2))] text-[12px] text-foreground/85 leading-relaxed italic">
          <div className="doc-prose !text-xs opacity-90">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{content}</ReactMarkdown>
          </div>
          {streaming && <span className="inline-block w-1 h-3 bg-ai/50 animate-pulse ml-1" />}
        </div>
      )}
    </div>
  );
}

/* ─── 上下文标签 ─── */
function ContextChip({ label }: { label: string }) {
  return (
    <span className="h-6 pl-1.5 pr-2 text-[11px] bg-primary/10 text-primary rounded-md flex items-center gap-1">
      <AtSign className="w-3 h-3" /> {label}
    </span>
  );
}

/* ─── Tool Process 状态展示 ─── */

interface ToolProcessData {
  tool: string;
  /** emoji 在首次 running 时有，completed 更新时可能缺失 */
  emoji?: string;
  /** label 在首次 running 时有，completed 更新时可能缺失 */
  label?: string;
  toolCallId: string;
  status: string;
  /** 工具调用参数（running 事件时传入） */
  args?: any;
  /** 工具执行结果（完成时由 Hermes 回传） */
  result?: string;
}

/** 尝试从消息内容中解析 hermes.tool.process JSON */
function parseToolProcess(content: string): ToolProcessData | null {
  try {
    const trimmed = content.trim();
    if (!trimmed.startsWith("{")) return null;
    const obj = JSON.parse(trimmed);
    // emoji/label 在首次 running 事件中有，completed/result 更新时可能缺失
    if (obj.tool && obj.toolCallId && (obj.status || obj.result)) {
      return obj as ToolProcessData;
    }
    return null;
  } catch {
    return null;
  }
}

/** 判断是否为内联展示的工具（skill / MCP 等，不用卡片，与思考过程同款样式） */
function isInlineTool(toolName: string): boolean {
  // skill_ 前缀、MCP 工具、及其他非系统内置工具
  if (toolName === "todo") return false; // todo 有独立渲染逻辑
  if (toolName.startsWith("skill_")) return true;
  // MCP 工具名通常包含 __ 或来自 mcp- 前缀的服务器
  if (toolName.includes("__")) return true;
  // 其余非白名单内置工具默认内联
  const builtinTools = new Set(["write_file", "read_file", "search", "execute_command", "web_search"]);
  return !builtinTools.has(toolName);
}

/** 格式化工具 args 为可读 JSON */
function formatToolArgs(args: any): string {
  if (args === undefined || args === null) return "";
  try {
    const obj = typeof args === "string" ? JSON.parse(args) : args;
    if (typeof obj !== "object" || obj === null || Object.keys(obj).length === 0) return "";
    return JSON.stringify(obj, null, 2);
  } catch {
    return String(args);
  }
}

/** 格式化工具执行结果为 JSON（完整展示，不提取字段） */
function formatToolResult(raw: string): string {
  try {
    const obj = JSON.parse(raw);
    if (typeof obj !== "object" || obj === null) return raw;
    return JSON.stringify(obj, null, 2);
  } catch {
    return raw;
  }
}

/** 解析 Unicode 转义 emoji（如 \ud83d\udcdd → 📝） */
function decodeEmoji(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw;
  }
}

/** 过滤 Hermes 模型自带的工具调用解说文字 */
const TOOL_NARRATION_RE = /^>\s*.+?正在(加载|调用工具|执行工具)\s*\*\*.+?\*\*\s*\.{3}\s*\n*/gm;
function stripToolNarration(text: string): string {
  return text.replace(TOOL_NARRATION_RE, "");
}

/** 工具调用状态卡片 */
function ToolProcessCard({ data, streaming = false }: { data: ToolProcessData; streaming?: boolean }) {
  const [resultExpanded, setResultExpanded] = useState(false);
  const emoji = data.emoji ? decodeEmoji(data.emoji) : null;
  // ★ 状态始终由 data.status 决定（支持运行中→完成的状态更新）
  const isRunning = data.status === "running";
  const isDone = data.status === "completed" || data.status === "success" || data.status === "done";
  const isError = data.status === "error" || data.status === "failed";

  return (
    <div
      className={cn(
        "flex flex-col rounded-lg border text-xs transition-colors",
        isRunning && "border-ai/20 bg-ai/5",
        isDone && "border-green-500/20 bg-green-500/5",
        isError && "border-red-500/20 bg-red-500/5",
        !isRunning && !isDone && !isError && "border-border bg-[hsl(var(--surface-2))]"
      )}
    >
      {/* 第一行：图标 + 信息 + 状态 */}
      <div className="flex items-center gap-2.5 px-3 py-2">
      {/* 工具图标 */}
      <div
        className={cn(
          "w-7 h-7 rounded-md grid place-items-center shrink-0",
          isRunning && "bg-ai/15",
          isDone && "bg-green-500/15",
          isError && "bg-red-500/15",
          !isRunning && !isDone && !isError && "bg-muted"
        )}
      >
        <Wrench
          className={cn(
            "w-3.5 h-3.5",
            isRunning && "text-ai animate-pulse",
            isDone && "text-green-500",
            isError && "text-red-500",
            !isRunning && !isDone && !isError && "text-muted-foreground"
          )}
        />
      </div>

      {/* 信息区 */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          {emoji && <span className="text-[13px] leading-none">{emoji}</span>}
          <span className="font-medium text-foreground truncate" title={data.label ?? data.tool}>{data.label ?? data.tool}</span>
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[10px] text-muted-foreground" title={data.tool}>{data.tool}</span>
          {data.toolCallId && (
            <>
              <span className="text-[10px] text-subtle">·</span>
              <span className="text-[10px] text-subtle font-mono truncate max-w-[120px]" title={data.toolCallId}>
                {data.toolCallId.replace("call_", "#")}
              </span>
            </>
          )}
        </div>
      </div>

      {/* 状态指示 */}
      <div className="shrink-0 flex items-center gap-1">
        {isRunning && (
          <>
            <Loader2 className="w-3.5 h-3.5 text-ai animate-spin" />
            <span className="text-[10px] text-ai font-medium">执行中</span>
          </>
        )}
        {isDone && (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
            <span className="text-[10px] text-green-500 font-medium">完成</span>
          </>
        )}
        {isError && (
          <>
            <XCircle className="w-3.5 h-3.5 text-red-500" />
            <span className="text-[10px] text-red-500 font-medium">失败</span>
          </>
        )}
        {!isRunning && !isDone && !isError && (
          <>
            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-[10px] text-muted-foreground font-medium">
              {data.status}
            </span>
          </>
        )}
      </div>
      </div>
      {/* ★ 工具执行结果（完成态可展开），独立一行 */}
      {isDone && data.result && (
        <div className="px-3 pb-2">
          <div className="pt-1.5 border-t border-border/40">
          <button
            onClick={() => setResultExpanded(!resultExpanded)}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors py-0.5"
          >
            {resultExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            执行结果
            {!resultExpanded && (
              <span className="truncate max-w-[150px] opacity-50" title={data.result}>{data.result.slice(0, 40)}...</span>
            )}
          </button>
          {resultExpanded && (
            <pre className="mt-1 p-2 rounded text-[11px] leading-relaxed max-h-32 overflow-y-auto whitespace-pre-wrap break-all font-mono text-muted-foreground" style={{backgroundColor:"#fbf9f2"}} title={data.result}>
              {data.result}
            </pre>
          )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 工具执行结果内联展示（仿 ReasoningBlock，不用卡片，默认收起） */
function ToolResultInline({ items, streaming = false }: { items: ToolProcessData[]; streaming?: boolean }) {
  const [expanded, setExpanded] = useState(false); // ★ 默认收起
  const wasStreaming = useRef(streaming);
  if (!items.length) return null;

  // 流式结束后自动收起；运行中不强制展开（用户手动控制）
  useEffect(() => {
    if (wasStreaming.current && !streaming && !items.some(it => it.status === "running")) {
      setExpanded(false);
    }
    wasStreaming.current = streaming;
  }, [streaming, items]);

  const firstItem = items[0];
  const emoji = firstItem.emoji ? decodeEmoji(firstItem.emoji) : null;
  // 去重 label
  const labels = items.map(it => it.label || it.tool).filter((v, i, a) => a.indexOf(v) === i);
  const headerText = labels.join(' · ');
  const isAllDone = items.every(it => it.status === "completed" || it.status === "success" || it.status === "done");
  const hasRunning = items.some(it => it.status === "running");
  // ★ 失败检测：status 为 error/failed，或 result 中 success===false
  const hasFailed = items.some(it => {
    if (it.status === "error" || it.status === "failed") return true;
    if (it.result) {
      try { const r = JSON.parse(it.result); if (r && r.success === false) return true; } catch {}
    }
    return false;
  });

  return (
    <div className="w-full mb-2">
      <button
        onClick={() => setExpanded(!expanded)}
        className={cn(
          "flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors py-1 px-1.5 rounded-md group",
          !expanded && "bg-[#ebeff5]",
        )}
      >
        {emoji ? <span className="text-[13px] leading-none shrink-0">{emoji}</span> : <Wrench className="w-3.5 h-3.5 shrink-0" />}
        <span className="font-medium truncate max-w-[300px]">{headerText}</span>
        {expanded ? <ChevronUp className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
        {hasRunning && <Loader2 className="w-3 h-3 text-ai animate-spin shrink-0 ml-auto" />}
        {!hasRunning && hasFailed && <XCircle className="w-3 h-3 text-red-500 shrink-0 ml-auto" />}
        {!hasRunning && !hasFailed && isAllDone && <CheckCircle2 className="w-3 h-3 text-green-500 shrink-0 ml-auto" />}
      </button>
      {expanded && (
        <div className="mx-1 mt-1 px-3 py-2 bg-[hsl(var(--surface-2))] text-[12px] text-foreground/85 leading-relaxed space-y-2">
          {items.map((item, i) => {
            const argsText = formatToolArgs(item.args);
            const resultText = item.result ? formatToolResult(item.result) : null;
            return (
              <div key={i}>
                {i > 0 && <div className="my-2" style={{ borderTop: "1px solid #000", opacity: 0.3 }} />}
                {/* 参数 */}
                {argsText && (
                  <div>
                    <div className="text-[10px] text-muted-foreground font-medium mb-1 uppercase tracking-wide">参数</div>
                    <pre className="whitespace-pre-wrap break-all font-mono text-[11px]">{argsText}</pre>
                  </div>
                )}
                {/* 参数/结果分隔线 */}
                {argsText && resultText && <hr className="my-2" style={{ border: "none", borderTop: "1px solid #000", opacity: 0.3 }} />}
                {/* 结果 */}
                {resultText && (
                  <div>
                    <div className="text-[10px] text-muted-foreground font-medium mb-1 uppercase tracking-wide">结果</div>
                    <pre className="whitespace-pre-wrap break-all font-mono text-[11px]">{resultText}</pre>
                  </div>
                )}
                {/* 运行中占位 */}
                {!argsText && !resultText && item.status === "running" && (
                  <span className="inline-block w-1.5 h-3.5 align-middle bg-ai/70 rounded-sm animate-pulse" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ─── Clarify 结果展示 ─── */

interface ClarifyResultData {
  question: string;
  choices: string[] | null;
  answer: string;
}

function parseClarifyItem(content: string): ClarifyResultData | null {
  try {
    const obj = JSON.parse(content);
    if (obj.question && obj.answer) return obj as ClarifyResultData;
    return null;
  } catch { return null; }
}

function ClarifyResultRow({ data }: { data: ClarifyResultData }) {
  return (
    <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-500/5 px-3 py-2 text-xs space-y-1">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <MessageCircle className="w-3 h-3" />
        <span>{data.question}</span>
      </div>
      <div className="flex items-center gap-1.5 text-green-600 dark:text-green-400 font-medium">
        <CheckCircle2 className="w-3 h-3" />
        <span>{data.answer}</span>
      </div>
    </div>
  );
}

/**
 * 按 toolCallId 合并工具更新：后续 completed/result 事件原地替换 running 条目，
 * 确保渲染时不出现同一工具的重复卡片，且严格保持首次出现的顺序。
 */
function mergeToolUpdates(items: StreamItem[]): StreamItem[] {
  const result: StreamItem[] = [];
  const toolPos = new Map<string, number>(); // toolCallId → index in result
  for (const item of items) {
    if (item.type === "tool") {
      try {
        const obj = JSON.parse(item.content);
        const callId = obj.toolCallId as string | undefined;
        if (callId && toolPos.has(callId)) {
          result[toolPos.get(callId)!] = item;
          continue;
        }
        if (callId) toolPos.set(callId, result.length);
      } catch { /* 非 JSON，原样保留 */ }
    }
    result.push(item);
  }
  // ★ 按时间戳排序（ts 由 SSE 事件到达时 Date.now() 填充）
  result.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  return result;
}

/* ─── 命令/安全扫描结果展示 ─── */

interface CommandResultData {
  command: string;
  pattern_key: string;
  pattern_keys: string[];
  description: string;
  request_id: string;
}

function parseCommandResult(content: string): CommandResultData | null {
  try {
    const trimmed = content.trim();
    if (!trimmed.startsWith("{")) return null;
    const obj = JSON.parse(trimmed);
    if (obj.command && obj.pattern_key !== undefined && obj.description && obj.request_id) {
      return obj as CommandResultData;
    }
    return null;
  } catch {
    return null;
  }
}

function CommandResultCard({ data }: { data: CommandResultData }) {
  const isSecurity = data.description.toLowerCase().includes("security") ||
    data.pattern_key.toLowerCase().includes("security") ||
    data.pattern_keys.some(k => k.toLowerCase().includes("security"));
  const isUnknown = data.pattern_key.endsWith(":unknown") || data.pattern_key === "unknown";

  return (
    <div
      className={cn(
        "flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs transition-colors",
        isSecurity && "border-amber-500/30 bg-amber-500/5",
        !isSecurity && "border-border bg-[hsl(var(--surface-2))]"
      )}
    >
      {/* 图标 */}
      <div
        className={cn(
          "w-7 h-7 rounded-md grid place-items-center shrink-0 mt-0.5",
          isSecurity && "bg-amber-500/15",
          !isSecurity && "bg-muted"
        )}
      >
        {isSecurity ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
        ) : (
          <TerminalIcon className="w-3.5 h-3.5 text-muted-foreground" />
        )}
      </div>

      {/* 信息区 */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <code className="text-[12px] font-mono font-semibold text-foreground bg-muted px-1.5 py-px rounded">
            {data.command}
          </code>
          <span className="text-[10px] text-subtle">·</span>
          <span className="text-[10px] text-muted-foreground truncate">{data.description}</span>
        </div>
        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
          {data.pattern_keys.map((key, i) => (
            <span
              key={i}
              className={cn(
                "text-[10px] px-1.5 py-0.5 rounded font-mono",
                key.endsWith(":unknown") && "bg-red-500/10 text-red-500",
                !key.endsWith(":unknown") && "bg-muted text-muted-foreground"
              )}
            >
              {key}
            </span>
          ))}
          {data.request_id && (
            <span className="text-[9px] text-subtle font-mono ml-auto">
              {data.request_id.replace("api-", "#")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── 消息气泡 ─── */
const ChatBubble = memo(({
  msg,
  onApply,
  onPreviewAttach,
  onRegenerate,
  onEdit,
  onSkillSaved,
  onRequestSkillFormat,
  existingSkills,
  onSaveToWorkspace,
  currentWs,
}: {
  msg: ChatMessage;
  onApply: (s: string) => void;
  onPreviewAttach: (a: ChatAttachment) => void;
  onRegenerate?: (id: string) => void;
  onEdit?: (id: string) => void;
  onSkillSaved?: () => void;
  onRequestSkillFormat?: () => void;
  existingSkills?: Skill[];
  onSaveToWorkspace?: (filename: string, content: string) => Promise<void>;
  currentWs?: string;
}) => {
  const isUser = msg.role === "user";
  const isMeta = msg.role === "system" || msg.role === "tool" || msg.role === "thinking";
  const [expandedCite, setExpandedCite] = useState<string | null>(null);
  const [metaExpanded, setMetaExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const FB_KEY = `V-Staffl.feedback.${msg.id}`;
  const [feedback, setFeedback] = useState<"up" | "down" | null>(() => {
    try { return (localStorage.getItem(FB_KEY) as "up" | "down" | null) ?? null; } catch { return null; }
  });
  const [savingSkill, setSavingSkill] = useState(false);
  const [skillSaved, setSkillSaved] = useState(false);
  const [savingWs, setSavingWs] = useState(false);
  const [savedWs, setSavedWs] = useState(false);
  const [saveWsOpen, setSaveWsOpen] = useState(false);
  const [saveWsFilename, setSaveWsFilename] = useState("");
  const [saveWsBlockIdx, setSaveWsBlockIdx] = useState(0); // ★ 当前要保存的代码块索引
  const [saveWsType, setSaveWsType] = useState<"code" | "markdown">("code"); // ★ 保存类型
  const skillMd = !isUser ? extractSkillMd(msg.content) : null;
  const skillIntent = !isUser ? detectSkillIntent(msg.content) : false;

  // 代码块检测
  const codeBlocks = !isUser ? extractCodeBlocks(msg.content) : [];
  const hasCodeBlock = codeBlocks.length > 0;

  const handleSaveToWorkspace = (blockIdx: number) => {
    const block = codeBlocks[blockIdx];
    if (!block || !onSaveToWorkspace) return;
    setSaveWsBlockIdx(blockIdx);
    setSaveWsType("code");
    const ext = block.language || "txt";
    setSaveWsFilename(`generated.${ext}`);
    setSaveWsOpen(true);
  };

  const handleSaveMarkdownToWorkspace = () => {
    if (!onSaveToWorkspace || !msg.content) return;
    setSaveWsType("markdown");
    setSaveWsFilename("response.md");
    setSaveWsOpen(true);
  };

  const confirmSaveToWorkspace = async () => {
    if (!onSaveToWorkspace || !saveWsFilename.trim()) return;
    setSavingWs(true);
    try {
      if (saveWsType === "markdown") {
        await onSaveToWorkspace(saveWsFilename.trim(), msg.content);
      } else {
        const block = codeBlocks[saveWsBlockIdx];
        if (block) await onSaveToWorkspace(saveWsFilename.trim(), block.code);
      }
      setSavedWs(true);
      setSaveWsOpen(false);
      toast({ title: `已保存「${saveWsFilename.trim()}」到工作区` });
    } catch (e) {
      toast({ title: "保存失败", description: String(e), variant: "destructive" });
    } finally {
      setSavingWs(false);
    }
  };

  const handleSaveSkill = async () => {
    if (!skillMd || skillSaved) return;
    const dup = existingSkills?.find((s) => s.name === skillMd.frontmatter.name);
    if (dup) {
      toast({ title: `Skill「${skillMd.frontmatter.name}」已存在`, description: "同名 skill 已保存，请勿重复创建" });
      setSkillSaved(true);
      return;
    }
    setSavingSkill(true);
    try {
      await createSkill({
        name: skillMd.frontmatter.name,
        description: skillMd.frontmatter.description || "",
        trigger: skillMd.frontmatter.trigger || undefined,
        instructions: skillMd.body,
        version: skillMd.frontmatter.version || undefined,
        enabled: true,
      }, currentWs || "default");
      toast({ title: `Skill「${skillMd.frontmatter.name}」已保存` });
      setSkillSaved(true);
      onSkillSaved?.();
    } catch (e) {
      toast({ title: "保存失败", description: String(e), variant: "destructive" });
    } finally {
      setSavingSkill(false);
    }
  };

  const setFb = (v: "up" | "down") => {
    const next = feedback === v ? null : v;
    setFeedback(next);
    try {
      if (next) localStorage.setItem(FB_KEY, next);
      else localStorage.removeItem(FB_KEY);
    } catch { /* ignore */ }
    if (next) toast({ title: next === "up" ? "感谢反馈 👍" : "已记录，下次会更好 👎" });
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // 思考/系统/工具消息：可收起的小字
  if (isMeta) {
    // ★ hermes.tool.process JSON → 内联工具 / 卡片
    const toolProcess = parseToolProcess(msg.content);
    if (toolProcess) {
      if (toolProcess.tool && isInlineTool(toolProcess.tool)) {
        return (
          <div className="w-full animate-in fade-in slide-in-from-top-1 duration-200">
            <ToolResultInline items={[toolProcess]} />
          </div>
        );
      }
      return (
        <div className="w-full animate-in fade-in slide-in-from-top-1 duration-200">
          <ToolProcessCard data={toolProcess} />
        </div>
      );
    }

    // ★ 命令/安全扫描结果 JSON → 渲染命令卡片
    const cmdResult = parseCommandResult(msg.content);
    if (cmdResult) {
      return (
        <div className="w-full animate-in fade-in slide-in-from-top-1 duration-200">
          <CommandResultCard data={cmdResult} />
        </div>
      );
    }

    const label = msg.role === "thinking" ? "思考" : msg.role === "system" ? "系统" : "工具";
    const iconColor = msg.role === "thinking" ? "text-amber-500" : msg.role === "system" ? "text-blue-400" : "text-purple-400";
    return (
      <div className="w-full">
        <button
          onClick={() => setMetaExpanded((v) => !v)}
          className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors py-0.5 px-1 group"
        >
          {metaExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          <span className={cn("font-medium", iconColor)}>{label}</span>
          {!metaExpanded && (
            <span className="truncate max-w-[60%] text-subtle">{msg.content.slice(0, 80)}{msg.content.length > 80 ? "…" : ""}</span>
          )}
        </button>
        {metaExpanded && (
          <div className="mx-1 mt-0.5 mb-1 px-2.5 py-1.5 rounded-md border border-border bg-[hsl(var(--surface-2))] text-[11px] text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">
            {msg.content}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn("flex items-start gap-2", isUser ? "flex-row-reverse" : "")}>
      {!isUser ? (
        <div className="w-6 h-6 rounded-full ai-gradient grid place-items-center text-white shadow-soft shrink-0 mt-1">
          <Sparkles className="w-3.5 h-3.5" />
        </div>
      ) : (
        <div className="w-6 h-6 rounded-full bg-primary/10 grid place-items-center text-primary shadow-soft shrink-0 mt-1">
          <User className="w-3.5 h-3.5" />
        </div>
      )}
      <div className={cn("group flex flex-col animate-in fade-in slide-in-from-bottom-1 duration-200 flex-1 min-w-0", isUser ? "items-end" : "items-start")}>
        {msg.citations && msg.citations.length > 0 && (
        <div className="max-w-[92%] mb-1 space-y-1">
          {msg.citations.map((c) => (
            <div key={c.id} className="text-[11px] rounded border-l-2 border-primary bg-primary/5 px-2 py-1 text-muted-foreground group">
              <div className="flex items-center gap-1">
                <Quote className="w-2.5 h-2.5 shrink-0" />
                <span className="text-primary font-medium truncate">{c.docName}{c.page ? ` · 第 ${c.page} 页` : ""}</span>
                <button
                  onClick={() => setExpandedCite(expandedCite === c.id ? null : c.id)}
                  className="ml-auto p-0.5 rounded hover:bg-primary/10 opacity-0 group-hover:opacity-100 transition-opacity"
                  title={expandedCite === c.id ? "收起" : "查看全文"}
                >
                  {expandedCite === c.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
              <div className={expandedCite === c.id ? "whitespace-pre-wrap mt-0.5" : "line-clamp-2 leading-snug mt-0.5"}>
                {c.text}
              </div>
            </div>
          ))}
        </div>
      )}
      {/* 附件展示 */}
      {msg.attachments && msg.attachments.length > 0 && (
        <div className="max-w-[92%] mb-1 flex flex-wrap gap-1">
          {msg.attachments.map((a, i) => (
            <button
              key={`msg-att-${i}`}
              onClick={() => onPreviewAttach(a)}
              className="h-6 pl-1.5 pr-1.5 text-[10px] bg-blue-500/10 text-blue-600 rounded-md flex items-center gap-1 hover:bg-blue-500/20 transition-colors"
            >
              {a.mimeType?.startsWith("image/") ? <ImageIcon className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
              <span className="max-w-[100px] truncate">{a.name}</span>
              {a.size && <span className="opacity-60">{formatFileSize(a.size)}</span>}
              <Eye className="w-2.5 h-2.5 opacity-40" />
            </button>
          ))}
        </div>
      )}
      {/* 引用文件展示 */}
      {msg.referencedDocs && msg.referencedDocs.length > 0 && (
        <div className="max-w-[92%] mb-1 flex flex-wrap gap-1">
          {msg.referencedDocs.map((docPath, i) => (
            <span
              key={`ref-doc-${i}`}
              className="h-6 pl-1.5 pr-2 text-[10px] bg-emerald-500/10 text-emerald-600 rounded-md flex items-center gap-1"
              title={docPath}
            >
              <FileText className="w-3 h-3" />
              <span className="max-w-[120px] truncate">{docPath.split('/').pop() || docPath}</span>
            </span>
          ))}
        </div>
      )}

      <div className={cn(
        "max-w-[92%] rounded-lg px-3 py-2 text-sm relative",
        isUser ? "bg-[hsl(var(--surface-2))] text-foreground" : "bg-background border border-border shadow-soft",
      )}>
        {(() => {
          // ★ 历史消息：优先用 streamItems 按 SSE 到达顺序渲染（与流式一致）
          if (!isUser) {
            if (msg.streamItems && msg.streamItems.length > 0) {
              // ★ 预处理：合并工具更新 + 按 SSE 到达顺序，连续同类型合并
              const items = mergeToolUpdates(msg.streamItems as StreamItem[]);
              const groups: { type: string; items: Array<{ type: string; content: string }> }[] = [];
              for (const item of items) {
                const last = groups[groups.length - 1];
                if (last && last.type === item.type) {
                  last.items.push(item);
                } else {
                  groups.push({ type: item.type, items: [item] });
                }
              }
              return (
                <div className="space-y-1.5">
                  {groups.map((group, gi) => {
                    if (group.type === "reasoning") {
                      const text = group.items.map(it => it.content).join("");
                      return <ReasoningBlock key={gi} content={text} streaming={false} />;
                    }
                    if (group.type === "tool") {
                      const parsed = group.items.map(item => parseToolProcess(item.content)).filter(Boolean) as ToolProcessData[];
                      if (parsed.length === 0) return null;
                      const inlineItems = parsed.filter(d => d.tool && isInlineTool(d.tool));
                      const otherItems = parsed.filter(d => !d.tool || !isInlineTool(d.tool));
                      return (
                        <React.Fragment key={gi}>
                          {inlineItems.length > 0 && <ToolResultInline items={inlineItems} />}
                          {otherItems.map((data, ti) => (
                            <ToolProcessCard key={`${gi}-${ti}`} data={data} />
                          ))}
                        </React.Fragment>
                      );
                    }
                    if (group.type === "clarify") {
                      const parsed = parseClarifyItem(group.items[0]?.content ?? "");
                      return parsed ? <ClarifyResultRow key={gi} data={parsed} /> : null;
                    }
                    const text = group.items.map(it => it.content).join("");
                    return (
                      <div key={gi} className="doc-prose !text-sm">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{stripToolNarration(text)}</ReactMarkdown>
                      </div>
                    );
                  })}
                </div>
              );
            }
            // 回退：旧消息按 reasoning → content(tools交错) 顺序渲染
            const segments: Array<{ type: "reasoning"; content: string } | { type: "text"; content: string } | { type: "tool"; json: string }> = [];
            // 1) reasoning 先（始终在最前）
            if (msg.reasoning) {
              segments.push({ type: "reasoning", content: msg.reasoning });
            }
            // 2) content 按 toolProcessOffsets 与工具卡片交错
            if (msg.toolProcesses && msg.toolProcesses.length > 0) {
              const offsets = msg.toolProcessOffsets ?? [];
              let lastPos = 0;
              for (let i = 0; i < msg.toolProcesses.length; i++) {
                const offset = offsets[i] ?? 0;
                if (offset > lastPos) {
                  segments.push({ type: "text", content: msg.content.slice(lastPos, offset) });
                }
                segments.push({ type: "tool", json: msg.toolProcesses[i] });
                lastPos = offset;
              }
              if (lastPos < msg.content.length) {
                segments.push({ type: "text", content: msg.content.slice(lastPos) });
              }
            } else if (msg.content) {
              segments.push({ type: "text", content: msg.content });
            }
            return (
              <div className="space-y-1.5">
                {segments.map((seg, i) => {
                  if (seg.type === "reasoning") {
                    return <ReasoningBlock key={i} content={seg.content} streaming={false} />;
                  }
                  if (seg.type === "tool") {
                    const data = parseToolProcess(seg.json);
                    return data ? <ToolProcessCard key={i} data={data} /> : null;
                  }
                  // text → markdown
                  return (
                    <div key={i} className="doc-prose !text-sm">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{stripToolNarration(seg.content)}</ReactMarkdown>
                    </div>
                  );
                })}
              </div>
            );
          }
          return null;
        })()}
        {isUser ? (
          <>
            <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
            {onEdit && (
              <button
                onClick={() => onEdit(msg.id)}
                className="absolute -top-2 -left-2 w-6 h-6 rounded-full bg-background border border-border shadow-soft grid place-items-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[hsl(var(--surface-2))]"
                title="编辑并重发"
              >
                <Pencil className="w-3 h-3 text-muted-foreground" />
              </button>
            )}
          </>
        ) : msg.deepResearch ? (
          <div className="w-full">
            <DeepResearchView state={msg.deepResearch} />
          </div>
        ) : null}
        {/* 操作按钮（非用户、非深度研究时显示） */}
        {!isUser && !msg.deepResearch && (
          <div className="mt-2 flex items-center gap-1 -mb-1 opacity-60 group-hover:opacity-100 transition-opacity">
            <button
              onClick={() => copy(msg.content)}
              className="h-6 px-2 text-[11px] rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] flex items-center gap-1"
              title="复制 Markdown"
            >
              {copied ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
              {copied ? "已复制" : "复制"}
            </button>
            {onRegenerate && (
              <button
                onClick={() => onRegenerate(msg.id)}
                className="h-6 px-2 text-[11px] rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] flex items-center gap-1"
                title="重新生成"
              >
                <RotateCw className="w-3 h-3" /> 重新生成
              </button>
            )}
            <div className="flex-1" />
            <button
              onClick={() => setFb("up")}
              className={cn(
                "h-6 w-6 grid place-items-center rounded hover:bg-[hsl(var(--surface-2))] transition-colors",
                feedback === "up" ? "text-success" : "text-muted-foreground"
              )}
              title="有帮助"
            >
              <ThumbsUp className="w-3 h-3" />
            </button>
            <button
              onClick={() => setFb("down")}
              className={cn(
                "h-6 w-6 grid place-items-center rounded hover:bg-[hsl(var(--surface-2))] transition-colors",
                feedback === "down" ? "text-destructive" : "text-muted-foreground"
              )}
              title="不太行"
            >
              <ThumbsDown className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
      {skillMd && !skillSaved && (
        <button
          onClick={handleSaveSkill}
          disabled={savingSkill}
          className="mt-1 h-6 px-2 text-[11px] rounded-md bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50 flex items-center gap-1 transition-colors"
          title={`保存 Skill「${skillMd.frontmatter.name}」到后端`}
        >
          <Sparkles className="w-3 h-3" />
          {savingSkill ? "保存中..." : `保存为 Skill：${skillMd.frontmatter.name}`}
        </button>
      )}
      {!isUser && onSaveToWorkspace && !savedWs && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {/* ★ 每个代码块独立保存按钮 */}
          {codeBlocks.map((block, idx) => (
            <button
              key={idx}
              onClick={() => handleSaveToWorkspace(idx)}
              className="h-6 px-2 text-[11px] rounded-md bg-green-500/10 text-green-600 hover:bg-green-500/20 flex items-center gap-1 transition-colors"
              title={`保存代码块 ${idx + 1}${block.language ? ` (${block.language})` : ""}到工作区`}
            >
              <Save className="w-3 h-3" />
              保存代码
              {codeBlocks.length > 1 && (
                <span className="ml-0.5 text-[9px] opacity-60 font-mono bg-muted px-1 rounded">{idx + 1}</span>
              )}
              {block.language && (
                <span className="text-[9px] opacity-60 font-mono">{block.language}</span>
              )}
            </button>
          ))}
          {/* ★ 保存全文为 .md */}
          <button
            onClick={handleSaveMarkdownToWorkspace}
            className="h-6 px-2 text-[11px] rounded-md bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 flex items-center gap-1 transition-colors"
            title="保存完整回复为 Markdown 文件"
          >
            <FileText className="w-3 h-3" />
            保存全文 (.md)
          </button>
        </div>
      )}
      <Dialog open={saveWsOpen} onOpenChange={(v) => { if (!v) setSaveWsOpen(false); }}>
        <DialogContent className="sm:max-w-md overflow-hidden">
          <DialogHeader>
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-green-500/20 to-emerald-500/20 grid place-items-center mb-2">
              <FolderOpen className="w-5 h-5 text-green-500" />
            </div>
            <DialogTitle>保存到工作区</DialogTitle>
            <p className="text-xs text-muted-foreground">
              {saveWsType === "markdown"
                ? "将完整 AI 回复保存为 Markdown 文件"
                : <>将 AI 生成的代码保存为文件
                  {codeBlocks[saveWsBlockIdx]?.language && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-px rounded text-[10px] bg-muted text-muted-foreground font-mono">
                      {codeBlocks[saveWsBlockIdx].language}
                    </span>
                  )}
                </>}
            </p>
          </DialogHeader>
          <div className="space-y-3 overflow-hidden">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">文件名</label>
              <Input
                value={saveWsFilename}
                onChange={(e) => setSaveWsFilename(e.target.value)}
                placeholder="generated.txt"
                className="h-9 text-sm font-mono w-full"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmSaveToWorkspace();
                }}
              />
            </div>
            {saveWsType === "markdown" ? (
              <div className="space-y-1 min-w-0">
                <label className="text-xs font-medium text-muted-foreground">内容预览</label>
                <ScrollArea className="h-20 rounded-md border border-border bg-[hsl(var(--surface-2))]">
                  <pre className="text-[11px] font-mono text-muted-foreground whitespace-pre-wrap break-all px-3 py-2 overflow-x-hidden">
                    {msg.content.slice(0, 300)}{msg.content.length > 300 ? "\n…" : ""}
                  </pre>
                </ScrollArea>
              </div>
            ) : codeBlocks[saveWsBlockIdx] ? (
              <div className="space-y-1 min-w-0">
                <label className="text-xs font-medium text-muted-foreground">内容预览</label>
                <ScrollArea className="h-20 rounded-md border border-border bg-[hsl(var(--surface-2))]">
                  <pre className="text-[11px] font-mono text-muted-foreground whitespace-pre-wrap break-all px-3 py-2 overflow-x-hidden">
                    {codeBlocks[saveWsBlockIdx].code.slice(0, 200)}{codeBlocks[saveWsBlockIdx].code.length > 200 ? "\n…" : ""}
                  </pre>
                </ScrollArea>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setSaveWsOpen(false)}>取消</Button>
            <Button size="sm" onClick={confirmSaveToWorkspace} disabled={savingWs || !saveWsFilename.trim()} className="gap-1">
              <Save className="w-3.5 h-3.5" />
              {savingWs ? "保存中..." : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* {skillIntent && !skillMd && onRequestSkillFormat && (
        <button
          onClick={onRequestSkillFormat}
          className="mt-1 h-6 px-2 text-[11px] rounded-md bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 flex items-center gap-1 transition-colors"
          title="AI 似乎生成了 skill，但格式不标准，点击让 AI 重新输出标准格式"
        >
          <Sparkles className="w-3 h-3" />
          格式不标准，点击重新生成
        </button>
      )} */}
      <span className="text-[10px] text-subtle mt-0.5 px-1">{msg.time}</span>
    </div>
    </div>
  );
});
