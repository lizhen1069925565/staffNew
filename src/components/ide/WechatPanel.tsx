import { useState, useEffect, useRef, useCallback } from "react";
import {
  MessageCircle, Send, RefreshCw, Smartphone, Terminal,
  ChevronLeft, Bot, User, Wrench, Loader2, Wifi, WifiOff,
  ArrowRightLeft, CheckCheck,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import {
  fetchHermesSessions,
  fetchHermesSessionMessages,
  fetchHermesDashboardStatus,
  fetchWechatSessions,
  hermesChatStream,
  wechatSyncMessages,
  wechatChatToWeixin,
  wechatChatToWeixinStream,
  type HermesSession,
  type HermesSessionMessage,
} from "@/lib/api";
import { ScrollArea } from "@/components/ui/scroll-area";

/* ─── 平台图标映射 ─── */
function PlatformIcon({ platform }: { platform?: string }) {
  const p = (platform ?? "").toLowerCase();
  if (p.includes("weixin") || p.includes("wechat") || p.includes("微信"))
    return <Smartphone className="w-3.5 h-3.5 text-green-500" />;
  if (p.includes("telegram")) return <MessageCircle className="w-3.5 h-3.5 text-blue-400" />;
  if (p.includes("discord")) return <MessageCircle className="w-3.5 h-3.5 text-indigo-400" />;
  if (p.includes("cli") || p.includes("tui")) return <Terminal className="w-3.5 h-3.5 text-muted-foreground" />;
  return <MessageCircle className="w-3.5 h-3.5 text-muted-foreground" />;
}

function formatTime(ts?: string | number): string {
  if (!ts) return "";
  const d = new Date(typeof ts === "number" ? ts * 1000 : ts);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString();
}

/* ─── 统一消息类型 ─── */
interface UnifiedMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  sender?: string;
  source?: "weixin" | "web" | "hermes";
  timestamp?: string | number;
  tool_calls?: Array<{ name: string; arguments: string }>;
  pushedToWeixin?: boolean;
}

/* ─── 消息气泡 ─── */
function MessageBubble({ msg }: { msg: UnifiedMessage }) {
  const isFromWeixin = msg.source === "weixin";
  const isUser = msg.role === "user";
  const isTool = msg.role === "tool";
  const isSystem = msg.role === "system";

  if (isSystem) {
    if (!msg.content) return null;
    return (
      <div className="text-center text-[10px] text-muted-foreground py-1">{msg.content}</div>
    );
  }

  if (isTool) {
    return (
      <div className="mx-4 my-1 rounded-md border border-border bg-[hsl(var(--surface-2))] px-3 py-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 mb-1 font-medium text-foreground">
          <Wrench className="w-3 h-3" /> 工具调用
          {msg.tool_calls?.map((tc, i) => (
            <span key={i} className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px]">{tc.name}</span>
          ))}
        </div>
        <div className="line-clamp-3 whitespace-pre-wrap">{msg.content}</div>
      </div>
    );
  }

  return (
    <div className={cn("flex gap-2 px-3 py-1.5", isFromWeixin && isUser ? "flex-row" : isUser ? "flex-row-reverse" : "flex-row")}>
      <div className={cn(
        "w-6 h-6 rounded-full grid place-items-center shrink-0 text-xs",
        isFromWeixin && isUser
          ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
          : isUser ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--surface-2))] text-ai"
      )}>
        {isFromWeixin && isUser ? <Smartphone className="w-3.5 h-3.5" /> : isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
      </div>
      <div className="flex flex-col max-w-[80%]">
        {isFromWeixin && isUser && msg.sender && (
          <span className="text-[10px] text-muted-foreground mb-0.5 ml-1">{msg.sender}</span>
        )}
        <div className={cn(
          "rounded-lg px-3 py-2 text-sm",
          isFromWeixin && isUser
            ? "bg-green-50 text-green-900 dark:bg-green-900/20 dark:text-green-100 border border-green-200 dark:border-green-800"
            : isUser ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--surface-2))] text-foreground"
        )}>
          {isUser && !isFromWeixin ? (
            <div className="whitespace-pre-wrap">{msg.content}</div>
          ) : (
            <div className="prose prose-sm max-w-none dark:prose-invert [&_p]:my-1 [&_pre]:my-1 [&_ul]:my-1 [&_ol]:my-1">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 mt-0.5 ml-1">
          {isFromWeixin && isUser && (
            <span className="text-[9px] text-green-600 dark:text-green-400">← 微信</span>
          )}
          {msg.pushedToWeixin && (
            <span className="text-[9px] text-blue-500 flex items-center gap-0.5">
              <CheckCheck className="w-2.5 h-2.5" /> 已同步到微信
            </span>
          )}
          <span className="text-[9px] text-muted-foreground">{formatTime(msg.timestamp)}</span>
        </div>
      </div>
    </div>
  );
}

