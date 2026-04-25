import { useState, useRef, useEffect } from "react";
import { Sparkles, Send, Paperclip, AtSign, ChevronDown, ChevronUp, MessageCircle, Copy, Check, X, Plus, History, Quote, SlidersHorizontal, Zap, Eye, FileText, Image as ImageIcon, Square, Settings, Wand2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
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
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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

interface Props {
  messages: ChatMessage[];
  activeDoc: string;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  citations: Citation[];
  onRemoveCitation: (id: string) => void;
  onClearCitations: () => void;
  /** 点击引用跳转到对应文档 */
  onNavigateCitation?: (docId?: string, docName?: string) => void;
  onSend: (text: string, attachments?: ChatAttachment[]) => void;
  onApplyToDoc: (snippet: string) => void;
  onClose?: () => void;
  onOpenAgentConfig?: () => void;
  activeAgentName?: string;
  hermesConnected?: boolean;
  agentBusy?: boolean;
  /** 流式输出内容，非 null 时表示正在流式输出 */
  streamingContent?: string | null;
  /** 点击终止按钮 */
  onStop?: () => void;
}

export function AIPanel(props: Props) {
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(true);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [previewAttach, setPreviewAttach] = useState<ChatAttachment | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hermesConnected = props.hermesConnected ?? true;
  const busy = props.agentBusy ?? false;
  const [polishing, setPolishing] = useState(false);

  const handlePolish = async () => {
    const text = input.trim();
    if (!text || polishing) return;
    setPolishing(true);
    try {
      const { data, error } = await supabase.functions.invoke("polish-text", { body: { text } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const polished = (data?.polished ?? "").toString().trim();
      if (polished) {
        setInput(polished);
        setTimeout(() => textareaRef.current?.focus(), 0);
      } else {
        toast({ title: "润色失败", description: "未返回内容" });
      }
    } catch (e: any) {
      toast({ title: "润色失败", description: e?.message ?? "请稍后再试", variant: "destructive" });
    } finally {
      setPolishing(false);
    }
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [props.messages, props.streamingContent]);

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

  const insertAtMention = (name: string) => {
    setInput((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${name} `);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const send = () => {
    if (!input.trim() && attachments.length === 0) return;
    if (busy) return;
    props.onSend(input.trim(), attachments.length > 0 ? attachments : undefined);
    setInput("");
    setAttachments([]);
  };

  return (
    <div className="flex flex-col h-full bg-[hsl(var(--surface))]">
      <div className="flex items-center gap-2 h-10 px-2 border-b border-border">
        <div className="flex items-center gap-1.5 px-2 h-7 text-xs font-medium text-foreground">
          <MessageCircle className="w-3.5 h-3.5 text-primary" />
          Chat
        </div>
        <div className="flex-1" />
        <button onClick={() => setHistoryOpen((v) => !v)} className={cn("p-1 rounded hover:bg-[hsl(var(--surface-2))]", historyOpen && "bg-[hsl(var(--surface-2))] text-primary")} title="对话历史">
          <History className="w-4 h-4 text-muted-foreground" />
        </button>
        <button onClick={() => { props.onNewConversation(); }} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="新建对话">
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
            <ConversationList
              conversations={props.conversations}
              activeId={props.activeConversationId}
              onSelect={(id) => { props.onSelectConversation(id); }}
              onNew={() => { props.onNewConversation(); }}
              onRename={props.onRenameConversation}
              onDelete={props.onDeleteConversation}
            />
          </div>
        )}
        <div className="flex-1 flex flex-col min-w-0">
          <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3 space-y-3">
            {props.messages.length === 0 && (
              <div className="text-center py-12">
                <div className="w-10 h-10 rounded-xl ai-gradient mx-auto grid place-items-center text-white shadow-soft">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="mt-3 text-sm font-medium">开始新对话</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {hermesConnected ? "Agent 已就绪，可上传附件让 AI 阅读" : "Agent 未连接，请检查后端服务"}
                </div>
              </div>
            )}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-ai">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" /> Agent 思考中…
              </div>
            )}
            {props.messages
              .filter((m) => m.role === "user" || m.role === "assistant")
              .map((m) => (
              <ChatBubble key={m.id} msg={m} onApply={props.onApplyToDoc} onPreviewAttach={setPreviewAttach} />
            ))}
            {props.streamingContent !== null && props.streamingContent !== undefined && (
              <div className="flex flex-col items-start">
                <div className="max-w-[92%] rounded-lg px-3 py-2 text-sm bg-background border border-border shadow-soft">
                  <div className="doc-prose !text-sm">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{props.streamingContent}</ReactMarkdown>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="border-t border-border p-2.5 space-y-2">
            <CitationStack citations={props.citations} onRemove={props.onRemoveCitation} onClear={props.onClearCitations} onNavigate={props.onNavigateCitation} />
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {attachments.map((f, i) => (
                  <AttachmentTag key={`att-${i}`} attachment={f} onPreview={() => setPreviewAttach(f)} onRemove={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))} />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1">
              <ContextChip label={props.activeDoc} />
              <button
                onClick={() => insertAtMention("")}
                className="h-6 px-1.5 text-[11px] rounded-md border border-dashed border-border text-subtle hover:text-foreground hover:border-primary/40 flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3 h-3" /> 添加上下文
              </button>
            </div>
            <div className="rounded-lg border border-border bg-background focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20 transition">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
                }}
                rows={2}
                placeholder={busy ? "等待回复中…" : props.citations.length > 0 ? `针对 ${props.citations.length} 段引用提问…` : "问点什么，可上传附件让 AI 阅读…"}
                className="w-full bg-transparent px-3 py-2 text-sm resize-none focus:outline-none placeholder:text-subtle disabled:opacity-50"
                disabled={busy}
              />
              <div className="flex items-center gap-1 px-2 py-1.5 border-t border-border">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button title="引用文档" className="w-7 h-7 grid place-items-center rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] hover:text-foreground transition-colors">
                      <AtSign className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <DropdownMenuLabel className="text-[11px]">引用文档</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => insertAtMention(props.activeDoc)}>
                      <AtSign className="w-3.5 h-3.5 text-primary" />
                      <span className="truncate">{props.activeDoc}</span>
                      <span className="ml-auto text-[10px] text-subtle">当前</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertAtMention("")}>
                      <Plus className="w-3.5 h-3.5" />
                      <span>输入 @ 选择其他…</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />
                <button title="上传附件" onClick={() => fileInputRef.current?.click()} className="w-7 h-7 grid place-items-center rounded text-muted-foreground hover:bg-[hsl(var(--surface-2))] hover:text-foreground transition-colors">
                  <Paperclip className="w-3.5 h-3.5" />
                </button>
                <button
                  title="AI 润色当前输入"
                  onClick={handlePolish}
                  disabled={!input.trim() || polishing || busy}
                  className="h-7 px-2 rounded text-[11px] flex items-center gap-1 text-ai hover:bg-[hsl(var(--surface-2))] disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                >
                  {polishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                  润色
                </button>

                <div className="h-6 px-2 text-[11px] rounded flex items-center gap-1 text-muted-foreground">
                  <Zap className="w-3 h-3 text-ai" /> Agent
                </div>
                <div className="flex-1" />
                {busy && props.onStop ? (
                  <button 
                    onClick={props.onStop} 
                    className="flex items-center justify-center bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      padding: 0,
                      flexShrink: 0
                    }}
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                  
                ) : (
                  <button disabled={(!input.trim() && attachments.length === 0) || busy} onClick={send} className="h-7 px-2.5 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 flex items-center gap-1">
                    发送 <Send className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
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

/* ─── 附件预览弹窗 ─── */
function AttachmentPreviewDialog({ attachment, onClose }: { attachment: ChatAttachment | null; onClose: () => void }) {
  if (!attachment) return null;
  const isImage = attachment.mimeType?.startsWith("image/");
  return (
    <Dialog open={!!attachment} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            {isImage ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
            {attachment.name}
            {attachment.size && <span className="text-xs text-muted-foreground font-normal">{formatFileSize(attachment.size)}</span>}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-auto min-h-0">
          {isImage && attachment.dataUrl ? (
            <img src={attachment.dataUrl} alt={attachment.name} className="max-w-full rounded" />
          ) : attachment.content ? (
            <pre className="text-xs font-mono leading-5 whitespace-pre-wrap break-all p-3 bg-muted/30 rounded border">{attachment.content}</pre>
          ) : attachment.dataUrl ? (
            <div className="text-sm text-muted-foreground text-center py-8">
              <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" />
              二进制文件，无法预览文本内容
            </div>
          ) : (
            <div className="text-sm text-muted-foreground text-center py-8">无内容</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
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

/* ─── 消息气泡 ─── */
function ChatBubble({ msg, onApply, onPreviewAttach }: { msg: ChatMessage; onApply: (s: string) => void; onPreviewAttach: (a: ChatAttachment) => void }) {
  const isUser = msg.role === "user";
  const isMeta = msg.role === "system" || msg.role === "tool" || msg.role === "thinking";
  const [expandedCite, setExpandedCite] = useState<string | null>(null);
  const [metaExpanded, setMetaExpanded] = useState(false);

  // 思考/系统/工具消息：可收起的小字
  if (isMeta) {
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
    <div className={cn("flex flex-col", isUser ? "items-end" : "items-start")}>
      {msg.contextDocs && msg.contextDocs.length > 0 && (
        <div className="flex gap-1 mb-1 px-1">
          {msg.contextDocs.map((d) => (
            <span key={d} className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded flex items-center gap-1">
              <AtSign className="w-2.5 h-2.5" />{d}
            </span>
          ))}
        </div>
      )}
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
      <div className={cn(
        "max-w-[92%] rounded-lg px-3 py-2 text-sm",
        isUser ? "bg-[hsl(var(--surface-2))] text-foreground" : "bg-background border border-border shadow-soft",
      )}>
        {isUser ? (
          <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
        ) : (
          <div className="doc-prose !text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            <div className="mt-2 flex items-center gap-1 -mb-1">
              <button onClick={() => onApply(msg.content)} className="h-6 px-2 text-[11px] rounded ai-gradient text-white flex items-center gap-1 hover:opacity-90">
                <Check className="w-3 h-3" /> Apply 到文档
              </button>
              <button onClick={() => navigator.clipboard.writeText(msg.content)} className="h-6 px-2 text-[11px] rounded border border-border text-muted-foreground hover:bg-[hsl(var(--surface-2))] flex items-center gap-1">
                <Copy className="w-3 h-3" /> 复制
              </button>
            </div>
          </div>
        )}
      </div>
      <span className="text-[10px] text-subtle mt-0.5 px-1">{msg.time}</span>
    </div>
  );
}
