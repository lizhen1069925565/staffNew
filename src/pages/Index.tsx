import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { TopBar } from "@/components/ide/TopBar";
import { ActivityBar, type ActivityView } from "@/components/ide/ActivityBar";
import { StatusBar } from "@/components/ide/StatusBar";
import { DocTree } from "@/components/ide/DocTree";
import { KnowledgeWiki } from "@/components/ide/KnowledgeWiki";
import { QuestList } from "@/components/ide/QuestList";
import { TemplateList } from "@/components/ide/TemplateList";
import { SearchPanel } from "@/components/ide/SearchPanel";
import { Editor } from "@/components/ide/Editor";
import { MarkdownPreview } from "@/components/ide/MarkdownPreview";
import { DiffView } from "@/components/ide/DiffView";
import { EditorTabs, type OpenTab } from "@/components/ide/EditorTabs";
import { AIPanel } from "@/components/ide/AIPanel";
import { CommandPalette } from "@/components/ide/CommandPalette";
import { QuestDrawer } from "@/components/ide/QuestDrawer";
import { AgentConfigDrawer } from "@/components/ide/AgentConfigDrawer";
import { loadEffective, dispatchToChannel, type AgentConfigBundle, BUILTIN_TOOLS } from "@/lib/agentConfig";
import { ViewSwitcher, type ViewMode } from "@/components/ide/ViewSwitcher";
import { FilePreview, detectKind } from "@/components/ide/FilePreview";
import { OnlyOfficeEditor } from "@/components/ide/OnlyOfficeEditor";

import { downloadDoc, downloadFolder } from "@/lib/docDownload";
import { type ChatMessage, type Citation, type DocNode, type Quest } from "@/data/mock";
import { fetchTemplates, hermesChat, hermesChatStream, checkHermesHealth, fetchWorkspaceTree, deleteWorkspaceItem, renameWorkspaceItem, listWorkspaces, createWorkspace, deleteWorkspace, renameWorkspace, workspaceDownloadUrl, fetchWorkspaceContext, saveWorkspaceFile, createWorkspaceFile, fetchQuests, createQuest, approveQuest, deleteQuest, type Template, type QuestData } from "@/lib/api";
import { useConversations } from "@/hooks/useConversations";
import { toast } from "sonner";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Sparkles, MessageCircle, PanelLeftClose, PanelRightClose, FolderOpen, Quote, Copy as CopyIcon } from "lucide-react";

function findDoc(tree: DocNode[], id: string): DocNode | null {
  for (const n of tree) {
    if (n.id === id) return n;
    if (n.children) {
      const f = findDoc(n.children, id);
      if (f) return f;
    }
  }
  return null;
}

/** 将目录树扁平化为文件列表字符串，用于 AI 上下文 */
function flattenTreeForContext(tree: DocNode[], prefix = ""): string[] {
  const result: string[] = [];
  for (const n of tree) {
    const path = prefix ? `${prefix}/${n.name}` : n.name;
    if (n.type === "folder") {
      result.push(`📁 ${path}/`);
      if (n.children) result.push(...flattenTreeForContext(n.children, path));
    } else {
      result.push(`📄 ${path}`);
    }
  }
  return result;
}

function updateDoc(tree: DocNode[], id: string, content: string): DocNode[] {
  return tree.map((n) => {
    if (n.id === id) return { ...n, content, status: "unsaved" };
    if (n.children) return { ...n, children: updateDoc(n.children, id, content) };
    return n;
  });
}

function renameNode(tree: DocNode[], id: string, name: string): DocNode[] {
  return tree.map((n) => {
    if (n.id === id) return { ...n, name, updatedAt: "刚刚" };
    if (n.children) return { ...n, children: renameNode(n.children, id, name) };
    return n;
  });
}

function deleteNode(tree: DocNode[], id: string): DocNode[] {
  return tree.flatMap((n) => {
    if (n.id === id) return [];
    if (n.children) return [{ ...n, children: deleteNode(n.children, id) }];
    return [n];
  });
}

function setFileData(tree: DocNode[], id: string, dataUrl: string): DocNode[] {
  return tree.map((n) => {
    if (n.id === id) return { ...n, dataUrl, status: "saved" as const, updatedAt: "刚刚" };
    if (n.children) return { ...n, children: setFileData(n.children, id, dataUrl) };
    return n;
  });
}

