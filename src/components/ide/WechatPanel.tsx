import { useState, useEffect, useRef, useCallback } from "react";
import {
  MessageCircle, Send, RefreshCw, Smartphone, Terminal,
  ChevronLeft, Bot, User, Wrench, Loader2, Wifi, WifiOff,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import {
  fetchHermesSessions,
  fetchHermesSessionMessages,
  fetchHermesDashboardStatus,
  hermesChatStream,
  type HermesSession,
  type HermesSessionMessage,
} from "@/lib/api";
import { ScrollArea } from "@/components/ui/scroll-area";

/* ─── 平台图标映射 ─── */
function PlatformIcon({ platform }: { platform?: string }) {
  const p = (platform ?? "").toLowerCase();
  if (p.includes("wechat") || p.includes("微信") || p.includes("clawbot"))
    return <Smartphone className="w-3.5 h-3.5 text-green-500" />;
  if (p.includes("telegram")) return <MessageCircle className="w-3.5 h-3.5 text-blue-400" />;
  if (p.includes("discord")) return <MessageCircle className="w-3.5 h-3.5 text-indigo-400" />;
  if (p.includes("slack")) return <MessageCircle className="w-3.5 h-3.5 text-purple-400" />;
  if (p.includes("cli") || p.includes("tui")) return <Terminal className="w-3.5 h-3.5 text-muted-foreground" />;
  return <MessageCircle className="w-3.5 h-3.5 text-muted-foreground" />;
}

function formatTime(ts?: string): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString();
}

