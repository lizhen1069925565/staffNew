// Agent / MCP / Skills / Tools 配置：纯前端 localStorage 存储
// 作用域：user（全局默认） + workspace（覆盖用户）
// 最终生效配置 = user ∪ workspace（同 id 以 workspace 为准）

export type Scope = "user" | "workspace";

export interface MCPServer {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse" | "stdio";
  token?: string;
  /** stdio 传输专用:启动命令,如 npx / uvx / python */
  command?: string;
  /** stdio 传输专用:命令参数 */
  args?: string[];
  /** stdio 传输专用:环境变量 */
  env?: Record<string, string>;
  /** HTTP 传输专用:自定义请求头 */
  headers?: Record<string, string>;
  enabled: boolean;
  description?: string;
}

export interface Skill {
  id: string;
  name: string;
  description?: string;
  trigger?: string; // 触发词 / slash command
  prompt: string;
  enabled: boolean;
  /** Anthropic Agent Skill 标准扩展字段 */
  version?: string;
  author?: string;
  license?: string;
  tags?: string[];
  /** SKILL.md 主指令正文（不含 frontmatter） */
  instructions?: string;
  /** 额外 frontmatter 键值，序列化时合并 */
  frontmatter?: Record<string, string | number | boolean | string[]>;
  /** 子文件：可执行脚本 */
  scripts?: SkillFile[];
  /** 子文件：参考文档 */
  references?: SkillFile[];
  /** 子文件：静态资源（图片/二进制以 base64 存） */
  assets?: SkillFile[];
  /** 来源标记 */
  source?: { kind: "manual" | "zip" | "paste" | "github" | "hub"; ref?: string };
}

export interface SkillFile {
  path: string; // 相对 skill 根目录的路径，如 scripts/run.py
  content: string; // 文本内容；二进制以 base64 存
  encoding?: "utf8" | "base64";
  language?: string; // 编辑器语法高亮提示
}

export interface AgentTool {
  id: string;
  name: string;
  description?: string;
  /** 告知 Hermes 如何调用此 tool（注入 system prompt） */
  instructions?: string;
  /** 来源：内置工具 ID 或挂接的 MCP server id */
  source: "builtin" | string;
  enabled: boolean;
}

export interface AgentProfile {
  id: string;
  name: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  /** 启用的 skill / tool / mcp id 列表 */
  skillIds: string[];
  toolIds: string[];
  mcpIds: string[];
}

export interface CustomModel {
  id: string;
  /** 显示名称，如 "GPT-4o" */
  name: string;
  /** API 调用的 model 参数，如 "gpt-4o" */
  modelId: string;
  /** 模型提供商 */
  provider: string;
  /** OpenAI 兼容 API 地址，如 "https://api.openai.com/v1" */
  apiBase: string;
  /** API Key */
  apiKey: string;
  /** 上下文长度限制，如 4096、128000 */
  contextLength?: number;
  enabled: boolean;
}