const Index = () => {
  const [tree, setTree] = useState<DocNode[]>([]);
  const [currentWs, setCurrentWs] = useState<string>(() => localStorage.getItem("V-Staffl-ws") || "default");
  const [wsList, setWsList] = useState<string[]>(["default"]);
  const [workspaceRoot, setWorkspaceRoot] = useState<string>("");
  const [activeView, setActiveView] = useState<ActivityView>("docs");
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("edit");
  const [diffData, setDiffData] = useState<{ before: string; after: string } | null>(null);

  const conv = useConversations();
  const [citations, setCitations] = useState<Citation[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [questDrawer, setQuestDrawer] = useState(false);

  // 从后端加载 Quest 列表 + 轮询进度
  useEffect(() => {
    fetchQuests().then((data) => {
      setQuests(data as Quest[]);
    }).catch(() => {});
    const timer = setInterval(() => {
      fetchQuests().then((data) => {
        setQuests(data as Quest[]);
      }).catch(() => {});
    }, 10000); // 每 10 秒刷新
    return () => clearInterval(timer);
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [agentConfigOpen, setAgentConfigOpen] = useState(false);
  const workspace = "main";
  const [agentConfig, setAgentConfig] = useState<AgentConfigBundle>(() => loadEffective(workspace));
  const activeAgent = agentConfig.agents.find((a) => a.id === agentConfig.activeAgentId) ?? agentConfig.agents[0];
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [hermesConnected, setHermesConnected] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string | null>(null);
  const streamingAbortRef = useRef<AbortController | null>(null);
  const abortedRef = useRef(false); // 标记用户是否已手动终止
  const [saveLabel, setSaveLabel] = useState("已保存");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);

  const activeDoc = activeTabId ? findDoc(tree, activeTabId) : null;
  const content = activeDoc?.content ?? "";

  const wordCount = useMemo(() => content.replace(/\s+/g, "").length, [content]);
  const charCount = content.length;

  // ⌘K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setLeftCollapsed((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setRightCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 从后端加载模板
  useEffect(() => {
    fetchTemplates()
      .then((data) => setTemplates(data))
      .catch((e) => console.warn("加载模板失败", e));
  }, []);

  // 从后端加载工作区列表和目录树
  useEffect(() => {
    listWorkspaces()
      .then((data) => {
        const names = data.workspaces.map((w) => w.name);
        setWsList(names.length > 0 ? names : ["default"]);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchWorkspaceTree(currentWs)
      .then((data) => {
        if (data.tree && data.tree.length > 0) {
          setTree(data.tree);
        } else {
          setTree([]);
        }
      })
      .catch((e) => console.warn("加载工作区失败", e));
  }, [currentWs]);

  // 检测 Hermes 连接状态
  useEffect(() => {
    const check = () => {
      checkHermesHealth()
        .then((res) => setHermesConnected(res.connected))
        .catch(() => setHermesConnected(false));
    };
    check();
    const timer = setInterval(check, 15000); // 每 15 秒检测一次
    return () => clearInterval(timer);
  }, []);

  const openDoc = (doc: DocNode) => {
    if (doc.type !== "doc") return;
    setActiveTabId(doc.id);
    setViewMode("edit");
    setDiffData(null);
    setTabs((prev) => (prev.find((t) => t.id === doc.id) ? prev : [...prev, { id: doc.id, name: doc.name, emoji: doc.emoji, dirty: doc.status === "unsaved" }]));
  };

  const addCitation = (text: string, opts?: { docName?: string; docId?: string; page?: number }) => {
    const trimmed = text.trim().slice(0, 600);
    if (!trimmed) return;
    const citation: Citation = {
      id: `cite-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      docId: opts?.docId ?? activeDoc?.id,
      docName: opts?.docName ?? activeDoc?.name ?? "未命名",
      text: trimmed,
      page: opts?.page,
    };
    setCitations((prev) => [...prev, citation]);
    setRightCollapsed(false);
    toast.success("已添加引用", { description: `${citation.docName}${citation.page ? ` · 第 ${citation.page} 页` : ""}` });
  };

  const refreshWorkspace = async () => {
    try {
      const data = await fetchWorkspaceTree(currentWs);
      if (data.tree) setTree(data.tree);
    } catch {}
  };

  const handleUploadFile = async (file: File) => {
    // 上传到工作区后刷新目录树
    await refreshWorkspace();
  };

  const handleImportDirectory = async (_nodes: DocNode[], rootName: string) => {
    // 导入目录后从后端刷新目录树
    await refreshWorkspace();
    setWorkspaceRoot(rootName);
    setTabs([]);
    setActiveTabId(null);
  };

  const handleRename = async (id: string, name: string) => {
    // 查找节点获取 workspacePath
    const findById = (nodes: DocNode[]): DocNode | null => {
      for (const n of nodes) {
        if (n.id === id) return n;
        if (n.children) { const f = findById(n.children); if (f) return f; }
      }
      return null;
    };
    const target = findById(tree);
    if (target?.workspacePath) {
      try {
        await renameWorkspaceItem(target.workspacePath, name, currentWs);
        await refreshWorkspace();
      } catch (e) {
        toast.error("重命名失败", { description: e instanceof Error ? e.message : String(e) });
        return;
      }
    } else {
      setTree((t) => renameNode(t, id, name));
    }
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, name } : t)));
    toast.success("已重命名");
  };

  const handleDelete = async (id: string) => {
    const findById = (nodes: DocNode[]): DocNode | null => {
      for (const n of nodes) {
        if (n.id === id) return n;
        if (n.children) { const f = findById(n.children); if (f) return f; }
      }
      return null;
    };
    const target = findById(tree);
    const removedIds = target ? [target.id, ...(target.children?.flatMap((c: DocNode) => [c.id]) ?? [])] : [id];
    // 如果有 workspacePath 则从后端删除
    if (target?.workspacePath) {
      try {
        await deleteWorkspaceItem(target.workspacePath, currentWs);
      } catch (e) {
        toast.error("删除失败", { description: e instanceof Error ? e.message : String(e) });
        return;
      }
      // 从后端刷新目录树
      await refreshWorkspace();
    } else {
      setTree((t) => deleteNode(t, id));
    }
    setTabs((prev) => prev.filter((t) => !removedIds.includes(t.id)));
    if (activeTabId && removedIds.includes(activeTabId)) {
      setActiveTabId(null);
      setDiffData(null);
    }
    toast.success("已删除");
  };

  const handleDownload = (node: DocNode) => {
    if (node.type === "folder") downloadFolder(node);
    else downloadDoc(node);
  };

  const closeTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) setActiveTabId(next[next.length - 1]?.id ?? null);
      return next;
    });
  };

  const handleEditorChange = (text: string) => {
    if (!activeTabId) return;
    setTree((t) => updateDoc(t, activeTabId, text));
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, dirty: true } : t)));
    setSaveLabel("正在保存…");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // 防抖保存到后端
    saveTimer.current = setTimeout(async () => {
      const doc = findDoc(tree, activeTabId);
      if (doc?.workspacePath) {
        try {
          await saveWorkspaceFile(doc.workspacePath, text, currentWs);
          setTree((t) => updateDoc(t, activeTabId, text));
          setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, dirty: false } : t)));
          setSaveLabel("已保存 刚刚");
          toast.success(`已保存：${doc.name}`);
        } catch (err: any) {
          setSaveLabel("保存失败");
          toast.error(`保存失败：${doc.name}`, {
            description: err?.message ?? "请检查网络或工作区权限后重试",
          });
        }
      } else {
        setSaveLabel("已保存 刚刚");
      }
    }, 800);
  };

  const handleAIAction = async (action: string, selection: string) => {
    if (!activeDoc) return;
    const labels: Record<string, string> = {
      rewrite: "改写", expand: "扩写", shrink: "缩写", translate: "翻译", tone: "调整语气", explain: "解释", continue: "续写",
    };
    setAgentBusy(true);
    toast(`AI 正在${labels[action] ?? "处理"}…`, { description: selection ? `「${selection.slice(0, 32)}${selection.length > 32 ? "…" : ""}」` : "已附加当前文档为上下文" });

    try {
      const systemParts: string[] = [];
      // 注入已启用的 Skills：以 enabled 字段为唯一判断标准（规范：meta.json enabled=true 才注入）
      const enabledSkills = agentConfig.skills.filter((s) => s.enabled !== false);
      if (enabledSkills.length > 0) {
        const skillTexts = enabledSkills.map((s) => {
          const trigger = s.trigger ? ` (触发词：/${s.trigger})` : "";
          const desc = s.description ? `\n描述：${s.description}` : "";
          const instructions = s.instructions ?? s.prompt ?? "";
          return `--- Skill: ${s.name}${trigger}${desc}\n${instructions}`;
        });
        systemParts.push(`你可以使用以下 Skills，当用户意图匹配时自动调用：\n${skillTexts.join("\n\n")}`);
      }
      // 注入已启用的自定义 Tools 到 system prompt
      const enabledTools = agentConfig.tools.filter((t) => t.enabled !== false);
      console.log("🛠️ [AI操作] 可用 Tools:", [...BUILTIN_TOOLS.filter((t) => t.enabled !== false).map((t) => t.name), ...enabledTools.map((t) => t.name)]);
      if (enabledTools.length > 0) {
        // 原生工具（无 instructions）用 • 列表；REST MCP 工具用 bash 命令参考格式
        const nativeTexts = enabledTools
          .filter((t) => !t.instructions)
          .map((t) => {
            const desc = t.description ? `\n触发条件：${t.description}` : "";
            return `• ${t.name}${desc}`;
          });
        const mcpTexts = enabledTools
          .filter((t) => t.instructions)
          .map((t) => `【bash 调用】${t.description || t.name}\n${t.instructions}`);
        const allTexts = [...nativeTexts, ...mcpTexts];
        systemParts.push(
          `【行为规则 - 工具使用】\n` +
          `你必须主动判断并使用以下能力，不要等待用户提示。当用户问题符合触发条件时，立即执行对应操作。\n\n` +
          allTexts.join("\n\n")
        );
      }
      const messages: Array<{ role: string; content: string }> = [];
      if (systemParts.length > 0) {
        messages.push({ role: "system", content: systemParts.join("\n\n") });
      }
      messages.push({
        role: "user",
        content: `请对以下内容执行「${labels[action] ?? action}」操作：\n\n${selection || activeDoc.content || ""}`,
      });
      const result = await hermesChat(messages, { conversation: conv.active?.hermesSessionId ?? `V-Staffl-${conv.activeId}` });
      const replyText = result.choices?.[0]?.message?.content ?? "";
      const before = activeDoc.content ?? "";
      const after = before + "\n\n" + replyText;
      setDiffData({ before, after });
      setViewMode("diff");
      toast.success("AI 已生成修改建议", { description: "请在 Diff 视图中审批" });
    } catch (err) {
      toast.error("AI 请求失败", { description: err instanceof Error ? err.message : "未知错误" });
    } finally {
      setAgentBusy(false);
    }
  };

  const sendChat = async (text: string, attachments?: import("@/data/mock").ChatAttachment[]) => {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userCitations = citations;
    const lockedConvId = conv.activeId; // ★ 锁定当前会话 ID，防止回答期间切换导致消息错位
    const userMsg: ChatMessage = {
      id: `m-${Date.now()}`,
      role: "user",
      content: text,
      contextDocs: activeDoc ? [activeDoc.name] : undefined,
      citations: userCitations.length > 0 ? userCitations : undefined,
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      time,
    };
    conv.appendMessageTo(lockedConvId, userMsg);
    setCitations([]);
    setAgentBusy(true);
    setStreamingContent("");

    // 构造 messages 上下文（过滤非对话消息）
    const history: Array<{ role: string; content: string }> = (conv.active?.messages ?? [])
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as string,
        content: m.content,
    }));
    // 添加当前用户消息（含附件内容）
    let userContent = text;
    // 注入引用内容到用户消息
    if (userCitations.length > 0) {
      const citeTexts = userCitations.map((c, i) =>
        `[引用 ${i + 1}] 来自「${c.docName}」${c.page ? `第 ${c.page} 页` : ""}：\n${c.text}`
      );
      userContent += `\n\n---\n引用内容：\n${citeTexts.join("\n\n")}`;
    }
    if (attachments && attachments.length > 0) {
      const attachTexts = attachments
        .filter((a) => a.content)
        .map((a) => `---\n附件：${a.name}\n${a.content}`);
      const attachImages = attachments
        .filter((a) => a.dataUrl && a.mimeType?.startsWith("image/"))
        .map((a) => `[图片附件：${a.name}]`);
      if (attachTexts.length > 0) {
        userContent += `\n\n${attachTexts.join("\n\n")}`;
      }
      if (attachImages.length > 0) {
        userContent += `\n\n${attachImages.join("\n")}`;
      }
    }
    history.push({ role: "user", content: userContent });
    // 构造 system prompt：文档上下文 + 工作区检索 + 已启用 skills
    const systemParts: string[] = [];
    if (activeDoc?.content) {
      systemParts.push(`当前文档「${activeDoc.name}」内容：\n${activeDoc.content}`);
    }
    // 工作区上下文：有工作区时默认注入完整文件内容
    if (tree.length > 0) {
      const wsIntro = `【重要】用户在 V-Staffl 工作区「${currentWs}」中管理文件，以下是工作区中所有已加载的文件内容。这些文件内容已经直接提供在你的上下文中，当用户问到工作区文件时，请直接从下方内容中查找和引用，不要尝试使用任何文件系统工具去查找或读取文件。工作区文件不在你的本地文件系统中。`;
      try {
        const ctxData = await fetchWorkspaceContext(currentWs);
        if (ctxData.files.length > 0) {
          const wsFiles = ctxData.files.map((f) => {
            const trunc = f.truncated ? `\n... (共 ${f.totalLines} 行，已截断)` : "";
            return `--- ${f.path} ---\n${f.content}${trunc}`;
          }).join("\n\n");
          systemParts.push(`${wsIntro}\n\n${wsFiles}`);
        } else {
          // 文件内容为空时仍告知 Agent 工作区存在
          systemParts.push(wsIntro);
        }
      } catch {
        systemParts.push(wsIntro);
      }
      // 工作区目录结构概览
      const fileListing = flattenTreeForContext(tree);
      if (fileListing.length > 0) {
        systemParts.push(`当前工作区完整文件列表：\n${fileListing.join("\n")}`);
      }
    }
    // 注入已启用的 Skills：以 enabled 字段为唯一判断标准（规范：meta.json enabled=true 才注入）
    // ── DEBUG ──────────────────────────────────────────────────────────────
    // console.group("📚 [sendChat] Skills 状态");
    // console.log("全部 skills:", agentConfig.skills.map((s) => ({ id: s.id, name: s.name, enabled: s.enabled, source: s.source?.kind })));
    // console.log("activeAgent.skillIds:", activeAgent?.skillIds ?? "(无限制，已改为只看 enabled)");
    // ───────────────────────────────────────────────────────────────────────
    const enabledSkills = agentConfig.skills.filter((s) => s.enabled !== false);
    // console.log("注入的 enabledSkills:", enabledSkills.map((s) => ({ id: s.id, name: s.name })));
    // console.groupEnd();
    if (enabledSkills.length > 0) {
      const skillTexts = enabledSkills.map((s) => {
        const trigger = s.trigger ? `\n触发词：/${s.trigger}` : "";
        const desc = s.description ? `\n描述：${s.description}` : "";
        const instructions = s.instructions ?? s.prompt ?? "";
        return `--- Skill: ${s.name}${trigger}${desc}\n${instructions}`;
      });
      systemParts.push(
        `【Skill 调用规则】\n` +
        `1. 当用户消息包含触发词 "/xxx" 时，你必须先执行对应 Skill，再给出最终回答。\n` +
        `2. 当用户意图明显匹配某个 Skill 的描述时，你也应该调用该 Skill。\n` +
        `3. 调用 Skill 时，严格按照 Skill 的 instructions 步骤执行。\n\n` +
        `可用 Skills：\n${skillTexts.join("\n\n")}`
      );
      // 检测用户输入是否匹配某个 trigger，匹配时主动注入 skill 指令
      const matchedSkill = enabledSkills.find((s) => s.trigger && text.trim().startsWith(`/${s.trigger}`));
      if (matchedSkill) {
        const skillInstruction = matchedSkill.instructions ?? matchedSkill.prompt ?? "";
        userContent = `【调用 Skill：${matchedSkill.name}】\n${skillInstruction}\n\n用户输入：${text}`;
      }
    }
    // 注入已启用的自定义 Tools 到 system prompt
    const enabledTools = agentConfig.tools.filter((t) => t.enabled !== false);
    console.log("🛠️ [sendChat] 可用 Tools:", [...BUILTIN_TOOLS.filter((t) => t.enabled !== false).map((t) => t.name), ...enabledTools.map((t) => t.name)]);
    if (enabledTools.length > 0) {
      const nativeTexts = enabledTools
        .filter((t) => !t.instructions)
        .map((t) => {
          const desc = t.description ? `\n触发条件：${t.description}` : "";
          return `• ${t.name}${desc}`;
        });
      const mcpTexts = enabledTools
        .filter((t) => t.instructions)
        .map((t) => `【bash 调用】${t.description || t.name}\n${t.instructions}`);
      const allTexts = [...nativeTexts, ...mcpTexts];
      systemParts.push(
        `【行为规则 - 工具使用】\n` +
        `你必须主动判断并使用以下能力，不要等待用户提示。当用户问题符合触发条件时，立即执行对应操作。\n\n` +
        allTexts.join("\n\n")
      );
    }
    if (systemParts.length > 0) {
      const systemContent = systemParts.join("\n\n");
      console.log("📤 [sendChat] system prompt:\n", systemContent);
      history.unshift({ role: "system", content: systemContent });
    }

    // 创建 AbortController 以便取消
    const abort = new AbortController();
    streamingAbortRef.current = abort;
    abortedRef.current = false; // 每次新请求重置

    try {
      await hermesChatStream(
        history,
        // onChunk: 只更新 streamingContent，不触碰 conversations
        (delta) => {
          setStreamingContent((prev) => (prev ?? "") + delta);
        },
        // onDone: 流式完成，写入完整消息到锁定的 conversation，清空 streaming
        (fullText) => {
          if (abortedRef.current) return; // 用户已终止，不写入（handleStop 已处理）
          const reply: ChatMessage = {
            id: `m-${Date.now() + 1}`,
            role: "assistant",
            content: fullText,
            contextDocs: activeDoc ? [activeDoc.name] : undefined,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          };
          conv.appendMessageTo(lockedConvId, reply);
          setStreamingContent(null);
          // ★ 如果是微信会话，AI 回复完成后通过自建 iLink Bot 推送到微信
          const lockedConv = conv.conversations.find(c => c.id === lockedConvId);
          if (lockedConv?.platform === "wechat") {
            fetch("http://localhost:8000/api/wechat/send", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: fullText }),
            })
              .then((r) => r.json())
              .then((data) => {
                if (data.ok) toast.success("已推送到微信", { description: "AI 回复已发送到微信", duration: 2000 });
                else toast.warning("推送微信失败", { description: data.error ?? "未知原因", duration: 3000 });
              })
              .catch(() => { /* iLink 不可用，静默 */ });
          }
          // 自动推送到所有勾选了「自动出站」的 channel
          const channels = (agentConfig.channels ?? []).filter((c) => c.enabled && c.autoPush);
          if (channels.length > 0) {
            const convTitle = conv.active?.title;
            Promise.all(
              channels.map(async (c) => {
                const r = await dispatchToChannel(c, {
                  title: `V-Staffl · ${convTitle ?? "AI 回复"}`,
                  content: fullText,
                  conversation: convTitle,
                });
                if (r.ok) toast.success(`已推送到 ${c.name}`, { description: c.type });
              })
            ).catch((err) => console.error("dispatch error", err));
          }
        },
        // onError
        (err) => {
          if (abortedRef.current) return; // 用户已终止，不写入错误消息
          const reply: ChatMessage = {
            id: `m-${Date.now() + 1}`,
            role: "assistant",
            content: `⚠️ 请求失败：${err.message}`,
            contextDocs: activeDoc ? [activeDoc.name] : undefined,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          };
          conv.appendMessageTo(lockedConvId, reply);
          setStreamingContent(null);
          toast.error("Hermes 请求失败");
        },
        { signal: abort.signal, conversation: conv.active?.hermesSessionId ?? `V-Staffl-${conv.activeId}` },
      );
    } catch (err) {
      if (abortedRef.current) {
        // 用户主动终止，handleStop 已处理，这里不再写入消息
        setStreamingContent(null);
      } else {
        const reply: ChatMessage = {
          id: `m-${Date.now() + 1}`,
          role: "assistant",
          content: `⚠️ 请求失败：${err instanceof Error ? err.message : "未知错误"}`,
          contextDocs: activeDoc ? [activeDoc.name] : undefined,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        conv.appendMessageTo(lockedConvId, reply);
        setStreamingContent(null);
        toast.error("Hermes 请求失败");
      }
    } finally {
      setAgentBusy(false);
      streamingAbortRef.current = null;
    }
  };

  const handleStop = () => {
    abortedRef.current = true; // 标记已终止，阻止 onDone/onError/catch 重复写入
    streamingAbortRef.current?.abort();
    streamingAbortRef.current = null;
    // 保留已生成的内容为一条 assistant 消息（带"已终止"标记）
    const partial = streamingContent;
    if (partial && partial.trim().length > 0) {
      const reply: ChatMessage = {
        id: `m-${Date.now() + 1}`,
        role: "assistant",
        content: `${partial}\n\n*⚠️ 用户已终止生成*`,
        contextDocs: activeDoc ? [activeDoc.name] : undefined,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      conv.appendMessage(reply);
    }
    setAgentBusy(false);
    setStreamingContent(null);
    toast.info("已终止生成", { description: partial ? "已保留已生成内容" : undefined });
  };

  /** 重新生成：删除指定 assistant 消息，并重发对应的 user 消息 */
  const regenerateMessage = (assistantMsgId: string) => {
    const msgs = conv.active?.messages ?? [];
    const idx = msgs.findIndex((m) => m.id === assistantMsgId);
    if (idx <= 0) return;
    // 向前找最近一条 user 消息
    let userIdx = idx - 1;
    while (userIdx >= 0 && msgs[userIdx].role !== "user") userIdx--;
    if (userIdx < 0) return;
    const userMsg = msgs[userIdx];
    // 删除该 user 之后的所有消息（包含本 assistant）
    conv.replaceMessages(msgs.slice(0, userIdx));
    // 重新发送
    sendChat(userMsg.content, userMsg.attachments);
  };

  /** 编辑用户消息：删除该消息及之后所有消息，文本回填到输入框 */
  const editUserMessage = (userMsgId: string): string | null => {
    const msgs = conv.active?.messages ?? [];
    const idx = msgs.findIndex((m) => m.id === userMsgId);
    if (idx < 0) return null;
    const text = msgs[idx].content;
    conv.replaceMessages(msgs.slice(0, idx));
    return text;
  };

  const applyToDoc = (snippet: string) => {
    if (!activeDoc) return;
    const before = activeDoc.content ?? "";
    const after = before + "\n\n" + snippet;
    setDiffData({ before, after });
    setViewMode("diff");
    toast("已生成 Diff", { description: "请审批后合并" });
  };

  const approveDiff = async () => {
    if (!diffData || !activeTabId) return;
    setTree((t) => updateDoc(t, activeTabId, diffData.after));
    setDiffData(null);
    setViewMode("edit");
    // 保存到后端
    const doc = findDoc(tree, activeTabId);
    if (doc?.workspacePath) {
      try {
        await saveWorkspaceFile(doc.workspacePath, diffData.after, currentWs);
        toast.success("已合并到文档并保存");
      } catch {
        toast.error("合并成功但保存到后端失败");
      }
    } else {
      toast.success("已合并到文档");
    }
  };

  const rejectDiff = () => {
    setDiffData(null);
    setViewMode("edit");
    toast("已丢弃此次修改");
  };

  const newQuest = (data: { type: string; brief: string; targets: string }) => {
    const labels: Record<string, string> = { generate: "生成", rewrite: "重写", translate: "翻译", summarize: "摘要", style: "风格统一" };
    const q: Quest = {
      id: `q-${Date.now()}`,
      title: `${labels[data.type] ?? "处理"}：${data.brief.slice(0, 36) || data.targets}`,
      type: data.type as Quest["type"],
      status: "running",
      progress: 0,
      total: 6,
      startedAt: "刚刚",
      steps: [
        { label: "Planning · 解析任务", state: "running" },
        { label: "Reading · 加载文档", state: "pending" },
        { label: "Drafting · 处理中", state: "pending" },
        { label: "Review · 等待审批", state: "pending" },
      ],
    };
    setQuests((prev) => [q, ...prev]);
    toast.success("Quest 已启动", { description: "Agent 正在后台执行，可在右侧 Quest 面板查看进度" });
    setActiveView("quests");
  };

  const handleAICommand = (cmd: string) => {
    if (cmd === "new-quest") return setQuestDrawer(true);
    if (cmd === "summarize") return handleAIAction("rewrite", "summarize");
    if (cmd === "translate-en") return handleAIAction("translate", content.slice(0, 80));
  };

  const insertTemplate = async (t: Template) => {
    const fileName = `${t.name}.md`;
    try {
      const node = await createWorkspaceFile(fileName, currentWs);
      // 写入模板内容到后端
      if (node.workspacePath) {
        await saveWorkspaceFile(node.workspacePath, t.body, currentWs);
      }
      await refreshWorkspace();
      // 在刷新后的树中查找并打开
      const data = await fetchWorkspaceTree(currentWs);
      const created = data.tree ? findDoc(data.tree, node.id) : null;
      if (created) openDoc(created);
      toast.success(`已基于「${t.name}」创建新文档`);
    } catch {
      // 后端不可用时回退到前端内存模式
      const id = `tpl-doc-${Date.now()}`;
      const newDoc: DocNode = { id, name: fileName, type: "doc", emoji: t.emoji, status: "unsaved", content: t.body, updatedAt: "刚刚" };
      setTree((tree) => [...tree, newDoc]);
      openDoc(newDoc);
      toast.success(`已基于「${t.name}」创建新文档（本地模式）`);
    }
  };

  const renderLeft = () => {
    switch (activeView) {
      case "docs": return (
        <DocTree
          tree={tree}
          activeId={activeTabId}
          ws={currentWs}
          onOpen={openDoc}
          onUpload={handleUploadFile}
          onRename={handleRename}
          onDelete={handleDelete}
          onDownload={handleDownload}
          onImportDirectory={handleImportDirectory}
          onCreateFile={async () => { await refreshWorkspace(); }}
          onCreateFolder={async () => { await refreshWorkspace(); }}
        />
      );
      case "wiki": return <KnowledgeWiki tree={tree} onOpenFile={(doc) => openDoc(doc)} />;
      case "quests": return <QuestList quests={quests} onNew={() => setQuestDrawer(true)} onOpen={(q) => q.status === "review" && toast("打开 Diff 审批 …")} />;
      case "templates": return <TemplateList onPick={insertTemplate} />;
      case "search": return <SearchPanel ws={currentWs} onOpenFile={(path) => { const doc = findDoc(tree, path); if (doc) openDoc(doc); }} />;
      default: return <div className="p-6 text-sm text-muted-foreground">设置面板（演示版省略）</div>;
    }
  };

  const runningQuests = quests.filter((q) => q.status !== "done").length;

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      <TopBar
        currentWs={currentWs}
        wsList={wsList}
        onSwitchWorkspace={(ws) => {
          setCurrentWs(ws);
          localStorage.setItem("V-Staffl-ws", ws);
          setTabs([]);
          setActiveTabId(null);
          setWorkspaceRoot("");
        }}
        onCreateWorkspace={async (name) => {
          try {
            await createWorkspace(name);
            const data = await listWorkspaces();
            setWsList(data.workspaces.map((w) => w.name));
            setCurrentWs(name);
            localStorage.setItem("V-Staffl-ws", name);
            setTabs([]);
            setActiveTabId(null);
            toast.success(`已创建工作区 ${name}`);
          } catch (e) {
            toast.error("创建工作区失败");
          }
        }}
        onRenameWorkspace={async (oldName, newName) => {
          try {
            await renameWorkspace(oldName, newName);
            const data = await listWorkspaces();
            setWsList(data.workspaces.map((w) => w.name));
            if (currentWs === oldName) {
              setCurrentWs(newName);
              localStorage.setItem("V-Staffl-ws", newName);
              setTabs([]);
              setActiveTabId(null);
            }
            toast.success(`已重命名为 ${newName}`);
          } catch (e: any) {
            toast.error(e?.message || "重命名失败");
            throw e;
          }
        }}
        onDeleteWorkspace={async (name) => {
          try {
            await deleteWorkspace(name);
            const data = await listWorkspaces();
            const names = data.workspaces.map((w) => w.name);
            setWsList(names);
            if (currentWs === name) {
              const fallback = names.includes("default") ? "default" : names[0];
              if (fallback) {
                setCurrentWs(fallback);
                localStorage.setItem("V-Staffl-ws", fallback);
              }
              setTabs([]);
              setActiveTabId(null);
            }
            toast.success(`已删除工作区 ${name}`);
          } catch (e: any) {
            toast.error(e?.message || "删除失败");
            throw e;
          }
        }}
        onDownloadWorkspace={(name) => {
          const url = workspaceDownloadUrl(name);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${name}.zip`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          toast.success(`正在下载 ${name}.zip`);
        }}
        onOpenCommand={() => setPaletteOpen(true)}
        questBadge={runningQuests}
      />

      <div className="flex-1 flex overflow-hidden">
        <ActivityBar active={activeView} onChange={(v) => { setActiveView(v); setLeftCollapsed(false); }} questBadge={runningQuests} />

        <ResizablePanelGroup direction="horizontal" autoSaveId="V-Staffl-ide-layout" className="flex-1">
          {!leftCollapsed && (
            <>
              <ResizablePanel defaultSize={22} minSize={15} maxSize={40} className="bg-[hsl(var(--surface))] border-r border-border">
                {renderLeft()}
              </ResizablePanel>
              <ResizableHandle withHandle />
            </>
          )}

          <ResizablePanel defaultSize={48} minSize={25}>
            <div className="h-full flex flex-col bg-background relative">
              <EditorTabs
                tabs={tabs}
                activeId={activeTabId}
                onSelect={(id) => { setActiveTabId(id); setViewMode("edit"); setDiffData(null); }}
                onClose={closeTab}
              />
              {activeDoc ? (
                <>
                  <div className="flex items-center justify-between px-3 h-9 border-b border-border bg-[hsl(var(--surface))]">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <button
                        onClick={() => setLeftCollapsed((v) => !v)}
                        className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
                        title={leftCollapsed ? "展开左栏 ⌘B" : "收起左栏 ⌘B"}
                      >
                        <PanelLeftClose className="w-3.5 h-3.5" />
                      </button>
                      <span>{activeDoc.emoji} {activeDoc.name}</span>
                      {activeDoc.tags?.map((t) => (
                        <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-[hsl(var(--surface-2))]">{t}</span>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {activeDoc.kind !== "file" && (
                        <ViewSwitcher mode={viewMode} onChange={setViewMode} hasDiff={!!diffData} />
                      )}
                      <button
                        onClick={() => setRightCollapsed((v) => !v)}
                        className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
                        title={rightCollapsed ? "展开 AI 面板 ⌘J" : "收起 AI 面板 ⌘J"}
                      >
                        <PanelRightClose className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0">
                    {activeDoc.kind === "file" && activeDoc.workspacePath && (activeDoc.fileKind === "docx" || activeDoc.fileKind === "doc") ? (
                        <OnlyOfficeEditor
                          key={activeDoc.workspacePath}
                          workspacePath={activeDoc.workspacePath}
                          ws={currentWs}
                          name={activeDoc.name}
                          onCite={(text) => addCitation(text, { docName: activeDoc.name, docId: activeDoc.id })}
                          onSendToChat={(text) => {
                            setRightCollapsed(false);
                            sendChat(`请帮我分析以下来自「${activeDoc.name}」的内容：\n\n${text}`);
                          }}
                        />
                    ) : activeDoc.kind === "file" && activeDoc.dataUrl && activeDoc.fileKind && activeDoc.fileKind !== "file" ? (
                        <FilePreview
                          name={activeDoc.name}
                          src={activeDoc.dataUrl}
                          kind={activeDoc.fileKind as any}
                          onCite={(text, page) => addCitation(text, { docName: activeDoc.name, docId: activeDoc.id, page })}
                        />
                    ) : activeDoc.kind === "file" && activeDoc.content !== undefined ? (
                      <ContextMenu>
                        <ContextMenuTrigger asChild>
                          <textarea
                            value={activeDoc.content}
                            onChange={(e) => handleEditorChange(e.target.value)}
                            spellCheck={false}
                            className="w-full h-full p-6 font-mono text-[13px] leading-6 bg-background resize-none focus:outline-none scrollbar-thin"
                          />
                        </ContextMenuTrigger>
                        <ContextMenuContent className="w-44">
                          <ContextMenuItem
                            onSelect={() => {
                              const sel = window.getSelection()?.toString().trim();
                              if (!sel) {
                                toast("请先选中要引用的文本");
                                return;
                              }
                              addCitation(sel, { docName: activeDoc.name, docId: activeDoc.id });
                              toast.success("已加入对话引用");
                            }}
                          >
                            <Quote className="w-3.5 h-3.5 mr-2" /> 引用到对话
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              const sel = window.getSelection()?.toString();
                              if (sel) navigator.clipboard.writeText(sel);
                            }}
                          >
                            <CopyIcon className="w-3.5 h-3.5 mr-2" /> 复制
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    ) : (
                      <>
                    {viewMode === "edit" && (
                      <Editor
                        content={content}
                        onChange={handleEditorChange}
                        onAIAction={handleAIAction}
                        onCite={(text) => addCitation(text)}
                      />
                    )}
                    {viewMode === "split" && (
                      <div className="grid grid-cols-2 h-full">
                        <div className="border-r border-border h-full overflow-hidden">
                          <textarea
                            value={content}
                            onChange={(e) => handleEditorChange(e.target.value)}
                            className="w-full h-full p-6 font-mono text-[13px] leading-6 bg-background resize-none focus:outline-none scrollbar-thin"
                          />
                        </div>
                        <MarkdownPreview content={content} />
                      </div>
                    )}
                    {viewMode === "diff" && diffData && (
                      <DiffView before={diffData.before} after={diffData.after} onApprove={approveDiff} onReject={rejectDiff} />
                    )}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <EmptyState onOpen={() => setActiveView("templates")} onOpenDir={() => setActiveView("docs")} />
              )}
            </div>
          </ResizablePanel>

          {!rightCollapsed && (
            <>
              <ResizableHandle withHandle />
              <ResizablePanel defaultSize={30} minSize={20} maxSize={50}>
                <AIPanel
                  messages={conv.active?.messages ?? []}
                  activeDoc={activeDoc?.name ?? "无文档"}
                  conversations={conv.conversations}
                  activeConversationId={conv.activeId}
                  onSelectConversation={conv.setActiveId}
                  onNewConversation={conv.newConversation}
                  onRenameConversation={conv.renameConversation}
                  onDeleteConversation={conv.deleteConversation}
                  onDeleteMultipleConversations={conv.deleteConversations}
                  citations={citations}
                  onRemoveCitation={(id) => setCitations((prev) => prev.filter((c) => c.id !== id))}
                  onClearCitations={() => setCitations([])}
                  onNavigateCitation={(docId, docName) => {
                    if (docId) {
                      const doc = findDoc(tree, docId);
                      if (doc) openDoc(doc);
                    }
                  }}
                  onSend={sendChat}
                  onApplyToDoc={applyToDoc}
                  onClose={() => setRightCollapsed(true)}
                  onOpenAgentConfig={() => setAgentConfigOpen(true)}
                  activeAgentName={activeAgent?.name}
                  hermesConnected={hermesConnected}
                  agentBusy={agentBusy}
                  streamingContent={streamingContent}
                  onStop={handleStop}
                  onRegenerate={regenerateMessage}
                  onEditUserMessage={editUserMessage}
                />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>

        {rightCollapsed && (
          <button
            onClick={() => setRightCollapsed(false)}
            className="fixed bottom-10 right-4 h-11 px-4 rounded-full ai-gradient text-white shadow-pop flex items-center gap-2 text-sm font-medium hover:scale-105 transition"
          >
            <Sparkles className="w-4 h-4" /> AI 副驾
          </button>
        )}
      </div>

      <StatusBar words={wordCount} chars={charCount} saveLabel={saveLabel} />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        docs={tree}
        templates={templates}
        onPickDoc={openDoc}
        onPickTemplate={insertTemplate}
        onAICommand={handleAICommand}
      />
      <QuestDrawer open={questDrawer} onOpenChange={setQuestDrawer} onSubmit={newQuest} />
      <AgentConfigDrawer
        open={agentConfigOpen}
        onOpenChange={setAgentConfigOpen}
        workspace={workspace}
        onApply={(bundle) => setAgentConfig(bundle)}
      />
    </div>
  );
};

function EmptyState({ onOpen, onOpenDir }: { onOpen: () => void; onOpenDir: () => void }) {
  return (
    <div className="flex-1 grid place-items-center bg-[hsl(var(--surface-2))]">
      <div className="text-center max-w-sm">
        <div className="w-14 h-14 rounded-2xl ai-gradient mx-auto grid place-items-center text-white shadow-pop">
          <MessageCircle className="w-7 h-7" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">没有打开的文档</h2>
        <p className="text-sm text-muted-foreground mt-1">打开本地目录，或基于模板创建新文档。</p>
        <div className="flex items-center justify-center gap-3 mt-4">
          <button onClick={onOpenDir} className="h-9 px-4 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 flex items-center gap-2">
            <FolderOpen className="w-4 h-4" /> 打开目录
          </button>
          <button onClick={onOpen} className="h-9 px-4 text-sm rounded-md border border-border hover:bg-[hsl(var(--surface))]">
            浏览模板
          </button>
        </div>
      </div>
    </div>
  );
}

export default Index;