/* ─── 消息气泡 ─── */
function MessageBubble({ msg }: { msg: HermesSessionMessage }) {
  const isUser = msg.role === "user";
  const isTool = msg.role === "tool" || msg.role === "function";
  const isSystem = msg.role === "system";

  if (isSystem) {
    return (
      <div className="text-center text-[10px] text-muted-foreground py-1">
        {msg.content}
      </div>
    );
  }

  if (isTool) {
    return (
      <div className="mx-4 my-1 rounded-md border border-border bg-[hsl(var(--surface-2))] px-3 py-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 mb-1 font-medium text-foreground">
          <Wrench className="w-3 h-3" /> 工具调用
          {msg.tool_calls?.map((tc, i) => (
            <span key={i} className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px]">
              {tc.name}
            </span>
          ))}
        </div>
        <div className="line-clamp-3 whitespace-pre-wrap">{msg.content}</div>
      </div>
    );
  }

  return (
    <div className={cn("flex gap-2 px-3 py-1.5", isUser ? "flex-row-reverse" : "flex-row")}>
      <div className={cn(
        "w-6 h-6 rounded-full grid place-items-center shrink-0 text-xs",
        isUser ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--surface-2))] text-ai"
      )}>
        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
      </div>
      <div className={cn(
        "max-w-[80%] rounded-lg px-3 py-2 text-sm",
        isUser
          ? "bg-primary text-primary-foreground"
          : "bg-[hsl(var(--surface-2))] text-foreground"
      )}>
        {isUser ? (
          <div className="whitespace-pre-wrap">{msg.content}</div>
        ) : (
          <div className="prose prose-sm max-w-none dark:prose-invert [&_p]:my-1 [&_pre]:my-1 [&_ul]:my-1 [&_ol]:my-1">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── 主面板 ─── */
export function WechatPanel({ onClose }: { onClose?: () => void }) {
  const [sessions, setSessions] = useState<HermesSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<HermesSessionMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [msgLoading, setMsgLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [dashboardConnected, setDashboardConnected] = useState(false);
  const [showSessionList, setShowSessionList] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 加载会话列表
  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchHermesSessions();
      setSessions(data);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  // 检测 Dashboard 连接状态
  const checkConnection = useCallback(async () => {
    try {
      const status = await fetchHermesDashboardStatus();
      setDashboardConnected(!!status.gateway_running);
    } catch {
      setDashboardConnected(false);
    }
  }, []);

  // 初始化
  useEffect(() => {
    loadSessions();
    checkConnection();
  }, [loadSessions, checkConnection]);

  // 加载会话消息
  const loadMessages = useCallback(async (sessionId: string) => {
    setMsgLoading(true);
    try {
      const msgs = await fetchHermesSessionMessages(sessionId);
      setMessages(msgs);
    } catch { /* ignore */ }
    setMsgLoading(false);
  }, []);

  // 选中会话
  const selectSession = async (sessionId: string) => {
    setActiveSessionId(sessionId);
    setShowSessionList(false);
    await loadMessages(sessionId);
  };

  // 返回会话列表
  const goBack = () => {
    setShowSessionList(true);
    if (pollRef.current) clearInterval(pollRef.current);
  };

  // 自动轮询新消息（每 10 秒）
  useEffect(() => {
    if (!activeSessionId || showSessionList) return;
    pollRef.current = setInterval(() => {
      loadMessages(activeSessionId);
    }, 10000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [activeSessionId, showSessionList, loadMessages]);

  // 消息滚动到底
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // 发送消息（通过 Hermes chat API + conversation 参数）
  const handleSend = async () => {
    if (!input.trim() || !activeSessionId) return;
    const text = input.trim();
    setInput("");
    setSending(true);

    // 先在本地追加一条 user 消息
    const tempMsg: HermesSessionMessage = {
      id: `temp-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempMsg]);

    try {
      // 找到当前会话的 conversation name（使用 session title 或 id）
      const session = sessions.find((s) => s.id === activeSessionId);
      const convName = session?.title ?? activeSessionId;

      // 通过 Hermes chat API 发送，流式输出
      let fullText = "";
      const assistantMsg: HermesSessionMessage = {
        id: `resp-${Date.now()}`,
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      await hermesChatStream(
        [{ role: "user", content: text }],
        (delta) => {
          fullText += delta;
          setMessages((prev) =>
            prev.map((m) => m.id === assistantMsg.id ? { ...m, content: fullText } : m)
          );
        },
        (finalText) => {
          setMessages((prev) =>
            prev.map((m) => m.id === assistantMsg.id ? { ...m, content: finalText } : m)
          );
        },
        (err) => {
          console.error("发送消息失败", err);
        },
        {
          // Hermes Responses API 使用 conversation 参数
          // 但我们当前用的是 /v1/chat/completions，需要在 body 中传 conversation
          // 这里通过自定义 header 或额外参数传递
        }
      );
    } catch (err) {
      console.error("发送消息失败", err);
    }
    setSending(false);

    // 发送后刷新一次消息列表
    setTimeout(() => loadMessages(activeSessionId), 2000);
  };

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border shrink-0">
        <div className="flex items-center gap-2">
          {!showSessionList && (
            <button onClick={goBack} className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))]">
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">
            {showSessionList ? "微信桥接" : sessions.find((s) => s.id === activeSessionId)?.title ?? "对话"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {dashboardConnected ? (
            <Wifi className="w-3 h-3 text-green-500" />
          ) : (
            <WifiOff className="w-3 h-3 text-red-400" />
          )}
          <button
            onClick={() => { loadSessions(); if (activeSessionId) loadMessages(activeSessionId); }}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="刷新"
          >
            <RefreshCw className={cn("w-3 h-3 text-muted-foreground", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {/* 会话列表 或 消息流 */}
      {showSessionList ? (
        <ScrollArea className="flex-1">
          <div className="py-1">
            {sessions.length === 0 && !loading && (
              <div className="text-center py-8 text-xs text-muted-foreground">
                {dashboardConnected ? "暂无会话" : "Hermes Dashboard 未连接"}
              </div>
            )}
            {sessions.map((s) => (
              <button
                key={s.id}
                onClick={() => selectSession(s.id)}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[hsl(var(--surface-2))] text-left transition-colors"
              >
                <PlatformIcon platform={s.platform} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium truncate">{s.title || s.id}</div>
                  <div className="text-[10px] text-muted-foreground truncate">{s.preview}</div>
                </div>
                <div className="text-[10px] text-subtle shrink-0">
                  {formatTime(s.updated_at)}
                </div>
                {s.is_live && (
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 pulse-dot shrink-0" />
                )}
              </button>
            ))}
          </div>
        </ScrollArea>
      ) : (
        <>
          {/* 消息流 */}
          <ScrollArea className="flex-1">
            <div className="py-2">
              {msgLoading && messages.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                  <Loader2 className="w-3 h-3 animate-spin" /> 加载中...
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center py-8 text-xs text-muted-foreground">暂无消息</div>
              ) : (
                messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)
              )}
              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>

          {/* 输入框 */}
          <div className="border-t border-border p-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                placeholder="发送消息到微信会话..."
                className="flex-1 h-8 px-3 text-xs rounded-md bg-[hsl(var(--surface-2))] border border-transparent focus:border-primary/40 focus:outline-none"
                disabled={sending || !activeSessionId}
              />
              <button
                onClick={handleSend}
                disabled={sending || !input.trim()}
                className="h-8 w-8 rounded-md ai-gradient text-white grid place-items-center hover:opacity-95 disabled:opacity-40 shrink-0"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
