/**
 * 深度研究演示数据 —— 按 sse_protocol 文档定义的事件类型,
 * 模拟一段完整的研究流程,逐条投递给事件回调,无需真实后端。
 */

export interface DemoEvent {
  /** 距上一事件的延迟 (ms) */
  delay: number;
  /** 与 deepResearchStream 的 onEvent 入参一致:{ type, content } */
  type: string;
  content: unknown;
}

const planSubtasks = (states: Array<"pending" | "in_progress" | "done">) => [
  {
    index: 0,
    name: "梳理核心概念与术语",
    description: "搜集领域基础定义、关键术语与发展脉络",
    state: states[0],
    expected_outcome: "形成 5-10 条核心事实",
    outcome: states[0] === "done" ? "已收集 8 条核心事实" : undefined,
  },
  {
    index: 1,
    name: "调研代表性方案与厂商",
    description: "对比国内外主流方案的架构、定价与适用场景",
    state: states[1],
    expected_outcome: "至少 6 个对比维度",
    outcome: states[1] === "done" ? "完成 7 维度对比表" : undefined,
  },
  {
    index: 2,
    name: "汇总技术风险与未来趋势",
    description: "结合最新论文/财报/分析师观点,提炼趋势判断",
    state: states[2],
    expected_outcome: "3-5 条风险 + 3 条趋势",
    outcome: states[2] === "done" ? "已总结 4 风险 / 3 趋势" : undefined,
  },
];

const reportChunks = [
  "# 深度研究报告:多模态大模型 2025 年度综述\n\n",
  "## 一、引言\n\n",
  "过去十二个月,多模态大模型(Multimodal LLM, MLLM)从「文本 + 图像」的双模态阶段,迅速演化为覆盖**文本、图像、音频、视频与 3D 几何**的统一表征模型。",
  "本报告以 2024Q4 至 2025Q2 的代表性工作为对象,结合公开论文、厂商发布与市场数据,梳理技术现状、产业格局与未来趋势[^1][^2]。\n\n",
  "## 二、技术现状\n\n",
  "### 2.1 统一架构的收敛\n\n",
  "Gemini 2.5、GPT-5 与 Claude 4 均采用「单塔 + 任务路由」的统一编码-解码结构,",
  "通过共享的 token 化空间消除模态间的胶水层[^3]。相较 2023 年的 Q-Former / Cross-Attn 桥接方案,统一架构在跨模态推理基准上平均提升 **18.7%**。\n\n",
  "### 2.2 长上下文与流式输入\n\n",
  "主流模型的上下文窗口已从 128K 普及至 **1M ~ 10M tokens**,",
  "这使得「整本书 + 整段视频」级别的输入成为可能,显著降低了 RAG 系统在长文档场景下的工程复杂度[^4]。\n\n",
  "## 三、产业格局\n\n",
  "| 厂商 | 旗舰模型 | 上下文 | 定价 (输入/输出, $/M) |\n",
  "|------|---------|--------|----------------------|\n",
  "| OpenAI | GPT-5 | 1M | 5.0 / 15.0 |\n",
  "| Google | Gemini 2.5 Pro | 2M | 3.5 / 10.5 |\n",
  "| Anthropic | Claude 4 Opus | 500K | 8.0 / 24.0 |\n\n",
  "## 四、风险与趋势\n\n",
  "1. **算力壁垒**:头部厂商单次训练成本已突破 **$2 亿**,中小机构追赶难度加大[^5]。\n",
  "2. **数据稀缺**:高质量多模态对齐语料即将耗尽,合成数据成为新焦点。\n",
  "3. **监管收紧**:欧盟 AI Act 与中国《生成式人工智能服务管理办法》对模型透明度提出新要求。\n\n",
  "## 五、结论\n\n",
  "未来 12 个月,多模态大模型将沿三条主轴演进:**统一表征**、**超长上下文**、**端侧蒸馏**。",
  "建议团队在产品中优先布局「文档 + 视频」混合场景,以充分发挥 1M+ 上下文窗口的差异化优势。\n",
];

