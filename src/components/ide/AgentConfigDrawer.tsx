import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { fetchSkills, createSkill, updateSkill as apiUpdateSkill, deleteSkill as apiDeleteSkill, uploadSkillZip, hermesModels, fetchToolsInfo, fetchMcpServers, saveMcpServer, deleteMcpServer, testMcpServer, setSkillsEnable, fetchSkillsEnable, testCustomModel, saveUserModelConfig, fetchUserModelConfig, getCurrentUser, type UserModelConfig } from "@/lib/api";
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
  const [mcpList, setMcpList] = useState<MCPServer[]>([]); // ★ 独立 MCP 列表（从 Hermes 拉取，不存 localStorage）

  // 加载当前 scope 的配置，并从后端拉取 skills 合并；同时自动重试同步本地孤立 skill
  useEffect(() => {
    if (!open) return;
    setSkillsLoading(true);
    (async () => {
      const local = await loadScope(scope, workspace);
      try {
        const remoteSkills = await fetchSkills(workspace);
        const remoteIds = new Set(remoteSkills.map((s: any) => s.id));
        // ★ localOnly 只保留明确标记为待创建的 skill（_localPending=true），不恢复后端已删的
        const localOnly = local.skills.filter((s) => !remoteIds.has(s.id) && (s as any)._localPending);
        const merged = [...remoteSkills.map((rs: any) => {
          const localSkill = local.skills.find((ls) => ls.id === rs.id);
          if (localSkill) {
            // 只保留本地的 enabled 状态（用户开关优先），文件列表以后端为准
            return { ...rs, enabled: localSkill.enabled ?? rs.enabled };
          }
          return rs;
        })];

        // ★ 去重：同 id 的 skill 只保留第一个
        const seenIds = new Set<string>();
        const deduped = merged.filter((s) => {
          if (seenIds.has(s.id)) return false;
          seenIds.add(s.id);
          return true;
        });

        // 从 Hermes 拉取 api_server 平台的禁用列表，覆盖 enabled 状态
        try {
          const hermesEnable = await fetchSkillsEnable();
          if (hermesEnable?.success) {
            const disabledNames = new Set(hermesEnable.platforms?.api_server?.disabled ?? []);
            for (const s of deduped) {
              const isDisabled = disabledNames.has(s.name);
              if (isDisabled !== !s.enabled) {
                // Hermes 状态与当前不一致时才更新
                s.enabled = !isDisabled;
              }
            }
          }
        } catch {
          // Hermes 不可用时保持现有状态
        }

        setBundle((prev) => ({ ...local, skills: deduped, customModels: prev.customModels, channels: prev.channels }));

        // 自动重试：将仅存在于本地的 skill 同步到后端
        // ★ 先按 name 匹配：后端已有同名则只更新本地 ID，不重复创建
        const remoteByName = new Map(remoteSkills.map((s: any) => [s.name, s]));
        for (const s of localOnly) {
          try {
            const existing = remoteByName.get(s.name);
            if (existing) {
              // 后端已有同名，只更新本地 ID 对齐
              if (existing.id !== s.id) {
                await saveScope(scope, workspace, {
                  ...local,
                  skills: local.skills.map((sk) => sk.id === s.id ? { ...sk, id: existing.id } : sk),
                });
              }
            } else {
              const result = await createSkill({
                name: s.name, description: s.description, trigger: s.trigger,
                instructions: s.instructions ?? s.prompt, version: s.version,
                author: s.author, tags: s.tags, enabled: s.enabled,
                source: s.source, scripts: s.scripts, references: s.references, assets: s.assets,
              }, workspace);
              if (result.id && result.id !== s.id) {
                await saveScope(scope, workspace, {
                  ...local,
                  skills: local.skills.map((sk) => sk.id === s.id ? { ...sk, id: result.id } : sk),
                });
              }
            }
          } catch {
            // 重试失败不提示，下次再试
          }
        }
      } catch {
        // 后端未启动，用本地数据
        setBundle((prev) => ({ ...local, customModels: prev.customModels, channels: prev.channels }));
      } finally {
        setSkillsLoading(false);
      }
    })();
  }, [open, scope, workspace, refreshToken]);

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
    void saveScope(scope, workspace, next);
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
              <SkillsSection bundle={bundle} onChange={persist} onSetBundle={setBundle} scope={scope} workspace={workspace ?? ""} onSkillsChanged={onSkillsChanged} skillsLoading={skillsLoading} />
            </TabsContent>
            <TabsContent value="tools" className="mt-0">
              <ToolsSection bundle={bundle} effective={effective} mcpList={mcpList} onChange={persist} />
            </TabsContent>
            <TabsContent value="mcp" className="mt-0">
              <MCPSection mcpList={mcpList} setMcpList={setMcpList} />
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
            生效汇总：{effective.agents.length} Agent · {effective.skills.length} Skill · {effective.tools.length + BUILTIN_TOOLS.length} Tool · {mcpList.length} MCP · {(effective.channels ?? []).length} Channel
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
interface SkillsSectionProps {
  bundle: AgentConfigBundle;
  onChange: (b: AgentConfigBundle) => void;
  onSetBundle: React.Dispatch<React.SetStateAction<AgentConfigBundle>>;
  scope: Scope;
  workspace: string;
  onSkillsChanged?: () => void;
}

