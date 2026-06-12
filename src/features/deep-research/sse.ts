/**
 * 深度研究 SSE 流(从 src/lib/api.ts 抽离)
 *
 * 调用后端 POST {researchBase}/v1/chat/completions, body { query, deep_research:true, ... }
 * 解析 SSE,逐事件回调 onEvent。
 */

import { getCurrentUser } from "@/lib/api";

// 深度研究统一走 Vite 代理 /deepresearch -> http://localhost:8003 (见 vite.config.ts)
const DEEP_RESEARCH_BASE = "/api";

export interface DeepResearchEvent {
  type: string;
  content: unknown;
}

export interface DeepResearchOptions {
  user_id?: string;
  session_id?: string;
  question_id?: string;
  max_depth?: number;
  max_iters?: number;
  word_count?: number;
  enable_review?: boolean;
  signal?: AbortSignal;
}

export async function deepResearchStream(
  query: string,
  onEvent: (evt: DeepResearchEvent) => void,
  onDone: () => void,
  onError: (err: Error) => void,
  options?: DeepResearchOptions,
): Promise<void> {
  const body: Record<string, unknown> = {
    query,
    deep_research: true,
  };
  if (options?.user_id) body.user_id = options.user_id;
  if (options?.session_id) body.session_id = options.session_id;
  if (options?.question_id) body.question_id = options.question_id;
  if (options?.max_depth != null) body.max_depth = options.max_depth;
  if (options?.max_iters != null) body.max_iters = options.max_iters;
  if (options?.word_count != null) body.word_count = options.word_count;
  if (options?.enable_review != null) body.enable_review = options.enable_review;

  let res: Response;
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
    const user = getCurrentUser();
    if (user) headers["X-User-ID"] = user;
    res = await fetch(`${DEEP_RESEARCH_BASE}/deepresearch`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: options?.signal,
    });
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)));
    return;
  }

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    onError(new Error(`研究接口 ${res.status}: ${text}`));
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) { onError(new Error("无响应流")); return; }
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trimEnd();
        if (!line || line.startsWith(":") || line.startsWith("event:")) continue;
        if (line === "data: [DONE]") {
          onDone();
          return;
        }
        if (line.startsWith("data: ")) {
          try {
            const chunk = JSON.parse(line.slice(6));
            const delta = chunk.choices?.[0]?.delta;
            if (!delta || !delta.type) continue;
            // 后端真实格式: delta.content 是一个 JSON 字符串, 解析后形如
            //   { "type": "stage_changed", "data": { stage, plan, ... } }
            // 我们解包成 { type, content: data }, 与本地 demo 协议保持一致。
            let content: unknown = delta.content;
            if (typeof content === "string") {
              try {
                const parsed = JSON.parse(content);
                if (parsed && typeof parsed === "object") {
                  content = (parsed as { data?: unknown }).data ?? parsed;
                }
              } catch {
                /* keep raw string (e.g. report_stream 增量) */
              }
            } else if (content && typeof content === "object" && "data" in (content as Record<string, unknown>)) {
              content = (content as { data: unknown }).data;
            }
            onEvent({ type: delta.type, content });
          } catch { /* skip malformed line */ }
        }
      }
    }
    onDone();
  } catch (err) {
    if ((err as Error).name === "AbortError") { onDone(); return; }
    onError(err instanceof Error ? err : new Error(String(err)));
  }
}
