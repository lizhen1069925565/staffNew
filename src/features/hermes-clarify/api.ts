/**
 * 调用后端澄清接口 POST /api/hermes/clarify
 */

import { getCurrentUser } from "@/lib/api";

export async function submitClarify(
  clarify_id: string,
  answer: string,
  session_key?: string,
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const user = getCurrentUser();
  if (user) headers["X-User-ID"] = user;
  if (session_key) headers["X-Hermes-Session-Key"] = session_key;

  const res = await fetch("/api/hermes/clarify", {
    method: "POST",
    headers,
    body: JSON.stringify({ clarify_id, answer }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`澄清接口 ${res.status}: ${text}`);
  }
}
