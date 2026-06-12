import JSZip from "jszip";
import type { DocNode } from "@/data/mock";
import { getCurrentUser } from "@/lib/api";

function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(meta || "")?.[1] || "application/octet-stream";
  const bin = atob(b64 || "");
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 下载 API URL 指向的二进制文件 */
async function fetchApiUrlBlob(url: string): Promise<Blob | null> {
  try {
    const headers: HeadersInit = {};
    const user = getCurrentUser();
    if (user) headers["X-User-ID"] = user;
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    return res.blob();
  } catch {
    return null;
  }
}

/**
 * Resolve a single doc node into its downloadable payload.
 * - file kind nodes -> their original binary (data URL or fetched from API)
 * - markdown / default doc nodes -> the markdown content
 */
function nodeToBlob(node: DocNode, fileBlob?: Blob | null): { blob: Blob; filename: string } | null {
  if (node.type !== "doc") return null;
  if (node.kind === "file" && node.dataUrl) {
    // data URL（base64）
    if (node.dataUrl.startsWith("data:")) {
      return { blob: dataUrlToBlob(node.dataUrl), filename: safeName(node.name) };
    }
    // API URL — 需要外部 fetch 后传入
    if (fileBlob) {
      return { blob: fileBlob, filename: safeName(node.name) };
    }
    return null;
  }
  const content = node.content ?? "";
  const filename = safeName(node.name.endsWith(".md") ? node.name : `${node.name}.md`);
  return { blob: new Blob([content], { type: "text/markdown;charset=utf-8" }), filename };
}

export async function downloadDoc(node: DocNode) {
  // 二进制文件从 API URL 获取内容
  if (node.kind === "file" && node.dataUrl && !node.dataUrl.startsWith("data:")) {
    const blob = await fetchApiUrlBlob(node.dataUrl);
    if (!blob) {
      console.error("下载失败：无法获取文件");
      return;
    }
    triggerDownload(blob, safeName(node.name));
    return;
  }
  const out = nodeToBlob(node);
  if (!out) return;
  triggerDownload(out.blob, out.filename);
}

/** Walk a folder node, packing every descendant doc into a zip. */
export async function downloadFolder(folder: DocNode) {
  if (folder.type !== "folder") return;
  const zip = new JSZip();
                              
  const walk = async (node: DocNode, dir: JSZip) => {
    if (node.type === "folder") {
      const child = dir.folder(safeName(node.name));
      if (!child) return;
      for (const c of node.children ?? []) {
        await walk(c, child);
      }
    } else {
      // 二进制文件从 API URL 获取
      if (node.kind === "file" && node.dataUrl && !node.dataUrl.startsWith("data:")) {
        const blob = await fetchApiUrlBlob(node.dataUrl);
        if (blob) dir.file(safeName(node.name), blob);
        return;
      }
      const out = nodeToBlob(node);
      if (out) dir.file(out.filename, out.blob);
    }
  };

  for (const c of folder.children ?? []) {
    await walk(c, zip);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, `${safeName(folder.name)}.zip`);
}