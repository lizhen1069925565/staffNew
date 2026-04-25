import JSZip from "jszip";
import type { DocNode } from "@/data/mock";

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

/**
 * Resolve a single doc node into its downloadable payload.
 * - file kind nodes -> their original binary
 * - markdown / default doc nodes -> the markdown content
 */
function nodeToBlob(node: DocNode): { blob: Blob; filename: string } | null {
  if (node.type !== "doc") return null;
  if (node.kind === "file" && node.dataUrl) {
    return { blob: dataUrlToBlob(node.dataUrl), filename: safeName(node.name) };
  }
  const content = node.content ?? "";
  const filename = safeName(node.name.endsWith(".md") ? node.name : `${node.name}.md`);
  return { blob: new Blob([content], { type: "text/markdown;charset=utf-8" }), filename };
}

export function downloadDoc(node: DocNode) {
  const out = nodeToBlob(node);
  if (!out) return;
  triggerDownload(out.blob, out.filename);
}

/** Walk a folder node, packing every descendant doc into a zip. */
export async function downloadFolder(folder: DocNode) {
  if (folder.type !== "folder") return;
  const zip = new JSZip();

  const walk = (node: DocNode, dir: JSZip) => {
    if (node.type === "folder") {
      const child = dir.folder(safeName(node.name));
      if (!child) return;
      node.children?.forEach((c) => walk(c, child));
    } else {
      const out = nodeToBlob(node);
      if (out) dir.file(out.filename, out.blob);
    }
  };

  folder.children?.forEach((c) => walk(c, zip));
  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, `${safeName(folder.name)}.zip`);
}