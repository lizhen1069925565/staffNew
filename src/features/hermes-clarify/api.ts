/**
 * 调用后端澄清接口 POST /api/hermes/clarify
 */

export async function submitClarify(
  clarify_id: string,
  answer: string,
): Promise<void> {
  const res = await fetch("/api/hermes/clarify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clarify_id, answer }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`澄清接口 ${res.status}: ${text}`);
  }
}
