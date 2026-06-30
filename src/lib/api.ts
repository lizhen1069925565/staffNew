/**
 * V-Staffl Backend API 客户端
 * 使用相对路径，由 nginx 代理 /api 到后端服务
 * 开发环境下 Vite devServer proxy 负责转发
 */

import { tapHermesSSE } from "@/features/hermes-approval/sseTap";
import { tapHermesClarifySSE } from "@/features/hermes-clarify";

const API_BASE = "";

/** 获取当前登录用户名 */
export function getCurrentUser(): string | null {
  return localStorage.getItem("v-staff-user");
}

/** 设置当前登录用户 */
export function setCurrentUser(username: string | null) {
  if (username) localStorage.setItem("v-staff-user", username);
  else localStorage.removeItem("v-staff-user");
}

/** 构建带用户标识的请求 headers */
function withUserHeaders(init?: RequestInit, defaultContentType = true): RequestInit {
  const user = getCurrentUser();
  const existing = (init?.headers || {}) as Record<string, string>;
  const headers: Record<string, string> = defaultContentType && !existing["Content-Type"]
    ? { "Content-Type": "application/json", ...existing }
    : { ...existing };
  if (user) headers["X-User-ID"] = user;
  return { ...init, headers };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, withUserHeaders(init));
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

export interface AdminUserInfo {
  user_id: string;
  protected: boolean;
  workspace_exists: boolean;
  hermes_base: string;
  container_name: string;
  container_running: boolean;
  port?: number | null;
  image: string;
  wechat_bound: boolean;
}

export async function adminListUsers(): Promise<{ ok: boolean; users: AdminUserInfo[] }> {
  return request("/api/admin/users");
}

export async function adminRestartUserHermes(targetUser: string): Promise<{ ok: boolean; message: string; user_id: string; hermes: any; manager: any }> {
  return request(`/api/admin/users/${encodeURIComponent(targetUser)}/hermes/restart`, { method: "POST" });
}

export async function adminResetUserHermes(targetUser: string): Promise<{ ok: boolean; message: string; user_id: string }> {
  return request(`/api/admin/users/${encodeURIComponent(targetUser)}/hermes/reset`, { method: "POST" });
}

export async function adminRestartBackend(body: { hermes_image?: string; hermes_image_tar?: string }): Promise<{ ok: boolean; message: string; changed?: string[] }> {
  return request("/api/admin/restart-backend", { method: "POST", body: JSON.stringify(body) });
}

export async function adminPeekImageName(tarPath: string): Promise<{ ok: boolean; image_name: string }> {
  return request("/api/admin/peek-image-name", { method: "POST", body: JSON.stringify({ tar_path: tarPath }) });
}

export async function adminLoadImage(tarPath: string, imageName?: string): Promise<{ ok: boolean; image_name: string; loaded: boolean; already_loaded?: boolean }> {
  return request("/api/admin/load-image", { method: "POST", body: JSON.stringify({ tar_path: tarPath, image_name: imageName }) });
}

/* ─── Templates ─── */

export interface Template {
  id: string;
  name: string;
  emoji: string;
  description: string;
  body: string;
}

export async function fetchTemplates(): Promise<Template[]> {
  return request<Template[]>("/api/templates");
}

export async function createTemplate(data: {
  name: string;
  emoji?: string;
  description?: string;
  body: string;
}): Promise<Template> {
  const form = new FormData();
  form.append("name", data.name);
  form.append("emoji", data.emoji ?? "📄");
  form.append("description", data.description ?? "");
  form.append("body", data.body);
  const res = await fetch(`${API_BASE}/api/templates`, withUserHeaders({ method: "POST", body: form }, false));
  if (!res.ok) throw new Error("创建模板失败");
  return res.json();
}

