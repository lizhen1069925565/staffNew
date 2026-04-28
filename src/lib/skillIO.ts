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

/* -------- 从 GitHub URL 拉取 Skill -------- */

interface GithubFile {
  name: string;
  type: "file" | "dir";
  download_url: string | null;
  path: string;
}

function parseGithubUrl(url: string): { owner: string; repo: string; branch: string; path: string; isFile: boolean } | null {
  // https://github.com/owner/repo/tree/branch/path/to/dir
  const tree = url.match(/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)\/?(.*)$/);
  if (tree) return { owner: tree[1], repo: tree[2], branch: tree[3], path: tree[4] ?? "", isFile: false };
  // https://github.com/owner/repo/blob/branch/path/to/SKILL.md
  const blob = url.match(/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
  if (blob) return { owner: blob[1], repo: blob[2], branch: blob[3], path: blob[4], isFile: true };
  // https://raw.githubusercontent.com/owner/repo/branch/path
  const raw = url.match(/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
  if (raw) return { owner: raw[1], repo: raw[2], branch: raw[3], path: raw[4], isFile: true };
  return null;
}

async function fetchRaw(owner: string, repo: string, branch: string, filePath: string): Promise<string> {
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  const res = await fetch(rawUrl);
  if (!res.ok) throw new Error(`下载失败 (${res.status}): ${rawUrl}`);
  return res.text();
}

async function listDir(owner: string, repo: string, branch: string, dirPath: string): Promise<GithubFile[]> {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${dirPath}?ref=${branch}`;
  const res = await fetch(apiUrl, { headers: { Accept: "application/vnd.github.v3+json" } });
  if (!res.ok) throw new Error(`GitHub API 失败 (${res.status}): ${apiUrl}`);
  return res.json();
}

export async function skillFromGithub(url: string): Promise<Skill> {
  const parsed = parseGithubUrl(url.trim());
  if (!parsed) throw new Error("无法解析 GitHub URL，请粘贴目录链接或 SKILL.md 文件链接");

  const { owner, repo, branch, path, isFile } = parsed;

  // 直接指向 SKILL.md 文件
  if (isFile) {
    const filePath = path.toLowerCase().endsWith("skill.md") ? path : path;
    const text = await fetchRaw(owner, repo, branch, filePath);
    const meta = parseSkillMd(text);
    return {
      id: newId("skill"),
      name: meta.name ?? filePath.split("/").pop()?.replace(/\.md$/i, "") ?? "GitHub Skill",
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
      scripts: [],
      references: [],
      assets: [],
      source: { kind: "github", ref: url },
    };
  }

  // 目录：先列出文件，找 SKILL.md
  const entries = await listDir(owner, repo, branch, path);
  const skillMdEntry = entries.find((e) => e.name.toLowerCase() === "skill.md" && e.type === "file");
  if (!skillMdEntry) {
    // 尝试根目录 SKILL.md（path 为空时）
    throw new Error("目录内未找到 SKILL.md，请确认链接指向包含 SKILL.md 的目录");
  }

  const skillMdText = await fetchRaw(owner, repo, branch, skillMdEntry.path);
  const meta = parseSkillMd(skillMdText);

  // 拉取子目录文件
  const buckets: Record<"scripts" | "references" | "assets", SkillFile[]> = {
    scripts: [], references: [], assets: [],
  };

  for (const subDirName of ["scripts", "references", "assets"] as const) {
    const dirEntry = entries.find((e) => e.name === subDirName && e.type === "dir");
    if (!dirEntry) continue;
    try {
      const subEntries = await listDir(owner, repo, branch, dirEntry.path);
      for (const sf of subEntries.filter((e) => e.type === "file" && e.download_url)) {
        const ext = sf.name.toLowerCase().split(".").pop() ?? "";
        const isText = TEXT_EXT.has(ext);
        const sfRes = await fetch(sf.download_url!);
        if (!sfRes.ok) continue;
        const content = isText
          ? await sfRes.text()
          : btoa(String.fromCharCode(...new Uint8Array(await sfRes.arrayBuffer())));
        buckets[subDirName].push({
          path: `${subDirName}/${sf.name}`,
          content,
          encoding: isText ? "utf8" : "base64",
          language: languageOf(sf.name),
        });
      }
    } catch {
      // 子目录拉取失败时跳过，不阻断主流程
    }
  }

  return {
    id: newId("skill"),
    name: meta.name ?? path.split("/").pop() ?? "GitHub Skill",
    description: meta.description,
    trigger: meta.trigger ?? path.split("/").pop(),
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
    source: { kind: "github", ref: url },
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