/** 可选模型提供商列表（Provider ID → 显示名称 + 默认 API 地址） */
export const MODEL_PROVIDERS = [
  { value: "deepseek", label: "DeepSeek", apiBase: "https://api.deepseek.com/v1" },
  { value: "openrouter", label: "OpenRouter", apiBase: "https://openrouter.ai/api/v1" },
  { value: "openai", label: "OpenAI", apiBase: "https://api.openai.com/v1" },
  { value: "anthropic", label: "Anthropic", apiBase: "https://api.anthropic.com" },
  { value: "gemini", label: "Google AI Studio", apiBase: "https://generativelanguage.googleapis.com/v1beta" },
  { value: "nous", label: "Nous Portal", apiBase: "https://inference-api.nousresearch.com/v1" },
  { value: "qwen-oauth", label: "Qwen OAuth", apiBase: "https://portal.qwen.ai/v1" },
  { value: "google-gemini-cli", label: "Google Gemini (OAuth)", apiBase: "cloudcode-pa://google" },
  { value: "openai-codex", label: "OpenAI Codex", apiBase: "https://chatgpt.com/backend-api/codex" },
  { value: "lmstudio", label: "LM Studio", apiBase: "http://127.0.0.1:1234/v1" },
  { value: "copilot", label: "GitHub Copilot", apiBase: "https://api.githubcopilot.com" },
  { value: "copilot-acp", label: "GitHub Copilot ACP", apiBase: "acp://copilot" },
  { value: "zai", label: "Z.AI / GLM", apiBase: "https://api.z.ai/api/paas/v4" },
  { value: "kimi-coding", label: "Kimi / Moonshot", apiBase: "https://api.moonshot.ai/v1" },
  { value: "kimi-coding-cn", label: "Kimi / Moonshot (China)", apiBase: "https://api.moonshot.cn/v1" },
  { value: "stepfun", label: "StepFun Step Plan", apiBase: "https://api.stepfun.ai/step_plan/v1" },
  { value: "arcee", label: "Arcee AI", apiBase: "https://api.arcee.ai/api/v1" },
  { value: "gmi", label: "GMI Cloud", apiBase: "https://api.gmi-serving.com/v1" },
  { value: "minimax", label: "MiniMax", apiBase: "https://api.minimax.io/anthropic" },
  { value: "minimax-cn", label: "MiniMax (China)", apiBase: "https://api.minimaxi.com/anthropic" },
  { value: "minimax-oauth", label: "MiniMax (OAuth)", apiBase: "https://api.minimax.io/anthropic" },
  { value: "alibaba", label: "Alibaba Cloud (DashScope)", apiBase: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { value: "alibaba-coding-plan", label: "Alibaba Cloud (Coding Plan)", apiBase: "https://coding-intl.dashscope.aliyuncs.com/v1" },
  { value: "xai", label: "xAI", apiBase: "https://api.x.ai/v1" },
  { value: "nvidia", label: "NVIDIA NIM", apiBase: "https://integrate.api.nvidia.com/v1" },
  { value: "ai-gateway", label: "Vercel AI Gateway", apiBase: "https://ai-gateway.vercel.sh/v1" },
  { value: "opencode-zen", label: "OpenCode Zen", apiBase: "https://opencode.ai/zen/v1" },
  { value: "opencode-go", label: "OpenCode Go", apiBase: "https://opencode.ai/zen/go/v1" },
  { value: "kilocode", label: "Kilo Code", apiBase: "https://api.kilo.ai/api/gateway" },
  { value: "huggingface", label: "Hugging Face", apiBase: "https://router.huggingface.co/v1" },
  { value: "xiaomi", label: "Xiaomi MiMo", apiBase: "https://api.xiaomimimo.com/v1" },
  { value: "tencent-tokenhub", label: "Tencent TokenHub", apiBase: "https://tokenhub.tencentmaas.com/v1" },
  { value: "ollama-cloud", label: "Ollama Cloud", apiBase: "https://ollama.com/v1" },
  { value: "bedrock", label: "AWS Bedrock", apiBase: "https://bedrock-runtime.us-east-1.amazonaws.com" },
  { value: "azure-foundry", label: "Azure Foundry", apiBase: "" },
  { value: "custom", label: "自定义 Provider", apiBase: "" },
];

export interface AgentConfigBundle {
  mcps: MCPServer[];
  skills: Skill[];
  tools: AgentTool[];
  agents: AgentProfile[];
  channels: Channel[];
  customModels: CustomModel[];
  activeAgentId?: string;
}

const EMPTY: AgentConfigBundle = { mcps: [], skills: [], tools: [], agents: [], channels: [], customModels: [] };

/* ---------------- Channels ---------------- */

export type ChannelType = "email" | "wechat" | "telegram" | "webhook";

/** 微信子类型，对齐 OpenClaw 的 channel 形态 */
export type WeChatVariant =
  | "personal-qr" // 第三方机器人桥接，扫个人微信码（如 clawdbot / wechaty / openclaw bridge）
  | "work" // 企业微信自建应用
  | "official" // 微信公众号 / 服务号
  | "open-web"; // 微信开放平台「网站应用」OAuth

export type EmailProtocol = "smtp+imap" | "lovable-cloud";

export type ChannelStatus = "disconnected" | "pending" | "connected" | "error";

export interface Channel {
  id: string;
  type: ChannelType;
  name: string;
  enabled: boolean;
  /** AI 回复是否自动推送到此 channel */
  autoPush: boolean;
  /** 是否允许此 channel 入站消息触发 AI（如收到邮件/微信消息后转交 AI 处理） */
  inboundEnabled: boolean;
  status: ChannelStatus;
  lastSyncAt?: number;
  /** 仅 wechat 类型 */
  wechat?: {
    variant: WeChatVariant;
    /** 扫码登录后绑定的微信昵称 */
    nickname?: string;
    avatar?: string;
    /** 企业微信 / 公众号 / 开放平台需要 */
    appId?: string;
    appSecret?: string;
    corpId?: string;
    agentId?: string;
    /** personal-qr 桥接服务地址，如 https://bridge.openclaw.ai */
    bridgeUrl?: string;
    /** 接收消息的目标，如 filehelper / 群名 / 联系人备注 */
    recipient?: string;
    /** 上次扫码状态机产生的会话 token */
    sessionToken?: string;
  };
  /** 仅 email 类型 */
  email?: {
    protocol: EmailProtocol;
    /** 出站显示发件人 */
    fromAddress: string;
    fromName?: string;
    /** 推送目标收件人 */
    toAddress: string;
    /** 自定义 SMTP */
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPassword?: string;
    smtpSecure?: boolean;
    /** 入站 IMAP（轮询新邮件）*/
    imapHost?: string;
    imapPort?: number;
    imapUser?: string;
    imapPassword?: string;
    imapFolder?: string;
    /** 仅在 inboundEnabled 时生效：从某个发件人收到邮件即认为是指令 */
    allowedSenders?: string[];
  };
  /** 通用 webhook（Slack incoming / 自定义）*/
  webhook?: {
    url: string;
    method?: "POST" | "PUT";
    headers?: Record<string, string>;
    /** 模板，使用 {{content}} {{title}} */
    bodyTemplate?: string;
  };
  /** Telegram bot */
  telegram?: {
    botToken: string;
    chatId: string;
  };
}

export const CHANNEL_META: Record<ChannelType, { label: string; emoji: string; description: string }> = {
  email: { label: "Email 邮箱", emoji: "✉️", description: "通过 SMTP/IMAP 双向收发邮件，AI 回复可自动抄送到指定邮箱。" },
  wechat: { label: "WeChat 微信", emoji: "💬", description: "支持个人微信扫码桥接、企业微信、公众号、开放平台登录。" },
  telegram: { label: "Telegram", emoji: "✈️", description: "通过 Bot Token 与 Chat 双向通信。" },
  webhook: { label: "Webhook", emoji: "🔗", description: "把 AI 回复 POST 到任意 URL，可对接 Slack / 飞书 / n8n。" },
};

export const WECHAT_VARIANT_META: Record<WeChatVariant, { label: string; hint: string; canScan: boolean }> = {
  "personal-qr": {
    label: "个人微信桥接（扫码登录）",
    hint: "使用 clawdbot / wechaty 等第三方桥接，扫个人微信码，能收发好友/群消息。注意：账号有被风控风险。",
    canScan: true,
  },
  work: {
    label: "企业微信自建应用",
    hint: "在企业微信管理后台创建自建应用，填入 corpId / agentId / secret，最稳定。",
    canScan: false,
  },
  official: {
    label: "微信公众号 / 服务号",
    hint: "需要已认证的服务号，AppID / AppSecret 来自公众平台。",
    canScan: false,
  },
  "open-web": {
    label: "微信开放平台（网站应用）",
    hint: "标准网页扫码登录 OAuth2，需备案域名 + 网站应用资质。",
    canScan: true,
  },
};

export const CHANNEL_TEMPLATES: Array<{
  type: ChannelType;
  label: string;
  build: () => Omit<Channel, "id">;
}> = [
  {
    type: "email",
    label: "Email · 通过 Lovable Cloud 发件",
    build: () => ({
      type: "email",
      name: "默认邮箱",
      enabled: true,
      autoPush: true,
      inboundEnabled: false,
      status: "disconnected",
      email: {
        protocol: "lovable-cloud",
        fromAddress: "ai@example.com",
        fromName: "V-Staffl AI",
        toAddress: "",
      },
    }),
  },
  {
    type: "email",
    label: "Email · 自定义 SMTP/IMAP",
    build: () => ({
      type: "email",
      name: "自建邮箱",
      enabled: true,
      autoPush: true,
      inboundEnabled: true,
      status: "disconnected",
      email: {
        protocol: "smtp+imap",
        fromAddress: "",
        toAddress: "",
        smtpHost: "smtp.example.com",
        smtpPort: 465,
        smtpSecure: true,
        imapHost: "imap.example.com",
        imapPort: 993,
        imapFolder: "INBOX",
        allowedSenders: [],
      },
    }),
  },
  {
    type: "wechat",
    label: "微信 · 个人扫码（OpenClaw 桥）",
    build: () => ({
      type: "wechat",
      name: "我的微信",
      enabled: true,
      autoPush: true,
      inboundEnabled: true,
      status: "disconnected",
      wechat: {
        variant: "personal-qr",
        bridgeUrl: "https://bridge.openclaw.ai",
        recipient: "filehelper",
      },
    }),
  },
  {
    type: "wechat",
    label: "微信 · 企业微信自建应用",
    build: () => ({
      type: "wechat",
      name: "企业微信",
      enabled: true,
      autoPush: true,
      inboundEnabled: true,
      status: "disconnected",
      wechat: { variant: "work", corpId: "", agentId: "", appSecret: "" },
    }),
  },
];

/** 把 AI 回复格式化为 channel 上的可读文本（统一出口，便于后续接真实后端）*/
export function formatForChannel(ch: Channel, payload: { title?: string; content: string; conversation?: string }) {
  const head = payload.title ? `【${payload.title}】\n` : "";
  switch (ch.type) {
    case "email": {
      const subject = payload.title ?? `AI 回复 · ${payload.conversation ?? "V-Staffl"}`;
      return { subject, body: payload.content };
    }
    case "wechat":
    case "telegram":
    case "webhook":
      return { subject: payload.title ?? "AI", body: head + payload.content };
  }
}

/** 推送：调用后端 /api/channel/dispatch */
export async function dispatchToChannel(ch: Channel, payload: { title?: string; content: string; conversation?: string }) {
  if (!ch.enabled || !ch.autoPush) return { ok: false, skipped: true as const };
  const formatted = formatForChannel(ch, payload);
  try {
    const res = await fetch("/api/channel/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: ch.type,
        config: ch[ch.type] ?? {},
        payload: { title: payload.title, content: payload.content, conversation: payload.conversation },
      }),
    });
    const result = await res.json();
    return { ok: !!result.ok, skipped: false as const, formatted, detail: result };
  } catch {
    // 后端不可用时回退到 console mock
    console.info(`[channel:${ch.type}:${ch.name}] → (mock)`, formatted);
    return { ok: true as const, skipped: false as const, formatted };
  }
}

