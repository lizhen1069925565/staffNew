// NOTE: Do NOT import the supabase client at module top-level.
// The client throws "supabaseUrl is required" at construction time when
// Lovable Cloud is not enabled (no VITE_SUPABASE_URL), which would crash
// the entire app on load. We import it lazily inside convertDoc instead.

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const idx = b64.indexOf(",");
  const raw = idx >= 0 && b64.slice(0, idx).includes(";base64") ? b64.slice(idx + 1) : b64;
  const bin = atob(raw);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Strip "data:...;base64," prefix from a data URL, returning raw base64. */
export function dataUrlToBase64(dataUrl: string): string {
  const i = dataUrl.indexOf(",");
  return i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
}

export function bytesToDataUrl(bytes: Uint8Array, contentType: string): string {
  return `data:${contentType};base64,${bytesToBase64(bytes)}`;
}

export function base64ToDataUrl(b64: string, contentType: string): string {
  return `data:${contentType};base64,${b64}`;
}

export interface ConvertResult {
  contentType: string;
  data: string; // base64 (no data URL prefix)
  bytes: Uint8Array;
  text?: string; // populated for html target for convenience
}

/**
 * Calls the `convert-doc` Edge Function which proxies a self-hosted
 * LibreOffice service. Throws a descriptive Error on failure.
 */
export async function convertDoc(opts: {
  filename: string;
  from: "doc" | "docx" | "html";
  to: "html" | "docx" | "pdf";
  /** Either a data URL or raw base64 of the source bytes */
  source: string;
}): Promise<ConvertResult> {
  const data = dataUrlToBase64(opts.source);
  let supabase: typeof import("@/integrations/supabase/client").supabase;
  try {
    ({ supabase } = await import("@/integrations/supabase/client"));
  } catch (e) {
    throw new Error("文档转换需要启用 Lovable Cloud 后才能使用");
  }
  const { data: res, error } = await supabase.functions.invoke("convert-doc", {
    body: { filename: opts.filename, from: opts.from, to: opts.to, data },
  });
  if (error) {
    throw new Error(error.message || "调用转换服务失败");
  }
  if (!res?.ok) {
    const hint = res?.hint ? `\n${res.hint}` : "";
    throw new Error(`${res?.error || "转换失败"}${hint}`);
  }
  const bytes = base64ToBytes(res.data);
  const text = opts.to === "html" ? new TextDecoder().decode(bytes) : undefined;
  return { contentType: res.contentType, data: res.data, bytes, text };
}