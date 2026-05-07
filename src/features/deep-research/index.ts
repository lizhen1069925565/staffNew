/**
 * Deep Research 功能模块统一对外导出
 *
 * 用户对深度研究功能的所有自定义代码集中在此目录,
 * 方便基调版(template)未来上游更新时不与之冲突。
 */

export type {
  ResearchStage,
  ResearchSubtask,
  ResearchPlan,
  ResearchOutlineNode,
  ResearchCitation,
  ResearchToolResult,
  ResearchThinking,
  ResearchTimelineEntry,
  ResearchStats,
  DeepResearchState,
} from "./types";

export { deepResearchStream } from "./sse";
export type { DeepResearchEvent, DeepResearchOptions } from "./sse";

export { playDeepResearchDemo } from "./demo";

export { DeepResearchView } from "./components/DeepResearchView";
export { runDeepResearch } from "./runDeepResearch";
export type { RunDeepResearchDeps } from "./runDeepResearch";

export { DeepResearchSettingsSection } from "./components/DeepResearchSettingsSection";
export { DeepResearchDocSection } from "./components/DeepResearchDocSection";
export {
  getDeepResearchUserId,
  getDeepResearchWorkspacePath,
  getActiveDeepResearchSessionId,
  setActiveDeepResearchSessionId,
} from "./settings";
