import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { TopBar } from "@/components/ide/TopBar";
import { ActivityBar, type ActivityView } from "@/components/ide/ActivityBar";
import { StatusBar } from "@/components/ide/StatusBar";
import { DocTree } from "@/components/ide/DocTree";
import { SkillTree } from "@/components/ide/SkillTree";
import { SkillEditor } from "@/components/ide/SkillEditor";
import { KnowledgeWiki } from "@/components/ide/KnowledgeWiki";
import { QuestList } from "@/components/ide/QuestList";
import { TemplateList } from "@/components/ide/TemplateList";
import { SearchPanel } from "@/components/ide/SearchPanel";
import { WechatPanel } from "@/components/ide/WechatPanel";
import { AdminPanel } from "@/components/ide/AdminPanel";
import { Editor } from "@/components/ide/Editor";
import { MarkdownPreview } from "@/components/ide/MarkdownPreview";
import { DiffView } from "@/components/ide/DiffView";
import { EditorTabs, type OpenTab } from "@/components/ide/EditorTabs";
import { AIPanel, type TodoData } from "@/components/ide/AIPanel";
import { CommandPalette } from "@/components/ide/CommandPalette";
import { QuestDrawer } from "@/components/ide/QuestDrawer";
import { AgentConfigDrawer } from "@/components/ide/AgentConfigDrawer";
import { loadEffective, saveScope, dispatchToChannel, type AgentConfigBundle, type Skill, type SkillFile, BUILTIN_TOOLS } from "@/lib/agentConfig";
import { ViewSwitcher, type ViewMode } from "@/components/ide/ViewSwitcher";
import { FilePreview, detectKind } from "@/components/ide/FilePreview";
import { OnlyOfficeEditor } from "@/components/ide/OnlyOfficeEditor";

import { downloadDoc, downloadFolder } from "@/lib/docDownload";
import { type ChatMessage, type Citation, type DocNode, type ChatAttachment } from "@/data/mock";
import { getItem, setItem } from "@/lib/storage"; // ★ IndexedDB 持久化（todo 等）
import { fetchTemplates, hermesChat, hermesChatStream, checkHermesHealth, syncHermesSkillsConfig, fetchWorkspaceTree, deleteWorkspaceItem, renameWorkspaceItem, listWorkspaces, createWorkspace, deleteWorkspace, renameWorkspace, workspaceDownloadUrl, saveWorkspaceFile, createWorkspaceFile, fetchQuests, createQuest, approveQuest, deleteQuest, fetchToolsInfo, fetchSkills, fetchSkill, updateSkill, readWorkspaceFile, hermesModels, fetchUserModelConfig, activateModel, resetModel, getModelConfig, type Template, type QuestData, getCurrentUser } from "@/lib/api";
import { useConversations } from "@/hooks/useConversations";
import { submitClarify } from "@/features/hermes-clarify/api";
import { useClarifyRequest } from "@/features/hermes-clarify";
import { toast } from "sonner";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Sparkles, MessageCircle, PanelLeftClose, PanelRightClose, FolderOpen, Quote, Copy as CopyIcon, X } from "lucide-react";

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

