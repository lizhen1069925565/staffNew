/**
 * Hermes 澄清事件类型 (后端 SSE 推送)
 *
 * Hermes Agent 在需要用户做出选择时，通过 SSE 发送
 * `event: hermes.clarify.request`，包含一个问题 + 若干选项，
 * 前端弹窗让用户选择一个选项并提交。
 */

export interface HermesClarifyRequest {
  clarify_id: string;
  session_key?: string;
  question: string;
  choices: string[] | null;
}