/* ─── localStorage 消息持久化 ─── */
const MSG_STORAGE_KEY = "wechat_messages_v2";

function loadAllMessages(): Record<string, UnifiedMessage[]> {
  try {
    const raw = localStorage.getItem(MSG_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function saveMessagesForSession(sessionId: string, msgs: UnifiedMessage[]) {
  try {
    const all = loadAllMessages();
    all[sessionId] = msgs;
    localStorage.setItem(MSG_STORAGE_KEY, JSON.stringify(all));
    console.log("[save] session:", sessionId, "msgs:", msgs.length);
  } catch (e) { console.error("[save] error:", e); }
}

function loadMessagesForSession(sessionId: string): UnifiedMessage[] {
  return loadAllMessages()[sessionId] ?? [];
}

/* ─── 主面板 ─── */
export function WechatPanel({ onClose }: { onClose?: () => void }) {
  const [sessions, setSessions] = useState<HermesSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UnifiedMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [msgLoading, setMsgLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [dashboardConnected, setDashboardConnected] = useState(false);
  const [weixinConnected, setWeixinConnected] = useState(false);
  const [showSessionList, setShowSessionList] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSyncTsRef = useRef<number>(0);
  const hasLoadedRef = useRef<Set<string>>(new Set());
  // 用于防抖保存（避免每帧都写 localStorage）
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 加载会话列表（合并 Hermes Dashboard + 自建 iLink 微信会话）
  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const [hermesData, wechatData] = await Promise.all([
        fetchHermesSessions().catch(() => []),
        fetchWechatSessions().catch(() => ({ sessions: [], weixin_connected: false })),
      ]);
      // 合并会话列表，去重
      const map = new Map<string, HermesSession>();
      for (const s of hermesData) map.set(s.id, s);
      for (const s of wechatData.sessions) map.set(s.id, s);
      setSessions(Array.from(map.values()));
      // 同步微信连接状态
      if (wechatData.weixin_connected) {
        setWeixinConnected(true);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  // 检测连接状态（Hermes Dashboard + 自建 iLink）
  const checkConnection = useCallback(async () => {
    try {
      const [status, wechatStatus] = await Promise.all([
        fetchHermesDashboardStatus().catch(() => ({})),
        fetchWechatSessions().catch(() => ({ sessions: [], weixin_connected: false, ilink_poll_running: false })),
      ]);
      setDashboardConnected(!!status.gateway_running);
      // 微信连接状态优先使用自建 iLink 长轮询状态
      setWeixinConnected(wechatStatus.weixin_connected || wechatStatus.ilink_poll_running);
    } catch {
      setDashboardConnected(false);
      setWeixinConnected(false);
    }
  }, []);

  // 初始化
  useEffect(() => {
    loadSessions();
    checkConnection();
  }, [loadSessions, checkConnection]);

  // ══════════════════════════════════════════════
  //  核心修复：增量合并消息，永远不覆盖已有消息
  // ══════════════════════════════════════════════

  /**
   * 将新消息合并到 messages 状态（增量模式，不覆盖）
   * ★ 同步保存到 localStorage，防止组件重载丢失
   */
  const mergeMessages = useCallback((newMsgs: UnifiedMessage[]) => {
    if (newMsgs.length === 0) return;
    setMessages(prev => {
      const existingIds = new Set(prev.map(m => String(m.id)));
      const toAdd = newMsgs.filter(m => !existingIds.has(String(m.id)));
      if (toAdd.length === 0) return prev;
      console.log("[mergeMessages] adding", toAdd.length, "new msgs, existing:", prev.length);
      const next = [...prev, ...toAdd].sort((a, b) => {
        const ta = a.timestamp ? new Date(a.timestamp as string | number).getTime() : 0;
        const tb = b.timestamp ? new Date(b.timestamp as string | number).getTime() : 0;
        return ta - tb;
      });
      // 同步保存
      if (activeSessionId) saveMessagesForSession(activeSessionId, next);
      return next;
    });
  }, [activeSessionId]);

  // 加载会话消息（增量合并）
  const loadMessages = useCallback(async (sessionId: string) => {
    setMsgLoading(true);
    try {
      const session = sessions.find(s => s.id === sessionId);
      const isWeixin = session?.source === "weixin";

      if (isWeixin) {
        // ★ 微信会话：不再从 Hermes Dashboard 获取（weixin disconnected）
        // 消息已由 syncWeixinMessages 从自建存储同步
        hasLoadedRef.current.add(sessionId);
      } else {
        const msgs = await fetchHermesSessionMessages(sessionId);
        const unified: UnifiedMessage[] = msgs.map(m => ({
          id: String(m.id),
          role: m.role as UnifiedMessage["role"],
          content: m.content ?? "",
          source: "hermes",
          timestamp: m.timestamp,
          tool_calls: m.tool_calls,
        }));
        mergeMessages(unified);

        // 记录已加载
        hasLoadedRef.current.add(sessionId);

        // 更新同步时间戳
        const maxTs = Math.max(...msgs.map(m => m.timestamp ? new Date(m.timestamp).getTime() / 1000 : 0), 0);
        if (maxTs > lastSyncTsRef.current) lastSyncTsRef.current = maxTs;
      }
    } catch { /* ignore */ }
    setMsgLoading(false);
  }, [sessions, mergeMessages]);

  // 同步微信消息（增量同步）
  const syncWeixinMessages = useCallback(async () => {
    try {
      const result = await wechatSyncMessages(lastSyncTsRef.current, 50);
      if (result.weixin_connected) setWeixinConnected(true);

      // 更新会话列表
      if (result.sessions.length > 0) {
        setSessions(prev => {
          const map = new Map(prev.map(s => [s.id, s]));
          for (const s of result.sessions) map.set(s.id, s);
          return Array.from(map.values());
        });
      }

      // 合并消息到当前聊天
      if (result.messages.length > 0) {
        // ★ 使用后端返回的 ts_num（数字时间戳，秒级）来更新同步游标，避免 ISO 字符串导致 NaN
        const maxTs = Math.max(...result.messages.map(m => (m as any).ts_num ?? 0), 0);
        if (maxTs > lastSyncTsRef.current) lastSyncTsRef.current = maxTs;

        const unified: UnifiedMessage[] = result.messages.map(m => ({
          id: String(m.id),
          role: m.role as UnifiedMessage["role"],
          content: m.content ?? "",
          source: "weixin",
          sessionId: m.session_id,
          timestamp: (m as any).ts_num ? (m as any).ts_num * 1000 : m.timestamp,  // ★ 优先用数字时间戳(ms)
          tool_calls: m.tool_calls as Array<{ name: string; arguments: string }> | undefined,
        }));

        mergeMessages(unified);
      }
    } catch { /* ignore */ }
  }, [mergeMessages]);

  // 选中会话
  const selectSession = async (sessionId: string) => {
    console.log("[selectSession]", sessionId);
    setActiveSessionId(sessionId);
    setShowSessionList(false);
    // 从本地缓存恢复消息（增量合并，不覆盖已有消息）
    const cached = loadMessagesForSession(sessionId);
    console.log("[selectSession] cached msgs:", cached.length);
    if (cached.length > 0) {
      mergeMessages(cached); // ★ 增量合并，不覆盖
    }
    // 首次进入时从后端增量同步
    if (!hasLoadedRef.current.has(sessionId)) {
      await loadMessages(sessionId);
    }
  };

  // 返回会话列表
  const goBack = () => {
    setShowSessionList(true);
    if (pollRef.current) clearInterval(pollRef.current);
  };

  // ★ 进入会话时同步一次（轮询已禁用，避免干扰诊断）
  useEffect(() => {
    if (!activeSessionId || showSessionList) return;
    // 加载本地缓存（增量合并，不覆盖）
    const cached = loadMessagesForSession(activeSessionId);
    if (cached.length > 0) {
      mergeMessages(cached);
    }
    // 立即同步一次
    syncWeixinMessages();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [activeSessionId, showSessionList, syncWeixinMessages, mergeMessages]);

  // 调试：监听 messages 变化
  useEffect(() => {
    console.log("[messages] changed:", messages.length, "items", messages.map(m => ({ id: m.id, role: m.role, content: m.content?.slice(0, 20) })));
  }, [messages]);

  // 调试：监听 activeSessionId 变化
  useEffect(() => {
    console.log("[activeSessionId] changed:", activeSessionId);
  }, [activeSessionId]);

  // 消息滚动到底
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ★ messages 持久化到 localStorage（组件卸载时立即保存，防止定时器被清除）
  useEffect(() => {
    if (!activeSessionId || messages.length === 0) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveMessagesForSession(activeSessionId, messages);
    }, 50);
    return () => {
      // 卸载时立即保存，不要清除定时器！
      if (activeSessionId && messages.length > 0) {
        saveMessagesForSession(activeSessionId, messages);
      }
    };
  }, [messages, activeSessionId]);

  // 发送消息
  const handleSend = async () => {
    if (!input.trim() || !activeSessionId) return;
    const text = input.trim();
    setInput("");
    setSending(true);

    const session = sessions.find(s => s.id === activeSessionId);
    const isWeixinSession = session?.source === "weixin";
    console.log("[handleSend] isWeixinSession:", isWeixinSession, "weixinConnected:", weixinConnected);

    // 本地追加 user 消息
    const tempId = `web-${Date.now()}`;
    const tempMsg: UnifiedMessage = {
      id: tempId,
      role: "user",
      content: text,
      source: "web",
      timestamp: Date.now(),
    };
    setMessages(prev => {
      const next = [...prev, tempMsg];
      if (activeSessionId) saveMessagesForSession(activeSessionId, next);
      return next;
    });
    console.log("[handleSend] added user msg, total:", messages.length + 1);

    try {
      if (isWeixinSession && weixinConnected) {
        // ★ 双向同步模式
        const assistantId = `ai-${Date.now()}`;
        const assistantMsg: UnifiedMessage = {
          id: assistantId,
          role: "assistant",
          content: "",
          source: "web",
          pushedToWeixin: true,
          timestamp: Date.now(),
        };
        setMessages(prev => {
          const next = [...prev, assistantMsg];
          if (activeSessionId) saveMessagesForSession(activeSessionId, next);
          return next;
        });

        let fullText = "";
        const resp = await wechatChatToWeixinStream({
          message: text,
          session_id: activeSessionId,
        });

        if (resp.ok && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmedLine = line.replace(/\r$/, "");
              if (!trimmedLine.startsWith("data: ")) continue;
              const data = trimmedLine.slice(6).trim();
              if (data === "[DONE]") continue;
              try {
                const parsed = JSON.parse(data);
                const delta = parsed.choices?.[0]?.delta?.content ?? "";
                if (delta) {
                  fullText += delta;
                  setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: fullText } : m));
                }
              } catch { /* skip */ }
            }
          }

          // 完成
          setMessages(prev => {
            const next = prev.map(m =>
              m.id === assistantId ? { ...m, content: fullText || "(AI 回复完成)" } : m
            );
            if (activeSessionId) saveMessagesForSession(activeSessionId, next);
            return next;
          });
        } else {
          // 流式失败，回退到非流式
          const result = await wechatChatToWeixin({ message: text, session_id: activeSessionId });
          setMessages(prev => {
            const next = prev.map(m =>
              m.id === assistantId ? { ...m, content: result.reply || "发送失败", pushedToWeixin: result.pushed_to_weixin } : m
            );
            if (activeSessionId) saveMessagesForSession(activeSessionId, next);
            return next;
          });
        }
      } else {
        // 普通模式
        let fullText = "";
        const assistantId = `ai-${Date.now()}`;
        const assistantMsg: UnifiedMessage = {
          id: assistantId,
          role: "assistant",
          content: "",
          source: "web",
          timestamp: Date.now(),
        };
        setMessages(prev => {
          const next = [...prev, assistantMsg];
          if (activeSessionId) saveMessagesForSession(activeSessionId, next);
          return next;
        });

        await hermesChatStream(
          [{ role: "user", content: text }],
          (delta) => {
            fullText += delta;
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: fullText } : m));
          },
          (finalText) => {
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: finalText } : m));
          },
          (err) => console.error("发送失败", err),
        );
      }
    } catch (err) {
      console.error("[handleSend] 发送消息失败", err);
      // ★ 出错时更新 assistant 消息为错误提示，而不是留空
      const lastAssistant = messages[messages.length - 1];
      if (lastAssistant?.role === "assistant" && !lastAssistant.content) {
        setMessages(prev => {
          const next = prev.map(m =>
            m.id === lastAssistant.id ? { ...m, content: "❌ 发送失败，请重试" } : m
          );
          if (activeSessionId) saveMessagesForSession(activeSessionId, next);
          return next;
        });
      }
    }
    setSending(false);
    console.log("[handleSend] done, final messages:", messages.length);
  };

  const activeSession = sessions.find(s => s.id === activeSessionId);
  const isWeixinChat = activeSession?.source === "weixin" && weixinConnected;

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
            {showSessionList ? "微信桥接" : activeSession?.title ?? "对话"}
          </span>
          {!showSessionList && isWeixinChat && (
            <span className="text-[9px] px-1.5 py-0.5 rounded border border-green-300 text-green-600 dark:text-green-400 flex items-center gap-0.5">
              <ArrowRightLeft className="w-2.5 h-2.5" /> 同步
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {weixinConnected && <span title="微信已连接"><Wifi className="w-3 h-3 text-green-500" /></span>}
          {dashboardConnected && !weixinConnected && <span title="Dashboard"><Wifi className="w-3 h-3 text-blue-400" /></span>}
          {!dashboardConnected && <span title="未连接"><WifiOff className="w-3 h-3 text-red-400" /></span>}
          <button
            onClick={() => { loadSessions(); checkConnection(); syncWeixinMessages(); }}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="刷新"
          >
            <RefreshCw className={cn("w-3 h-3 text-muted-foreground", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {/* 连接状态提示 */}
      {showSessionList && weixinConnected && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-md border border-green-200 bg-green-50 dark:bg-green-900/20 dark:border-green-800 text-[11px] text-green-700 dark:text-green-300">
          <div className="flex items-center gap-1 font-medium mb-0.5">
            <Wifi className="w-3 h-3" /> 微信已连接 · 双向同步
          </div>
          <div className="text-green-600 dark:text-green-400">点击微信会话查看消息，网页发送的消息会同步到微信。</div>
        </div>
      )}
      {showSessionList && !dashboardConnected && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 text-[11px] text-amber-700 dark:text-amber-300">
          <div className="font-medium mb-0.5">Hermes 服务未连接</div>
          <div className="text-amber-600 dark:text-amber-400">请先启动 Hermes Agent (端口 8642)。</div>
        </div>
      )}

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
                <PlatformIcon platform={s.platform ?? s.source} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium truncate">{s.title || s.id}</div>
                  <div className="text-[10px] text-muted-foreground truncate">{s.preview}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {s.source === "weixin" && weixinConnected && (
                    <span className="text-[8px] px-1 py-0.5 rounded border border-green-300 text-green-600">同步</span>
                  )}
                  <span className="text-[10px] text-subtle">{formatTime(s.updated_at ?? s.last_active)}</span>
                </div>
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
                <div className="text-center py-8 text-xs text-muted-foreground">
                  {isWeixinChat ? "暂无消息 · 发送消息将同步到微信" : "暂无消息"}
                </div>
              ) : (
                messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)
              )}
              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>

          {/* 输入框 */}
          <div className="border-t border-border p-2 shrink-0">
            {isWeixinChat && (
              <div className="flex items-center gap-1 mb-1.5 px-1">
                <ArrowRightLeft className="w-3 h-3 text-green-500" />
                <span className="text-[10px] text-green-600 dark:text-green-400">
                  双向同步：消息会同步到微信 ↔ 网页
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                placeholder={isWeixinChat ? "发送消息（同步到微信）..." : "发送消息..."}
                className="flex-1 h-8 px-3 text-xs rounded-md bg-[hsl(var(--surface-2))] border border-transparent focus:border-primary/40 focus:outline-none"
                disabled={sending}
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