const Index = ({ currentUser, onLogout }: { currentUser: string; onLogout: () => void }) => {
  const [tree, setTree] = useState<DocNode[]>([]);
    const [treeLoading, setTreeLoading] = useState(false);
  const [currentWs, setCurrentWs] = useState<string>(() => {
      const key = `quill-ws-${currentUser}`;
      return localStorage.getItem(key) || "default";
    });
  const [wsList, setWsList] = useState<string[]>(["default"]);
  const [workspaceRoot, setWorkspaceRoot] = useState<string>("");
  const [activeView, setActiveView] = useState<ActivityView>("docs");
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("edit");
  const [diffData, setDiffData] = useState<{ before: string; after: string } | null>(null);

  const conv = useConversations(currentWs);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [quests, setQuests] = useState<QuestData[]>([]);
  const [questDrawer, setQuestDrawer] = useState(false);

  // 从后端加载 Quest 列表 + 轮询进度
  useEffect(() => {
    fetchQuests().then((data) => {
      setQuests(data);
    }).catch(() => {});
    const timer = setInterval(() => {
      fetchQuests().then((data) => {
        setQuests(data);
      }).catch(() => {});
    }, 10000); // 每 10 秒刷新
    return () => clearInterval(timer);
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [agentConfigOpen, setAgentConfigOpen] = useState(false);
  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  // ★ 嵌入式技能视图（中间区域展示，非 Dialog）
  const [embeddedSkill, setEmbeddedSkill] = useState<Skill | null>(null);
  const [embeddedSkillSel, setEmbeddedSkillSel] = useState<string | undefined>(undefined);
  const [agentConfig, setAgentConfig] = useState<AgentConfigBundle>({ skills: [], tools: [], agents: [], channels: [], customModels: [] });
  const [agentConfigReady, setAgentConfigReady] = useState(false);
  
  // ★ 初始化：从 IndexedDB 异步加载配置
  useEffect(() => {
    loadEffective(currentWs).then(cfg => { setAgentConfig(cfg); setAgentConfigReady(true); });
  }, []);
  const activeAgent = agentConfig.agents.find((a) => a.id === agentConfig.activeAgentId) ?? agentConfig.agents[0];
  const [availableModels, setAvailableModels] = useState<{ value: string; label: string }[]>([]);
  const modelSyncedRef = useRef(false); // 标记 Hermes 同步是否已完成（首次加载只同步一次，避免覆盖用户手动选择）

  // 拉取可用模型列表（Hermes 内置 + 后端用户模型配置）+ 同步 Hermes 当前激活模型
  useEffect(() => {
    const loadModels = async () => {
      const models: { value: string; label: string }[] = [{ value: "Hermes", label: "Hermes" }];
      const userConfigs: { id: string; name: string; model_id: string }[] = [];
      
      // Hermes 内置模型
      try {
        const res = await hermesModels();
        for (const m of (res.data ?? [])) {
          // 过滤掉非 LLM 模型标识（如 hermes-agent 是 Agent 自身，不是可用模型）
          if (m.id && m.id !== "Hermes" && m.id !== "hermes-agent") {
            models.push({ value: m.id, label: m.id });
          }
        }
      } catch { /* 忽略 */ }
      
      // 后端用户模型配置（已加密存储的模型）
      try {
        const config = await fetchUserModelConfig(currentUser);
        for (const m of (config.models ?? [])) {
          userConfigs.push({ id: m.id, name: m.name, model_id: m.model_id });
          models.push({ value: m.id, label: `${m.name} (自定义)` });
        }
      } catch { /* 忽略 */ }
      
      // ★ 仅首次加载时从 Hermes 同步当前激活模型；用户手动选择后不再自动覆盖
      if (activeAgent && !modelSyncedRef.current) {
        try {
          const activeConfig = await getModelConfig();
        if (activeConfig?.model) {
          const hermesModel = activeConfig.model;
          // 匹配用户配置中的 model_id（自定义模型）
          const matchedConfig = userConfigs.find((c) => c.model_id === hermesModel);
          let resolvedModel: string;
          if (matchedConfig) {
            resolvedModel = matchedConfig.id;
          } else if (hermesModel === "hermes") {
            resolvedModel = "Hermes";
          } else if (models.some(m => m.value === hermesModel)) {
            // 是 Hermes 内置模型，直接使用
            resolvedModel = hermesModel;
          } else {
            // 不在当前用户已知模型列表中（可能是其他用户的 profile 残留），回退到默认
            resolvedModel = "Hermes";
          }
          setAgentConfig((prev) => {
            const next = {
              ...prev,
              agents: prev.agents.map((a) =>
                a.id === activeAgent.id ? { ...a, model: resolvedModel } : a
              ),
            };
            void saveScope("workspace", currentWs, next); // ★ 持久化，刷新不丢失
            return next;
          });
        }
        } catch { /* Hermes 不可用时保持现有选中 */ }
        modelSyncedRef.current = true; // 标记同步已完成
      }
      
      // ★ 合并本地 customModels（localStorage 中的），确保下拉列表包含所有可用模型
      for (const cm of agentConfig.customModels) {
        if (cm.enabled && !models.some(m => m.value === cm.id)) {
          models.push({ value: cm.id, label: `${cm.name} (自定义)` });
        }
      }

      setAvailableModels(models);
    };
    loadModels();
  }, [currentUser, agentConfig.customModels]);

  const handleModelChange = async (modelId: string) => {
    if (!activeAgent) return;
    console.log("[model] handleModelChange called, modelId:", modelId, "activeAgent.id:", activeAgent.id, "currentWs:", currentWs);
    // ★ 先通知后端激活模型到 Hermes，成功后才更新本地状态
    if (modelId && modelId !== "Hermes") {
      try {
        const res: any = await activateModel(currentUser, modelId);
        if (res?.success !== true) {
          toast.error("模型切换失败", { description: res?.error || res?.detail || "Hermes 返回失败" });
          return; // ★ 不更新本地状态
        }
      } catch (e: any) {
        toast.error("模型切换失败", { description: e?.message || "激活请求失败" });
        return; // ★ 不更新本地状态
      }
    } else {
      // ★ 切回 Hermes 默认模型：通知后端重置，确保刷新后不回到旧模型
      try {
        await resetModel(currentUser);
      } catch { /* 重置失败也不阻塞本地状态更新 */ }
    }
    setAgentConfig((prev) => {
      const next = {
        ...prev,
        agents: prev.agents.map((a) =>
          a.id === activeAgent.id ? { ...a, model: modelId } : a
        ),
      };
      void saveScope("workspace", currentWs, next); // 持久化到当前 scope
      console.log("[model] handleModelChange: set agent model to", modelId, "next agents:", next.agents.map(a => `${a.id}=${a.model}`));
      return next;
    });
  };

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [soloRightCollapsed, setSoloRightCollapsed] = useState(false);
  const UI_MODE_KEY = `V-Staffl.u:${getCurrentUser() ?? ""}.uiMode.v1`;
  const [uiMode, setUiMode] = useState<"solo" | "ide">(() => {
    const saved = localStorage.getItem(UI_MODE_KEY);
    return (saved === "solo" || saved === "ide") ? saved : "ide";
  });
  // 持久化 uiMode
  useEffect(() => { localStorage.setItem(UI_MODE_KEY, uiMode); }, [uiMode]);
  // SOLO 模式默认收起右侧文档区
  useEffect(() => {
    if (uiMode === "solo") {
      // 延迟到下一帧，等 ResizablePanel 挂载后再 collapse
      requestAnimationFrame(() => {
        soloDocTreePanelRef.current?.collapse();
      });
    }
  }, [uiMode]);
  const [soloDrawerVisible, setSoloDrawerVisible] = useState(false);
  const leftPanelRef = useRef<ImperativePanelHandle>(null);
  const rightPanelRef = useRef<ImperativePanelHandle>(null);
  const soloDocTreePanelRef = useRef<ImperativePanelHandle>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [hermesConnected, setHermesConnected] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string | null>(null);
  const [streamingReasoning, setStreamingReasoning] = useState<string | null>(null);
  const [streamingToolProcesses, setStreamingToolProcesses] = useState<string[]>([]);
  const [streamItems, setStreamItems] = useState<Array<{ type: "reasoning" | "tool" | "content" | "clarify"; content: string; ts?: number }>>([]);

  // ★ todo 持久化 key（按用户隔离）
  const TODO_KEY = `V-Staffl.u:${getCurrentUser() ?? ""}.todos.v1`;

  const [todoMap, setTodoMap] = useState<Record<string, TodoData>>({}); // ★ 按会话存储 todo，切换可恢复
  const todoData = todoMap[conv.activeId] ?? null; // 当前会话的 todo
  const todoReadyRef = useRef(false); // ★ 防止初始空 {} 覆盖 IndexedDB 已保存数据

  // ★ 启动时从 IndexedDB 恢复 todoMap
  useEffect(() => {
    (async () => {
      try {
        const raw = await getItem(TODO_KEY);
        if (raw) {
          const restored = JSON.parse(raw) as Record<string, TodoData>;
          if (Object.keys(restored).length > 0) {
            setTodoMap(restored);
          }
        }
      } catch { /* ignore */ }
      todoReadyRef.current = true; // ★ 恢复完成后才允许保存
    })();
  }, []);

  // ★ todoMap 变化时持久化到 IndexedDB（恢复完成前跳过）
  const lastSavedTodoRef = useRef<string>("");
  useEffect(() => {
    if (!todoReadyRef.current) return; // ★ 恢复未完成，防止空 {} 覆盖已保存数据
    const json = JSON.stringify(todoMap);
    if (json === lastSavedTodoRef.current) return;
    lastSavedTodoRef.current = json;
    setItem(TODO_KEY, json).catch(() => {});
  }, [todoMap]);
  const [chatExtras, setChatExtras] = useState<string[]>([]);
  const [clarifyRequest, setClarifyRequest] = useClarifyRequest(); // ★ Hermes clarify 内联
  const [clarifySubmitted, setClarifySubmitted] = useState<string | null>(null);
  // 新的 clarify 请求到达时重置提交状态
  useEffect(() => {
    if (clarifyRequest) setClarifySubmitted(null);
  }, [clarifyRequest]);
  // 切换工作空间时：清空所有会话引用 + 自动新建干净会话（避免历史消息中旧文件内容污染回答）
  const isFirstWs = useRef(true);
  useEffect(() => {
    if (isFirstWs.current) {
      isFirstWs.current = false;
      return;
    }
    conv.clearAllReferencedDocs();
    setChatExtras([]);
    conv.newConversation();
  }, [currentWs]);
  const streamingAbortRef = useRef<AbortController | null>(null);
  const deepResearchAbortRef = useRef<AbortController | null>(null);
  const abortedRef = useRef(false); // 标记用户是否已手动终止
  const streamingToolRef = useRef<Array<{ offset: number; json: string }>>([]); // ★ 流式期间收集 tool process（含文本偏移量）
  const streamingTextRef = useRef(""); // ★ 流式期间追踪当前文本长度
  const streamSeqRef = useRef(0); // ★ 流式事件序号（替代 Date.now()，避免 RAF 导致乱序）
  const streamItemsRef = useRef<Array<{ type: "reasoning" | "tool" | "content" | "clarify"; content: string; ts?: number }>>([]); // ★ 流式渲染顺序 ref（避免闭包陷阱）
  const [skillsRefreshToken, setSkillsRefreshToken] = useState(0); // ★ 强制 AgentConfigDrawer 刷新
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

  // ★ 从 Hermes 加载内置 Skills + 从 api/skills 加载自定义 Skills
  const refreshSkills = useCallback(() => {
    const promises: Promise<any>[] = [
      fetchToolsInfo(),
      fetchSkills(currentWs).catch(() => [] as Skill[]),
    ];
    Promise.all(promises)
      .then(([toolsData, customSkills]) => {
        const nativeSkills: Skill[] = (toolsData?.skills ?? [])
          .filter((ns: any) => ns.native === true)
          .map((ns: any) => ({
            id: `hermes-${ns.name}`,
            name: ns.name,
            description: ns.description,
            enabled: ns.enabled,
            prompt: "",
            native: true,
          } as Skill));
        setAgentConfig((prev) => {
          const next = { ...prev, skills: [...nativeSkills, ...(customSkills as Skill[])] };
          try { void saveScope("workspace", currentWs, next); } catch {}
          return next;
        });
      })
      .catch(() => {});
  }, [currentWs]);

  // ★ 刷新工作区目录树
  const refreshTree = useCallback(() => {
    setTreeLoading(true);
    fetchWorkspaceTree(currentWs)
      .then((data) => {
        if (data.tree && data.tree.length > 0) {
          setTree(data.tree);
        } else {
          setTree([]);
        }
      })
      .catch((e) => console.warn("刷新工作区失败", e))
      .finally(() => setTreeLoading(false));
  }, [currentWs]);

  // ★ 技能树操作
  const handleOpenSkill = useCallback(async (skill: Skill) => {
    // 从后端拉取完整 skill（含文件内容），嵌入到中间区域
    try {
      const full = await fetchSkill(skill.id, currentWs) as Skill;
      setEmbeddedSkill(full);
      setEmbeddedSkillSel(undefined);
    } catch {
      setEmbeddedSkill(skill);
      setEmbeddedSkillSel(undefined);
    }
    // 关闭当前打开的文档
    setActiveTabId(null);
    setTabs([]);
  }, [currentWs]);

  const handleSaveSkill = useCallback(async (saved: Skill) => {
    // 同步到后端
    try {
      const body = {
        name: saved.name,
        description: saved.description,
        trigger: saved.trigger,
        instructions: saved.instructions ?? saved.prompt,
        prompt: saved.instructions ?? saved.prompt,
        version: saved.version,
        author: saved.author,
        tags: saved.tags,
        enabled: saved.enabled,
        source: saved.source,
        scripts: saved.scripts ?? [],
        references: saved.references ?? [],
        assets: saved.assets ?? [],
      };
      console.log("[handleSaveSkill] sending body keys:", Object.keys(body));
      for (const b of ["scripts", "references", "assets"] as const) {
        const arr = body[b];
        console.log(`[handleSaveSkill]   ${b}: ${arr.length} files, paths=`, arr.map((f: any) => f.path));
      }
      await updateSkill(saved.id, body, currentWs);
      toast.success("技能已保存");
      // ★ 保存后刷新目录树和技能列表
      refreshTree();
      refreshSkills();
    } catch (e) {
      console.warn("Skill 同步后端失败", e);
    }
    // 更新本地 agentConfig
    setAgentConfig((prev) => ({
      ...prev,
      skills: prev.skills.map((s) => (s.id === saved.id ? saved : s)),
    }));
    // 嵌入式模式下更新 embeddedSkill，否则关闭弹窗
    if (embeddedSkill && saved.id === embeddedSkill.id) {
      setEmbeddedSkill(saved);
    } else {
      setSkillEditorOpen(false);
      setEditingSkill(null);
    }
  }, [embeddedSkill, currentWs]);

  /** 关闭嵌入式技能视图 */
  const handleCloseEmbeddedSkill = useCallback(() => {
    setEmbeddedSkill(null);
    setEmbeddedSkillSel(undefined);
  }, []);

  const handleToggleSkillEnabled = useCallback(async (skill: Skill) => {
    const nextEnabled = skill.enabled === false;
    const updated = { ...skill, enabled: nextEnabled };
    try {
      await updateSkill(skill.id, { enabled: nextEnabled }, currentWs);
    } catch { /* ignore */ }
    setAgentConfig((prev) => ({
      ...prev,
      skills: prev.skills.map((s) => (s.id === skill.id ? updated : s)),
    }));
  }, [currentWs]);

  useEffect(() => {
    refreshSkills();
  }, [currentWs]);

  // 切换工作空间时同步 skills 路径到 Hermes 配置
  useEffect(() => {
    syncHermesSkillsConfig(currentWs).catch(() => {});
  }, [currentWs]);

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
    setTreeLoading(true);
    fetchWorkspaceTree(currentWs)
      .then((data) => {
        if (data.tree && data.tree.length > 0) {
          setTree(data.tree);
        } else {
          setTree([]);
        }
      })
      .catch((e) => console.warn("加载工作区失败", e))
      .finally(() => setTreeLoading(false));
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

  // 同步 leftCollapsed 状态到面板 ref
  useEffect(() => {
    const ref = leftPanelRef.current;
    if (!ref) return;
    if (leftCollapsed) {
      ref.collapse();
    } else {
      ref.expand();
    }
  }, [leftCollapsed]);

  // 同步 rightCollapsed 状态到面板 ref
  useEffect(() => {
    const ref = rightPanelRef.current;
    if (!ref) return;
    if (rightCollapsed) {
      ref.collapse();
    } else {
      ref.expand();
    }
  }, [rightCollapsed]);

  const openDoc = (doc: DocNode) => {
    if (doc.type !== "doc") return;
    setActiveTabId(doc.id);
    setViewMode("edit");
    setDiffData(null);
    setTabs((prev) => (prev.find((t) => t.id === doc.id) ? prev : [...prev, { id: doc.id, name: doc.name, emoji: doc.emoji, dirty: doc.status === "unsaved" }]));
    if (uiMode === "solo") setSoloDrawerVisible(true);
  };

  const handleOpenSkillFile = useCallback(async (file: SkillFile, skill: Skill) => {
    // 嵌入式打开：获取完整 skill，直接定位到对应文件
    try {
      const full = await fetchSkill(skill.id, currentWs) as Skill;
      // 找到 file 在 full 中的索引
      for (const b of ["scripts", "references", "assets"] as const) {
        const arr = full[b] ?? [];
        const idx = arr.findIndex((f: SkillFile) => f.path === file.path);
        if (idx >= 0) {
          setEmbeddedSkillSel(`${b}:${idx}`);
          break;
        }
      }
      setEmbeddedSkill(full);
    } catch {
      // 降级：用列表中的 skill 数据
      for (const b of ["scripts", "references", "assets"] as const) {
        const arr = skill[b] ?? [];
        const idx = arr.findIndex((f: SkillFile) => f.path === file.path);
        if (idx >= 0) {
          setEmbeddedSkillSel(`${b}:${idx}`);
          break;
        }
      }
      setEmbeddedSkill(skill);
    }
    setActiveTabId(null);
    setTabs([]);
  }, []);

  const handleAddToChat = (doc: DocNode) => {
    if (doc.type !== "doc") return;
    const path = doc.workspacePath ?? doc.name;
    setChatExtras((prev) => (prev.includes(path) ? prev : [...prev, path]));
    toast.success(`已引用「${doc.name}」到对话`);
  };
  const handleRemoveExtraReference = (path: string) => {
    setChatExtras((prev) => prev.filter((p) => p !== path));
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
    setTreeLoading(true);
    try {
      const data = await fetchWorkspaceTree(currentWs);
      if (data.tree) setTree(data.tree);
    } catch {}
    finally { setTreeLoading(false); }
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
      // ★ 如果删除的是 skills 目录下的内容，同步刷新技能列表
      if (target.workspacePath.startsWith("skills") || target.workspacePath.startsWith("/skills")) {
        refreshSkills();
        setSkillsRefreshToken((t) => t + 1);
      }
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
    else downloadDoc(node).catch((e) => console.error("下载失败", e));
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
      // ★ system prompt（skills/tools）由后端 hermes_chat 端点自动注入
      const messages: Array<{ role: string; content: string }> = [];
      messages.push({
        role: "user",
        content: `请对以下内容执行「${labels[action] ?? action}」操作：\n\n${selection || activeDoc.content || ""}`,
      });
      const result = await hermesChat(messages, {
        conversation: conv.active?.hermesSessionId ?? `quill-${conv.activeId}`,
        workspace: currentWs,
        doc_path: activeDoc.workspacePath,
      });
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

  const sendChat = async (text: string, attachments?: import("@/data/mock").ChatAttachment[], referencedDocs?: string[], selectedSkillIds?: string[]) => {
    console.log(`📚 [sendChat] 收到参数: selectedSkillIds=${selectedSkillIds?.join(",")}`);
    setChatExtras([]); // 发送后清空已引用的外部文件
    // ★ 新一轮发送：清掉上轮未回答的 clarify 卡片（选择框 + 开放式输入框）
    setClarifyRequest(null);
    setClarifySubmitted(null);
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userCitations = citations;
    const lockedConvId = conv.activeId; // ★ 锁定当前会话 ID，防止回答期间切换导致消息错位
    // 只使用用户手动指定的引用，不再自动合并当前打开的文件
    const allRefs = [...(referencedDocs ?? [])];
    console.log("📎 [sendChat] referencedDocs from params:", referencedDocs, "allRefs:", allRefs, "conv.active?.referencedDocs:", conv.active?.referencedDocs);
    const userMsg: ChatMessage = {
      id: `m-${Date.now()}`,
      role: "user",
      content: text,
      contextDocs: activeDoc ? [activeDoc.name] : undefined,
      citations: userCitations.length > 0 ? userCitations : undefined,
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      referencedDocs: allRefs.length > 0 ? allRefs : undefined,
      time,
    };
    conv.appendMessageTo(lockedConvId, userMsg);
    setCitations([]);
    setAgentBusy(true);
    setStreamingContent("");
    streamingToolRef.current = []; // ★ 重置
    streamingTextRef.current = "";
    streamSeqRef.current = 0; // ★ 重置序号
    streamItemsRef.current = []; // ★ 重置
    setTodoMap(prev => { const next = { ...prev }; delete next[lockedConvId]; return next; }); // ★ 当前会话新问题清空旧 todo

    // 只发送最后一条用户消息（不含历史上下文）
    const history: Array<{ role: string; content: string }> = [];
    // ★ 纯净用户消息：ref_files + selected_skills 由后端注入完整路径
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
    // ★ system prompt 只传元数据，文件内容/skills/tools 指令由后端 hermes_chat 注入
    const convPlatform = conv.active?.platform ?? "unknown";
    console.log(`📚 [sendChat] 会话类型: ${convPlatform}, 活跃ID: ${lockedConvId}`);
    const enabledTools = agentConfig.tools.filter((t) => t.enabled !== false);
    console.log("🛠️ [sendChat] 可用 Tools:", [...BUILTIN_TOOLS.filter((t) => t.enabled !== false).map((t) => t.name), ...enabledTools.map((t) => t.name)]);
    // 构建 JSON 元数据，后端根据此读取文件/注入指令
    const meta: Record<string, unknown> = {};
    if (tree.length > 0) meta.workspace = currentWs;
    // ★ 只有用户明确选择了技能才注入，不选就不传
    if (selectedSkillIds && selectedSkillIds.length > 0) {
      const selected = selectedSkillIds
        .map((id) => agentConfig.skills.find((s) => s.id === id))
        .filter((s): s is Skill => !!s && s.enabled !== false);
      if (selected.length > 0) {
        meta.skills = selected.map((s) => s.id + ".skill");
        meta.selected_skills = selected.map((s) => s.name);
      }
    }
    if (enabledTools.length > 0) meta.tools = enabledTools.map((t) => t.name);
    if (allRefs.length > 0) {
      meta.ref_files = allRefs;
      meta.referencedDocs = allRefs;
    }
    if (Object.keys(meta).length > 0) {
      const systemContent = JSON.stringify(meta);
      console.log("📤 [sendChat] system prompt (前端部分):\n", systemContent);
      history.unshift({ role: "system", content: systemContent });
    }
    // ★ 后端已通过 meta.skills 知道用户选择了哪些技能，不需要在 user message 中重复注入
    // 如果用户输入以 /trigger 开头，保持用户原始输入即可

    // 创建 AbortController 以便取消
    const abort = new AbortController();
    streamingAbortRef.current = abort;
    abortedRef.current = false; // 每次新请求重置

    try {
      await hermesChatStream(
        history,
        // onChunk: 只更新 streamingContent，不触碰 conversations
        (delta) => {
          setStreamingContent((prev) => {
            const next = (prev ?? "") + delta;
            streamingTextRef.current = next;
            return next;
          });
          setStreamItems((prev) => [...prev, { type: "content", content: delta, ts: ++streamSeqRef.current }]);
          streamItemsRef.current.push({ type: "content", content: delta, ts: ++streamSeqRef.current });
        },
        // onDone: 流式完成，写入完整消息到锁定的 conversation，清空 streaming
        (fullText, fullReasoning) => {
          if (abortedRef.current) return; // 用户已终止，不写入（handleStop 已处理）
          const reply: ChatMessage = {
            id: `m-${Date.now() + 1}`,
            role: "assistant",
            content: fullText,
            reasoning: fullReasoning,
            toolProcesses: streamingToolRef.current.length > 0 ? streamingToolRef.current.map(t => t.json) : undefined,
            toolProcessOffsets: streamingToolRef.current.length > 0 ? streamingToolRef.current.map(t => t.offset) : undefined,
            streamItems: streamItemsRef.current.length > 0 ? [...streamItemsRef.current] : undefined,
            contextDocs: activeDoc ? [activeDoc.name] : undefined,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          };
          conv.appendMessageTo(lockedConvId, reply);
          setStreamingContent(null);
          setStreamingReasoning(null);
          setStreamingToolProcesses([]);
          setStreamItems([]); streamItemsRef.current = [];
          // ★ 如果是微信会话，AI 回复完成后尝试推送到微信
          //    未绑定微信时静默跳过（用户需先扫码绑定）
          const lockedConv = conv.conversations.find(c => c.id === lockedConvId);
          if (lockedConv?.platform === "wechat") {
            fetch("/api/wechat/send", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(getCurrentUser() ? { "X-User-ID": getCurrentUser()! } : {}),
              },
              body: JSON.stringify({ text: fullText }),
            })
              .then((r) => r.json())
              .then((data) => {
                if (data.ok) toast.success("已推送到微信", { description: "AI 回复已发送到微信", duration: 2000 });
                else if (data.error?.includes("未登录") || data.error?.includes("context_token 缺失")) {
                  // 微信未绑定，静默跳过（用户需先扫码绑定）
                  console.log("[wechat] Push skipped: WeChat not bound");
                } else {
                  toast.warning("推送微信失败", { description: data.error ?? "未知原因", duration: 3000 });
                }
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
                  title: `Quill · ${convTitle ?? "AI 回复"}`,
                  content: fullText,
                  conversation: convTitle,
                });
                if (r.ok) toast.success(`已推送到 ${c.name}`, { description: c.type });
              })
            ).catch((err) => console.error("dispatch error", err));
          }
          // ★ AI 回复完成后刷新工作区列表（AI 可能已保存文件到工作区）
          refreshWorkspace();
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
          setStreamingReasoning(null);
          setStreamingToolProcesses([]);
          setStreamItems([]); streamItemsRef.current = [];
          toast.error("Hermes 请求失败");
        },
        {
          signal: abort.signal,
          // ★ 微信会话使用不含 weixin 的 conversation ID，避免 Hermes 路由到 weixin 平台适配器导致 write_file 受限
          conversation: convPlatform === "wechat"
            ? `vstaff-wechat-${currentUser}`
            : (conv.active?.hermesSessionId ?? `quill-${conv.activeId}`),
          workspace: currentWs,
          doc_path: activeDoc?.workspacePath,
          sync_to_wechat: convPlatform === "wechat",
          onReasoning: (delta) => {
            setStreamingReasoning((prev) => (prev ?? "") + delta);
            setStreamItems((prev) => [...prev, { type: "reasoning", content: delta, ts: ++streamSeqRef.current }]);
            streamItemsRef.current.push({ type: "reasoning", content: delta, ts: ++streamSeqRef.current });
          },
          onToolProcess: (json) => {
            let obj = JSON.parse(json);
            const callId = obj.toolCallId as string | undefined;

            // ★ todo 工具：提取任务列表数据，渲染在输入框上方（不在会话气泡中重复渲染）
            if (obj.tool === "todo") {
              // result 事件（有完整数据，含 ID）：优先使用
              if (obj.result) {
                try {
                  const todoResult = typeof obj.result === "string" ? JSON.parse(obj.result) : obj.result;
                  if (todoResult?.todos && todoResult?.summary) {
                    setTodoMap(prev => ({ ...prev, [lockedConvId]: todoResult }));
                  }
                } catch { /* 解析失败忽略 */ }
              }
              // running 事件（仅有 args）：从 args.todos 立即构建展示
              else if (obj.args?.todos && Array.isArray(obj.args.todos)) {
                try {
                  const items: TodoData["todos"] = obj.args.todos.map((t: any, i: number) => ({
                    id: String(i + 1),
                    content: String(t.content ?? ""),
                    status: ["pending","in_progress","completed","cancelled"].includes(t.status) ? t.status : "pending",
                  }));
                  const counts = (s: string) => items.filter(t => t.status === s).length;
                  const summary = {
                    total: items.length,
                    pending: counts("pending"),
                    in_progress: counts("in_progress"),
                    completed: counts("completed"),
                    cancelled: counts("cancelled"),
                  };
                  setTodoMap(prev => ({ ...prev, [lockedConvId]: { todos: items, summary } }));
                } catch { /* 解析失败忽略 */ }
              }
              return; // ★ todo 不加入流式气泡，避免重复渲染
            }

            // ★ 合并：completed 事件可能缺少 emoji/label，从旧状态保留
            if (callId) {
              const oldEntry = streamingToolRef.current.find(t => {
                try { return JSON.parse(t.json).toolCallId === callId; } catch { return false; }
              });
              if (oldEntry) {
                const oldObj = JSON.parse(oldEntry.json);
                if (!obj.emoji && oldObj.emoji) obj.emoji = oldObj.emoji;
                if (!obj.label && oldObj.label) obj.label = oldObj.label;
                json = JSON.stringify(obj);
              }
            }
            // ★ 按 toolCallId upsert 三个状态数组：支持 status 从 running→completed 更新

            // streamingToolRef
            if (callId) {
              const existIdx = streamingToolRef.current.findIndex(t => {
                try { return JSON.parse(t.json).toolCallId === callId; } catch { return false; }
              });
              if (existIdx >= 0) {
                streamingToolRef.current[existIdx] = { offset: streamingToolRef.current[existIdx].offset, json };
              } else {
                streamingToolRef.current.push({ offset: streamingTextRef.current.length, json });
              }
            } else {
              streamingToolRef.current.push({ offset: streamingTextRef.current.length, json });
            }

            // streamingToolProcesses（legacy）
            setStreamingToolProcesses((prev) => {
              if (!callId) return [...prev, json];
              const idx = prev.findIndex(p => {
                try { return JSON.parse(p).toolCallId === callId; } catch { return false; }
              });
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = json;
                return next;
              }
              return [...prev, json];
            });

            // streamItems（流式按序渲染）
            setStreamItems((prev) => {
              if (!callId) return [...prev, { type: "tool", content: json, ts: ++streamSeqRef.current }];
              const idx = prev.findIndex(item => {
                if (item.type !== "tool") return false;
                try { return JSON.parse(item.content).toolCallId === callId; } catch { return false; }
              });
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { type: "tool", content: json, ts: ++streamSeqRef.current };
                return next;
              }
              return [...prev, { type: "tool", content: json, ts: ++streamSeqRef.current }];
            });
            // ★ 同步 ref
            {
              if (!callId) {
                streamItemsRef.current.push({ type: "tool", content: json, ts: ++streamSeqRef.current });
              } else {
                const idx = streamItemsRef.current.findIndex(item => {
                  if (item.type !== "tool") return false;
                  try { return JSON.parse(item.content).toolCallId === callId; } catch { return false; }
                });
                if (idx >= 0) {
                  streamItemsRef.current[idx] = { type: "tool", content: json, ts: ++streamSeqRef.current };
                } else {
                  streamItemsRef.current.push({ type: "tool", content: json, ts: ++streamSeqRef.current });
                }
              }
            }
          },
          // ★ Hermes Session Headers：conversation 即 Session-Id，用户 ID 即 Session-Key
          sessionId: convPlatform === "wechat"
            ? `vstaff-wechat-${currentUser}`
            : (conv.active?.hermesSessionId ?? `quill-${conv.activeId}`),
          sessionKey: `vstaff-user-${currentUser}`,
        },
      );
    } catch (err) {
      if (abortedRef.current) {
        // 用户主动终止，handleStop 已处理，这里不再写入消息
        setStreamingContent(null);
        setStreamingReasoning(null);
        setStreamingToolProcesses([]);
        setStreamItems([]); streamItemsRef.current = [];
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
        setStreamingReasoning(null);
        setStreamingToolProcesses([]);
        setStreamItems([]); streamItemsRef.current = [];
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
    deepResearchAbortRef.current?.abort();
    deepResearchAbortRef.current = null;
    // 保留已生成的内容为一条 assistant 消息（带"已终止"标记）
    const partial = streamingContent;
    const partialReasoning = streamingReasoning;
    if ((partial && partial.trim().length > 0) || (partialReasoning && partialReasoning.trim().length > 0)) {
      const reply: ChatMessage = {
        id: `m-${Date.now() + 1}`,
        role: "assistant",
        content: `${partial || ""}${partial ? "\n\n" : ""}*⚠️ 用户已终止生成*`,
        reasoning: partialReasoning || undefined,
        toolProcesses: streamingToolRef.current.length > 0 ? streamingToolRef.current.map(t => t.json) : undefined,
        toolProcessOffsets: streamingToolRef.current.length > 0 ? streamingToolRef.current.map(t => t.offset) : undefined,
        contextDocs: activeDoc ? [activeDoc.name] : undefined,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      conv.appendMessage(reply);
    }
    setAgentBusy(false);
    setStreamingContent(null);
    setStreamingReasoning(null);
    setStreamingToolProcesses([]);
    setStreamItems([]); streamItemsRef.current = [];
    // ★ 终止时清除未回答的 clarify 卡片（用户没选就不应继续跟着）
    setClarifyRequest(null);
    setClarifySubmitted(null);
    toast.info("已终止生成", { description: partial || partialReasoning ? "已保留已生成内容" : undefined });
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

  /** 编辑用户消息：仅将文本回填到输入框，不删除消息、不切换对话 */
  const editUserMessage = (userMsgId: string): string | null => {
    const msgs = conv.active?.messages ?? [];
    const idx = msgs.findIndex((m) => m.id === userMsgId);
    if (idx < 0) return null;
    return msgs[idx].content;
  };

  /** Clarify 提交：调用 Hermes API 并在会话中记录用户选择 */
  const handleClarifySubmit = useCallback(async (answer: string) => {
    const req = clarifyRequest;
    if (!req) return;
    await submitClarify(req.clarify_id, answer, req.session_key);
    // ★ 不创建用户消息气泡，clarify 选择结果仅在卡片上显示
    // const reply: ChatMessage = {
    //   id: `m-${Date.now()}`,
    //   role: "user",
    //   content: answer,
    //   time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    // };
    // conv.appendMessage(reply);
    setClarifySubmitted(answer);
    // ★ 注入 clarify 结果到 streamItems，随消息一起提交
    const clarifyItem = { type: "clarify" as const, content: JSON.stringify({ question: req.question, choices: req.choices, answer }), ts: ++streamSeqRef.current };
    setStreamItems((prev) => [...prev, clarifyItem]);
    streamItemsRef.current.push(clarifyItem);
    toast.success(`已回复: ${answer}`);
  }, [clarifyRequest, conv]);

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
    const optimistic: QuestData = {
      id: `q-${Date.now()}`,
      title: `${labels[data.type] ?? "处理"}：${data.brief.slice(0, 36) || data.targets}`,
      type: data.type,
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
    setQuests((prev) => [optimistic, ...prev]);
    toast.success("Quest 已启动", { description: "Agent 正在后台执行，可在右侧 Quest 面板查看进度" });
    setActiveView("quests");
    // 真正调用后端创建 Quest（后台异步执行）
    createQuest({ type: data.type, brief: data.brief, targets: data.targets, ws: currentWs })
      .then(() => { fetchQuests().then(setQuests).catch(() => {}); })
      .catch((e) => { toast.error("Quest 创建失败", { description: String(e) }); });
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

  // ★ 保存 AI 生成的代码到工作区
  const handleSaveToWorkspace = useCallback(async (filename: string, content: string) => {
    const node = await createWorkspaceFile(filename, currentWs);
    if (node.workspacePath) {
      await saveWorkspaceFile(node.workspacePath, content, currentWs);
    }
    await refreshWorkspace();
    toast.success(`已保存到工作区：${filename}`);
  }, [currentWs, refreshWorkspace]);

  const renderLeft = () => {
    switch (activeView) {
      case "docs": return (
        <DocTree
          tree={tree}
          loading={treeLoading}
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
          onAddToChat={handleAddToChat}
          onRefresh={refreshWorkspace}
        />
      );
      case "skills": return (
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between px-3 h-9 border-b border-border">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">技能列表</span>
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin py-1 px-2">
            <SkillTree
              skills={agentConfig.skills}
              onOpenSkill={handleOpenSkill}
              onToggleEnabled={handleToggleSkillEnabled}
              onOpenFile={handleOpenSkillFile}
              onImport={() => setAgentConfigOpen(true)}
            />
          </div>
        </div>
      );
      case "wiki": return <KnowledgeWiki tree={tree} onOpenFile={(doc) => openDoc(doc)} />;
      case "quests": return <QuestList quests={quests} onNew={() => setQuestDrawer(true)} onOpen={(q) => q.status === "review" && toast("打开 Diff 审批 …")} />;
      case "templates": return <TemplateList onPick={insertTemplate} />;
      case "search": return <SearchPanel ws={currentWs} onOpenFile={(path) => { const doc = findDoc(tree, path); if (doc) openDoc(doc); }} />;
      case "admin": return (
        <div className="h-full flex flex-col">
          <div className="flex items-center justify-between px-3 h-9 border-b border-border">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">管理</span>
          </div>
          <div className="p-3 text-xs text-muted-foreground leading-5">
            管理用户、工作区和 Hermes 容器实例。
          </div>
        </div>
      );
      default: return <WechatPanel currentUser={currentUser} hermesConnected={hermesConnected} onSyncConversations={async () => { await conv.syncHermesSessions(); await new Promise(r => setTimeout(r, 0)); conv.setActiveId("hermes-weixin-unbound"); }} />;
    }
  };

  const runningQuests = quests.filter((q) => q.status !== "done").length;

  // === Editor content body (shared between IDE mode and SOLO drawer) ===
  const editorBody = !activeDoc ? null : (
    <div className="flex flex-col flex-1 min-h-0">
      {activeDoc.kind === "file" && activeDoc.workspacePath && (activeDoc.fileKind === "docx" || activeDoc.fileKind === "doc" || activeDoc.fileKind === "xlsx" || activeDoc.fileKind === "pptx") ? (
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
          <ContextMenuTrigger className="flex-1 min-h-0 relative overflow-hidden block border-0 bg-transparent p-0 cursor-default">
            <textarea
              value={activeDoc.content}
              onChange={(e) => handleEditorChange(e.target.value)}
              spellCheck={false}
              className="absolute inset-0 w-full h-full p-6 font-mono text-[13px] leading-6 bg-background resize-none focus:outline-none overflow-y-auto scrollbar-thin"
            />
          </ContextMenuTrigger>
          <ContextMenuContent className="w-44">
            <ContextMenuItem
              onSelect={() => {
                const sel = window.getSelection()?.toString().trim();
                if (!sel) { toast("请先选中要引用的文本"); return; }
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
            <Editor content={content} onChange={handleEditorChange} onAIAction={handleAIAction} onCite={(text) => addCitation(text)} />
          )}
          {viewMode === "source" && (
            <div className="flex-1 min-h-0 relative overflow-hidden">
              <textarea value={content} onChange={(e) => handleEditorChange(e.target.value)} spellCheck={false} className="absolute inset-0 w-full h-full p-6 font-mono text-[13px] leading-6 bg-background resize-none focus:outline-none overflow-y-auto scrollbar-thin" />
            </div>
          )}
          {viewMode === "split" && (
            <div className="flex-1 grid grid-cols-2 min-h-0">
              <div className="border-r border-border relative overflow-hidden">
                <textarea value={content} onChange={(e) => handleEditorChange(e.target.value)} className="absolute inset-0 w-full h-full p-6 font-mono text-[13px] leading-6 bg-background resize-none focus:outline-none overflow-y-auto scrollbar-thin" />
              </div>
              <MarkdownPreview content={content} />
            </div>
          )}
          {viewMode === "preview" && (
            <MarkdownPreview content={content} />
          )}
          {viewMode === "diff" && diffData && (
            <DiffView before={diffData.before} after={diffData.after} onApprove={approveDiff} onReject={rejectDiff} />
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      <TopBar
        currentWs={currentWs}
        wsList={wsList}
        onSwitchWorkspace={(ws) => {
          setCurrentWs(ws);
          localStorage.setItem(`quill-ws-${currentUser}`, ws);
          setTabs([]);
          setActiveTabId(null);
          setWorkspaceRoot("");
          // ★ 切换工作空间：异步加载新配置，保留用户级数据
          loadEffective(ws).then((cfg) => {
            setAgentConfig(prev => {
              const merged: AgentConfigBundle = {
                ...cfg,
                customModels: prev.customModels,
                channels: prev.channels,
              };
              return merged;
            });
          });
          modelSyncedRef.current = false; // 允许新空间重新同步 Hermes 模型
        }}
        onCreateWorkspace={async (name) => {
          try {
            await createWorkspace(name);
            const data = await listWorkspaces();
            setWsList(data.workspaces.map((w) => w.name));
            setCurrentWs(name);
            localStorage.setItem(`quill-ws-${currentUser}`, name);
            setTabs([]);
            setActiveTabId(null);
            // ★ 新工作空间同样保留 customModels
            const freshCfg = await loadEffective(name);
            setAgentConfig(prev => ({ ...freshCfg, customModels: prev.customModels, channels: prev.channels }));
            modelSyncedRef.current = false;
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
              localStorage.setItem(`quill-ws-${currentUser}`, newName);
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
                localStorage.setItem(`quill-ws-${currentUser}`, fallback);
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
        currentUser={currentUser}
        onLogout={onLogout}
        uiMode={uiMode}
        onChangeUiMode={(mode) => { setUiMode(mode); setSoloDrawerVisible(false); }}
      />

      {uiMode === "solo" ? (
        // ===== SOLO LAYOUT: 左会话 + 右文档区，编辑器为右侧抽屉 =====
        <div className="flex-1 flex overflow-hidden relative">
          {/* ★ SOLO 模式下展示左侧菜单，点击任意项恢复 IDE 模式 */}
          <ActivityBar active={activeView} onChange={(v) => { setActiveView(v); setUiMode("ide"); setLeftCollapsed(false); }} questBadge={runningQuests} showAdmin={currentUser === "admin"} />

          <ResizablePanelGroup direction="horizontal" autoSaveId="quill-solo-layout" className="flex-1" key={`solo-${currentWs}`}>
            <ResizablePanel defaultSize={50} minSize={30}>
              <AIPanel
                messages={conv.active?.messages ?? []}
                activeDoc={activeDoc?.name ?? "无文档"}
                conversations={conv.conversations}
                activeConversationId={conv.activeId}
                onSelectConversation={(id) => {
                  if (agentBusy) return;
                  setChatExtras([]);
                  conv.setActiveId(id);
                }}
                onNewConversation={() => {
                  if (agentBusy) return;
                  conv.newConversation();
                }}
                onRenameConversation={conv.renameConversation}
                onDeleteConversation={(id) => {
                  if (agentBusy) return;
                  conv.deleteConversation(id);
                }}
                onDeleteMultipleConversations={(ids) => {
                  if (agentBusy) return;
                  conv.deleteConversations(ids);
                }}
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
                onOpenAgentConfig={() => setAgentConfigOpen(true)}
                activeAgentName={activeAgent?.name}
                hermesConnected={hermesConnected}
                agentBusy={agentBusy}
                streamingContent={streamingContent}
                streamingReasoning={streamingReasoning}
                streamingToolProcesses={streamingToolProcesses.length > 0 ? streamingToolProcesses : undefined}
                streamItems={streamItems.length > 0 ? streamItems : undefined}
                onStop={handleStop}
                onRegenerate={regenerateMessage}
                onEditUserMessage={editUserMessage}
                onWechatBound={async () => {
                  if (agentBusy) return;
                  await conv.syncHermesSessions();
                  setTimeout(() => {
                    const wxConv = conv.conversations.find(c => c.platform === "wechat" && c.hermesSessionId?.startsWith("weixin-") && c.hermesSessionId !== "weixin-unbound");
                    if (wxConv) conv.setActiveId(wxConv.id);
                  }, 500);
                }}
                openTabs={tabs}
                tree={tree}
                extraReferences={chatExtras}
                activeDocPath={activeDoc?.workspacePath}
                conversationId={conv.activeId}
                conversationReferencedDocs={conv.active?.referencedDocs}
                onReferencedDocsChange={conv.setConversationReferencedDocs}
                onRemoveExtraReference={handleRemoveExtraReference}
                onDeepResearch={(text) => {
                  import("@/features/deep-research").then(({ runDeepResearch }) => {
                    runDeepResearch(text, {
                      conv: { appendMessage: conv.appendMessage, updateMessage: conv.updateMessage },
                      setBusy: setAgentBusy,
                      abortRef: deepResearchAbortRef,
                      session_id: conv.active?.hermesSessionId ?? `quill-${conv.activeId}`,
                      user_id: getCurrentUser() ?? undefined,
                    });
                  });
                }}
                onRefreshSkills={() => { refreshSkills(); refreshTree(); }}
                skills={agentConfig.skills}
                onSaveToWorkspace={handleSaveToWorkspace}
                currentWs={currentWs}
                availableModels={availableModels}
                selectedModelId={activeAgent?.model}
                onModelChange={handleModelChange}
                clarifyRequest={clarifyRequest}
                clarifySubmitted={clarifySubmitted}
                onSubmitClarify={handleClarifySubmit}
                todoData={todoData}
              />
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel ref={soloDocTreePanelRef} defaultSize={50} minSize={15} collapsible collapsedSize={0} onCollapse={() => setSoloRightCollapsed(true)} onExpand={() => setSoloRightCollapsed(false)}>
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-end h-7 px-2 border-b border-border bg-[hsl(var(--surface))] shrink-0">
                  <button
                    onClick={() => soloDocTreePanelRef.current?.collapse()}
                    className="p-0.5 rounded hover:bg-[hsl(var(--surface-2))]"
                    title="收起文档区"
                  >
                    <X className="w-3.5 h-3.5 text-muted-foreground" />
                  </button>
                </div>
                <div className="flex-1 min-h-0">
                  <DocTree
                tree={tree}
                loading={treeLoading}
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
                onAddToChat={handleAddToChat}
                onRefresh={refreshWorkspace}
              />
                </div>
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>

          {/* SOLO 模式：右侧文档区折叠时显示展开按钮（向左箭头） */}
          {soloRightCollapsed && (
            <button
              onClick={() => soloDocTreePanelRef.current?.expand()}
              className="absolute right-0 top-1/2 -translate-y-1/2 h-20 w-7 rounded-l-md bg-[hsl(var(--surface))] border border-r-0 border-border flex items-center justify-center hover:bg-[hsl(var(--surface-2))] transition-colors z-10 shadow-sm"
              title="展开文档区"
            >
              <PanelLeftClose className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}

          {/* SOLO 模式：文档编辑器从右侧滑出抽屉（保留完整编辑器功能） */}
          {soloDrawerVisible && (
            <>
              <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setSoloDrawerVisible(false)} />
              <div className="fixed inset-y-0 right-0 w-[55vw] z-50 bg-background border-l border-border shadow-lg flex flex-col">
                <div className="h-full flex flex-col bg-background relative">
                  <EditorTabs
                    tabs={tabs}
                    activeId={activeTabId}
                    onSelect={(id) => { setActiveTabId(id); setViewMode("edit"); setDiffData(null); }}
                    onClose={closeTab}
                  />
                  {activeView === "admin" && currentUser === "admin" ? (
                    <AdminPanel />
                  ) : embeddedSkill ? (
                    <SkillEditor
                      open={true}
                      skill={embeddedSkill}
                      onOpenChange={(v) => { if (!v) { setEmbeddedSkill(null); setEmbeddedSkillSel(undefined); } }}
                      onSave={handleSaveSkill}
                      onToggleEnabled={(enabled) => {
                        if (embeddedSkill) {
                          handleToggleSkillEnabled({ ...embeddedSkill, enabled });
                        }
                      }}
                      embedded
                      initialSel={embeddedSkillSel as any}
                    />
                  ) : activeDoc ? (
                    <>
                      <div className="flex items-center justify-between px-3 h-9 border-b border-border bg-[hsl(var(--surface))]">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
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
                            onClick={() => setSoloDrawerVisible(false)}
                            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
                            title="关闭"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {editorBody}
                    </>
                  ) : (
                    <EmptyState onOpen={() => setActiveView("templates")} onOpenDir={() => setActiveView("docs")} />
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        // ===== IDE LAYOUT =====
      <div className="flex-1 flex overflow-hidden">
        <ActivityBar active={activeView} onChange={(v) => { setActiveView(v); setLeftCollapsed(false); }} questBadge={runningQuests} showAdmin={currentUser === "admin"} />

        <ResizablePanelGroup direction="horizontal" autoSaveId="quill-ide-layout" className="flex-1" key={`ide-${currentWs}`}>
          <ResizablePanel
            ref={leftPanelRef}
            id="left-sidebar"
            defaultSize={22}
            minSize={15}
            maxSize={40}
            collapsible
            collapsedSize={0}
            onCollapse={() => setLeftCollapsed(true)}
            onExpand={() => setLeftCollapsed(false)}
            className="bg-[hsl(var(--surface))] border-r border-border"
          >
            {renderLeft()}
          </ResizablePanel>
          <ResizableHandle withHandle />

          <ResizablePanel id="editor" defaultSize={48} minSize={25}>
            <div className="h-full flex flex-col bg-background relative">
              <EditorTabs
                tabs={tabs}
                activeId={activeTabId}
                onSelect={(id) => { setActiveTabId(id); setViewMode("edit"); setDiffData(null); }}
                onClose={closeTab}
              />
              {activeView === "admin" && currentUser === "admin" ? (
                <AdminPanel />
              ) : embeddedSkill ? (
                <SkillEditor
                  open={true}
                  skill={embeddedSkill}
                  onOpenChange={(v) => { if (!v) { setEmbeddedSkill(null); setEmbeddedSkillSel(undefined); } }}
                  onSave={handleSaveSkill}
                  onToggleEnabled={(enabled) => {
                    if (embeddedSkill) {
                      handleToggleSkillEnabled({ ...embeddedSkill, enabled });
                    }
                  }}
                  embedded
                  initialSel={embeddedSkillSel as any}
                />
              ) : activeDoc ? (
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

                  <div className="flex flex-col flex-1 min-h-0">
                    {editorBody}
                  </div>
                </>
              ) : (
                <EmptyState onOpen={() => setActiveView("templates")} onOpenDir={() => setActiveView("docs")} />
              )}
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle />
          <ResizablePanel
            ref={rightPanelRef}
            id="ai-panel"
            defaultSize={30}
            minSize={20}
            maxSize={50}
            collapsible
            collapsedSize={0}
            onCollapse={() => setRightCollapsed(true)}
            onExpand={() => setRightCollapsed(false)}
          >
            <AIPanel
                  messages={conv.active?.messages ?? []}
                  activeDoc={activeDoc?.name ?? "无文档"}
                  conversations={conv.conversations}
                  activeConversationId={conv.activeId}
                  onSelectConversation={(id) => {
                    // ★ 流式回答中禁止切换会话
                    if (agentBusy) return;
                    setChatExtras([]);
                    conv.setActiveId(id);
                  }}
                  onNewConversation={() => {
                    if (agentBusy) return;
                    conv.newConversation();
                  }}
                  onRenameConversation={conv.renameConversation}
                  onDeleteConversation={(id) => {
                    if (agentBusy) return;
                    conv.deleteConversation(id);
                  }}
                  onDeleteMultipleConversations={(ids) => {
                    if (agentBusy) return;
                    conv.deleteConversations(ids);
                  }}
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
              streamingReasoning={streamingReasoning}
              streamingToolProcesses={streamingToolProcesses.length > 0 ? streamingToolProcesses : undefined}
              streamItems={streamItems.length > 0 ? streamItems : undefined}
              onStop={handleStop}
                  onRegenerate={regenerateMessage}
                  onEditUserMessage={editUserMessage}
                  onWechatBound={async () => {
                    if (agentBusy) return;
                    await conv.syncHermesSessions();
                    // 刷新后切换到微信会话
                    setTimeout(() => {
                      const wxConv = conv.conversations.find(c => c.platform === "wechat" && c.hermesSessionId?.startsWith("weixin-") && c.hermesSessionId !== "weixin-unbound");
                      if (wxConv) conv.setActiveId(wxConv.id);
                    }, 500);
                  }}
                  openTabs={tabs}
                  tree={tree}
                  extraReferences={chatExtras}
                  activeDocPath={activeDoc?.workspacePath}
                  conversationId={conv.activeId}
                  conversationReferencedDocs={conv.active?.referencedDocs}
                  onReferencedDocsChange={conv.setConversationReferencedDocs}
                  onRemoveExtraReference={handleRemoveExtraReference}
                  onDeepResearch={(text) => {
                    import("@/features/deep-research").then(({ runDeepResearch }) => {
                      runDeepResearch(text, {
                        conv: { appendMessage: conv.appendMessage, updateMessage: conv.updateMessage },
                        setBusy: setAgentBusy,
                        abortRef: deepResearchAbortRef,
                        session_id: conv.active?.hermesSessionId ?? `quill-${conv.activeId}`,
                        user_id: getCurrentUser() ?? undefined,
                      });
                    });
                  }}
                  onRefreshSkills={() => { refreshSkills(); refreshTree(); }}
                  skills={agentConfig.skills}
                  onSaveToWorkspace={handleSaveToWorkspace}
                  currentWs={currentWs}
                  availableModels={availableModels}
                  selectedModelId={activeAgent?.model}
                  onModelChange={handleModelChange}
                  clarifyRequest={clarifyRequest}
                  clarifySubmitted={clarifySubmitted}
                  onSubmitClarify={handleClarifySubmit}
                  todoData={todoData}
                />
              </ResizablePanel>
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
      )}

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
        workspace={currentWs}
        onApply={(bundle) => setAgentConfig(bundle)}
        onSkillsChanged={() => { refreshSkills(); refreshTree(); }}
        refreshToken={skillsRefreshToken}
      />
      <SkillEditor
        open={skillEditorOpen}
        skill={editingSkill}
        onOpenChange={(v) => { setSkillEditorOpen(v); if (!v) setEditingSkill(null); }}
        onSave={handleSaveSkill}
        onToggleEnabled={(enabled) => {
          if (editingSkill) {
            handleToggleSkillEnabled({ ...editingSkill, enabled });
          }
        }}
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