export async function uploadTemplateFile(file: File): Promise<{ ok: boolean; filename: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/templates/upload`, withUserHeaders({ method: "POST", body: form }, false));
  if (!res.ok) throw new Error("上传模板文件失败");
  return res.json();
}

export async function deleteTemplate(templateId: string): Promise<{ ok: boolean }> {
  return request(`/api/templates/${templateId}`, { method: "DELETE" });
}

/* ─── Skills ─── */

export interface SkillFile {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
  language?: string;
}

export interface Skill {
  id: string;
  name: string;
  description?: string;
  trigger?: string;
  prompt: string;
  instructions?: string;
  enabled: boolean;
  version?: string;
  author?: string;
  license?: string;
  tags?: string[];
  frontmatter?: Record<string, string | number | boolean | string[]>;
  scripts?: SkillFile[];
  references?: SkillFile[];
  assets?: SkillFile[];
  source?: { kind: string; ref?: string };
}

export async function fetchSkills(ws: string = "default"): Promise<Skill[]> {
  return request<Skill[]>(`/api/skills?ws=${encodeURIComponent(ws)}`);
}

export async function fetchSkill(skillId: string, ws: string = "default"): Promise<Skill> {
  return request<Skill>(`/api/skills/${skillId}?ws=${encodeURIComponent(ws)}`);
}

export async function createSkill(data: Partial<Skill> & { name: string }, ws: string = "default"): Promise<Skill> {
  return request<Skill>(`/api/skills?ws=${encodeURIComponent(ws)}`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateSkill(skillId: string, body: Partial<Skill>, ws: string = "default"): Promise<Skill> {
  return request<Skill>(`/api/skills/${skillId}?ws=${encodeURIComponent(ws)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deleteSkill(skillId: string, ws: string = "default"): Promise<{ ok: boolean }> {
  return request(`/api/skills/${skillId}?ws=${encodeURIComponent(ws)}`, { method: "DELETE" });
}

export type UploadSkillResult = Skill | { imported: Skill[]; count: number };

export async function uploadSkillZip(file: File, ws: string): Promise<UploadSkillResult> {
  const form = new FormData();
  form.append("file", file);
  form.append("ws", ws);
  const res = await fetch(`${API_BASE}/api/skills/upload`, withUserHeaders({ method: "POST", body: form }, false));
  if (!res.ok) throw new Error("上传 Skill 失败");
  return res.json();
}

/* ─── Uploads ─── */

export interface UploadedFile {
  id: string;
  name: string;
  kind: string;
  fileKind: string;
  emoji: string;
  status: string;
  updatedAt: string;
  url: string;
}

export async function uploadFile(file: File): Promise<UploadedFile> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/uploads`, withUserHeaders({ method: "POST", body: form }, false));
  if (!res.ok) throw new Error("上传文件失败");
  return res.json();
}

export async function listUploads(): Promise<UploadedFile[]> {
  return request<UploadedFile[]>("/api/uploads");
}

/* ─── Hermes Agent (http://127.0.0.1:8642) — OpenAI 兼容格式 ─── */

export interface HermesModel {
  id: string;
  object: string;
  created: number;
  owned_by: string;
}

export interface HermesChatChoice {
  index: number;
  message: { role: string; content: string };
  finish_reason: string | null;
}

export interface HermesChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: HermesChatChoice[];
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

/** SSE 流式 chunk */
export interface HermesStreamChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: string;
      content?: string;
      reasoning_content?: string;
      thought?: string;
    };
    finish_reason: string | null;
  }>;
}

export async function checkHermesHealth(): Promise<{ connected: boolean; health?: unknown; error?: string }> {
  return request("/api/hermes/health");
}

/** 同步当前工作区的 skills 路径到 Hermes 配置（由后端代为调用 Hermes API） */
export async function syncHermesSkillsConfig(ws: string = "default"): Promise<{ ok: boolean }> {
  return request("/api/hermes/sync-skills-config", {
    method: "POST",
    body: JSON.stringify({ workspace: ws }),
  });
}

export interface HermesConfig {
  toolsets: string[];
  model: string;
  agent: Record<string, unknown>;
  terminal: Record<string, unknown>;
  browser: Record<string, unknown>;
  memory: Record<string, unknown>;
}

export async function fetchHermesConfig(): Promise<HermesConfig | null> {
  // ★ Hermes Dashboard 已停用，返回 null
  return null;
  // try {
  //   return await request<HermesConfig>("/api/hermes/config");
  // } catch {
  //   return null;
  // }
}

/** 将 toolsets 配置推送到 Hermes Agent（通过后端代理） — 已停用 */
export async function pushHermesToolsets(toolsets: string[]): Promise<{ ok: boolean }> {
  // ★ Hermes Dashboard 已停用，直接返回成功
  console.log(`[Dashboard 已停用] 跳过推送 toolsets: ${toolsets.join(", ")}`);
  return { ok: true };
  // return request("/api/hermes/config", {
  //   method: "PUT",
  //   body: JSON.stringify({ toolsets }),
  // });
}

/** 获取 Hermes 已注册的 MCP 服务器列表 */
export interface McpServerInfo {
  name: string;
  transport: string;
  enabled: boolean;
  tools_summary?: string;
  config: Record<string, any>;
}
export async function fetchMcpServers(): Promise<{ servers: McpServerInfo[] }> {
  return request("/api/hermes/mcp/servers");
}

/** 添加/更新 MCP 服务器（由 Hermes 管理） */
export async function saveMcpServer(body: {
  name: string;
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: boolean;
  timeout?: number;
  connect_timeout?: number;
  register_immediately?: boolean;
}): Promise<{ name?: string; enabled?: boolean; _tool_count?: number; _tools?: Array<{ name: string; description: string }>; [key: string]: any }> {
  return request("/api/hermes/mcp/servers", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** 删除 MCP 服务器 — DELETE /v1/mcp/servers/{name} */
export async function deleteMcpServer(name: string): Promise<{ name: string; deleted: boolean; message: string }> {
  return request(`/api/hermes/mcp/servers/${encodeURIComponent(name)}`, { method: "DELETE" });
}

/** 测试 MCP 服务器连接 — POST /api/mcp/test（直接探测，不走 Hermes 代理） */
export async function testMcpServer(params: { url: string; transport: string; token?: string }): Promise<{ ok: boolean; serverInfo?: { name?: string; version?: string }; tools?: Array<{ name: string; description: string }>; error?: string; protocol?: string }> {
  return request("/api/mcp/test", { method: "POST", body: JSON.stringify(params) });
}

/** 重新注册 MCP 服务器 — POST /v1/mcp/servers/{name}/register */
export async function registerMcpServer(name: string): Promise<{ name: string; registered: boolean; message: string; tools: string[] }> {
  return request(`/api/hermes/mcp/servers/${encodeURIComponent(name)}/register`, { method: "POST" });
}

/** 设置 Skill 启用/禁用状态 — PUT /v1/skills/enable */
export async function setSkillsEnable(disabled: string[]): Promise<{ ok?: boolean }> {
  return request("/api/hermes/skills/enable", {
    method: "PUT",
    body: JSON.stringify({ platform: "api_server", disabled }),
  });
}

/** 查询 Skill 启用状态 — GET /v1/skills/enable */
export async function fetchSkillsEnable(): Promise<{
  success: boolean;
  global: { disabled: string[]; all_skills: string[] };
  platforms: Record<string, { disabled: string[] }>;
} | null> {
  try {
    return request("/api/hermes/skills/enable");
  } catch {
    return null;
  }
}

/* ─── Hermes 模型配置 ─── */

export interface HermesModelConfig {
  model: string;
  provider: string;
  base_url: string | null;
  api_mode: string;
  context_length: number;
  reasoning_effort: string | null;
  temperature: number | null;
  max_tokens: number | null;
}

/** 获取模型配置 — GET /v1/model/config */
export async function getModelConfig(): Promise<HermesModelConfig> {
  return request("/api/hermes/model/config");
}

/** 更新模型配置 — PUT /v1/model/config */
export async function updateModelConfig(body: Partial<HermesModelConfig> & { api_key?: string; fallback?: { provider: string; model: string } }): Promise<HermesModelConfig> {
  return request("/api/hermes/model/config", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

/* ─── 用户级模型配置 ─── */

export interface UserModelConfig {
  id: string;
  name: string;
  model_id: string;
  provider: string;
  base_url: string | null;
  api_key: string;
  api_mode: string;
  context_length: number;
  reasoning_effort: string | null;
  temperature: number | null;
  max_tokens: number | null;
  fallback?: { provider: string; model: string } | null;
}

/** 获取用户模型配置列表 — GET /api/model-config/{user_id} */
export async function fetchUserModelConfig(userId: string): Promise<{ models: UserModelConfig[] }> {
  return request(`/api/model-config/${encodeURIComponent(userId)}`);
}

/** 保存用户模型配置列表 — PUT /api/model-config/{user_id} */
export async function saveUserModelConfig(userId: string, models: UserModelConfig[]): Promise<{ ok: boolean }> {
  return request(`/api/model-config/${encodeURIComponent(userId)}`, {
    method: "PUT",
    body: JSON.stringify({ models }),
  });
}

/** 激活指定模型 — POST /api/model-config/{user_id}/activate/{model_id} */
export async function activateModel(userId: string, modelId: string): Promise<unknown> {
  return request(`/api/model-config/${encodeURIComponent(userId)}/activate/${encodeURIComponent(modelId)}`, {
    method: "POST",
  });
}

/** 重置 Hermes 为默认模型 — POST /api/model-config/{user_id}/reset */
export async function resetModel(userId: string): Promise<unknown> {
  return request(`/api/model-config/${encodeURIComponent(userId)}/reset`, {
    method: "POST",
  });
}

/* ─── Hermes Dashboard API (会话同步) ─── */

export interface HermesSession {
  id: string;
  title?: string;
  platform?: string;
  source?: string;
  model?: string;
  message_count?: number;
  tool_call_count?: number;
  input_tokens?: number;
  output_tokens?: number;
  created_at?: string;
  updated_at?: string;
  started_at?: number;
  last_active?: number;
  last_message_at?: number;
  preview?: string;
  is_live?: boolean;
  messages_summary?: HermesMessageSummary[];
  _local?: { last_active?: number; first_seen?: number };
}

export interface HermesMessageSummary {
  id: string | number;
  role: string;
  content_preview: string;
  content_length: number;
  timestamp?: number;
}

export interface HermesSessionMessage {
  id: string;
  role: string;
  content: string;
  timestamp?: string;
  tool_calls?: Array<{ name: string; arguments: string }>;
}

export async function fetchHermesSessions(): Promise<HermesSession[]> {
  try {
    const data = await request<{ sessions?: HermesSession[] }>("/api/hermes/sessions");
    return data.sessions ?? [];
  } catch {
    return [];
  }
}

export async function fetchHermesSessionDetail(sessionId: string): Promise<HermesSession | null> {
  try {
    const data = await request<{ session?: HermesSession }>(`/api/hermes/sessions/${encodeURIComponent(sessionId)}`);
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function fetchHermesSessionMessages(sessionId: string): Promise<HermesSessionMessage[]> {
  // ★ 通过 by-session-id 接口获取消息摘要，转换为 ChatMessage 格式
  try {
    const detail = await fetchHermesSessionDetail(sessionId);
    if (!detail?.messages_summary) return [];
    return detail.messages_summary.map((m) => ({
      id: String(m.id),
      role: m.role,
      content: m.content_preview,
      timestamp: m.timestamp ? new Date(m.timestamp * 1000).toISOString() : undefined,
    }));
  } catch {
    return [];
  }
}

export async function fetchHermesDashboardStatus(): Promise<{ gateway_running?: boolean; active_sessions?: number; platforms?: Record<string, string> }> {
  // ★ Hermes Dashboard 已停用，直接返回空
  return {};
  // try {
  //   return request("/api/hermes/dashboard/status");
  // } catch {
  //   return {};
  // }
}

/** 从自建 iLink 长轮询获取微信会话列表（替代 Hermes Dashboard 的 weixin 会话） */
export async function fetchWechatSessions(): Promise<{ sessions: HermesSession[]; weixin_connected: boolean; ilink_poll_running: boolean }> {
  try {
    return request("/api/wechat/sessions");
  } catch {
    return { sessions: [], weixin_connected: false, ilink_poll_running: false };
  }
}

export async function deleteHermesSession(sessionId: string): Promise<{ ok?: boolean }> {
  // ★ Hermes Dashboard 已停用，返回成功但不执行
  console.log(`[Dashboard 已停用] 跳过删除 session: ${sessionId}`);
  return { ok: true };
  // return request(`/api/hermes/dashboard/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
}

export async function hermesModels(): Promise<{ object: string; data: HermesModel[] }> {
  return request("/api/hermes/models");
}

/** 代理 GET /v1/tools/info — 返回 Hermes toolsets + mcp_servers 信息 */
export interface ToolsetInfo {
  name: string;
  description: string;
  available: boolean;
  tools: Array<{ name: string; description: string }>;
}

/** mcp_servers 中单个 MCP 服务器详情 */
export interface McpServerDetailInfo {
  name: string;
  transport: string;
  enabled: boolean;
  connected: boolean;
  tools_summary?: string;
  tools: Array<{ name: string; description: string; parameters?: { required: Array<{ name: string; type: string }>; optional: Array<{ name: string; type: string }> } }>;
  config: {
    enabled: boolean;
    native?: boolean;
    url?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    headers?: Record<string, string>;
  };
}

export interface ToolsInfoResponse {
  toolsets: Record<string, ToolsetInfo>;
  mcp_servers?: Record<string, McpServerDetailInfo>;
  skills?: Array<{
    name: string;
    description: string;
    category?: string | null;
    enabled: boolean;
    native?: boolean;
  }>;
}
export async function fetchToolsInfo(): Promise<ToolsInfoResponse> {
  return request("/api/hermes/tools/info");
}

/** 从 Hermes 聚合获取所有 MCP toolset 暴露的工具 */
export interface HermesTool {
  name: string;
  description: string;
  source: string;
  inputSchema?: Record<string, unknown>;
}
export interface HermesToolsResponse {
  servers: Array<{ url: string; tools: Array<{ name: string; description: string }>; count: number }>;
  tools: HermesTool[];
  total: number;
}
export async function hermesTools(): Promise<HermesToolsResponse> {
  return request("/api/hermes/tools");
}

/** 非流式聊天 — 返回完整响应 */
export async function hermesChat(messages: Array<{ role: string; content: string }>, options?: { model?: string; conversation?: string; workspace?: string; doc_path?: string }): Promise<HermesChatResponse> {
  const body: Record<string, unknown> = {
    model: options?.model ?? "hermes-agent",
    messages,
    stream: false,
  };
  if (options?.conversation) body.conversation = options.conversation;
  if (options?.workspace) body.workspace = options.workspace;
  if (options?.doc_path) body.doc_path = options.doc_path;
  return request("/api/hermes/chat", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** 流式聊天 — SSE 流式解析，rAF 批量回调避免高频重渲染 */
export async function hermesChatStream(
  messages: Array<{ role: string; content: string }>,
  onChunk: (text: string) => void,
  onDone: (fullText: string, fullReasoning?: string) => void,
  onError: (err: Error) => void,
  options?: {
    model?: string;
    signal?: AbortSignal;
    conversation?: string;
    workspace?: string;
    doc_path?: string;
    onReasoning?: (text: string) => void;
    onToolProcess?: (json: string) => void;
    /** 透传给后端的 X-Hermes-Session-Id */
    sessionId?: string;
    /** 透传给后端的 X-Hermes-Session-Key */
    sessionKey?: string;
    /** 微信会话消息同步到微信 */
    sync_to_wechat?: boolean;
  },
): Promise<void> {
  const body: Record<string, unknown> = {
      model: options?.model ?? "hermes-agent",
      messages,
      stream: true,
    };
  // 传 conversation 参数，V-Staffl 发起的加 V-Staffl- 前缀，便于同步时过滤
  if (options?.conversation) {
    body.conversation = options.conversation;
  }
  if (options?.workspace) body.workspace = options.workspace;
  if (options?.doc_path) body.doc_path = options.doc_path;
  if (options?.sync_to_wechat) body.sync_to_wechat = true;
  // ★ 构建请求头（含 X-Hermes-Session-Id / X-Hermes-Session-Key）
  const reqHeaders: Record<string, string> = { "Content-Type": "application/json" };
  if (options?.sessionId) reqHeaders["X-Hermes-Session-Id"] = options.sessionId;
  if (options?.sessionKey) reqHeaders["X-Hermes-Session-Key"] = options.sessionKey;
  const res = await fetch(`${API_BASE}/api/hermes/chat`, withUserHeaders({
    method: "POST",
    headers: reqHeaders,
    body: JSON.stringify(body),
    signal: options?.signal,
  }));
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    onError(new Error(`API ${res.status}: ${text}`));
    return;
  }
  const reader = res.body?.getReader();
  if (!reader) { onError(new Error("No response body")); return; }
  const decoder = new TextDecoder();
  let fullText = "";
  let fullReasoning = "";
  let buffer = "";
  let pendingDelta = ""; // 蓄积 delta (content)
  let pendingReasoning = ""; // 蓄积 reasoning
  let rafId: number | null = null; // requestAnimationFrame id

  // 批量刷新：把蓄积的 delta 一次性回调（先推理后内容，保持 SSE 到达顺序）
  const flush = () => {
    rafId = null;
    if (pendingReasoning && options?.onReasoning) {
      options.onReasoning(pendingReasoning);
      pendingReasoning = "";
    }
    if (pendingDelta) {
      onChunk(pendingDelta);
      pendingDelta = "";
    }
  };

  // 安排下一帧刷新
  const scheduleFlush = () => {
    if (rafId === null) {
      rafId = requestAnimationFrame(flush);
    }
  };

  try {
    let sseEventType = ""; // ★ 追踪当前 SSE 事件类型（跨行）
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? ""; // 保留未完成的行
      for (const line of lines) {
        tapHermesSSE(line); // ★ 嗅探 hermes.approval.request 事件
        tapHermesClarifySSE(line); // ★ 嗅探 hermes.clarify.request 事件
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":")) { sseEventType = ""; continue; } // 空行重置事件类型
        if (trimmed.startsWith("event: ")) {
          sseEventType = trimmed.slice(7).trim();
          continue;
        }
        if (trimmed === "data: [DONE]") {
          if (rafId !== null) cancelAnimationFrame(rafId);
          // 最后一批 delta 先 flush（先推理后内容）
          if (pendingReasoning && options?.onReasoning) { options.onReasoning(pendingReasoning); pendingReasoning = ""; }
          if (pendingDelta) { onChunk(pendingDelta); pendingDelta = ""; }
          onDone(fullText, fullReasoning);
          return;
        }
        if (trimmed.startsWith("data: ")) {
          const raw = trimmed.slice(6);
          try {
            // ★ Hermes 自定义推理事件：hermes.reasoning.delta
            if (sseEventType === "hermes.reasoning.delta") {
              sseEventType = ""; // 消费后重置
              const obj = JSON.parse(raw);
              const rDelta = obj.delta;
              if (rDelta) {
                fullReasoning += rDelta;
                pendingReasoning += rDelta;
                scheduleFlush();
              }
              continue;
            }

            // ★ 检测 hermes.tool.process / hermes.tool.result / 命令结果 JSON
            if (options?.onToolProcess && raw.trim().startsWith("{")) {
              const obj = JSON.parse(raw);
              // tool+toolCallId+status → hermes.tool.process（运行中/完成）
              // tool+toolCallId+result（无status）→ hermes.tool.result（结果）
              // command+pattern_key → 命令扫描结果
              if ((obj.tool && obj.toolCallId && obj.status) ||
                  (obj.command && obj.pattern_key !== undefined && obj.description && obj.request_id)) {
                // ★ 先 flush 积压的内容/思考，确保工具事件排在前序内容之后
                if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                if (pendingReasoning && options?.onReasoning) { options.onReasoning(pendingReasoning); pendingReasoning = ""; }
                if (pendingDelta) { onChunk(pendingDelta); pendingDelta = ""; }
                options.onToolProcess(raw);
                continue;
              }
              if (obj.tool && obj.toolCallId && obj.result && !obj.status) {
                if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                if (pendingReasoning && options?.onReasoning) { options.onReasoning(pendingReasoning); pendingReasoning = ""; }
                if (pendingDelta) { onChunk(pendingDelta); pendingDelta = ""; }
                options.onToolProcess(JSON.stringify({ ...obj, status: "completed" }));
                continue;
              }
            }

            const chunk: HermesStreamChunk = JSON.parse(raw);
            const delta = chunk.choices?.[0]?.delta;
            if (!delta) continue;

            // 处理推理内容
            const reasoning = delta.reasoning_content || delta.thought;
            if (reasoning) {
              fullReasoning += reasoning;
              pendingReasoning += reasoning;
              scheduleFlush();
            }

            // 处理普通内容
            if (delta.content) {
              // ★ 实时过滤工具解说文字（避免流式中闪现）
              const cleaned = delta.content.replace(/^>\s*.+?正在(加载|调用工具|执行工具)\s*\*\*.+?\*\*\s*\.{3}\s*\n?/gm, "");
              if (!cleaned) continue;
              fullText += cleaned;
              pendingDelta += cleaned;
              scheduleFlush();
            }
          } catch { /* 忽略解析失败的行 */ }
          sseEventType = ""; // data 行消费后重置事件类型
        }
      }
    }
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (pendingDelta) { onChunk(pendingDelta); pendingDelta = ""; }
    if (pendingReasoning && options?.onReasoning) { options.onReasoning(pendingReasoning); pendingReasoning = ""; }
    onDone(fullText, fullReasoning);
  } catch (err) {
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (pendingDelta) { onChunk(pendingDelta); pendingDelta = ""; }
    if (pendingReasoning && options?.onReasoning) { options.onReasoning(pendingReasoning); pendingReasoning = ""; }
    if ((err as Error).name === "AbortError") { onDone(fullText, fullReasoning); return; }
    onError(err instanceof Error ? err : new Error(String(err)));
  }
}

