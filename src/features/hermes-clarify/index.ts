/**
 * hermes-clarify 特性模块
 *
 * 用途：当 Hermes Agent 通过 SSE 推送 hermes.clarify.request 事件时，
 * 在会话中内联渲染选择卡片，用户选择或自定义输入后通过 POST /v1/clarify 送回 Hermes。
 *
 * 集成步骤：
 *   1. 在 src/lib/api.ts 的 SSE 行循环里调用 tapHermesClarifySSE(line)
 *   2. 在 src/pages/Index.tsx 中调用 useClarifyRequest() hook 订阅事件
 *   3. 在 AIPanel 中渲染 ClarifyInlineCard
 */

export { useClarifyRequest } from "./ClarifyProvider";
export { ClarifyInlineCard } from "./ClarifyCard";
export { tapHermesClarifySSE } from "./sseTap";
export type { HermesClarifyRequest } from "./types";
