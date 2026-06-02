/**
 * hermes.clarify.request 事件 hook
 *
 * 使用方式: const clarifyRequest = useClarifyRequest();
 */

import { useEffect, useState } from "react";
import { onClarifyRequest } from "./bus";
import type { HermesClarifyRequest } from "./types";

export function useClarifyRequest() {
  const [request, setRequest] = useState<HermesClarifyRequest | null>(null);

  useEffect(() => {
    return onClarifyRequest((req) => {
      setRequest((q) => {
        // 同 id 的旧事件跳过，不同 id 说明是新请求 → 替换
        if (!q || q.clarify_id !== req.clarify_id) return req;
        return q;
      });
    });
  }, []);

  return [request, setRequest] as const;
}
