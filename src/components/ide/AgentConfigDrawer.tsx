import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Server, Sparkles, Wrench, Bot, User, Briefcase, Save, Copy, ChevronDown, ChevronRight, ArrowUp, ArrowDown, Sparkle, Radio, Loader2, RefreshCw, Brain, Check } from "lucide-react";
import { Download, Pencil } from "lucide-react";
import { SkillEditor } from "./SkillEditor";
import { SkillImportDialog } from "./SkillImportDialog";
import { ChannelsSection } from "./ChannelsSection";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  type Scope,
  type AgentConfigBundle,
  type MCPServer,
  type Skill,
  type AgentTool,
  type AgentProfile,
  type CustomModel,
  loadScope,
  saveScope,
  newId,
  BUILTIN_TOOLS,
  DEFAULT_AGENT,
  loadEffective,
  SKILL_TEMPLATES,
  TOOL_TEMPLATES,
  SKILL_VARIABLES,
  MODEL_PROVIDERS,
  EMPTY_BUNDLE,
} from "@/lib/agentConfig";
import { fetchSkills, createSkill, updateSkill as apiUpdateSkill, deleteSkill as apiDeleteSkill, uploadSkillZip, hermesModels, fetchToolsInfo, saveMcpServer, deleteMcpServer, testMcpServer, setSkillsEnable, fetchSkillsEnable, testCustomModel, saveUserModelConfig, fetchUserModelConfig, getCurrentUser, type UserModelConfig, type ToolsInfoResponse, type McpServerDetailInfo } from "@/lib/api";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  workspace: string;
  onApply?: (effective: AgentConfigBundle) => void;
  onSkillsChanged?: () => void;
  refreshToken?: number;
}