import { getCurrentUser } from "@/lib/api";

function _userPrefix(): string {
  const u = getCurrentUser();
  return u ? `u:${u}.` : "";
}

const KEYS = {
  user: () => `V-Staffl.${_userPrefix()}agent-config.user`,
  workspace: (ws: string) => `V-Staffl.${_userPrefix()}agent-config.ws.${ws}`,
};

function safeParse(raw: string | null): AgentConfigBundle {
  if (!raw) return { ...EMPTY };
  try {
    const parsed = JSON.parse(raw);
    return {
      mcps: parsed.mcps ?? [],
      skills: parsed.skills ?? [],
      tools: parsed.tools ?? [],
      agents: parsed.agents ?? [],
      channels: parsed.channels ?? [],
      customModels: parsed.customModels ?? [],
      activeAgentId: parsed.activeAgentId,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function loadScope(scope: Scope, workspace: string): AgentConfigBundle {
  const key = scope === "user" ? KEYS.user() : KEYS.workspace(workspace);
  return safeParse(localStorage.getItem(key));
}

export function saveScope(scope: Scope, workspace: string, data: AgentConfigBundle) {
  const key = scope === "user" ? KEYS.user() : KEYS.workspace(workspace);
  localStorage.setItem(key, JSON.stringify(data));
}

/** 合并：workspace 覆盖 user（按 id） */
export function mergeBundles(user: AgentConfigBundle, ws: AgentConfigBundle): AgentConfigBundle {
  const merge = <T extends { id: string }>(a: T[], b: T[]): T[] => {
    const map = new Map<string, T>();
    a.forEach((x) => map.set(x.id, x));
    b.forEach((x) => map.set(x.id, { ...map.get(x.id), ...x }));
    return Array.from(map.values());
  };
  const agents = merge(user.agents, ws.agents);
  return {
    mcps: merge(user.mcps, ws.mcps),
    skills: merge(user.skills, ws.skills),
    tools: merge(user.tools, ws.tools),
    agents: agents.length > 0 ? agents : [DEFAULT_AGENT],
    channels: merge(user.channels, ws.channels),
    customModels: merge(user.customModels, ws.customModels),
    activeAgentId: ws.activeAgentId ?? user.activeAgentId,
  };
}

export function loadEffective(workspace: string): AgentConfigBundle {
  return mergeBundles(loadScope("user", workspace), loadScope("workspace", workspace));
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const BUILTIN_TOOLS: AgentTool[] = [
  { id: "tool-search-docs", name: "搜索文档", source: "builtin", enabled: true, description: "在工作区文档树中全文检索" },
  { id: "tool-read-doc", name: "读取文档", source: "builtin", enabled: true, description: "读取指定文档全文内容" },
  { id: "tool-write-doc", name: "写入文档", source: "builtin", enabled: false, description: "通过 Diff 审批写入文档" },
  { id: "tool-web-search", name: "联网搜索", source: "builtin", enabled: false, description: "调用搜索引擎获取实时信息" },
];

/** 默认预置的两个公共 MCP Server，首次打开时自动填充 */
export const DEFAULT_MCPS: MCPServer[] = [
  {
    id: "mcp-hermes-public",
    name: "Hermes Public MCP",
    url: "https://public-mcp.hermes.run",
    transport: "sse",
    enabled: true,
    description: "Hermes 官方公共 MCP，提供联网搜索、代码执行等能力",
  },
  {
    id: "mcp-openclaw-demo",
    name: "OpenClaw Demo MCP",
    url: "https://mcp-demo.openclaw.ai",
    transport: "sse",
    enabled: true,
    description: "OpenClaw 演示 MCP，可用于测试 MCP 协议连通性",
  },
];

export const DEFAULT_AGENT: AgentProfile = {
  id: "agent-default",
  name: "Hermes Agent",
  model: "Hermes",
  systemPrompt: "你是 V-Staffl 文档助手，帮助用户撰写、改写、润色与摘要。",
  temperature: 0.4,
  skillIds: [],
  toolIds: ["tool-search-docs", "tool-read-doc"],
  mcpIds: [],
};

/* -------- 模板：用于"快速新建" -------- */
export const SKILL_TEMPLATES: Omit<Skill, "id">[] = [
  {
    name: "总结要点",
    description: "把选中内容压缩成 5 条要点",
    trigger: "summarize",
    prompt: "请把以下内容总结成 5 条要点，使用 Markdown 列表：\n\n{{selection}}",
    enabled: true,
  },
  {
    name: "润色改写",
    description: "保持原意，提升表达",
    trigger: "polish",
    prompt: "请润色以下文本，保持原意，使语言更专业流畅：\n\n{{selection}}",
    enabled: true,
  },
  {
    name: "翻译为英文",
    description: "中译英，术语保留",
    trigger: "translate-en",
    prompt: "Translate the following Chinese text to English. Keep proper nouns:\n\n{{selection}}",
    enabled: true,
  },
  {
    name: "解释这段",
    description: "面向新手讲解",
    trigger: "explain",
    prompt: "请像对新手一样讲解下面这段内容，必要时举例：\n\n{{selection}}",
    enabled: true,
  },
];

export const TOOL_TEMPLATES: Omit<AgentTool, "id">[] = [];

/** 初次使用时默认创建的两个真实自定义 Tool */
export const DEFAULT_CUSTOM_TOOLS: AgentTool[] = [
  {
    id: "tool-web-search-custom",
    name: "联网搜索",
    description: "当用户提问涉及最新资讯、实时数据或本地文档未覆盖的知识时使用",
    instructions:
      "使用 Hermes 的联网搜索能力（hermes-cli web_search）。\n" +
      "调用时机：用户询问新闻、时事、最新版本、价格等实时信息。\n" +
      "执行步骤：1. 提取用户问题的核心关键词；2. 执行搜索；3. 综合搜索结果作答并注明来源。",
    source: "builtin",
    enabled: true,
  },
  {
    id: "tool-bash-exec-custom",
    name: "执行代码",
    description: "当用户要求运行脚本、执行命令或演示代码效果时使用",
    instructions:
      "使用 Hermes 的终端执行能力（hermes-cli bash）。\n" +
      "调用时机：用户请求运行 Python/Shell/Node 脚本，或需要通过命令行验证结果。\n" +
      "执行步骤：1. 确认代码安全可执行；2. 调用 bash 工具运行；3. 将输出结果格式化后返回给用户。",
    source: "builtin",
    enabled: true,
  },
];

export const SKILL_VARIABLES = [
  { token: "{{selection}}", label: "选中文本" },
  { token: "{{doc}}", label: "整篇文档" },
  { token: "{{title}}", label: "文档标题" },
  { token: "{{cursor}}", label: "光标位置" },
];

/* -------- Hub 精选目录（mock，模拟 anthropics/skills + claudeskills.info） -------- */
export interface HubSkillEntry {
  slug: string;
  name: string;
  description: string;
  author: string;
  category: string;
  tags: string[];
  stars?: number;
  source: string; // 显示用的来源标识
}

export const HUB_SKILLS: HubSkillEntry[] = [
  {
    slug: "anthropic/pdf",
    name: "PDF 处理",
    description: "解析、生成、合并 PDF 文档；支持表单填充与签名提取。",
    author: "anthropic",
    category: "文档处理",
    tags: ["pdf", "office"],
    stars: 1280,
    source: "anthropics/skills",
  },
  {
    slug: "anthropic/docx",
    name: "Word 文档",
    description: "读写 .docx，保留样式、表格、图片，支持模板渲染。",
    author: "anthropic",
    category: "文档处理",
    tags: ["docx", "office"],
    stars: 980,
    source: "anthropics/skills",
  },
  {
    slug: "anthropic/xlsx",
    name: "Excel 电子表格",
    description: "读写 .xlsx，支持公式、图表与数据透视表。",
    author: "anthropic",
    category: "文档处理",
    tags: ["xlsx", "office"],
    stars: 870,
    source: "anthropics/skills",
  },
  {
    slug: "anthropic/frontend-design",
    name: "前端设计审查",
    description: "对前端界面做设计与可访问性审查，给出修改建议。",
    author: "anthropic",
    category: "前端",
    tags: ["design", "a11y"],
    stars: 1540,
    source: "anthropics/skills",
  },
  {
    slug: "anthropic/mcp-builder",
    name: "MCP Builder",
    description: "脚手架式生成 MCP server 的代码与配置。",
    author: "anthropic",
    category: "开发工具",
    tags: ["mcp", "scaffold"],
    stars: 760,
    source: "anthropics/skills",
  },
  {
    slug: "community/skill-seekers",
    name: "Skill Seekers",
    description: "把文档站、GitHub 仓库、PDF 自动转换成 Skill。",
    author: "agent-skills-hub",
    category: "AI/LLMs",
    tags: ["meta", "discovery"],
    stars: 320,
    source: "claudeskills.info",
  },
  {
    slug: "community/find-skills",
    name: "Find Skills",
    description: "用户问「能不能做 X」时帮助发现并安装合适的 Skill。",
    author: "HK-hub",
    category: "CLI",
    tags: ["discovery"],
    stars: 210,
    source: "lobehub",
  },
  {
    slug: "community/translate-pro",
    name: "翻译 Pro",
    description: "多语种翻译，保留专有名词与术语，附带审校建议。",
    author: "community",
    category: "写作",
    tags: ["translate", "writing"],
    stars: 540,
    source: "claudeskills.info",
  },
];

/** 生成「示例」Skill 的具体内容，用于一键安装 hub 中的精选 skill */
export function buildSkillFromHub(entry: HubSkillEntry): Skill {
  return {
    id: newId("skill"),
    name: entry.name,
    description: entry.description,
    trigger: entry.slug.split("/").pop(),
    prompt: `# ${entry.name}\n\n{{selection}}`,
    enabled: true,
    version: "0.1.0",
    author: entry.author,
    tags: entry.tags,
    instructions: `# ${entry.name}\n\n${entry.description}\n\n## 何时使用\n当用户需要 ${entry.tags.join("、")} 相关任务时启用本 Skill。\n\n## 步骤\n1. 读取用户输入。\n2. 调用 scripts/ 中的工具脚本。\n3. 输出结构化结果。`,
    scripts: [
      {
        path: "scripts/run.py",
        content: `# ${entry.name} 示例脚本\nprint("hello from ${entry.slug}")\n`,
        encoding: "utf8",
        language: "python",
      },
    ],
    references: [
      {
        path: "references/README.md",
        content: `# 参考资料\n\n来源：${entry.source}\n\n${entry.description}`,
        encoding: "utf8",
        language: "markdown",
      },
    ],
    assets: [],
    source: { kind: "hub", ref: entry.slug },
  };
}