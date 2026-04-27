import yaml from "js-yaml";
import JSZip from "jszip";
import type { Skill, SkillFile } from "./agentConfig";
import { newId } from "./agentConfig";

/* -------- SKILL.md 序列化 / 解析 -------- */

export function serializeSkillMd(skill: Skill): string {
  const fm: Record<string, unknown> = {
    name: skill.name,
    description: skill.description ?? "",
    ...(skill.version ? { version: skill.version } : {}),
    ...(skill.author ? { author: skill.author } : {}),
    ...(skill.license ? { license: skill.license } : {}),
    ...(skill.tags && skill.tags.length ? { tags: skill.tags } : {}),
    ...(skill.trigger ? { trigger: skill.trigger } : {}),
    ...(skill.frontmatter ?? {}),
  };
  const fmText = yaml.dump(fm, { lineWidth: 120 }).trimEnd();
  const body = (skill.instructions ?? skill.prompt ?? "").trimStart();
  return `---\n${fmText}\n---\n\n${body}\n`;
}

export function parseSkillMd(text: string): Partial<Skill> {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!m) return { instructions: text, prompt: text, name: "未命名 Skill" };
  const fm = (yaml.load(m[1]) as Record<string, unknown>) ?? {};
  const body = m[2] ?? "";
  return {
    name: String(fm.name ?? "未命名 Skill"),
    description: typeof fm.description === "string" ? fm.description : "",
    version: typeof fm.version === "string" ? fm.version : undefined,
    author: typeof fm.author === "string" ? fm.author : undefined,
    license: typeof fm.license === "string" ? fm.license : undefined,
    tags: Array.isArray(fm.tags) ? (fm.tags as string[]) : undefined,
    trigger: typeof fm.trigger === "string" ? fm.trigger : undefined,
    instructions: body,
    prompt: body,
    frontmatter: Object.fromEntries(
      Object.entries(fm).filter(
        ([k]) => !["name", "description", "version", "author", "license", "tags", "trigger"].includes(k),
      ),
    ) as Skill["frontmatter"],
  };
}

/* -------- 从粘贴的 SKILL.md 创建 Skill -------- */
export function skillFromPaste(text: string): Skill {
  const parsed = parseSkillMd(text);
  return {
    id: newId("skill"),
    name: parsed.name ?? "粘贴的 Skill",
    description: parsed.description,
    trigger: parsed.trigger,
    prompt: parsed.prompt ?? parsed.instructions ?? text,
    instructions: parsed.instructions,
    version: parsed.version,
    author: parsed.author,
    license: parsed.license,
    tags: parsed.tags,
    frontmatter: parsed.frontmatter,
    enabled: true,
    scripts: [],
    references: [],
    assets: [],
    source: { kind: "paste" },
  };
}

/* -------- 从 zip 解析 Skill -------- */

const TEXT_EXT = new Set([
  "md", "txt", "json", "yaml", "yml", "py", "js", "ts", "tsx", "jsx", "sh",
  "bash", "html", "css", "csv", "xml", "toml", "ini", "go", "rs", "java", "rb",
]);

function classifyPath(p: string): "scripts" | "references" | "assets" {
  const lower = p.toLowerCase();
  if (lower.startsWith("scripts/")) return "scripts";
  if (lower.startsWith("references/")) return "references";
  if (lower.startsWith("assets/")) return "assets";
  const ext = lower.split(".").pop() ?? "";
  if (["md", "txt", "rst"].includes(ext)) return "references";
  if (["py", "js", "ts", "sh", "bash"].includes(ext)) return "scripts";
  return "assets";
}

function languageOf(p: string): string {
  const ext = p.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    py: "python", js: "javascript", ts: "typescript", tsx: "typescript",
    jsx: "javascript", sh: "shell", bash: "shell", md: "markdown",
    json: "json", yaml: "yaml", yml: "yaml", html: "html", css: "css",
    go: "go", rs: "rust", java: "java", rb: "ruby",
  };
  return map[ext] ?? "plaintext";
}

export async function skillFromZip(file: File): Promise<Skill> {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter((f) => !f.dir);

  // 找 SKILL.md（可能在根，也可能在某个子目录里）
  const skillMdEntry = entries.find((e) => e.name.toLowerCase().endsWith("skill.md"));
  if (!skillMdEntry) {
    throw new Error("压缩包内未找到 SKILL.md");
  }
  const root = skillMdEntry.name.replace(/skill\.md$/i, "").replace(/\/?$/, "/");
  const skillMdText = await skillMdEntry.async("string");
  const meta = parseSkillMd(skillMdText);

  const buckets: Record<"scripts" | "references" | "assets", SkillFile[]> = {
    scripts: [], references: [], assets: [],
  };

  for (const entry of entries) {
    if (entry === skillMdEntry) continue;
    if (!entry.name.startsWith(root)) continue;
    const rel = entry.name.slice(root.length);
    if (!rel) continue;
    const ext = rel.toLowerCase().split(".").pop() ?? "";
    const isText = TEXT_EXT.has(ext);
    const content = isText
      ? await entry.async("string")
      : btoa(String.fromCharCode(...new Uint8Array(await entry.async("uint8array"))));
    const f: SkillFile = {
      path: rel,
      content,
      encoding: isText ? "utf8" : "base64",
      language: languageOf(rel),
    };
    buckets[classifyPath(rel)].push(f);
  }

  return {
    id: newId("skill"),
    name: meta.name ?? file.name.replace(/\.(zip|tar\.gz|tgz)$/i, ""),
    description: meta.description,
    trigger: meta.trigger,
    prompt: meta.prompt ?? meta.instructions ?? "",
    instructions: meta.instructions,
    version: meta.version,
    author: meta.author,
    license: meta.license,
    tags: meta.tags,
    frontmatter: meta.frontmatter,
    enabled: true,
    scripts: buckets.scripts,
    references: buckets.references,
    assets: buckets.assets,
    source: { kind: "zip", ref: file.name },
  };
}

/* -------- 导出当前 Skill 为 zip 下载 -------- */
export async function skillToZipBlob(skill: Skill): Promise<Blob> {
  const zip = new JSZip();
  const root = (skill.name || "skill").replace(/[^\w\-]+/g, "-").toLowerCase();
  zip.file(`${root}/SKILL.md`, serializeSkillMd(skill));
  const writeBucket = (files: SkillFile[] | undefined) => {
    files?.forEach((f) => {
      if (f.encoding === "base64") {
        zip.file(`${root}/${f.path}`, f.content, { base64: true });
      } else {
        zip.file(`${root}/${f.path}`, f.content);
      }
    });
  };
  writeBucket(skill.scripts);
  writeBucket(skill.references);
  writeBucket(skill.assets);
  return zip.generateAsync({ type: "blob" });
}