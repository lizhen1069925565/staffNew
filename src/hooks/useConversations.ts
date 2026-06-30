import { useEffect, useState, useCallback, useRef } from "react";
import type { ChatMessage, Conversation } from "@/data/mock";
import { fetchHermesSessions, fetchHermesSessionMessages, fetchHermesSessionDetail, deleteHermesSession, fetchWechatSessions, wechatSyncMessages, wechatHealth, type HermesSession, type HermesSessionMessage, type HermesMessageSummary, getCurrentUser } from "@/lib/api";
import { getItem, setItem } from "@/lib/storage";

/** 判断 Hermes session 是否属于当前用户
 * 微信会话（platform=wechat）不过滤，所有用户共享同一个微信 bot */
function _isCurrentUserSession(s: HermesSession): boolean {
  const user = getCurrentUser();
  if (!user) return true; // 匿名用户不过滤
  if (s.platform === "wechat") return true; // 微信会话全局共享
  const sid = (s.id ?? "").toLowerCase();
  return sid.startsWith(`user-${user}-`) || sid.startsWith(`user-${user.toLowerCase()}-`);
}

function _userPrefix(): string {
  const u = getCurrentUser();
  return u ? `u:${u}.` : "";
}

function _wsPrefix(ws: string): string {
  return ws ? `ws:${ws}.` : "";
}

function KEY(ws: string): string { return `V-Staffl.${_userPrefix()}${_wsPrefix(ws)}conversations.v1`; }
function ACTIVE_KEY(ws: string): string { return `V-Staffl.${_userPrefix()}${_wsPrefix(ws)}conversations.active`; }
function HERMES_MSG_KEY(ws: string): string { return `V-Staffl.${_userPrefix()}${_wsPrefix(ws)}hermes.messages.v1`; }

/* ─── IndexedDB 安全写入（配额远超 localStorage，降级容错） ─── */
async function safeSetItem(key: string, value: string): Promise<boolean> {
  try {
    await setItem(key, value);
    return true;
  } catch (e) {
    console.warn(`[useConversations] failed to persist ${key}:`, e);
    return false;
  }
}

/* ─── Hermes 消息缓存读写（IndexedDB） ─── */
async function loadHermesMessageCache(ws: string): Promise<Record<string, ChatMessage[]>> {
  try {
    const raw = await getItem(HERMES_MSG_KEY(ws));
    if (raw) return JSON.parse(raw);
  } catch {/* ignore */}
  return {};
}
async function saveHermesMessageCache(ws: string, cache: Record<string, ChatMessage[]>) {
  await safeSetItem(HERMES_MSG_KEY(ws), JSON.stringify(cache));
}

/* ─── Hermes 会话/消息 → Conversation/ChatMessage 转换 ─── */