/* ─── Local Directory (browser, 仍保留目录浏览功能) ─── */

export interface BrowseDirResult {
  current: string;
  parent: string | null;
  children: Array<{ name: string; path: string; type: "drive" | "folder"; hasChildren?: boolean }>;
}

export interface OpenDirResult {
  root: string;
  tree: import("@/data/mock").DocNode[];
}

export async function browseDirectories(path?: string): Promise<BrowseDirResult> {
  const p = path ? `/api/local/browse?path=${encodeURIComponent(path)}` : "/api/local/browse";
  return request<BrowseDirResult>(p);
}

export async function openLocalDirectory(dirPath: string): Promise<OpenDirResult> {
  return request<OpenDirResult>("/api/local/directory", {
    method: "POST",
    body: JSON.stringify({ path: dirPath }),
  });
}

export async function readLocalFile(filePath: string): Promise<{ id: string; name: string; content: string; localPath: string }> {
  return request(`/api/local/file?path=${encodeURIComponent(filePath)}`);
}

export async function saveLocalFile(filePath: string, content: string): Promise<{ ok: boolean }> {
  return request("/api/local/file", {
    method: "PUT",
    body: JSON.stringify({ path: filePath, content }),
  });
}

/* ─── Workspaces (多工作区管理) ─── */

