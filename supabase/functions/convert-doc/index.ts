const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/**
 * convert-doc
 * Thin proxy to a self-hosted LibreOffice conversion service.
 *
 * Expects two env vars:
 *  - LIBREOFFICE_URL    e.g. https://my-libreoffice.example.com
 *  - LIBREOFFICE_TOKEN  optional bearer token for the upstream service
 *
 * Request body (JSON):
 *  {
 *    "filename": "report.docx",
 *    "from": "docx" | "doc",
 *    "to":   "html" | "docx" | "pdf",
 *    "data": "<base64-encoded file bytes>"
 *  }
 *
 * The upstream LibreOffice service is expected to expose:
 *   POST /convert
 *     multipart/form-data: file=<binary>, format=<to>
 *   -> 200, body = converted file bytes (Content-Type set accordingly)
 *
 * Response from this Edge Function (JSON):
 *  {
 *    "ok": true,
 *    "to": "html",
 *    "contentType": "text/html",
 *    "data": "<base64-encoded result>"
 *  }
 */

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function base64ToBytes(b64: string): Uint8Array {
  // Strip optional data URL prefix "data:...;base64,"
  const idx = b64.indexOf(",");
  const raw = idx >= 0 && b64.slice(0, idx).includes(";base64") ? b64.slice(idx + 1) : b64;
  const bin = atob(raw);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const ALLOWED_FROM = new Set(["docx", "doc", "html"]);
const ALLOWED_TO = new Set(["html", "docx", "pdf"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const LIBREOFFICE_URL = Deno.env.get("LIBREOFFICE_URL");
  const LIBREOFFICE_TOKEN = Deno.env.get("LIBREOFFICE_TOKEN");

  if (!LIBREOFFICE_URL) {
    return jsonResponse({
      error: "LIBREOFFICE_URL is not configured",
      hint: "Deploy the LibreOffice converter (see infra/libreoffice-service/) and set LIBREOFFICE_URL secret",
    }, 503);
  }

  let payload: { filename?: string; from?: string; to?: string; data?: string };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const { filename = "input", from, to, data } = payload;
  if (!from || !ALLOWED_FROM.has(from)) return jsonResponse({ error: `Unsupported source format: ${from}` }, 400);
  if (!to || !ALLOWED_TO.has(to)) return jsonResponse({ error: `Unsupported target format: ${to}` }, 400);
  if (!data || typeof data !== "string") return jsonResponse({ error: "Missing 'data' (base64)" }, 400);

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(data);
  } catch (e) {
    return jsonResponse({ error: "Invalid base64 data", details: String(e) }, 400);
  }

  // Forward to LibreOffice service as multipart/form-data
  const form = new FormData();
  form.append("format", to);
  form.append("file", new Blob([bytes]), filename);

  const upstreamUrl = `${LIBREOFFICE_URL.replace(/\/$/, "")}/convert`;
  const headers: Record<string, string> = {};
  if (LIBREOFFICE_TOKEN) headers["Authorization"] = `Bearer ${LIBREOFFICE_TOKEN}`;

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, { method: "POST", headers, body: form });
  } catch (e) {
    return jsonResponse({
      error: "Failed to reach LibreOffice service",
      url: upstreamUrl,
      details: String(e),
    }, 502);
  }

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => "");
    return jsonResponse({
      error: `LibreOffice service returned ${upstream.status}`,
      details: text.slice(0, 500),
    }, 502);
  }

  const buf = new Uint8Array(await upstream.arrayBuffer());
  const contentType = upstream.headers.get("content-type")
    ?? (to === "html" ? "text/html"
      : to === "pdf" ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

  return jsonResponse({ ok: true, to, contentType, data: bytesToBase64(buf) });
});