function hermesSessionToConversation(s: HermesSession): Conversation {
  const ts = s.started_at ? s.started_at * 1000 : Date.now();
  const createdTs = s._local?.first_seen ? s._local.first_seen * 1000 : ts;
  const lastActive = s._local?.last_active ? s._local.last_active * 1000 : (typeof s.last_active === "number" && s.last_active > 0 ? s.last_active * 1000 : ts);
  const isWechat = s.platform === "wechat";
  const isUnbound = s.id === "weixin-unbound";
  // ★ 从 messages_summary 预填充消息摘要（显示预览用）
  const summaryMessages: ChatMessage[] = (s.messages_summary || []).map((m: HermesMessageSummary) => ({
    id: String(m.id),
    role: m.role as ChatMessage["role"],
    content: m.content_preview,
    time: m.timestamp ? new Date(m.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
  }));
  return {
    id: isWechat ? (isUnbound ? "hermes-weixin-unbound" : "hermes-weixin-persist") : `hermes-${s.id}`,
    title: s.title ?? s.preview ?? (isWechat ? (isUnbound ? "微信会话（未绑定）" : "微信会话") : (s.id ?? "")),
    messages: summaryMessages,
    createdAt: createdTs,
    updatedAt: lastActive,
    platform: isWechat ? "wechat" : (s.platform ?? "hermes"),
    hermesSessionId: isWechat ? (isUnbound ? "weixin-unbound" : "weixin-persist-v2") : s.id,
  };
}

function hermesMessageToChatMessage(m: HermesSessionMessage): ChatMessage {
  // 映射 Hermes 角色到 ChatMessage 角色
  let role: ChatMessage["role"] = "assistant";
  const r = (m.role ?? "").toLowerCase();
  if (r === "user") role = "user";
  else if (r === "system") role = "system";
  else if (r === "tool" || r === "function") role = "tool";
  else if (r === "thinking" || r === "thought") role = "thinking";
  // JSON 对象内容视为 thinking/system
  let content = m.content;
  if (content && content.trim().startsWith("{")) {
    try {
      const obj = JSON.parse(content);
      // ★ hermes.tool.process / 命令扫描结果 → 保留原始 JSON + tool 角色
      if ((obj.tool && obj.emoji && obj.toolCallId && obj.status) ||
          (obj.command && obj.pattern_key !== undefined && obj.description && obj.request_id)) {
        role = "tool";
        // 保持原始 JSON 内容不变
      }
      // 如果是 memory/profile 类型的结构化数据，格式化显示
      else if (obj.success !== undefined || obj.entries || obj.message || obj.target) {
        role = "thinking";
        const parts: string[] = [];
        if (obj.message) parts.push(obj.message);
        if (obj.entries && Array.isArray(obj.entries)) parts.push(...obj.entries);
        if (obj.target) parts.push(`目标: ${obj.target}`);
        if (obj.usage) parts.push(`用量: ${obj.usage}`);
        content = parts.join(" | ");
      } else {
        // 其他 JSON 对象也格式化
        role = r === "system" ? "system" : "thinking";
        content = Object.entries(obj).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
      }
    } catch {
      // JSON 解析失败保持原文
    }
  }
  return {
    id: m.id || `hm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role,
    content,
    time: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
  };
}

async function load(ws: string): Promise<Conversation[]> {
  // 从 IndexedDB 读取（降级到 localStorage）
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await getItem(KEY(ws));
      if (raw) {
        const parsed = JSON.parse(raw) as Conversation[];
        if (parsed.length > 0) return parsed;
      }
    } catch {/* ignore */}
  }
  // 确实为空，创建种子会话
  console.trace('[useConversations] load() 创建种子会话');
  const ts = Date.now();
  const seed: Conversation = {
    id: `c-${ts}`,
    title: "新对话",
    messages: [],
    createdAt: ts,
    updatedAt: ts,
    referencedDocs: [],
  };
  // 立即写入 IndexedDB，防止后续 load() 重复创建
  try { await safeSetItem(KEY(ws), JSON.stringify([seed])); } catch {/* ignore */}
  return [seed];
}

export function useConversations(workspace: string = "default") {
  const [localConversations, setLocalConversations] = useState<Conversation[]>([]);
  const [hermesConversations, setHermesConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [ready, setReady] = useState(false);
  const wsRef = useRef(workspace);
  wsRef.current = workspace;

  // ★ 当 workspace 变化时重新加载该工作区的会话
  useEffect(() => {
    setReady(false);
    setHermesConversations([]); // 切换工作区时清空旧会话，syncHermesSessions 会重新拉取
    (async () => {
      const convs = await load(workspace);
      setLocalConversations(convs);
      try {
        const saved = await getItem(ACTIVE_KEY(workspace));
        if (saved) {
          setActiveId(saved);
        } else {
          setActiveId(convs[0]?.id ?? "");
        }
      } catch {
        setActiveId(convs[0]?.id ?? "");
      }
      setReady(true);
    })();
  }, [workspace]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const localConvsRef = useRef(localConversations);
  localConvsRef.current = localConversations;
  const hermesConvsRef = useRef(hermesConversations);
  hermesConvsRef.current = hermesConversations;

  // 合并：本地会话 + Hermes 远程会话（Hermes 会话排在后面）
  const conversations = [...localConversations, ...hermesConversations];

  // ★ 持久化本地会话到 IndexedDB（含 messages）
  const lastSavedRef = useRef<string>("");
  useEffect(() => {
    const now = JSON.stringify(localConversations);
    // 跳过与上次保存内容相同的情况（减少无效写入）
    if (now === lastSavedRef.current) return;
    // 如果已有更多会话且新状态只有单条无消息种子，说明 HMR 导致状态丢失，拒绝覆盖
    void (async () => {
      if (localConversations.length === 1 && localConversations[0]?.messages.length === 0) {
        try {
          const existing = await getItem(KEY(wsRef.current));
          if (existing) {
            const parsed = JSON.parse(existing) as Conversation[];
            if (parsed.length > 1) return;
          }
        } catch {/* ignore */}
      }
      lastSavedRef.current = now;
      await safeSetItem(KEY(wsRef.current), now);
    })();
  }, [localConversations]);
  useEffect(() => {
    void safeSetItem(ACTIVE_KEY(wsRef.current), activeId);
  }, [activeId]);
  // Hermes 会话消息持久化到 IndexedDB（增量合并，不用空列表覆盖）
  useEffect(() => {
    // 避免初始化时用空列表覆盖已有缓存
    if (hermesConversations.length === 0) return;
    void (async () => {
      const cache = await loadHermesMessageCache(wsRef.current);
      let changed = false;
      for (const c of hermesConversations) {
        if (c.hermesSessionId && c.messages.length > 0) {
          cache[c.hermesSessionId] = c.messages;
          changed = true;
        }
      }
      if (changed) await saveHermesMessageCache(wsRef.current, cache);
    })();
  }, [hermesConversations]);

  const active = conversations.find((c) => c.id === activeId) ?? conversations[0];

  // ★ 确保 activeId 始终指向一个有效会话，避免消息发送后无归属
  //    但 hermes-weixin-unbound 是占位 ID，用于 rebind/扫码流程，不自动复位
  useEffect(() => {
    if (conversations.length > 0 && activeId !== "hermes-weixin-unbound" && !conversations.some((c) => c.id === activeId)) {
      setActiveId(conversations[0].id);
    }
  }, [conversations, activeId]);

  // ─── Hermes 会话同步 ───
  const syncHermesSessions = useCallback(async () => {
    try {
      // 同时拉取 Hermes 会话和微信会话
      const [sessions, wechatData] = await Promise.all([
        fetchHermesSessions().catch(() => []),
        fetchWechatSessions().catch(() => ({ sessions: [], weixin_connected: false, ilink_poll_running: false })),
      ]);

      // 合并 Hermes 会话 + 微信会话
      const allSessions: HermesSession[] = [
        ...sessions,
        ...wechatData.sessions,
      ];

      // 过滤掉 V-Staffl 通过 API 发起的会话（Hermes 自动创建 api- 开头的 session），避免重复
      // ★ 同时只保留当前用户的会话（按 user-{username}- 前缀过滤）
      // ★ 当 Python 后端判定微信未连接时，也过滤掉 Hermes gateway 残留的 wechat 会话
      // ★ 同时以 Hermes health 作为辅助信号，避免本地 iLink 状态滞后
      let isWeixinConnected = wechatData.weixin_connected;
      if (!isWeixinConnected) {
        try {
          const h = await wechatHealth();
          if (h.connected) isWeixinConnected = true;
        } catch { /* fallback 失败保持原值 */ }
      }
      const filtered = allSessions.filter((s: HermesSession) => {
        const id = (s.id ?? "").toLowerCase();
        const platform = (s.platform ?? "").toLowerCase();
        // 微信未连接时，剔除 gateway 残留的 wechat 会话，避免两侧状态不一致
        if (!isWeixinConnected && (platform === "wechat" || platform === "weixin")) return false;
        return _isCurrentUserSession(s);
      });

      // ★ 始终为已登录用户显示微信入口：已绑定显示会话，未绑定显示扫码入口
      const hasWechat = filtered.some((s) => s.platform === "wechat");
      if (!hasWechat && getCurrentUser()) {
        filtered.push({
          id: "weixin-unbound",
          source: "weixin",
          platform: "wechat",
          title: "微信会话",
          preview: isWeixinConnected ? "微信已连接，消息双向同步" : "点击扫码绑定微信",
          message_count: 0,
          updated_at: new Date().toISOString(),
          last_active: Date.now() / 1000,
          created_at: new Date().toISOString(),
          is_live: isWeixinConnected,
        } as HermesSession);
      }

      const convs: Conversation[] = filtered.map((s: HermesSession) => hermesSessionToConversation(s));
      // 保留已加载过消息的会话（含 IndexedDB 缓存）
      const cached = await loadHermesMessageCache(wsRef.current);
      setHermesConversations((prev) => {
        return convs.map((nc) => {
          const existing = prev.find((oc) => oc.id === nc.id);
          if (existing && existing.messages.length > 0) {
            return { ...nc, messages: existing.messages };
          }
          // 刷新后从 IndexedDB 缓存恢复
          if (nc.hermesSessionId && cached[nc.hermesSessionId]?.length > 0) {
            return { ...nc, messages: cached[nc.hermesSessionId] };
          }
          return nc;
        });
      });
    } catch {
      /* ignore */
    }
  }, []);

  // 初始化加载会话列表 + workspace 切换时重新同步
  useEffect(() => {
    syncHermesSessions();
  }, [syncHermesSessions, workspace]);

  // 加载 Hermes 会话的消息历史（增量合并，不覆盖前端已有消息）
  // ★ 微信会话使用 wechatSyncMessages 替代 fetchHermesSessionMessages
  const loadHermesMessages = useCallback(async (sessionId: string): Promise<ChatMessage[]> => {
    try {
      const isWeixin = sessionId?.startsWith("weixin-") && sessionId !== "weixin-unbound";
      const isUnbound = sessionId === "weixin-unbound";

      // 未绑定的微信会话不拉取消息
      if (isUnbound) {
        return [];
      }

      if (isWeixin) {
        // ★ 微信会话：从自建 iLink 消息存储拉取
        const result = await wechatSyncMessages(0, 100);
        const chatMsgs: ChatMessage[] = result.messages.map((m) => {
          const role = m.role === "user" ? "user" as const : m.role === "assistant" ? "assistant" as const : "system" as const;
          return {
            id: String(m.id),
            role,
            content: m.content ?? "",
            time: (m as any).ts_num
              ? new Date((m as any).ts_num * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : "",
          };
        });
        setHermesConversations((prev) =>
          prev.map((c) => {
            if (c.hermesSessionId !== sessionId) return c;
            const existingIds = new Set(c.messages.map(m => String(m.id)));
            const toAdd = chatMsgs.filter(m => !existingIds.has(String(m.id)));
            if (toAdd.length === 0) return c;
            return { ...c, messages: [...c.messages, ...toAdd] };
          })
        );
        return chatMsgs;
      }

      // 普通 Hermes 会话 + 本地会话（quill-{id} 格式）
      const msgs = await fetchHermesSessionMessages(sessionId);
      const chatMsgs = msgs.map(hermesMessageToChatMessage);
      // ★ 判断归属：本地会话（quill-{id} 格式匹配）→ localConversations；Hermes 会话 → hermesConversations
      const isLocal = localConvsRef.current.some((c) => `quill-${c.id}` === sessionId);
      if (isLocal) {
        setLocalConversations((prev) =>
          prev.map((c) => {
            if (`quill-${c.id}` !== sessionId) return c;
            const existingIds = new Set(c.messages.map(m => String(m.id)));
            const toAdd = chatMsgs.filter(m => !existingIds.has(String(m.id)));
            if (toAdd.length === 0) return c;
            return { ...c, messages: [...c.messages, ...toAdd] };
          })
        );
      } else {
        setHermesConversations((prev) =>
          prev.map((c) => {
            if (c.hermesSessionId !== sessionId) return c;
            const existingIds = new Set(c.messages.map(m => String(m.id)));
            const toAdd = chatMsgs.filter(m => !existingIds.has(String(m.id)));
            if (toAdd.length === 0) return c;
            return { ...c, messages: [...c.messages, ...toAdd] };
          })
        );
      }
      return chatMsgs;
    } catch {
      return [];
    }
  }, []);

  // 选中会话时，如果是 Hermes 会话且消息为空，则懒加载；
  // 本地会话的 messages 已从 IndexedDB 加载，无需额外查询
  const handleSelectConversation = useCallback((id: string) => {
    setActiveId(id);
    const conv = conversations.find((c) => c.id === id);
    if (conv?.hermesSessionId && conv.messages.length === 0) {
      loadHermesMessages(conv.hermesSessionId);
    }
  }, [conversations, loadHermesMessages]);

  // 当前活跃的 Hermes 会话如果消息为空，懒加载（仅一次）
  useEffect(() => {
    if (!active?.hermesSessionId) return;
    if (active.messages.length === 0) {
      loadHermesMessages(active.hermesSessionId);
    }
  }, [active?.hermesSessionId, active?.messages.length, loadHermesMessages]);

  // ─── 本地会话操作 ───
  const newConvCooldownRef = useRef(0);
  const newConversation = useCallback(() => {
    // 防抖：300ms 内重复调用忽略（防止 HMR 热重载时多次触发创建）
    const now = Date.now();
    if (now - newConvCooldownRef.current < 300) {
      console.log('[useConversations] newConversation 冷却期内跳过', now - newConvCooldownRef.current, 'ms');
      return;
    }
    newConvCooldownRef.current = now;
    console.trace('[useConversations] newConversation 被调用');
    
    const c: Conversation = {
      id: `c-${now}`,
      title: "新对话",
      messages: [],
      createdAt: now,
      updatedAt: now,
      platform: "V-Staffl",
      referencedDocs: [],
    };
    setLocalConversations((prev) => {
      // 二次校验：如果已经存在同标题空会话，不重复创建
      if (prev.some((x) => x.title === "新对话" && x.messages.length === 0)) return prev;
      return [c, ...prev];
    });
    setActiveId(c.id);
    return c;
  }, []);

  const renameConversation = useCallback((id: string, title: string) => {
    setLocalConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title, updatedAt: Date.now() } : c)));
  }, []);

  const deleteConversation = useCallback(async (id: string) => {
    // ★ 微信会话不可删除
    const conv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === id);
    if (conv?.platform === "wechat") return;

    // 如果是 Hermes 远程会话，调用后端删除
    if (conv?.hermesSessionId) {
      try {
        await deleteHermesSession(conv.hermesSessionId);
      } catch {
        /* 即使后端删除失败也从前端移除 */
      }
      setHermesConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === activeIdRef.current) setActiveId(localConvsRef.current[0]?.id ?? hermesConvsRef.current.find((c) => c.id !== id)?.id ?? "");
      if (localConvsRef.current.length === 0 && hermesConvsRef.current.filter((c) => c.id !== id).length === 0) {
        const fresh: Conversation = { id: `c-${Date.now()}`, title: "新对话", messages: [], createdAt: Date.now(), updatedAt: Date.now(), platform: "V-Staffl", referencedDocs: [] };
        setActiveId(fresh.id);
        setLocalConversations([fresh]);
      }
    } else {
      // 本地会话删除
      setLocalConversations((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (id === activeIdRef.current) setActiveId(next[0]?.id ?? hermesConvsRef.current[0]?.id ?? "");
        if (next.length === 0 && hermesConvsRef.current.length === 0) {
          const fresh: Conversation = { id: `c-${Date.now()}`, title: "新对话", messages: [], createdAt: Date.now(), updatedAt: Date.now(), platform: "V-Staffl", referencedDocs: [] };
          setActiveId(fresh.id);
          return [fresh];
        }
        return next;
      });
    }
  }, []);

  // ★ 批量删除会话（勾选删除）
  const deleteConversations = useCallback(async (ids: string[]) => {
    const allConvs = [...localConvsRef.current, ...hermesConvsRef.current];
    // 过滤掉微信会话（不可删除）
    const deletableIds = ids.filter((id) => {
      const c = allConvs.find((conv) => conv.id === id);
      return c && c.platform !== "wechat";
    });
    if (deletableIds.length === 0) return;

    const idSet = new Set(deletableIds);

    // Hermes 远程会话：尝试后端删除
    const hermesIds = deletableIds.filter((id) => {
      const c = allConvs.find((conv) => conv.id === id);
      return c?.hermesSessionId;
    });
    await Promise.allSettled(hermesIds.map((id) => {
      const c = allConvs.find((conv) => conv.id === id);
      return deleteHermesSession(c!.hermesSessionId!);
    }));

    setHermesConversations((prev) => prev.filter((c) => !idSet.has(c.id)));
    setLocalConversations((prev) => {
      const next = prev.filter((c) => !idSet.has(c.id));
      if (idSet.has(activeIdRef.current)) {
        setActiveId(next[0]?.id ?? hermesConvsRef.current[0]?.id ?? "");
      }
      if (next.length === 0 && hermesConvsRef.current.filter((c) => !idSet.has(c.id)).length === 0) {
        const fresh: Conversation = { id: `c-${Date.now()}`, title: "新对话", messages: [], createdAt: Date.now(), updatedAt: Date.now(), platform: "V-Staffl", referencedDocs: [] };
        setActiveId(fresh.id);
        return [fresh];
      }
      return next;
    });
  }, []);

  const appendMessage = useCallback((msg: ChatMessage) => {
    const currentActiveId = activeIdRef.current;
    // 用 ref 判断当前活跃会话是本地还是 Hermes，避免闭包问题
    const currentConv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === currentActiveId);
    const isHermes = currentConv?.hermesSessionId;
    if (isHermes) {
      setHermesConversations((prev) => prev.map((c) => {
        if (c.id !== currentActiveId) return c;
        const messages = [...c.messages, msg];
        return { ...c, messages, updatedAt: Date.now() };
      }));
    } else {
      setLocalConversations((prev) => prev.map((c) => {
        if (c.id !== currentActiveId) return c;
        const messages = [...c.messages, msg];
        let title = c.title;
        if ((title === "新对话" || !title) && msg.role === "user") {
          title = msg.content.slice(0, 24) || "新对话";
        }
        return { ...c, messages, title, updatedAt: Date.now() };
      }));
    }
  }, []);

  // 指定会话 ID 追加消息（AI 回答期间防止会话切换导致消息错位）
  const appendMessageTo = useCallback((conversationId: string, msg: ChatMessage) => {
    const targetConv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === conversationId);
    const isHermes = targetConv?.hermesSessionId;
    if (isHermes) {
      setHermesConversations((prev) => prev.map((c) => {
        if (c.id !== conversationId) return c;
        return { ...c, messages: [...c.messages, msg], updatedAt: Date.now() };
      }));
    } else {
      setLocalConversations((prev) => prev.map((c) => {
        if (c.id !== conversationId) return c;
        let title = c.title;
        if ((title === "新对话" || !title) && msg.role === "user") {
          title = msg.content.slice(0, 24) || "新对话";
        }
        return { ...c, messages: [...c.messages, msg], title, updatedAt: Date.now() };
      }));
    }
  }, []);

  const updateMessage = useCallback((msgId: string, updates: Partial<ChatMessage>) => {
    const currentActiveId = activeIdRef.current;
    const currentConv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === currentActiveId);
    const isHermes = currentConv?.hermesSessionId;
    if (isHermes) {
      setHermesConversations((prev) => prev.map((c) => {
        if (c.id !== currentActiveId) return c;
        const messages = c.messages.map((m) => m.id === msgId ? { ...m, ...updates } : m);
        return { ...c, messages, updatedAt: Date.now() };
      }));
    } else {
      setLocalConversations((prev) => prev.map((c) => {
        if (c.id !== currentActiveId) return c;
        const messages = c.messages.map((m) => m.id === msgId ? { ...m, ...updates } : m);
        return { ...c, messages, updatedAt: Date.now() };
      }));
    }
  }, []);

  const replaceMessages = useCallback((messages: ChatMessage[]) => {
    const currentActiveId = activeIdRef.current;
    const currentConv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === currentActiveId);
    const isHermes = currentConv?.hermesSessionId;
    if (isHermes) {
      setHermesConversations((prev) => prev.map((c) => c.id === currentActiveId ? { ...c, messages, updatedAt: Date.now() } : c));
    } else {
      setLocalConversations((prev) => prev.map((c) => c.id === currentActiveId ? { ...c, messages, updatedAt: Date.now() } : c));
    }
  }, []);

  // 更新当前会话的引用文件列表
  const setConversationReferencedDocs = useCallback((docs: string[]) => {
    const currentActiveId = activeIdRef.current;
    const currentConv = [...localConvsRef.current, ...hermesConvsRef.current].find((c) => c.id === currentActiveId);
    if (!currentConv) return;
    const isHermes = currentConv?.hermesSessionId;
    // 内容相同时不更新，避免触发无意义重渲染导致引用标签闪烁
    if (JSON.stringify(currentConv.referencedDocs) === JSON.stringify(docs)) return;
    if (isHermes) {
      setHermesConversations((prev) => prev.map((c) => c.id === currentActiveId ? { ...c, referencedDocs: docs } : c));
    } else {
      setLocalConversations((prev) => prev.map((c) => c.id === currentActiveId ? { ...c, referencedDocs: docs } : c));
    }
  }, []);

  // 清空所有会话的引用文件（切换工作空间时使用）
  const clearAllReferencedDocs = useCallback(() => {
    setLocalConversations((prev) => prev.map((c) => ({ ...c, referencedDocs: [] })));
    setHermesConversations((prev) => prev.map((c) => ({ ...c, referencedDocs: [] })));
  }, []);

  return {
    conversations,
    active,
    activeId,
    setActiveId: handleSelectConversation,
    ready,
    newConversation,
    renameConversation,
    deleteConversation,
    deleteConversations,
    appendMessage,
    appendMessageTo,
    updateMessage,
    replaceMessages,
    loadHermesMessages,
    syncHermesSessions,
    setConversationReferencedDocs,
    clearAllReferencedDocs,
  };
}