export interface WorkspaceInfo {
  name: string;
}

export async function listWorkspaces(): Promise<{ workspaces: WorkspaceInfo[] }> {
  return request("/api/workspaces");
}

export async function createWorkspace(name: string): Promise<{ ok: boolean; name: string }> {
  return request("/api/workspaces", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function deleteWorkspace(name: string): Promise<{ ok: boolean }> {
  return request(`/api/workspaces/${encodeURIComponent(name)}`, { method: "DELETE" });
}

export async function renameWorkspace(name: string, newName: string): Promise<{ ok: boolean; name: string }> {
  return request(`/api/workspaces/${encodeURIComponent(name)}`, {
    method: "PUT",
    body: JSON.stringify({ new_name: newName }),
  });
}

export function workspaceDownloadUrl(name: string): string {
  return `${API_BASE}/api/workspaces/${encodeURIComponent(name)}/download`;
}

/* ─── Workspace 文件操作 ─── */

const DEFAULT_WS = "default";

export interface ImportDirResult {
  root: string;
  tree: import("@/data/mock").DocNode[];
  importedFrom: string;
}

export interface WorkspaceTreeResult {
  tree: import("@/data/mock").DocNode[];
}

/** 将本地目录复制到后端工作区 */
export async function importDirectory(dirPath: string, ws = DEFAULT_WS): Promise<ImportDirResult> {
  return request<ImportDirResult>("/api/workspace/import-dir", {
    method: "POST",
    body: JSON.stringify({ path: dirPath, ws }),
  });
}

/** 在工作区新建文件 */
export async function createWorkspaceFile(path: string, ws = DEFAULT_WS): Promise<import("@/data/mock").DocNode> {
  return request("/api/workspace/create-file", {
    method: "POST",
    body: JSON.stringify({ path, ws }),
  });
}

/** 在工作区新建文件夹 */
export async function createWorkspaceFolder(path: string, ws = DEFAULT_WS): Promise<import("@/data/mock").DocNode> {
  return request("/api/workspace/create-folder", {
    method: "POST",
    body: JSON.stringify({ path, ws }),
  });
}

/** 上传单个文件到工作区 */
export async function uploadToWorkspace(
  file: File,
  ws = DEFAULT_WS,
  relpath?: string,
): Promise<import("@/data/mock").DocNode> {
  const form = new FormData();
  form.append("file", file);
  form.append("ws", ws);
  if (relpath) form.append("relpath", relpath);
  const res = await fetch(`${API_BASE}/api/workspace/upload`, withUserHeaders({ method: "POST", body: form }, false));
  if (!res.ok) throw new Error("上传文件到工作区失败");
  return res.json();
}


/** 上传单个文件到工作区（带进度与取消支持） */
export function uploadToWorkspaceWithProgress(
  file: File,
  ws: string,
  relpath: string | undefined,
  opts: {
    onProgress?: (loaded: number, total: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<import("@/data/mock").DocNode> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    form.append("ws", ws);
    if (relpath) form.append("relpath", relpath);

    xhr.open("POST", `${API_BASE}/api/workspace/upload`);
    xhr.setRequestHeader("X-User-ID", getCurrentUser() || "anonymous");

    if (opts.onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) opts.onProgress!(e.loaded, e.total);
        else opts.onProgress!(0, file.size);
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("响应解析失败"));
        }
      } else {
        reject(new Error(xhr.responseText || `上传失败 (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("网络错误"));
    xhr.onabort = () => reject(new DOMException("已取消", "AbortError"));

    if (opts.signal) {
      if (opts.signal.aborted) {
        xhr.abort();
      } else {
        opts.signal.addEventListener("abort", () => xhr.abort(), { once: true });
      }
    }

    xhr.send(form);
  });
}

/** 获取工作区目录树 */
export async function fetchWorkspaceTree(ws = DEFAULT_WS): Promise<WorkspaceTreeResult> {
  return request<WorkspaceTreeResult>(`/api/workspace/tree?ws=${encodeURIComponent(ws)}`);
}

/* ─── 工作区文档搜索与上下文 ─── */

export interface WorkspaceSearchResult {
  path: string;
  name: string;
  snippets: string[];
  lineCount: number;
}

export interface WorkspaceContextFile {
  path: string;
  name: string;
  content: string;
  truncated: boolean;
  totalLines: number;
}

export async function searchWorkspace(q: string, ws = DEFAULT_WS): Promise<{ results: WorkspaceSearchResult[] }> {
  if (!q) return { results: [] };
  try {
    return request(`/api/workspace/search?q=${encodeURIComponent(q)}&ws=${encodeURIComponent(ws)}`);
  } catch {
    return { results: [] };
  }
}

export async function semanticSearchWorkspace(q: string, ws = DEFAULT_WS): Promise<{ results: WorkspaceSearchResult[] }> {
  if (!q) return { results: [] };
  try {
    return request(`/api/workspace/semantic-search?q=${encodeURIComponent(q)}&ws=${encodeURIComponent(ws)}`);
  } catch {
    // 回退到关键词搜索
    return searchWorkspace(q, ws);
  }
}

export async function fetchWorkspaceContext(ws = DEFAULT_WS): Promise<{ files: WorkspaceContextFile[]; total: number; totalChars: number }> {
  try {
    return request(`/api/workspace/context?ws=${encodeURIComponent(ws)}`);
  } catch {
    return { files: [], total: 0, totalChars: 0 };
  }
}

/** 读取工作区文件内容 */
export async function readWorkspaceFile(path: string, ws = DEFAULT_WS): Promise<{ id: string; name: string; content: string; workspacePath: string }> {
  return request(`/api/workspace/file?path=${encodeURIComponent(path)}&ws=${encodeURIComponent(ws)}`);
}

/** 保存文件到工作区 */
export async function saveWorkspaceFile(path: string, content: string, ws = DEFAULT_WS): Promise<{ ok: boolean }> {
  return request("/api/workspace/file", {
    method: "PUT",
    body: JSON.stringify({ path, content, ws }),
  });
}

/** 删除工作区中的文件或目录 */
export async function deleteWorkspaceItem(path: string, ws = DEFAULT_WS): Promise<{ ok: boolean }> {
  return request("/api/workspace/item", {
    method: "DELETE",
    body: JSON.stringify({ path, ws }),
  });
}

/** 重命名工作区文件或文件夹 */
export async function renameWorkspaceItem(oldPath: string, newName: string, ws = DEFAULT_WS): Promise<{ ok: boolean; newPath: string }> {
  return request("/api/workspace/rename", {
    method: "PUT",
    body: JSON.stringify({ oldPath, newName, ws }),
  });
}

/** 清空工作区 */
export async function clearWorkspace(ws = DEFAULT_WS): Promise<{ ok: boolean }> {
  return request(`/api/workspace/tree?ws=${encodeURIComponent(ws)}`, { method: "DELETE" });
}

/* ─── Quest 批量任务 ─── */

export interface QuestStep {
  label: string;
  state: "done" | "running" | "pending";
}

export interface QuestData {
  id: string;
  title: string;
  type: string;
  status: "running" | "review" | "done";
  progress: number;
  total: number;
  startedAt: string;
  steps: QuestStep[];
  brief?: string;
  targets?: string;
  ws?: string;
}

export async function fetchQuests(): Promise<QuestData[]> {
  try {
    return request<QuestData[]>("/api/quests");
  } catch {
    return [];
  }
}

export async function createQuest(data: { type: string; brief: string; targets: string; ws?: string }): Promise<QuestData> {
  return request<QuestData>("/api/quests", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function fetchQuest(questId: string): Promise<QuestData> {
  return request<QuestData>(`/api/quests/${encodeURIComponent(questId)}`);
}

export async function approveQuest(questId: string): Promise<QuestData> {
  return request<QuestData>(`/api/quests/${encodeURIComponent(questId)}/approve`, { method: "PUT" });
}

export async function deleteQuest(questId: string): Promise<{ ok: boolean }> {
  return request(`/api/quests/${encodeURIComponent(questId)}`, { method: "DELETE" });
}

/* ─── OnlyOffice 文档编辑 ─── */

export interface OnlyOfficeConfig {
  documentServerUrl: string;
  config: Record<string, unknown>;
}

/** 获取 OnlyOffice 编辑器初始化配置 */
export async function fetchOnlyOfficeConfig(
  path: string,
  ws = DEFAULT_WS,
  mode: "edit" | "view" = "edit",
): Promise<OnlyOfficeConfig> {
  return request<OnlyOfficeConfig>(
    `/api/onlyoffice/config?path=${encodeURIComponent(path)}&ws=${encodeURIComponent(ws)}&mode=${mode}`,
  );
}

/* ─── 微信消息同步 API ─── */

export interface WechatSyncMessage {
  id: string | number;
  role: string;
  content: string;
  tool_calls?: unknown;
  tool_name?: string;
  timestamp?: number;
  ts_num?: number;  // 后端返回的数字时间戳（秒级），用于增量同步
  session_id: string;
  source: string;
}

export interface WechatSyncResult {
  sessions: HermesSession[];
  messages: WechatSyncMessage[];
  weixin_connected: boolean;
  has_more: boolean;
}

/** 从 Hermes Dashboard 拉取 weixin 会话的最新消息 */
export async function wechatSyncMessages(since = 0, limit = 50): Promise<WechatSyncResult> {
  try {
    const params = new URLSearchParams();
    if (since > 0) params.set("since", String(since));
    params.set("limit", String(limit));
    return request(`/api/wechat/sync-messages?${params}`);
  } catch {
    return { sessions: [], messages: [], weixin_connected: false, has_more: false };
  }
}

/** 通过 Hermes Agent 发送聊天消息（非流式），AI 回复推送到微信 */
export async function wechatChatToWeixin(params: {
  message: string;
  session_id?: string;
  conversation?: string;
  channel_id?: string;
}): Promise<{ ok: boolean; reply: string; session_id: string; pushed_to_weixin: boolean; push_note: string; error?: string }> {
  return request("/api/wechat/chat-to-weixin", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

/** 通过 Hermes Agent 发送聊天消息（流式），返回 SSE Response */
export function wechatChatToWeixinStream(params: {
  message: string;
  session_id?: string;
  conversation?: string;
  channel_id?: string;
}): Promise<Response> {
  return fetch("/api/wechat/chat-to-weixin/stream", withUserHeaders({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  }));
}

/* ─── 用户认证 ─── */

export async function login(username: string): Promise<{ ok: boolean; username: string }> {
  const res = await fetch("/api/auth/login", withUserHeaders({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username }),
  }, false));
  if (!res.ok) throw new Error("登录失败");
  return res.json();
}

export async function me(): Promise<{ username: string }> {
  return request("/api/auth/me");
}

/** @deprecated 使用 wechatLoginStart 替代 */
export async function fetchWechatQrcode(): Promise<{ qrcode?: string; qrcode_img_content?: string; error?: string }> {
  const data = await wechatLoginStart();
  return { qrcode: data.qrcode_url, qrcode_img_content: data.qrcode_base64 };
}

/** @deprecated 使用 wechatLoginStatus 替代 */
export async function fetchQrcodeStatus(qrcode: string): Promise<{ status?: string; error?: string }> {
  // 旧接口已删除，应通过 session_id 查询
  return { status: "expired" };
}

// ══════════════════════════════════════════════
//  微信扫码登录 API（新统一接口）
// ══════════════════════════════════════════════

/** 微信连接健康检查（转发 Hermes GET /api/wechat/health） */
export async function wechatHealth(): Promise<{
  ok: boolean;
  connected: boolean;
  account_id: string;
  base_url: string;
  error?: string;
}> {
  try {
    return request("/api/wechat/health");
  } catch {
    return { ok: false, connected: false, account_id: "", base_url: "", error: "请求失败" };
  }
}

/** 发起微信扫码登录 */
export async function wechatLoginStart(): Promise<{
  session_id: string;
  qrcode_url: string;
  qrcode_base64?: string;
  qrcode?: string;
  expires_in?: number;
}> {
  const res = await fetch("/api/wechat/login/start", withUserHeaders({ method: "POST" }, false));
  if (!res.ok) throw new Error("发起扫码登录失败");
  return res.json();
}

/** 短轮询登录状态 */
export async function wechatLoginStatus(sessionId: string): Promise<{
  status: "waiting" | "scaned" | "confirmed" | "expired";
  account_id?: string;
  nickname?: string;
}> {
  const res = await fetch(`/api/wechat/login/status?session_id=${encodeURIComponent(sessionId)}`, withUserHeaders());
  if (!res.ok) throw new Error("查询登录状态失败");
  const data = await res.json();
  // Hermes 返回 "pending" 映射为前端的 "waiting"
  if (data.status === "pending") data.status = "waiting";
  return data;
}

/** SSE 流式状态 URL */
export function wechatLoginSSEUrl(sessionId: string, userId?: string): string {
  let url = `/api/wechat/login/status/sse?session_id=${encodeURIComponent(sessionId)}`;
  if (userId) url += `&user_id=${encodeURIComponent(userId)}`;
  return url;
}

/** 取消登录会话 */
export async function wechatLoginCancel(sessionId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/wechat/login/session?session_id=${encodeURIComponent(sessionId)}`, withUserHeaders({ method: "DELETE" }));
  if (!res.ok) throw new Error("取消登录失败");
  return res.json();
}

/** 删除指定微信账号（彻底退出，需重新扫码登录） */
export async function wechatDeleteAccount(accountId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/wechat/accounts/${encodeURIComponent(accountId)}`, withUserHeaders({ method: "DELETE" }));
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || (body as any).detail || `删除失败 (${res.status})`);
  }
  return res.json();
}

/** 断开微信连接（保留凭证，重启 Gateway 或重新扫码可直接重连） */
export async function wechatLogoutAccount(accountId: string): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`/api/wechat/accounts/${encodeURIComponent(accountId)}/logout`, withUserHeaders({ method: "POST" }));
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || (body as any).detail || `断开失败 (${res.status})`);
  }
  return res.json();
}

// ══════════════════════════════════════════════
//  Admin 微信绑定管理
// ══════════════════════════════════════════════

export interface WeixinBinding {
  user_id: string;
  bound: boolean;
  bot_id: string;
  wx_user_id: string;
  base_url: string;
  poll_running: boolean;
  is_orphan?: boolean;     // state 文件存在但 hermes profile 不存在
  has_profile?: boolean;   // hermes profile list 中存在
}

export async function adminListWeixinBindings(): Promise<{ bindings: WeixinBinding[]; wsl_accounts: any[]; hermes_profiles?: string[] }> {
  const res = await fetch("/api/admin/weixin-bindings", withUserHeaders());
  if (!res.ok) throw new Error("获取微信绑定列表失败");
  return res.json();
}

export async function adminCleanupWeixinUser(targetUser: string): Promise<{ ok: boolean; message: string; user_id: string; deleted_files: string[]; profile: string }> {
  const res = await fetch(`/api/admin/cleanup-weixin/${encodeURIComponent(targetUser)}`, withUserHeaders({ method: "POST" }));
  if (!res.ok) throw new Error("清理用户微信绑定失败");
  return res.json();
}

export async function adminDeleteUser(targetUser: string): Promise<{ ok: boolean; message: string; user_id: string; deleted_files: string[]; profile_deleted: boolean }> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(targetUser)}`, withUserHeaders({ method: "DELETE" }));
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(txt || "删除用户失败");
  }
  return res.json();
}

export async function adminCleanupAllWeixin(): Promise<{ ok: boolean; message: string; cleaned_users: string[] }> {
  const res = await fetch("/api/admin/cleanup-weixin-all", withUserHeaders({ method: "POST" }));
  if (!res.ok) throw new Error("清理所有微信绑定失败");
  return res.json();
}

/** 强制停止残留的 hermes gateway setup 进程 */
export async function forceStopWechatSetup(): Promise<{ ok: boolean; killed: boolean; message: string }> {
  const res = await fetch("/api/wechat/setup/force-stop", withUserHeaders({ method: "POST" }));
  if (!res.ok) throw new Error("强制停止 setup 进程失败");
  return res.json();
}

/* ─── 自定义模型 ─── */

/** 测试自定义模型连接 — POST /api/hermes/custom-model/test */
export async function testCustomModel(apiBase: string, apiKey: string): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  return request("/api/hermes/custom-model/test", {
    method: "POST",
    body: JSON.stringify({ apiBase, apiKey }),
  });
}
