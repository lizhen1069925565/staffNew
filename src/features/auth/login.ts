/**
 * 登录请求 — 隔离实现。
 *
 * 基调版 src/lib/api.ts 里的 login() 用相对路径走 Vite proxy,
 * 但 proxy 目标是 hard-coded localhost:8004,远程后端场景下会
 * 拿到 HTML 错误页,导致 res.json() 抛 "Unexpected token '<'"。
 *
 * 这里改为使用 getApiBase() (受环境变量 / localStorage 控制),
 * 并对非 2xx / 非 JSON 响应给出可读错误。
 */
import { getApiBase } from "@/lib/apiBase";

export interface LoginResult {
  ok: boolean;
  username: string;
  profile_created: boolean;
}

export async function loginRequest(username: string): Promise<LoginResult> {
  const res = await fetch(`${getApiBase()}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `登录失败 (${res.status}): ${text.slice(0, 120) || res.statusText}`,
    );
  }
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `后端返回非 JSON 响应,请检查后端地址配置: ${text.slice(0, 120)}`,
    );
  }
  return res.json();
}
