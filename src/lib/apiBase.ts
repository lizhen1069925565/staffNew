/**
 * 后端基础地址配置
 *
 * 优先级:
 *   1. localStorage 里的 vwriter_api_base / vwriter_research_api_base
 *   2. 环境变量 VITE_API_BASE / VITE_RESEARCH_API_BASE
 *   3. 默认 http://localhost:8000
 *
 * 抽离自 src/lib/api.ts,以便深度研究等独立模块复用而不耦合 api.ts。
 */

const STORAGE_KEY = "vwriter_api_base";
const RESEARCH_STORAGE_KEY = "vwriter_research_api_base";
const ENV_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || "";
const ENV_RESEARCH_BASE = (import.meta.env.VITE_RESEARCH_API_BASE as string | undefined) || "";
const DEFAULT_BASE = "http://localhost:8000";

export function getApiBase(): string {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  }
  return (ENV_BASE || DEFAULT_BASE).replace(/\/+$/, "");
}

export function setApiBase(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed) {
    window.localStorage.setItem(STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

/** 深度研究后端地址。未单独配置时,回退到 getApiBase()。 */
export function getResearchApiBase(): string {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(RESEARCH_STORAGE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  }
  if (ENV_RESEARCH_BASE) return ENV_RESEARCH_BASE.replace(/\/+$/, "");
  return getApiBase();
}

export function setResearchApiBase(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed) {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(RESEARCH_STORAGE_KEY);
  }
}

/** 兼容旧引用:不要在新代码中使用,改用 getApiBase() */
export const API_BASE = getApiBase();