export function buildDeepResearchDemoScript(query: string): DemoEvent[] {
  const events: DemoEvent[] = [];

  // 1. 进入 research 阶段
  events.push({
    delay: 300,
    type: "stage_changed",
    content: { stage: "research", session_id: "demo-session" },
  });

  // 2. 计划创建
  events.push({
    delay: 600,
    type: "plan_update",
    content: {
      plan: {
        id: "plan-demo",
        name: "研究计划:" + query,
        description: "围绕用户查询展开三阶段研究",
        state: "in_progress",
        subtasks: planSubtasks(["in_progress", "pending", "pending"]),
        progress: { total: 3, completed: 0, current: 0, percentage: 0 },
      },
    },
  });

  // 3. Thinking
  events.push({
    delay: 700,
    type: "thinking",
    content: {
      agent: "ResearcherAgent",
      content: "开始拆解研究主题,优先检索权威综述与近 6 个月的论文。",
    },
  });

  // 4. Tool call (web search)
  events.push({
    delay: 600,
    type: "tool_call",
    content: { tool_call: { tool: "web_search", query: query + " 综述 2025" } },
  });
  events.push({
    delay: 1200,
    type: "tool_result",
    content: {
      tool: "web_search",
      query: query + " 综述 2025",
      results: [
        { title: "Multimodal LLM Survey 2025", url: "https://arxiv.org/abs/2501.12345", snippet: "对 2024-2025 年多模态大模型的系统性综述..." },
        { title: "Gemini 2.5 Technical Report", url: "https://blog.google/gemini-2-5", snippet: "Google 披露的 Gemini 2.5 架构细节..." },
        { title: "GPT-5 System Card", url: "https://openai.com/gpt-5", snippet: "OpenAI 公布 GPT-5 的多模态能力评测..." },
      ],
    },
  });

  // 5. 子任务 1 完成,2 进行中
  events.push({
    delay: 800,
    type: "plan_update",
    content: {
      plan: {
        id: "plan-demo",
        name: "研究计划:" + query,
        state: "in_progress",
        subtasks: planSubtasks(["done", "in_progress", "pending"]),
        progress: { total: 3, completed: 1, current: 1, percentage: 33 },
      },
    },
  });

  // 6. 第二轮 thinking + tool
  events.push({
    delay: 600,
    type: "thinking",
    content: { agent: "ResearcherAgent", content: "对比主流厂商的定价与上下文窗口,寻找差异化定位。" },
  });
  events.push({
    delay: 600,
    type: "tool_call",
    content: { tool_call: { tool: "web_fetch", query: "https://openai.com/pricing" } },
  });
  events.push({
    delay: 1000,
    type: "tool_result",
    content: {
      tool: "web_fetch",
      query: "https://openai.com/pricing",
      results: [{ title: "OpenAI Pricing", url: "https://openai.com/pricing", snippet: "GPT-5 input $5/M, output $15/M..." }],
    },
  });

  // 7. 子任务 2 完成
  events.push({
    delay: 700,
    type: "plan_update",
    content: {
      plan: {
        id: "plan-demo",
        name: "研究计划:" + query,
        state: "in_progress",
        subtasks: planSubtasks(["done", "done", "in_progress"]),
        progress: { total: 3, completed: 2, current: 2, percentage: 66 },
      },
    },
  });

  // 8. 第三轮 thinking
  events.push({
    delay: 600,
    type: "thinking",
    content: { agent: "ResearcherAgent", content: "汇总技术风险与未来 12 个月的趋势判断。" },
  });

  // 9. 全部子任务完成
  events.push({
    delay: 700,
    type: "plan_update",
    content: {
      plan: {
        id: "plan-demo",
        name: "研究计划:" + query,
        state: "done",
        subtasks: planSubtasks(["done", "done", "done"]),
        progress: { total: 3, completed: 3, current: 3, percentage: 100 },
      },
    },
  });

  // 10. 进入 outline 阶段 + 大纲
  events.push({ delay: 500, type: "stage_changed", content: { stage: "outline" } });
  events.push({
    delay: 800,
    type: "outline_structure",
    content: {
      outline: {
        title: "多模态大模型 2025 年度综述",
        children: [
          { title: "一、引言", children: [] },
          {
            title: "二、技术现状",
            children: [
              { title: "2.1 统一架构的收敛", children: [] },
              { title: "2.2 长上下文与流式输入", children: [] },
            ],
          },
          { title: "三、产业格局", children: [] },
          { title: "四、风险与趋势", children: [] },
          { title: "五、结论", children: [] },
        ],
      },
      stats: { fact_count: 12, outline_node_count: 7, written_node_count: 0, total_chapters: 5, written_count: 0 },
    },
  });

  // 11. 进入 write 阶段
  events.push({ delay: 500, type: "stage_changed", content: { stage: "write" } });

  const chapters = ["一、引言", "二、技术现状", "三、产业格局", "四、风险与趋势", "五、结论"];
  chapters.forEach((title, idx) => {
    events.push({
      delay: 400,
      type: "chapter_start",
      content: { chapter: { title, index: idx, total: chapters.length } },
    });
    // 投递 2-3 段流式内容给当前章节
    const chunkStart = idx * 5;
    const chunkEnd = Math.min(chunkStart + 5, reportChunks.length);
    for (let i = chunkStart; i < chunkEnd; i++) {
      events.push({ delay: 220, type: "report_stream", content: { report_content: reportChunks[i] } });
    }
    events.push({
      delay: 300,
      type: "chapter_done",
      content: { chapter: { title, index: idx, total: chapters.length } },
    });
    events.push({
      delay: 200,
      type: "stats_update",
      content: { stats: { fact_count: 12, outline_node_count: 7, written_node_count: idx + 1, total_chapters: chapters.length, written_count: idx + 1 } },
    });
  });

  // 12. review 阶段
  events.push({ delay: 500, type: "stage_changed", content: { stage: "review" } });
  events.push({
    delay: 600,
    type: "thinking",
    content: { agent: "ReviewerAgent", content: "复核引用一致性与论据密度,补齐 5 条引文。" },
  });

  // 13. 引用 + 完整报告快照
  const citations = [
    { id: "c1", source_type: "web_content", title: "Multimodal LLM Survey 2025", url: "https://arxiv.org/abs/2501.12345", confidence: "high" },
    { id: "c2", source_type: "web_content", title: "Gemini 2.5 Technical Report", url: "https://blog.google/gemini-2-5", confidence: "high" },
    { id: "c3", source_type: "fact", title: "统一架构跨模态基准 +18.7%", source: "内部基准库", confidence: "medium" },
    { id: "c4", source_type: "web_content", title: "1M+ Context Window in Practice", url: "https://example.com/long-context", confidence: "medium" },
    { id: "c5", source_type: "web_content", title: "AI 训练成本破 2 亿美元", url: "https://example.com/ai-cost", confidence: "high" },
  ];

  events.push({
    delay: 600,
    type: "report_content",
    content: { report_content: reportChunks.join(""), citations },
  });

  // 14. finished
  events.push({
    delay: 500,
    type: "finished",
    content: {
      report: reportChunks.join(""),
      citations,
      statistics: { fact_count: 12, outline_node_count: 7, written_node_count: 5, total_chapters: 5, written_count: 5, review_rounds: 1 },
    },
  });

  return events;
}

/**
 * 按脚本逐条触发回调,模拟 SSE 推送。
 * 返回一个取消函数。
 */
export function playDeepResearchDemo(
  query: string,
  onEvent: (evt: { type: string; content: unknown }) => void,
  onDone: () => void,
  speed = 1
): () => void {
  const script = buildDeepResearchDemoScript(query);
  let cancelled = false;
  let i = 0;
  const tick = () => {
    if (cancelled) return;
    if (i >= script.length) {
      onDone();
      return;
    }
    const evt = script[i++];
    setTimeout(() => {
      if (cancelled) return;
      onEvent({ type: evt.type, content: evt.content });
      tick();
    }, Math.max(50, evt.delay / speed));
  };
  tick();
  return () => {
    cancelled = true;
  };
}