function SkillsSection({ bundle, onChange, onSetBundle, scope, workspace, onSkillsChanged, skillsLoading }: SkillsSectionProps & { skillsLoading: boolean }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [newSkillIds, setNewSkillIds] = useState<Set<string>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<Skill | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set()); // ★ 批选
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false); // ★ 批删确认
  // ★ 已触发过 createSkill 的 id 集合（用 ref 同步读写，避免 setState 延迟导致重复 create）
  const creatingRef = React.useRef<Set<string>>(new Set());

  const setAll = (skills: Skill[]) => onChange({ ...bundle, skills });

  const syncToBackend = async (skill: Skill, isNew: boolean) => {
    try {
      if (isNew) {
        const result = await createSkill({
          name: skill.name,
          description: skill.description,
          trigger: skill.trigger,
          instructions: skill.instructions ?? skill.prompt,
          version: skill.version,
          author: skill.author,
          tags: skill.tags,
          enabled: skill.enabled,
          source: skill.source,
          scripts: skill.scripts,
          references: skill.references,
          assets: skill.assets,
        }, workspace);
        if (result.id && result.id !== skill.id) {
          onSetBundle((prev) => {
            const next = { ...prev, skills: prev.skills.map((s) => s.id === skill.id ? { ...s, id: result.id } : s) };
            void saveScope(scope, workspace, next);
            return next;
          });
        }
        // ★ 新建成功后刷新左侧文件树（workspace 里会多出 skills/<id>/ 目录）
        onSkillsChanged?.();
      } else {
        await apiUpdateSkill(skill.id, {
          name: skill.name,
          description: skill.description,
          trigger: skill.trigger,
          instructions: skill.instructions ?? skill.prompt,
          prompt: skill.instructions ?? skill.prompt,
          version: skill.version,
          author: skill.author,
          tags: skill.tags,
          enabled: skill.enabled,
          source: skill.source,
          scripts: skill.scripts,
          references: skill.references,
          assets: skill.assets,
        }, workspace);
      }
    } catch (err) {
      console.warn("Skill 同步后端失败", err);
      toast.warning(`「${skill.name}」已保存到本地，后端暂不可用`, {
        description: "下次打开 Agent 配置时会自动重试同步。",
        duration: 4000,
      });
    }
  };

  const addBlank = () => {
    const s: Skill = {
      id: newId("skill"),
      name: "新 Skill",
      description: "",
      trigger: "",
      prompt: "",
      instructions: "# 新 Skill\n\n## 何时使用\n\n## 步骤\n",
      version: "0.1.0",
      enabled: true,
      scripts: [],
      references: [],
      assets: [],
      source: { kind: "manual" },
    };
    const next = [...bundle.skills, s];
    setAll(next);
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
        // ★ 新 skill 且尚未触发过 create：只执行一次，后续改动走 update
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
    // ★ 删除后同步刷新左侧技能树
    onSkillsChanged?.();
  };

  // ★ 全选/取消全选
  const toggleSelectAll = () => {
    if (selectedIds.size === bundle.skills.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(bundle.skills.map(s => s.id)));
    }
  };
  // ★ 切换单个
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  // ★ 批量删除
  const batchRemove = async () => {
    const ids = [...selectedIds];
    const count = ids.length;
    setBatchDeleteOpen(false); // ★ 立刻关闭弹窗
    setAll(bundle.skills.filter((s) => !selectedIds.has(s.id)));
    setSelectedIds(new Set());

    const tid = toast.loading(`正在删除 ${count} 个 Skill...`);
    let failed = 0;
    for (const id of ids) {
      try { await apiDeleteSkill(id, workspace); } catch { failed++; }
    }
    onSkillsChanged?.();
    if (failed === 0) {
      toast.success(`已删除 ${count} 个 Skill`, { id: tid });
    } else if (failed === count) {
      toast.error('删除失败，请检查网络后重试', { id: tid });
    } else {
      toast.success(`已删除 ${count - failed} 个 Skill，${failed} 个失败`, { id: tid });
    }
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
    // skipSync=true 时跳过后端创建（如 ZIP 已由服务端上传，无需重复 POST）
    if (!skipSync) {
      for (const s of newSkills) {
        await syncToBackend(s, true);
      }
    }
    // ★ 导入完成后重新从后端拉取完整列表，并应用 Hermes 禁用状态
    try {
      const remote = await fetchSkills(workspace);
      try {
        const hermesEnable = await fetchSkillsEnable();
        if (hermesEnable?.success) {
          const disabledNames = new Set(hermesEnable.platforms?.api_server?.disabled ?? []);
          for (const s of remote) {
            if (disabledNames.has(s.name)) s.enabled = false;
          }
        }
      } catch {}
      setAll(remote as Skill[]);
    } catch { /* 拉取失败则保留当前本地状态 */ }
    // 通知外层刷新左侧技能树
    onSkillsChanged?.();
  };
  const editing = editingId ? (bundle.skills.find((s) => s.id === editingId) ?? null) : null;

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-2">
        {/* ★ 全选复选框 */}
        {bundle.skills.length > 0 && (
          <button
            onClick={toggleSelectAll}
            className={cn(
              "h-6 w-6 rounded border-2 grid place-items-center shrink-0 transition-colors",
              selectedIds.size === bundle.skills.length
                ? "bg-primary border-primary text-primary-foreground"
                : selectedIds.size > 0
                  ? "border-primary/50 bg-primary/10"
                  : "border-border hover:border-primary/40"
            )}
            title={selectedIds.size === bundle.skills.length ? "取消全选" : "全选"}
          >
            {selectedIds.size === bundle.skills.length && <Check className="w-3 h-3" />}
            {selectedIds.size > 0 && selectedIds.size < bundle.skills.length && (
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
        {/* ★ 批删按钮 */}
        {selectedIds.size > 0 && (
          <Button size="sm" variant="destructive" onClick={() => setBatchDeleteOpen(true)} className="h-7 gap-1">
            <Trash2 className="w-3.5 h-3.5" />删除({selectedIds.size})
          </Button>
        )}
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

      {skillsLoading && bundle.skills.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center">
          <Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground" />
          <div className="text-xs text-subtle mt-2">正在加载技能列表…</div>
        </div>
      )}

      {!skillsLoading && bundle.skills.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center space-y-2">
          <div className="text-xs text-subtle">本 scope 还没有 Skill</div>
          <div className="flex justify-center gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={addBlank} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建空白</Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} className="h-7 gap-1"><Download className="w-3.5 h-3.5" />从 Hub 导入</Button>
            <Button size="sm" onClick={() => SKILL_TEMPLATES.forEach(addFromTemplate)} className="h-7 gap-1"><Sparkle className="w-3.5 h-3.5" />全部模板</Button>
          </div>
        </div>
      )}

      {bundle.skills.map((s, i) => {
        const isSelected = selectedIds.has(s.id);
        return (
          <Card key={s.id}>
            <div
              className="w-full text-left flex items-center gap-2 group cursor-pointer"
              onClick={() => setEditingId(s.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setEditingId(s.id); }}
            >
              {/* ★ 复选框 */}
              <button
                onClick={(e) => { e.stopPropagation(); toggleSelect(s.id); }}
                className={cn(
                  "h-5 w-5 rounded border-2 grid place-items-center shrink-0 transition-colors",
                  isSelected
                    ? "bg-primary border-primary text-primary-foreground"
                    : "border-border hover:border-primary/40 opacity-0 group-hover:opacity-100"
                )}
              >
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
              <Switch
                checked={s.enabled}
                onCheckedChange={(v) => {
                  const next = bundle.skills.map((sk) => sk.id === s.id ? { ...sk, enabled: v } : sk);
                  setAll(next);
                  // 通知 Hermes：收集所有 disabled 的技能名
                  const disabledNames = next.filter((sk) => !sk.enabled).map((sk) => sk.name);
                  setSkillsEnable(disabledNames).catch(() => {});
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <div className="flex" onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditingId(s.id)} title="编辑"><Pencil className="w-3.5 h-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(s.id, -1)} disabled={i === 0}><ArrowUp className="w-3.5 h-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(s.id, 1)} disabled={i === bundle.skills.length - 1}><ArrowDown className="w-3.5 h-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => duplicate(s)}><Copy className="w-3.5 h-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleteConfirm(s)} title="删除"><Trash2 className="w-3.5 h-3.5" /></Button>
              </div>
            </div>
          </Card>
        );
      })}

      <SkillEditor
        open={!!editingId}
        skill={editing}
        onOpenChange={(v) => {
          if (!v) {
            // 取消时：如果是新建且未保存过的，从列表中移除
            if (editingId && newSkillIds.has(editingId)) {
              setAll(bundle.skills.filter((s) => s.id !== editingId));
              setNewSkillIds((prev) => { const next = new Set(prev); next.delete(editingId); return next; });
            }
            setEditingId(null);
          }
        }}
        onSave={(s) => {
          update(s.id, s);
          setEditingId(null);
        }}
        onToggleEnabled={(v) => {
          if (!editingId) return;
          const next = bundle.skills.map((s) => s.id === editingId ? { ...s, enabled: v } : s);
          setAll(next);
          const disabledNames = next.filter((s) => !s.enabled).map((s) => s.name);
          setSkillsEnable(disabledNames).catch(() => {});
        }}
      />
      <SkillImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={handleImport} workspace={workspace} />
      {/* ★ 删除确认弹窗 */}
      <Dialog open={deleteConfirm !== null} onOpenChange={(v) => { if (!v) setDeleteConfirm(null); }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除 Skill「{deleteConfirm?.name}」吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>取消</Button>
            <Button variant="destructive" onClick={() => {
              if (deleteConfirm) { remove(deleteConfirm.id); setDeleteConfirm(null); }
            }}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ★ 批删确认弹窗 */}
      <Dialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>批量删除</DialogTitle>
            <DialogDescription>
              确定要删除选中的 {selectedIds.size} 个 Skill 吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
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
function ToolsSection({ bundle, effective, mcpList, onChange }: { bundle: AgentConfigBundle; effective: AgentConfigBundle; mcpList: MCPServer[]; onChange: (b: AgentConfigBundle) => void }) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const toggleOpen = (id: string) => {
    const next = new Set(openIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setOpenIds(next);
  };

  const setAll = (tools: AgentTool[]) => onChange({ ...bundle, tools });

  // 首次进入时自动从 Hermes 拉取工具列表
  useEffect(() => {
    syncFromHermes();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 从 Hermes 拉取 /v1/tools/info，将所有 toolset 的 tools 合并到本地 Tools 列表 */
  const syncFromHermes = async () => {
    setSyncing(true);
    try {
      const data = await fetchToolsInfo();
      const toolsets = data.toolsets ?? {};
      const toolsetEntries = Object.values(toolsets);
      if (toolsetEntries.length === 0) {
        toast.info("Hermes 当前未加载任何 toolset", {
          description: "请先在 MCP 标签页中添加并启用 MCP Server",
        });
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
        return;
      }
      setAll([...bundle.tools, ...newTools]);
      toast.success(`已从 Hermes 同步 ${newTools.length} 个工具`, {
        description: newTools.map((t) => t.name).join(", "),
      });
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

  const sourceOptions = [
    { value: "builtin", label: "内置" },
    ...mcpList.map((m) => ({ value: m.id, label: `MCP · ${m.name}` })),
  ];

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
        <Button size="sm" variant="outline" onClick={syncFromHermes} disabled={syncing} className="h-7 gap-1" title="从 Hermes 聚合的 MCP toolsets 中拉取工具列表">
          {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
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
        const sourceLabel = sourceOptions.find((o) => o.value === t.source)?.label ?? t.source;
        return (
          <Card key={t.id}>
            <div className="flex items-center gap-1.5">
              <button onClick={() => toggleOpen(t.id)} className="p-0.5 text-muted-foreground hover:text-foreground">
                {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              <div className="h-7 text-xs flex-1 flex items-center font-medium truncate" title={t.name}>{t.name}</div>
              <Badge variant="secondary" className="text-[10px] shrink-0">{sourceLabel}</Badge>
              <Switch checked={t.enabled} onCheckedChange={(v) => update(t.id, { enabled: v })} />
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(t.id, -1)} disabled={i === 0}><ArrowUp className="w-3.5 h-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(t.id, 1)} disabled={i === bundle.tools.length - 1}><ArrowDown className="w-3.5 h-3.5" /></Button>
            </div>
            {open && (
              <div className="mt-2 space-y-2">
                <div className="grid grid-cols-[140px_1fr] gap-2">
                  <Select value={sourceOptions.some((o) => o.value === t.source) ? t.source : "builtin"} onValueChange={(v) => update(t.id, { source: v })}>
                    <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {sourceOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input value={t.description ?? ""} onChange={(e) => update(t.id, { description: e.target.value })} className="h-7 text-xs" placeholder="一句话描述（用于 Agent 选择此 Tool 的依据）" />
                </div>
                <Textarea
                  rows={4}
                  value={t.instructions ?? ""}
                  onChange={(e) => update(t.id, { instructions: e.target.value })}
                  className="text-xs resize-none"
                  placeholder={"告知 Hermes 如何使用此 Tool，例如：\n调用时机：当用户询问 xxx 时\n执行步骤：1. ... 2. ... 3. ..."}
                />
                {mcpList.length === 0 && t.source !== "builtin" && (
                  <div className="text-[10px] text-subtle">提示：还没有 MCP Server，去 MCP 标签添加后可在这里选择</div>
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- MCP ---------------- */
function MCPSection({ mcpList, setMcpList }: { mcpList: MCPServer[]; setMcpList: (v: MCPServer[]) => void }) {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; error?: string; serverInfo?: { name?: string; version?: string }; tools?: Array<{ name: string; description: string }> }>>({});
  const [loading, setLoading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [hermesSynced, setHermesSynced] = useState(false);
  // 保存每个 MCP 的 headers / env 原始文本，避免输入时被实时解析清空
  const [rawHeadersTexts, setRawHeadersTexts] = useState<Record<string, string>>({});
  const [rawEnvTexts, setRawEnvTexts] = useState<Record<string, string>>({});

  // 从 Hermes API 拉取已注册的 MCP 服务器列表
  const refreshFromHermes = async () => {
    setLoading(true);
    try {
      const data = await fetchMcpServers();
      const servers: MCPServer[] = (data.servers || []).map((s) => {
        const cfgHeaders = s.config?.headers || {};
        const extraHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(cfgHeaders)) {
          if (k !== "Authorization" && typeof v === "string") extraHeaders[k] = v;
        }
        return {
          id: s.name,
          name: s.name,
          url: s.config?.url || "",
          transport: (s.transport as MCPServer["transport"]) || "http",
          token: typeof cfgHeaders?.Authorization === "string" ? cfgHeaders.Authorization : "",
          command: s.config?.command || "",
          args: s.config?.args || [],
          env: s.config?.env || {},
          headers: Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined,
          enabled: s.enabled,
          description: s.tools_summary || "",
        };
      });
      setMcpList(servers);
    } catch (err) {
      // Hermes 不可用，清空列表（不保留缓存）
      setMcpList([]);
      toast.error("MCP 列表加载失败", { description: err instanceof Error ? err.message : "Hermes 服务不可用" });
    } finally {
      setLoading(false);
    }
  };

  // 首次打开时从 Hermes 拉取
  useEffect(() => { refreshFromHermes(); }, []);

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
      await refreshFromHermes();
      if (data.connected === false) {
        toast.error(`MCP「${m.name}」配置已保存，但连接失败`, { description: data.message || "服务器未响应" });
      } else {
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

  const add = () => {
    const m: MCPServer = { id: newId("mcp"), name: "新 MCP Server", url: "", transport: "http", enabled: true };
    setMcpList([m, ...mcpList]);
    setHermesSynced(false);
  };
  const update = (id: string, patch: Partial<MCPServer>) => {
    setMcpList(mcpList.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };
  const remove = async (id: string) => {
    const target = mcpList.find((m) => m.id === id);
    const next = mcpList.filter((m) => m.id !== id);
    setMcpList(next);
    if (target?.name) {
      try {
        await deleteMcpServer(target.name);
        toast.success(`MCP「${target.name}」已从 Hermes 删除`);
      } catch { /* 静默 */ }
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

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-xs text-muted-foreground">配置 MCP Server 后可在 Agent 中挂接，扩展工具能力</p>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={async () => { await refreshFromHermes(); setHermesSynced(true); }} disabled={loading} className="h-7 gap-1" title="从 Hermes 同步">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </Button>
          <Button size="sm" variant="outline" onClick={add} className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
        </div>
      </div>
      {mcpList.length === 0 && <EmptyHint text="点击「从 Hermes 同步」加载已注册的 MCP Server，或「新建」手动添加" />}
      {mcpList.map((m) => {
        const result = testResult[m.id];
        const isStdio = m.transport === "stdio";
        return (
          <Card key={m.id}>
            <div className="flex items-center gap-2 mb-2">
              <Input value={m.name} onChange={(e) => update(m.id, { name: e.target.value })} className="h-7 text-xs flex-1" placeholder="名称" />
              <Switch checked={m.enabled} onCheckedChange={async (v) => { update(m.id, { enabled: v }); try { const body: Record<string, unknown> = { name: m.name, enabled: v }; if (m.transport === "stdio") { if (m.command) body.command = m.command; if (m.args?.length) body.args = m.args; if (m.env && Object.keys(m.env).length > 0) body.env = m.env; } else { if (m.url) body.url = m.url; const headers: Record<string, string> = {}; if (m.token) headers.Authorization = m.token; if (m.headers && Object.keys(m.headers).length > 0) Object.assign(headers, m.headers); if (Object.keys(headers).length > 0) body.headers = headers; } await saveMcpServer(body as any); } catch { /* 静默 */ } }} />
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => testConnection(m)} disabled={testingId === m.id} title="测试连接">
                {testingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => syncToHermes(m)} disabled={syncingId === m.id} title="保存并同步到 Hermes">
                {syncingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(m.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
            </div>
            <div className="grid grid-cols-[1fr_110px] gap-2 mb-2">
              {isStdio ? (
                <Input value={m.command ?? ""} onChange={(e) => update(m.id, { command: e.target.value })} className="h-7 text-xs font-mono" placeholder="npx / uvx / python" />
              ) : (
                <Input value={m.url} onChange={(e) => update(m.id, { url: e.target.value })} className="h-7 text-xs font-mono" placeholder="https://your-mcp.example.com" />
              )}
              <Select value={m.transport} onValueChange={(v) => update(m.id, { transport: v as MCPServer["transport"] })}>
                <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="http" className="text-xs">HTTP</SelectItem>
                  <SelectItem value="stdio" className="text-xs">stdio</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {isStdio ? (
              <>
                <div className="mb-2">
                  <Label className="text-[10px] text-muted-foreground mb-1 block">启动参数（空格分隔）</Label>
                  <Input
                    value={(m.args ?? []).join(" ")}
                    onChange={(e) => update(m.id, { args: e.target.value.split(/\s+/).filter(Boolean) })}
                    className="h-7 text-xs font-mono"
                    placeholder="-y @modelcontextprotocol/server-fetch"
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
                      const raw = e.target.value;
                      setRawEnvTexts((prev) => ({ ...prev, [m.id]: raw }));
                      const lines = raw.split("\n").filter(Boolean);
                      const env: Record<string, string> = {};
                      lines.forEach((line) => {
                        const eq = line.indexOf("=");
                        if (eq > 0) env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
                      });
                      update(m.id, { env: Object.keys(env).length > 0 ? env : undefined });
                    }}
                    className="text-xs resize-none font-mono"
                    placeholder="GITHUB_TOKEN=ghp_xxx"
                  />
                </div>
              </>
            ) : (
              <>
                <Input value={m.token ?? ""} onChange={(e) => update(m.id, { token: e.target.value })} className="h-7 text-xs font-mono mb-2" placeholder="Token / API Key(Authorization 头)" type="password" />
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
                      update(m.id, { headers: Object.keys(headers).length > 0 ? headers : undefined });
                    }}
                    className="text-xs resize-none font-mono"
                    placeholder="X-Custom-Header=value\nX-Another=another-value"
                  />
                </div>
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