export function AgentConfigDrawer({ open, onOpenChange, workspace, onApply, onSkillsChanged, refreshToken }: Props) {
  const [scope, setScope] = useState<Scope>("workspace");
  const [bundle, setBundle] = useState<AgentConfigBundle>({ skills: [], tools: [], agents: [], channels: [], customModels: [] });
  const [tab, setTab] = useState("skills");
  const [skillsLoading, setSkillsLoading] = useState(false);

  // ★ 合并缓存 tools/info 响应（含 toolsets + mcp_servers），供 Tools 和 MCP 标签共用
  const [toolsInfo, setToolsInfo] = useState<ToolsInfoResponse | null>(null);
  const [toolsInfoLoading, setToolsInfoLoading] = useState(false);
  const toolsInfoFetchedRef = useRef(false);

  const refreshToolsInfo = useCallback(async () => {
    setToolsInfoLoading(true);
    try {
      const data = await fetchToolsInfo();
      setToolsInfo(data);
      toolsInfoFetchedRef.current = true;
    } catch (err) {
      toast.error("从 Hermes 获取配置失败", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setToolsInfoLoading(false);
    }
  }, []);

  // ★ Skills 标签「更新」按钮：重新拉取自定义 skills + 刷新 toolsInfo
  const refreshSkillsLocal = useCallback(async () => {
    setSkillsLoading(true);
    try {
      // 并行拉取两种 skills
      const [toolsData, customSkills] = await Promise.all([
        fetchToolsInfo().catch(() => null),
        fetchSkills(workspace ?? "default").catch(() => [] as Skill[]),
      ]);
      if (toolsData) setToolsInfo(toolsData);
      // 应用 Hermes 禁用列表
      try {
        const hermesEnable = await fetchSkillsEnable();
        if (hermesEnable?.success) {
          const disabledNames = new Set(hermesEnable.platforms?.api_server?.disabled ?? []);
          for (const s of customSkills) {
            if (disabledNames.has(s.name)) s.enabled = false;
          }
        }
      } catch {}
      setBundle((prev) => {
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
        return { ...prev, skills: [...nativeSkills, ...(customSkills as Skill[])] };
      });
      onSkillsChanged?.();
    } catch {}
    finally { setSkillsLoading(false); }
  }, [workspace, onSkillsChanged]);

  // 打开抽屉时自动拉取（仅首次）
  useEffect(() => {
    if (!open || toolsInfoFetchedRef.current) return;
    refreshToolsInfo();
  }, [open, refreshToolsInfo]);

  // 加载当前 scope 的配置 + 自定义 skills
  useEffect(() => {
    if (!open) return;
    setSkillsLoading(true);
    (async () => {
      const local = await loadScope(scope, workspace);
      // 拉取自定义 skills
      let customSkills: Skill[] = [];
      try {
        customSkills = (await fetchSkills(workspace)) as Skill[];
        // 应用 Hermes 禁用列表
        try {
          const hermesEnable = await fetchSkillsEnable();
          if (hermesEnable?.success) {
            const disabledNames = new Set(hermesEnable.platforms?.api_server?.disabled ?? []);
            for (const s of customSkills) {
              if (disabledNames.has(s.name)) s.enabled = false;
            }
          }
        } catch {}
      } catch { /* 后端不可用，使用本地缓存 */ }
      setBundle((prev) => {
        const nativeSkills = prev.skills.filter((s) => (s as any).native === true);
        return { ...local, skills: [...nativeSkills, ...customSkills], customModels: prev.customModels, channels: prev.channels };
      });
      setSkillsLoading(false);
    })();
  }, [open, scope, workspace, refreshToken]);

  // ★ toolsInfo.skills 变化时，更新内置 skills + 合并自定义 skills
  useEffect(() => {
    if (!toolsInfo?.skills) return;
    const nativeSkills: Skill[] = toolsInfo.skills.map((ns) => ({
      id: `hermes-${ns.name}`,
      name: ns.name,
      description: ns.description,
      enabled: ns.enabled,
      prompt: "",
      native: true,
    }));
    // 从 Hermes 拉取禁用列表覆盖 enabled 状态
    fetchSkillsEnable().then(hermesEnable => {
      if (hermesEnable?.success) {
        const disabledNames = new Set(hermesEnable.platforms?.api_server?.disabled ?? []);
        for (const s of nativeSkills) {
          if (disabledNames.has(s.name)) s.enabled = false;
          else s.enabled = true;
        }
      }
      setBundle((prev) => {
        const customSkills = prev.skills.filter((s) => !(s as any).native);
        return { ...prev, skills: [...nativeSkills, ...customSkills] };
      });
    }).catch(() => {
      setBundle((prev) => {
        const customSkills = prev.skills.filter((s) => !(s as any).native);
        return { ...prev, skills: [...nativeSkills, ...customSkills] };
      });
    });
  }, [toolsInfo?.skills]);

  // ★ 点击「模型」标签页时从后端加载模型配置
  useEffect(() => {
    if (tab !== "models") return;
    const uid = getCurrentUser() || "anonymous";
    console.log("[AgentConfig] 加载模型配置, user:", uid);
    fetchUserModelConfig(uid).then(config => {
      console.log("[AgentConfig] 后端返回:", config);
      const backendModels: CustomModel[] = (config.models ?? []).map(m => ({
        id: m.id,
        name: m.name,
        modelId: m.model_id,
        provider: m.provider || "",
        apiBase: m.base_url ?? "",
        apiKey: m.api_key,
        contextLength: m.context_length ?? 1000000,
        enabled: true,
      }));
      if (backendModels.length === 0) return;
      setBundle(prev => {
        const localIds = new Set(prev.customModels.map(m => m.id));
        const merged = [
          ...prev.customModels, // 本地优先
          ...backendModels.filter(m => !localIds.has(m.id)), // 后端新增
        ];
        const backendEnabledMap = new Map(backendModels.map(m => [m.id, m.enabled]));
        const finalModels = merged.map(m =>
          backendEnabledMap.has(m.id) ? { ...m, enabled: backendEnabledMap.get(m.id)! } : m
        );
        if (finalModels.length !== prev.customModels.length ||
            JSON.stringify(finalModels) !== JSON.stringify(prev.customModels)) {
          return { ...prev, customModels: finalModels };
        }
        return prev;
      });
    }).catch(() => { /* 后端不可用时保持本地数据 */ });
  }, [tab]);

  const [effective, setEffective] = useState<AgentConfigBundle>(EMPTY_BUNDLE);
  
  useEffect(() => {
    loadEffective(workspace).then(setEffective);
  }, [workspace, bundle, open]);

  // ★ 自定义模型变更时同步到后端加密存储
  const syncedModelsRef = useRef<string | null>(null);
  useEffect(() => {
    const hash = JSON.stringify(bundle.customModels.map(m => ({ id: m.id, name: m.name, modelId: m.modelId, apiBase: m.apiBase, apiKey: m.apiKey, enabled: m.enabled })));
    if (hash === syncedModelsRef.current) return; // 无变化则跳过
    // 首次加载（ref 为 null）时如果是空列表，不覆盖后端已有数据
    if (syncedModelsRef.current === null && bundle.customModels.length === 0) {
      syncedModelsRef.current = hash;
      return;
    }
    syncedModelsRef.current = hash;
    
    const userId = getCurrentUser() || "anonymous";
    const configs: UserModelConfig[] = bundle.customModels
      .filter(m => m.enabled)
      .map(m => ({
        id: m.id,
        name: m.name,
        model_id: m.modelId,
        provider: m.provider || "",
        base_url: m.apiBase,
        api_key: m.apiKey,
        api_mode: "chat_completions",
        context_length: m.contextLength ?? 1000000,
        reasoning_effort: null,
        temperature: null,
        max_tokens: null,
        fallback: null,
      }));
    saveUserModelConfig(userId, configs).catch(() => { /* 后端不可用时静默 */ });
  }, [bundle.customModels]);

  const persist = (next: AgentConfigBundle) => {
    setBundle(next);
    // ★ tools 数据源为 Hermes，不存本地
    void saveScope(scope, workspace, { ...next, tools: [] });
    onApply?.(next);
  };

  const handleApply = async () => {
    const cfg = await loadEffective(workspace);
    onApply?.(cfg);
    toast.success("配置已应用", { description: `作用域：${scope === "user" ? "用户" : "当前工作区"}` });
    onOpenChange(false);
  };

  // 关闭时自动同步配置到调用方，无需手动点应用
  const handleClose = async (v: boolean) => {
    if (!v) {
      const cfg = await loadEffective(workspace);
      onApply?.(cfg);
    }
    onOpenChange(v);
  };

  return (
    <Sheet open={open} onOpenChange={handleClose}>
      <SheetContent side="right" className="w-[640px] sm:max-w-[640px] p-0 flex flex-col">
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-md ai-gradient grid place-items-center text-white">
              <Bot className="w-4 h-4" />
            </div>
            <div className="flex-1">
              <SheetTitle className="text-base">Agent 配置</SheetTitle>
              <SheetDescription className="text-xs">管理 MCP / Skills / Tools / Agent，按工作区或用户级别保存</SheetDescription>
            </div>
          </div>

          {/* <div className="mt-3 flex items-center gap-1 p-0.5 bg-[hsl(var(--surface-2))] rounded-md w-fit">
            <ScopeBtn icon={Briefcase} label="当前工作区" active={scope === "workspace"} onClick={() => setScope("workspace")} hint={workspace} />
            <ScopeBtn icon={User} label="用户全局" active={scope === "user"} onClick={() => setScope("user")} hint="所有工作区默认" />
          </div> */}
          <p className="text-[11px] text-subtle mt-1">
            生效规则：<b className="text-muted-foreground">工作区配置覆盖用户配置</b>。当前 scope 编辑的项会被高亮保存。
          </p>
        </SheetHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col min-h-0">
          <TabsList className="mx-5 mt-3 grid grid-cols-4 w-auto">
            <TabsTrigger value="skills" className="text-xs gap-1"><Sparkles className="w-3.5 h-3.5" />Skills</TabsTrigger>
            <TabsTrigger value="tools" className="text-xs gap-1"><Wrench className="w-3.5 h-3.5" />Tools</TabsTrigger>
            <TabsTrigger value="mcp" className="text-xs gap-1"><Server className="w-3.5 h-3.5" />MCP</TabsTrigger>
            <TabsTrigger value="models" className="text-xs gap-1"><Brain className="w-3.5 h-3.5" />模型</TabsTrigger>
            {/* <TabsTrigger value="channels" className="text-xs gap-1"><Radio className="w-3.5 h-3.5" />Channels</TabsTrigger> */}
          </TabsList>

          <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4">
            <TabsContent value="skills" className="mt-0">
              <SkillsSection bundle={bundle} onChange={persist} onSetBundle={setBundle} scope={scope} workspace={workspace ?? ""} onSkillsChanged={onSkillsChanged} skillsLoading={skillsLoading} toolsInfo={toolsInfo} onRefresh={refreshSkillsLocal} />
            </TabsContent>
            <TabsContent value="tools" className="mt-0">
              <ToolsSection
                bundle={bundle}
                effective={effective}
                toolsInfo={toolsInfo}
                onRefreshToolsInfo={refreshToolsInfo}
                toolsInfoLoading={toolsInfoLoading}
                onChange={persist}
              />
            </TabsContent>
            <TabsContent value="mcp" className="mt-0">
              <MCPSection
                toolsInfo={toolsInfo}
                onRefreshToolsInfo={refreshToolsInfo}
                toolsInfoLoading={toolsInfoLoading}
              />
            </TabsContent>
            <TabsContent value="models" className="mt-0">
              <ModelsSection bundle={bundle} onChange={persist} />
            </TabsContent>
            {/* <TabsContent value="channels" className="mt-0">
              <ChannelsSection bundle={bundle} onChange={persist} />
            </TabsContent> */}
          </div>
        </Tabs>

        <div className="px-5 py-3 border-t border-border flex items-center bg-[hsl(var(--surface))]">
          <div className="text-[11px] text-subtle">
            生效汇总：{effective.agents.length} Agent · {effective.skills.length} Skill · {effective.tools.length + BUILTIN_TOOLS.length} Tool · {toolsInfo?.mcp_servers ? Object.keys(toolsInfo.mcp_servers).length : 0} MCP · {(effective.channels ?? []).length} Channel
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ScopeBtn({ icon: Icon, label, active, onClick, hint }: { icon: typeof User; label: string; active: boolean; onClick: () => void; hint?: string }) {
  return (
    <button
      onClick={onClick}
      title={hint}
      className={cn(
        "h-7 px-2.5 text-xs rounded flex items-center gap-1.5 transition-colors",
        active ? "bg-background shadow-soft text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
    </button>
  );
}

/* ---------------- Agent ---------------- */
function AgentSection({ bundle, effective, mcpList, onChange }: { bundle: AgentConfigBundle; effective: AgentConfigBundle; mcpList: MCPServer[]; onChange: (b: AgentConfigBundle) => void }) {
  const agents = bundle.agents.length > 0 ? bundle.agents : [DEFAULT_AGENT];
  const [selectedId, setSelectedId] = useState(bundle.activeAgentId ?? agents[0].id);
  const [modelList, setModelList] = useState<{ value: string; label: string }[]>([{ value: "Hermes", label: "Hermes" }]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const current = agents.find((a) => a.id === selectedId) ?? agents[0];

  // 动态获取可用模型列表（Hermes 内置 + 自定义模型）
  useEffect(() => {
    setModelsLoading(true);
    hermesModels()
      .then((res) => {
        const ids: { value: string; label: string }[] = (res.data ?? [])
          .map((m: any) => m.id)
          .filter(Boolean)
          .map((id: string) => ({ value: id, label: id }));
        // 追加已启用的自定义模型
        for (const cm of effective.customModels) {
          if (cm.enabled) {
            ids.push({ value: cm.id, label: `${cm.name} (自定义)` });
          }
        }
        setModelList(ids.length > 0 ? ids : [{ value: "Hermes", label: "Hermes" }]);
      })
      .catch(() => {
        const opts: { value: string; label: string }[] = [{ value: "Hermes", label: "Hermes" }];
        for (const cm of effective.customModels) {
          if (cm.enabled) opts.push({ value: cm.id, label: `${cm.name} (自定义)` });
        }
        setModelList(opts);
      })
      .finally(() => setModelsLoading(false));
  }, [effective.customModels]);

  const updateAgent = (patch: Partial<AgentProfile>) => {
    const next = agents.map((a) => (a.id === current.id ? { ...a, ...patch } : a));
    onChange({ ...bundle, agents: next, activeAgentId: selectedId });
  };

  const addAgent = () => {
    const a: AgentProfile = { ...DEFAULT_AGENT, id: newId("agent"), name: `新建 Agent ${agents.length + 1}` };
    setSelectedId(a.id);
    onChange({ ...bundle, agents: [...agents, a], activeAgentId: a.id });
  };

  const removeAgent = (id: string) => {
    const next = agents.filter((a) => a.id !== id);
    onChange({ ...bundle, agents: next, activeAgentId: next[0]?.id });
    if (selectedId === id) setSelectedId(next[0]?.id ?? "");
  };

  const allSkills = effective.skills;
  const allTools = [...BUILTIN_TOOLS, ...effective.tools];
  const allMcps = mcpList;

  const toggleIn = (key: "skillIds" | "toolIds" | "mcpIds", id: string) => {
    const list = current[key];
    updateAgent({ [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] } as Partial<AgentProfile>);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Select value={selectedId} onValueChange={setSelectedId}>
          <SelectTrigger className="h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {agents.map((a) => <SelectItem key={a.id} value={a.id} className="text-xs">{a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={addAgent} className="h-8 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
        {agents.length > 1 && (
          <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeAgent(current.id)}>
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>

      <Field label="名称">
        <Input value={current.name} onChange={(e) => updateAgent({ name: e.target.value })} className="h-8 text-sm" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="模型">
          <Select value={current.model} onValueChange={(v) => updateAgent({ model: v })}>
            <SelectTrigger className="h-8 text-sm">
              {modelsLoading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modelList.map((m) => (
                <SelectItem key={m.value} value={m.value} className="text-sm">{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={`Temperature · ${current.temperature.toFixed(2)}`}>
          <input
            type="range" min={0} max={1} step={0.05}
            value={current.temperature}
            onChange={(e) => updateAgent({ temperature: Number(e.target.value) })}
            className="w-full accent-primary h-8"
          />
        </Field>
      </div>

      <Field label="System Prompt">
        <Textarea
          rows={5}
          value={current.systemPrompt}
          onChange={(e) => updateAgent({ systemPrompt: e.target.value })}
          className="text-sm resize-none"
        />
      </Field>

      <PickerGroup
        title="启用 Skills"
        items={allSkills.map((s) => ({ id: s.id, label: s.name, sub: s.trigger ? `/${s.trigger}` : s.description }))}
        selected={current.skillIds}
        onToggle={(id) => toggleIn("skillIds", id)}
        empty="暂无 Skills，去 Skills 标签创建"
      />
      <PickerGroup
        title="启用 Tools"
        items={allTools.map((t) => ({ id: t.id, label: t.name, sub: t.source === "builtin" ? "内置" : `MCP · ${t.source}` }))}
        selected={current.toolIds}
        onToggle={(id) => toggleIn("toolIds", id)}
        empty="无可用 Tool"
      />
      <PickerGroup
        title="挂接 MCP Server"
        items={allMcps.map((m) => ({ id: m.id, label: m.name, sub: m.url }))}
        selected={current.mcpIds}
        onToggle={(id) => toggleIn("mcpIds", id)}
        empty="暂无 MCP，去 MCP 标签添加"
      />
    </div>
  );
}

function PickerGroup({ title, items, selected, onToggle, empty }: { title: string; items: { id: string; label: string; sub?: string }[]; selected: string[]; onToggle: (id: string) => void; empty: string }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted-foreground mb-1.5">{title}</div>
      {items.length === 0 ? (
        <div className="text-xs text-subtle px-3 py-2 border border-dashed border-border rounded-md">{empty}</div>
      ) : (
        <div className="space-y-1">
          {items.map((it) => {
            const on = selected.includes(it.id);
            return (
              <button
                key={it.id}
                onClick={() => onToggle(it.id)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-left transition-colors",
                  on ? "border-primary/40 bg-primary/5" : "border-border hover:bg-[hsl(var(--surface-2))]",
                )}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{it.label}</div>
                  {it.sub && <div className="text-[10px] text-subtle truncate font-mono">{it.sub}</div>}
                </div>
                <span className={cn("text-[10px] px-1.5 py-0.5 rounded shrink-0", on ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--surface-2))] text-subtle")}>
                  {on ? "已启用" : "未启用"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- Skills ---------------- */
function SkillsSection({ bundle, onChange, onSetBundle, scope, workspace, onSkillsChanged, skillsLoading, toolsInfo, onRefresh }: {
  bundle: AgentConfigBundle;
  onChange: (b: AgentConfigBundle) => void;
  onSetBundle: React.Dispatch<React.SetStateAction<AgentConfigBundle>>;
  scope: Scope;
  workspace: string;
  onSkillsChanged?: () => void;
  skillsLoading: boolean;
  toolsInfo?: ToolsInfoResponse | null;
  onRefresh?: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [newSkillIds, setNewSkillIds] = useState<Set<string>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<Skill | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const creatingRef = React.useRef<Set<string>>(new Set());

  const setAll = (skills: Skill[]) => onChange({ ...bundle, skills });

  const syncToBackend = async (skill: Skill, isNew: boolean) => {
    try {
      if (isNew) {
        const result = await createSkill({
          name: skill.name, description: skill.description, trigger: skill.trigger,
          instructions: skill.instructions ?? skill.prompt, version: skill.version,
          author: skill.author, tags: skill.tags, enabled: skill.enabled,
          source: skill.source, scripts: skill.scripts, references: skill.references, assets: skill.assets,
        }, workspace);
        if (result.id && result.id !== skill.id) {
          onSetBundle((prev) => {
            const next = { ...prev, skills: prev.skills.map((s) => s.id === skill.id ? { ...s, id: result.id } : s) };
            void saveScope(scope, workspace, next);
            return next;
          });
        }
        onSkillsChanged?.();
      } else {
        await apiUpdateSkill(skill.id, {
          name: skill.name, description: skill.description, trigger: skill.trigger,
          instructions: skill.instructions ?? skill.prompt, prompt: skill.instructions ?? skill.prompt,
          version: skill.version, author: skill.author, tags: skill.tags,
          enabled: skill.enabled, source: skill.source,
          scripts: skill.scripts, references: skill.references, assets: skill.assets,
        }, workspace);
      }
    } catch (err) {
      console.warn("Skill 同步后端失败", err);
      toast.warning(`「${skill.name}」已保存到本地，后端暂不可用`);
    }
  };

  const addBlank = () => {
    const s: Skill = {
      id: newId("skill"), name: "新 Skill", description: "", trigger: "", prompt: "",
      instructions: "# 新 Skill\n\n## 何时使用\n\n## 步骤\n",
      version: "0.1.0", enabled: true, scripts: [], references: [], assets: [],
      source: { kind: "manual" },
    };
    setAll([...bundle.skills, s]);
    setEditingId(s.id);
    setNewSkillIds((prev) => new Set(prev).add(s.id));
    toast.success("已新建 Skill，进入编辑器");
  };
  const addFromTemplate = async (tpl: Omit<Skill, "id">) => {
    const s: Skill = { ...tpl, id: newId("skill") };
    setAll([...bundle.skills, s]);
    await syncToBackend(s, true);
    toast.success(`已添加模板：${tpl.name}`);
  };
  const update = (id: string, patch: Partial<Skill>) => {
    const updated = bundle.skills.map((s) => (s.id === id ? { ...s, ...patch } : s));
    setAll(updated);
    const skill = updated.find((s) => s.id === id);
    if (skill) {
      if (newSkillIds.has(id) && !creatingRef.current.has(id)) {
        creatingRef.current.add(id);
        syncToBackend(skill, true).finally(() => {
          setNewSkillIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
          creatingRef.current.delete(id);
        });
      } else {
        syncToBackend(skill, false);
      }
    }
  };
  const remove = async (id: string) => {
    setAll(bundle.skills.filter((s) => s.id !== id));
    setNewSkillIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
    try { await apiDeleteSkill(id, workspace); } catch {}
    onSkillsChanged?.();
  };

  const userSkillIds = () => bundle.skills.filter((s) => !(s as any).native).map((s) => s.id);
  const toggleSelectAll = () => {
    const ids = userSkillIds();
    if (ids.length > 0 && ids.every((id) => selectedIds.has(id))) setSelectedIds(new Set());
    else setSelectedIds(new Set(ids));
  };
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };
  const batchRemove = async () => {
    const ids = [...selectedIds];
    setBatchDeleteOpen(false);
    setAll(bundle.skills.filter((s) => !selectedIds.has(s.id)));
    setSelectedIds(new Set());
    const tid = toast.loading(`正在删除 ${ids.length} 个 Skill...`);
    let failed = 0;
    for (const id of ids) { try { await apiDeleteSkill(id, workspace); } catch { failed++; } }
    onSkillsChanged?.();
    if (failed === 0) toast.success(`已删除 ${ids.length} 个 Skill`, { id: tid });
    else toast.success(`已删除 ${ids.length - failed} 个，${failed} 个失败`, { id: tid });
  };
  const duplicate = async (s: Skill) => {
    const copy: Skill = { ...s, id: newId("skill"), name: `${s.name} 副本` };
    const idx = bundle.skills.findIndex((x) => x.id === s.id);
    const next = [...bundle.skills];
    next.splice(idx + 1, 0, copy);
    setAll(next);
    await syncToBackend(copy, true);
  };
  const move = (id: string, dir: -1 | 1) => {
    const idx = bundle.skills.findIndex((x) => x.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= bundle.skills.length) return;
    const next = [...bundle.skills];
    [next[idx], next[j]] = [next[j], next[idx]];
    setAll(next);
  };
  const handleImport = async (newSkills: Skill[], skipSync?: boolean) => {
    setAll([...bundle.skills, ...newSkills]);
    if (!skipSync) { for (const s of newSkills) await syncToBackend(s, true); }
    onSkillsChanged?.();
  };
  const editing = editingId ? (bundle.skills.find((s) => s.id === editingId) ?? null) : null;

  // 内置 skills 来自 toolsInfo，自定义 skills 来自 bundle.skills（非内置）
  const nativeSkills = (toolsInfo?.skills ?? []).filter((s) => s.native === true);
  const userSkills = bundle.skills.filter((s) => !(s as any).native);

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-2">
        {userSkills.length > 0 && (
          <button onClick={toggleSelectAll} className={cn(
            "h-6 w-6 rounded border-2 grid place-items-center shrink-0 transition-colors",
            selectedIds.size === userSkills.length ? "bg-primary border-primary text-primary-foreground"
            : selectedIds.size > 0 ? "border-primary/50 bg-primary/10" : "border-border hover:border-primary/40"
          )} title={selectedIds.size === userSkills.length ? "取消全选" : "全选"}>
            {selectedIds.size === userSkills.length && <Check className="w-3 h-3" />}
            {selectedIds.size > 0 && selectedIds.size < userSkills.length && (
              <span className="text-[10px] font-bold text-primary">{selectedIds.size}</span>
            )}
          </button>
        )}
        <p className="text-xs text-muted-foreground flex-1">
          {selectedIds.size > 0
            ? `已选 ${selectedIds.size} 项`
            : "Skill = SKILL.md + scripts/ + references/ + assets/，遵循 Anthropic Agent Skill 标准"
          }
        </p>
        {selectedIds.size > 0 && (
          <Button size="sm" variant="destructive" onClick={() => setBatchDeleteOpen(true)} className="h-7 gap-1">
            <Trash2 className="w-3.5 h-3.5" />删除({selectedIds.size})
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => onRefresh?.()} className="h-7 gap-1" title="重新获取技能列表">
          {skillsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}更新
        </Button>
        <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} className="h-7 gap-1">
          <Download className="w-3.5 h-3.5" />导入
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="h-7 gap-1"><Sparkle className="w-3.5 h-3.5" />模板</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs">从模板快速新建</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {SKILL_TEMPLATES.map((t) => (
              <DropdownMenuItem key={t.name} onClick={() => addFromTemplate(t)} className="text-xs flex flex-col items-start gap-0.5">
                <span className="font-medium">{t.name}</span>
                <span className="text-[10px] text-subtle">{t.description}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" onClick={addBlank} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
      </div>

      {/* 自定义 Skills（来自 api/skills，可编辑/删除/批操作） */}
      {skillsLoading && userSkills.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center">
          <Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground" />
          <div className="text-xs text-subtle mt-2">正在加载…</div>
        </div>
      )}

      {!skillsLoading && userSkills.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center space-y-2">
          <div className="text-xs text-subtle">还没有自定义 Skill</div>
          <div className="flex justify-center gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={addBlank} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建空白</Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} className="h-7 gap-1"><Download className="w-3.5 h-3.5" />从 Hub 导入</Button>
          </div>
        </div>
      )}

      {userSkills.length > 0 && (
        <>
          <div className="text-xs font-medium text-muted-foreground flex items-center gap-2 pt-1">
            自定义 Skills <Badge variant="secondary" className="text-[10px]">{userSkills.length}</Badge>
          </div>
          {userSkills.map((s, i) => {
            const isSelected = selectedIds.has(s.id);
            return (
              <Card key={s.id}>
                <div className="w-full text-left flex items-center gap-2 group cursor-pointer"
                  onClick={() => setEditingId(s.id)} role="button" tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setEditingId(s.id); }}>
                  <button onClick={(e) => { e.stopPropagation(); toggleSelect(s.id); }} className={cn(
                    "h-5 w-5 rounded border-2 grid place-items-center shrink-0 transition-colors",
                    isSelected ? "bg-primary border-primary text-primary-foreground"
                    : "border-border hover:border-primary/40 opacity-0 group-hover:opacity-100"
                  )}>
                    {isSelected && <Check className="w-3 h-3" />}
                  </button>
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{s.name}</span>
                      {s.trigger && <Badge variant="secondary" className="text-[10px] font-mono shrink-0">/{s.trigger}</Badge>}
                      {s.version && <Badge variant="outline" className="text-[10px] shrink-0">v{s.version}</Badge>}
                      {s.source?.kind && s.source.kind !== "manual" && (
                        <Badge variant="outline" className="text-[10px] shrink-0">{s.source.kind}</Badge>
                      )}
                    </div>
                    {s.description && <div className="text-[10px] text-subtle truncate mt-0.5">{s.description}</div>}
                  </div>
                  <Switch checked={s.enabled} onCheckedChange={(v) => {
                    const next = bundle.skills.map((sk) => sk.id === s.id ? { ...sk, enabled: v } : sk);
                    setAll(next);
                    const disabledNames = next.filter((sk) => !sk.enabled).map((sk) => sk.name);
                    setSkillsEnable(disabledNames).catch(() => {});
                  }} onClick={(e) => e.stopPropagation()} />
                  <div className="flex" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditingId(s.id)} title="编辑"><Pencil className="w-3.5 h-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(s.id, -1)} disabled={i === 0}><ArrowUp className="w-3.5 h-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(s.id, 1)} disabled={i === userSkills.length - 1}><ArrowDown className="w-3.5 h-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => duplicate(s)}><Copy className="w-3.5 h-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleteConfirm(s)} title="删除"><Trash2 className="w-3.5 h-3.5" /></Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </>
      )}

      {/* 内置 Skills（来自 Hermes tools/info，只读+开关） */}
      {nativeSkills.length > 0 && (
        <>
          <div className="text-xs font-medium text-muted-foreground flex items-center gap-2 pt-1">
            内置 Skills <Badge variant="secondary" className="text-[10px]">{nativeSkills.length}</Badge>
          </div>
          {nativeSkills.map((ns) => {
            const skill = bundle.skills.find((s) => s.id === `hermes-${ns.name}`);
            const enabled = skill?.enabled ?? ns.enabled;
            return (
              <Card key={ns.name}>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{ns.name}</span>
                      <Badge variant="secondary" className="text-[10px] shrink-0">内置</Badge>
                    </div>
                    {ns.description && <div className="text-[10px] text-subtle truncate mt-0.5">{ns.description}</div>}
                  </div>
                  <Switch
                    checked={enabled}
                    onCheckedChange={(v) => {
                      const next = bundle.skills.map((s) => s.id === `hermes-${ns.name}` ? { ...s, enabled: v } : s);
                      onChange({ ...bundle, skills: next });
                      const disabledNames = next.filter((s) => !s.enabled).map((s) => s.name);
                      setSkillsEnable(disabledNames).catch(() => {});
                    }}
                  />
                </div>
              </Card>
            );
          })}
        </>
      )}

      <SkillEditor
        open={!!editingId} skill={editing}
        onOpenChange={(v) => {
          if (!v) {
            if (editingId && newSkillIds.has(editingId)) {
              setAll(bundle.skills.filter((s) => s.id !== editingId));
              setNewSkillIds((prev) => { const next = new Set(prev); next.delete(editingId); return next; });
            }
            setEditingId(null);
          }
        }}
        onSave={(s) => { update(s.id, s); setEditingId(null); }}
        onToggleEnabled={(v) => {
          if (!editingId) return;
          const next = bundle.skills.map((s) => s.id === editingId ? { ...s, enabled: v } : s);
          setAll(next);
          const disabledNames = next.filter((s) => !s.enabled).map((s) => s.name);
          setSkillsEnable(disabledNames).catch(() => {});
        }}
      />
      <SkillImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={handleImport} workspace={workspace} />
      <Dialog open={deleteConfirm !== null} onOpenChange={(v) => { if (!v) setDeleteConfirm(null); }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader><DialogTitle>确认删除</DialogTitle><DialogDescription>确定要删除 Skill「{deleteConfirm?.name}」吗？此操作不可撤销。</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>取消</Button>
            <Button variant="destructive" onClick={() => { if (deleteConfirm) { remove(deleteConfirm.id); setDeleteConfirm(null); } }}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader><DialogTitle>批量删除</DialogTitle><DialogDescription>确定要删除选中的 {selectedIds.size} 个 Skill 吗？此操作不可撤销。</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchDeleteOpen(false)}>取消</Button>
            <Button variant="destructive" onClick={batchRemove}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------------- Tools ---------------- */
function ToolsSection({ bundle, effective, toolsInfo, onRefreshToolsInfo, toolsInfoLoading, onChange }: {
  bundle: AgentConfigBundle;
  effective: AgentConfigBundle;
  toolsInfo: ToolsInfoResponse | null;
  onRefreshToolsInfo: () => void;
  toolsInfoLoading: boolean;
  onChange: (b: AgentConfigBundle) => void;
}) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const toggleOpen = (id: string) => {
    const next = new Set(openIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setOpenIds(next);
  };

  const setAll = (tools: AgentTool[]) => onChange({ ...bundle, tools });

  /** 从 toolsInfo.toolsets 合并工具到本地列表 */
  const applySyncFromHermes = (data: ToolsInfoResponse) => {
    setSyncing(true);
    const toolsets = data.toolsets ?? {};
    const toolsetEntries = Object.values(toolsets);
    if (toolsetEntries.length === 0) {
      toast.info("Hermes 当前未加载任何 toolset", {
        description: "请先在 MCP 标签页中添加并启用 MCP Server",
      });
      setSyncing(false);
      return;
    }
    const existingNames = new Set(bundle.tools.map((t) => t.name));
    const seen = new Set<string>();
    const newTools: AgentTool[] = [];
    for (const ts of toolsetEntries) {
      for (const tool of (ts.tools ?? [])) {
        if (existingNames.has(tool.name) || seen.has(tool.name)) continue;
        seen.add(tool.name);
        newTools.push({
          id: newId("tool"),
          name: tool.name,
          description: tool.description ?? ts.description ?? "",
          source: ts.name,
          enabled: true,
          instructions: "",
        });
      }
    }
    if (newTools.length === 0) {
      toast.success(`Hermes 共 ${toolsetEntries.length} 个 toolset，所有工具已存在，无需新增`);
    } else {
      setAll([...bundle.tools, ...newTools]);
      toast.success(`已从 Hermes 同步 ${newTools.length} 个工具`, {
        description: newTools.map((t) => t.name).join(", "),
      });
    }
    setSyncing(false);
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const data = await fetchToolsInfo();
      applySyncFromHermes(data);
    } catch (err) {
      toast.error("从 Hermes 获取工具失败", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSyncing(false);
    }
  };

  const addBlank = () => {
    const t: AgentTool = { id: newId("tool"), name: "新 Tool", description: "", instructions: "", source: "builtin", enabled: true };
    setAll([...bundle.tools, t]);
    setOpenIds(new Set([...openIds, t.id]));
    toast.success("已新建 Tool");
  };
  const update = (id: string, patch: Partial<AgentTool>) =>
    setAll(bundle.tools.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remove = (id: string) => setAll(bundle.tools.filter((t) => t.id !== id));
  const duplicate = (t: AgentTool) => {
    const copy: AgentTool = { ...t, id: newId("tool"), name: `${t.name} 副本` };
    const idx = bundle.tools.findIndex((x) => x.id === t.id);
    const next = [...bundle.tools];
    next.splice(idx + 1, 0, copy);
    setAll(next);
  };
  const move = (id: string, dir: -1 | 1) => {
    const idx = bundle.tools.findIndex((x) => x.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= bundle.tools.length) return;
    const next = [...bundle.tools];
    [next[idx], next[j]] = [next[j], next[idx]];
    setAll(next);
  };

  return (
    <div className="space-y-3">
      {/* <div>
        <div className="text-xs font-medium text-muted-foreground mb-1.5">内置 Tools</div>
        <div className="space-y-1">
          {BUILTIN_TOOLS.map((t) => (
            <div key={t.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-border bg-[hsl(var(--surface-2))]">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium truncate">{t.name}</div>
                <div className="text-[10px] text-subtle truncate">{t.description}</div>
              </div>
              <Badge variant="secondary" className="text-[10px]">内置</Badge>
            </div>
          ))}
        </div>
      </div> */}

      <div className="flex justify-between items-center gap-2 pt-2">
        <div className="text-xs font-medium text-muted-foreground flex-1">Tools</div>
        <Button size="sm" variant="outline" onClick={handleSync} disabled={syncing || toolsInfoLoading} className="h-7 gap-1" title="从 Hermes 聚合的 MCP toolsets 中拉取工具列表">
          {syncing || toolsInfoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          从 Hermes 同步
        </Button>
        <Button size="sm" variant="outline" onClick={addBlank} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
      </div>

      {bundle.tools.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center space-y-2">
          <div className="text-xs text-subtle">本 scope 还没有自定义 Tool</div>
          <Button size="sm" variant="outline" onClick={addBlank} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
        </div>
      )}

      {bundle.tools.map((t, i) => {
        const open = openIds.has(t.id);
        return (
          <Card key={t.id}>
            <div className="flex items-center gap-1.5">
              <button onClick={() => toggleOpen(t.id)} className="p-0.5 text-muted-foreground hover:text-foreground">
                {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              <div className="h-7 text-xs flex-1 flex items-center font-medium truncate" title={t.name}>{t.name}</div>
              <Badge variant="secondary" className="text-[10px] shrink-0">{t.source}</Badge>
            </div>
            {open && t.description && (
              <div className="mt-2 text-xs text-muted-foreground">{t.description}</div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- MCP ---------------- */
function MCPSection({ toolsInfo, onRefreshToolsInfo, toolsInfoLoading }: {
  toolsInfo: ToolsInfoResponse | null;
  onRefreshToolsInfo: () => void;
  toolsInfoLoading: boolean;
}) {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; error?: string; serverInfo?: { name?: string; version?: string }; tools?: Array<{ name: string; description: string }> }>>({});
  const [syncingId, setSyncingId] = useState<string | null>(null);
  // 保存每个 MCP 的 headers / env 原始文本，避免输入时被实时解析清空
  const [rawHeadersTexts, setRawHeadersTexts] = useState<Record<string, string>>({});
  const [rawEnvTexts, setRawEnvTexts] = useState<Record<string, string>>({});

  // ★ 从 toolsInfo.mcp_servers 构建 MCP 列表
  const mcpList: MCPServer[] = useMemo(() => {
    if (!toolsInfo?.mcp_servers) return [];
    return Object.values(toolsInfo.mcp_servers).map((s: McpServerDetailInfo) => {
      const cfg = (s.config || {}) as Record<string, any>;
      const cfgHeaders = cfg.headers || {};
      const extraHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfgHeaders)) {
        if (k !== "Authorization" && typeof v === "string") extraHeaders[k] = v;
      }
      return {
        id: s.name,
        name: s.name,
        url: cfg.url || "",
        transport: (s.transport as MCPServer["transport"]) || "http",
        token: typeof cfgHeaders?.Authorization === "string" ? cfgHeaders.Authorization : "",
        command: cfg.command || "",
        args: cfg.args || [],
        env: cfg.env || {},
        headers: Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined,
        enabled: s.enabled,
        description: s.tools_summary || "",
        native: cfg.native === true,
      };
    });
  }, [toolsInfo]);

  const setMcpList = (next: MCPServer[]) => {
    // ★ 内置 MCP 不可删除（由 Hermes 管理，无需本地持久化）
    // 非内置 MCP 暂存于本地的变更列表
    // 实际上由于 mcpList 是从 props 派生的，本地新建/编辑后需同步到 Hermes
  };

  /** 将 MCP 服务器变更同步到 Hermes */
  const syncToHermes = async (m: MCPServer) => {
    setSyncingId(m.id);
    try {
      const body: Record<string, unknown> = {
        name: m.name,
        enabled: m.enabled,
        register_immediately: true,
      };
      if (m.transport === "stdio") {
        if (m.command) body.command = m.command;
        if (m.args?.length) body.args = m.args;
        if (m.env && Object.keys(m.env).length > 0) body.env = m.env;
      } else {
        if (m.url) body.url = m.url;
        const headers: Record<string, string> = {};
        if (m.token) headers.Authorization = m.token;
        if (m.headers && Object.keys(m.headers).length > 0) {
          Object.assign(headers, m.headers);
        }
        if (Object.keys(headers).length > 0) body.headers = headers;
      }
      const data = await saveMcpServer(body as any);
      await onRefreshToolsInfo();
      if (data.connected === false) {
        toast.error(`MCP「${m.name}」配置已保存，但连接失败`, { description: data.message || "服务器未响应" });
      } else {
        toast.success(`MCP「${m.name}」已同步到 Hermes`);
      }
    } catch {
      toast.error(`MCP「${m.name}」同步到 Hermes 失败`);
    } finally {
      setSyncingId(null);
    }
  };

  const add = () => {
    // ★ 本地新建（暂不持久化，等同步时写入 Hermes）
    const m: MCPServer = { id: newId("mcp"), name: "新 MCP Server", url: "", transport: "http", enabled: true };
    setLocalAdditions((prev) => [m, ...prev]);
  };

  // ★ 本地新建的服务器（尚未同步到 Hermes）
  const [localAdditions, setLocalAdditions] = useState<MCPServer[]>([]);

  const updateLocal = (id: string, patch: Partial<MCPServer>) => {
    setLocalAdditions((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const removeLocal = (id: string) => {
    setLocalAdditions((prev) => prev.filter((m) => m.id !== id));
  };

  // ★ 同步本地新建的 MCP 到 Hermes
  const syncLocalAdditions = async (m: MCPServer) => {
    setSyncingId(m.id);
    try {
      const body: Record<string, unknown> = {
        name: m.name,
        enabled: m.enabled,
        register_immediately: true,
      };
      if (m.transport === "stdio") {
        if (m.command) body.command = m.command;
        if (m.args?.length) body.args = m.args;
        if (m.env && Object.keys(m.env).length > 0) body.env = m.env;
      } else {
        if (m.url) body.url = m.url;
        const headers: Record<string, string> = {};
        if (m.token) headers.Authorization = m.token;
        if (m.headers && Object.keys(m.headers).length > 0) {
          Object.assign(headers, m.headers);
        }
        if (Object.keys(headers).length > 0) body.headers = headers;
      }
      const data = await saveMcpServer(body as any);
      await onRefreshToolsInfo();
      if (data.connected === false) {
        // ★ 连接失败不删除卡片，让用户继续编辑
        toast.error(`MCP「${m.name}」连接失败`, { description: data.message || "服务器未响应" });
      } else {
        // ★ 成功后才移除本地新建卡片
        removeLocal(m.id);
        const toolCount = data._tool_count ?? 0;
        if (toolCount > 0) {
          const toolNames = (data._tools || []).map((t: { name: string }) => t.name).join(", ");
          toast.success(`MCP「${m.name}」已同步到 Hermes`, { description: `注册了 ${toolCount} 个工具${toolNames ? "：" + toolNames : ""}` });
        } else {
          toast.success(`MCP「${m.name}」已同步到 Hermes`);
        }
      }
    } catch {
      toast.error(`MCP「${m.name}」同步到 Hermes 失败`);
    } finally {
      setSyncingId(null);
    }
  };

  const remove = async (m: MCPServer) => {
    try {
      await deleteMcpServer(m.name);
      toast.success(`MCP「${m.name}」已从 Hermes 删除`);
      await onRefreshToolsInfo();
    } catch {
      toast.error(`删除 MCP「${m.name}」失败`);
    }
  };

  const testConnection = async (m: MCPServer) => {
    setTestingId(m.id);
    try {
      const data = await testMcpServer({ url: m.url, transport: m.transport, token: m.token });
      const ok = data.ok;
      setTestResult((prev) => ({
        ...prev,
        [m.id]: {
          ok,
          error: ok ? undefined : (data.error ?? "连接失败"),
          serverInfo: data.serverInfo ?? { name: m.name },
          tools: data.tools ?? [],
        },
      }));
      if (ok) {
        const toolCount = data.tools?.length ?? 0;
        toast.success(`MCP Server「${m.name}」连接成功`, { description: toolCount > 0 ? `发现 ${toolCount} 个 Tool` : (data.protocol ? `协议: ${data.protocol}` : "") });
      } else {
        toast.error(`MCP Server「${m.name}」连接失败`, { description: data.error ?? "未知错误" });
      }
    } catch (err) {
      setTestResult((prev) => ({ ...prev, [m.id]: { ok: false, error: `测试失败: ${err instanceof Error ? err.message : String(err)}` } }));
      toast.error(`MCP「${m.name}」测试失败`);
    } finally {
      setTestingId(null);
    }
  };

  const allMcps = [...localAdditions, ...mcpList];
  const nativeMcps = allMcps.filter(m => m.native === true);
  const customMcps = allMcps.filter(m => !m.native);

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-xs text-muted-foreground">配置 MCP Server 后可在 Agent 中挂接，扩展工具能力</p>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={onRefreshToolsInfo} disabled={toolsInfoLoading} className="h-7 gap-1" title="从 Hermes 刷新">
            {toolsInfoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </Button>
          <Button size="sm" variant="outline" onClick={add} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
        </div>
      </div>
      {allMcps.length === 0 && <EmptyHint text="暂无 MCP Server，点击「新建」添加" />}
      {allMcps.map((m, i) => {
        const prevNative = i > 0 ? allMcps[i - 1].native : undefined;
        const showNativeHeader = m.native === true && prevNative !== true;
        const showCustomHeader = !m.native && prevNative !== false;
        const result = testResult[m.id];
        const isStdio = m.transport === "stdio";
        const isNative = m.native === true;
        const isLocal = localAdditions.some((l) => l.id === m.id);
        return (
          <React.Fragment key={m.id}>
            {showNativeHeader && (
              <div className="text-xs font-medium text-muted-foreground flex items-center gap-2 pt-1">
                内置 MCP <Badge variant="secondary" className="text-[10px]">{nativeMcps.length}</Badge>
              </div>
            )}
            {showCustomHeader && (
              <div className="text-xs font-medium text-muted-foreground flex items-center gap-2 pt-1">
                自定义 MCP <Badge variant="secondary" className="text-[10px]">{customMcps.length}</Badge>
              </div>
            )}
          <Card>
            <div className="flex items-center gap-2 mb-2">
              <Input
                value={m.name}
                onChange={(e) => isLocal ? updateLocal(m.id, { name: e.target.value }) : undefined}
                className="h-7 text-xs flex-1"
                placeholder="名称"
                disabled={isNative}
              />
              <Switch
                checked={m.enabled}
                onCheckedChange={async (v) => {
                  if (isLocal) { updateLocal(m.id, { enabled: v }); return; }
                  try {
                    const body: Record<string, unknown> = { name: m.name, enabled: v };
                    if (m.transport === "stdio") {
                      if (m.command) body.command = m.command;
                      if (m.args?.length) body.args = m.args;
                      if (m.env && Object.keys(m.env).length > 0) body.env = m.env;
                    } else {
                      if (m.url) body.url = m.url;
                      const headers: Record<string, string> = {};
                      if (m.token) headers.Authorization = m.token;
                      if (m.headers && Object.keys(m.headers).length > 0) Object.assign(headers, m.headers);
                      if (Object.keys(headers).length > 0) body.headers = headers;
                    }
                    await saveMcpServer(body as any);
                  } catch { /* 静默 */ }
                }}
              />
              {!isNative && (
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => testConnection(m)} disabled={testingId === m.id} title="测试连接">
                  {testingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
                </Button>
              )}
              {isLocal ? (
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => syncLocalAdditions(m)} disabled={syncingId === m.id} title="保存并同步到 Hermes">
                  {syncingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                </Button>
              ) : !isNative && (
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => syncToHermes(m)} disabled={syncingId === m.id} title="保存并同步到 Hermes">
                  {syncingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                </Button>
              )}
              {!isNative && (isLocal ? (
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeLocal(m.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
              ) : (
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(m)}><Trash2 className="w-3.5 h-3.5" /></Button>
              ))}
            </div>
            {isStdio ? (
              <>
                <div className="grid grid-cols-[1fr_110px] gap-2 mb-2">
                  <Input value={m.command ?? ""} onChange={(e) => isLocal ? updateLocal(m.id, { command: e.target.value }) : undefined} className="h-7 text-xs font-mono" placeholder="npx / uvx / python" disabled={isNative} />
                  <Select value={m.transport} onValueChange={(v) => isLocal ? updateLocal(m.id, { transport: v as MCPServer["transport"] }) : undefined} disabled={isNative}>
                    <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="http" className="text-xs">HTTP</SelectItem>
                      <SelectItem value="stdio" className="text-xs">stdio</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="mb-2">
                  <Label className="text-[10px] text-muted-foreground mb-1 block">启动参数（空格分隔）</Label>
                  <Input
                    value={(m.args ?? []).join(" ")}
                    onChange={(e) => isLocal ? updateLocal(m.id, { args: e.target.value.split(/\s+/).filter(Boolean) }) : undefined}
                    className="h-7 text-xs font-mono"
                    placeholder="-y @modelcontextprotocol/server-fetch"
                    disabled={isNative}
                  />
                </div>
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-1 block">环境变量（每行一个 KEY=VALUE）</Label>
                  <Textarea
                    rows={3}
                    value={
                      rawEnvTexts[m.id] !== undefined
                        ? rawEnvTexts[m.id]
                        : m.env
                          ? Object.entries(m.env).map(([k, v]) => `${k}=${v}`).join("\n")
                          : ""
                    }
                    onChange={(e) => {
                      if (isNative) return;
                      const raw = e.target.value;
                      setRawEnvTexts((prev) => ({ ...prev, [m.id]: raw }));
                      const lines = raw.split("\n").filter(Boolean);
                      const env: Record<string, string> = {};
                      lines.forEach((line) => {
                        const eq = line.indexOf("=");
                        if (eq > 0) env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
                      });
                      if (isLocal) updateLocal(m.id, { env: Object.keys(env).length > 0 ? env : undefined });
                    }}
                    className="text-xs resize-none font-mono"
                    placeholder="GITHUB_TOKEN=ghp_xxx"
                    disabled={isNative}
                  />
                </div>
              </>
            ) : (
              <>
                {!isNative && (
                  <div className="grid grid-cols-[1fr_110px] gap-2 mb-2">
                    <Input
                      value={m.url}
                      onChange={(e) => isLocal ? updateLocal(m.id, { url: e.target.value }) : undefined}
                      className="h-7 text-xs font-mono"
                      placeholder="https://your-mcp.example.com"
                    />
                    <Select value={m.transport} onValueChange={(v) => isLocal ? updateLocal(m.id, { transport: v as MCPServer["transport"] }) : undefined}>
                      <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="http" className="text-xs">HTTP</SelectItem>
                        <SelectItem value="stdio" className="text-xs">stdio</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {isNative && (
                  <div className="mb-2">
                    {/* <div className="text-[10px] text-muted-foreground mb-0.5">传输</div> */}
                    <Badge variant="secondary" className="text-[10px]">HTTP（内置）</Badge>
                  </div>
                )}
                {!isNative && (
                  <>
                    <Input value={m.token ?? ""} onChange={(e) => isLocal ? updateLocal(m.id, { token: e.target.value }) : undefined} className="h-7 text-xs font-mono mb-2" placeholder="Token / API Key(Authorization 头)" type="password" />
                    <div>
                      <Label className="text-[10px] text-muted-foreground mb-1 block">自定义 Headers(每行一个 KEY=VALUE)</Label>
                      <Textarea
                        rows={3}
                        value={
                          rawHeadersTexts[m.id] !== undefined
                            ? rawHeadersTexts[m.id]
                            : m.headers
                              ? Object.entries(m.headers).map(([k, v]) => `${k}=${v}`).join("\n")
                              : ""
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          setRawHeadersTexts((prev) => ({ ...prev, [m.id]: raw }));
                          const lines = raw.split("\n").filter(Boolean);
                          const headers: Record<string, string> = {};
                          lines.forEach((line) => {
                            const eq = line.indexOf("=");
                            if (eq > 0) headers[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
                          });
                          if (isLocal) updateLocal(m.id, { headers: Object.keys(headers).length > 0 ? headers : undefined });
                        }}
                        className="text-xs resize-none font-mono"
                        placeholder="X-Custom-Header=value\nX-Another=another-value"
                      />
                    </div>
                  </>
                )}
              </>
            )}
            {result && (
              <div className={cn("mt-2 text-[11px] px-2 py-1.5 rounded", result.ok ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
                {result.ok ? (
                  <>
                    <div>{`✓ 已连接${result.serverInfo?.name ? ` · ${result.serverInfo.name}` : ""}`}</div>
                    {result.tools && result.tools.length > 0 && (
                      <div className="mt-1 text-[10px] text-muted-foreground">
                        发现 {result.tools.length} 个 Tool：{result.tools.map((t) => t.name).join(", ")}
                      </div>
                    )}
                  </>
                ) : `✗ ${result.error}`}
              </div>
            )}
          </Card>
          </React.Fragment>
        );
      })}
    </div>
  );
}

/* ---------------- Custom Models ---------------- */
function ModelsSection({ bundle, onChange }: { bundle: AgentConfigBundle; onChange: (b: AgentConfigBundle) => void }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; models?: string[]; error?: string }>>({});
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CustomModel>({ id: "", name: "", modelId: "", provider: "", apiBase: "", apiKey: "", contextLength: 1000000, enabled: true });

  const setAll = (models: CustomModel[]) => onChange({ ...bundle, customModels: models });

  const startAdd = () => {
    setForm({ id: newId("cm"), name: "", modelId: "", provider: "", apiBase: "", apiKey: "", contextLength: 1000000, enabled: true });
    setEditingId(null);
    setShowForm(true);
  };

  const startEdit = (m: CustomModel) => {
    setForm({ ...m });
    setEditingId(m.id);
    setShowForm(true);
  };

  const save = () => {
    if (!form.name.trim() || !form.modelId.trim() || !form.apiBase.trim()) {
      toast.error("请填写名称、模型 ID 和 API 地址");
      return;
    }
    if (editingId) {
      setAll(bundle.customModels.map((m) => m.id === editingId ? { ...form } : m));
    } else {
      setAll([...bundle.customModels, { ...form, id: newId("cm") }]);
    }
    setShowForm(false);
    setEditingId(null);
  };

  const remove = (id: string) => setAll(bundle.customModels.filter((m) => m.id !== id));

  const update = (id: string, patch: Partial<CustomModel>) =>
    setAll(bundle.customModels.map((m) => m.id === id ? { ...m, ...patch } : m));

  const testConnection = async (m: CustomModel) => {
    setTestingId(m.id);
    try {
      const result = await testCustomModel(m.apiBase, m.apiKey);
      setTestResult((prev) => ({ ...prev, [m.id]: result }));
      if (result.ok) {
        toast.success(`「${m.name}」连接成功`, { description: `可用模型：${(result.models ?? []).join(", ") || "无"}` });
      } else {
        toast.error(`「${m.name}」连接失败`, { description: result.error });
      }
    } catch (err) {
      setTestResult((prev) => ({ ...prev, [m.id]: { ok: false, error: String(err) } }));
      toast.error("测试失败");
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-xs text-muted-foreground">添加兼容 OpenAI API 的自定义模型（如 GPT-4o、DeepSeek 等）</p>
        <Button size="sm" variant="outline" onClick={startAdd} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
      </div>

      {bundle.customModels.length === 0 && !showForm && (
        <EmptyHint text="暂无自定义模型，点击「新建」添加" />
      )}

      {showForm && (
        <Card>
          <div className="space-y-2">
            <Field label="显示名称">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-7 text-xs" placeholder="如：我的 GPT-4o" />
            </Field>
            <Field label="模型 ID（model 参数）">
              <Input value={form.modelId} onChange={(e) => setForm({ ...form, modelId: e.target.value })} className="h-7 text-xs font-mono" placeholder="gpt-4o" />
            </Field>
            <Field label="提供商（Provider）">
              <Select value={form.provider || ""} onValueChange={(v) => {
                const provider = MODEL_PROVIDERS.find(p => p.value === v);
                setForm({ ...form, provider: v, apiBase: provider?.apiBase ?? form.apiBase });
              }}>
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue placeholder="选择提供商…" />
                </SelectTrigger>
                <SelectContent>
                  {MODEL_PROVIDERS.map((p) => (
                    <SelectItem key={p.value} value={p.value} className="text-xs">{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="API 地址（OpenAI 兼容）">
              <Input value={form.apiBase} onChange={(e) => setForm({ ...form, apiBase: e.target.value })} className="h-7 text-xs font-mono" placeholder="https://api.openai.com/v1" />
            </Field>
            <Field label="API Key">
              <Input value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} className="h-7 text-xs font-mono" placeholder="sk-..." type="password" />
            </Field>
            <Field label="上下文长度（context_length）">
              <Input value={form.contextLength ?? 1000000} onChange={(e) => setForm({ ...form, contextLength: Number(e.target.value) || 1000000 })} className="h-7 text-xs font-mono" placeholder="1000000" type="number" />
            </Field>
            <div className="flex gap-2 pt-1">
              <Button size="sm" onClick={save} className="h-7 gap-1"><Save className="w-3.5 h-3.5" />保存</Button>
              <Button size="sm" variant="outline" onClick={() => { setShowForm(false); setEditingId(null); }} className="h-7">取消</Button>
            </div>
          </div>
        </Card>
      )}

      {bundle.customModels.map((m) => {
        const result = testResult[m.id];
        const maskedKey = m.apiKey ? (m.apiKey.length > 8 ? m.apiKey.slice(0, 4) + "..." + m.apiKey.slice(-4) : "****") : "";
        return (
          <Card key={m.id}>
            <div className="flex items-center gap-2 mb-1">
              <Brain className="w-3.5 h-3.5 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold truncate">{m.name}</div>
                <div className="text-[10px] text-subtle truncate font-mono">
                  {m.provider && <Badge variant="secondary" className="text-[10px] mr-1">{MODEL_PROVIDERS.find(p => p.value === m.provider)?.label || m.provider}</Badge>}
                  {m.modelId} · {m.apiBase}
                </div>
                {maskedKey && <div className="text-[10px] text-subtle font-mono">Key: {maskedKey}</div>}
              </div>
              <Switch checked={m.enabled} onCheckedChange={(v) => update(m.id, { enabled: v })} />
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => testConnection(m)} disabled={testingId === m.id} title="测试连接">
                {testingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(m)}><Pencil className="w-3.5 h-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(m.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
            </div>
            {result && (
              <div className={cn("mt-2 text-[11px] px-2 py-1.5 rounded", result.ok ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
                {result.ok ? (
                  <>
                    <div>✓ 连接成功</div>
                    {result.models && result.models.length > 0 && (
                      <div className="mt-1 text-[10px] text-muted-foreground">
                        可用模型：{result.models.join(", ")}
                      </div>
                    )}
                  </>
                ) : `✗ ${result.error}`}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- shared ---------------- */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-[11px] text-muted-foreground mb-1 block">{label}</Label>
      {children}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-border bg-background p-2.5">{children}</div>;
}

function EmptyHint({ text }: { text: string }) {
  return <div className="text-xs text-subtle px-3 py-4 border border-dashed border-border rounded-md text-center">{text}</div>;
}