import { Folder, FileText, Network } from "lucide-react";
import type { DocNode } from "@/data/mock";

interface Props {
  tree: DocNode[];
  onOpenFile?: (node: DocNode) => void;
}

function flattenFiles(tree: DocNode[], prefix = ""): { path: string; node: DocNode }[] {
  const result: { path: string; node: DocNode }[] = [];
  for (const n of tree) {
    const path = prefix ? `${prefix}/${n.name}` : n.name;
    if (n.type === "folder") {
      if (n.children) result.push(...flattenFiles(n.children, path));
    } else {
      result.push({ path, node: n });
    }
  }
  return result;
}

function groupByFolder(files: { path: string; node: DocNode }[]): Record<string, { path: string; node: DocNode }[]> {
  const groups: Record<string, { path: string; node: DocNode }[]> = {};
  for (const f of files) {
    const parts = f.path.split("/");
    const folder = parts.length > 1 ? parts.slice(0, -1).join("/") : "根目录";
    if (!groups[folder]) groups[folder] = [];
    groups[folder].push(f);
  }
  return groups;
}

const colorMap = [
  "bg-primary/10 text-primary",
  "bg-ai/10 text-ai",
  "bg-success/10 text-success",
  "bg-warning/10 text-warning",
];

export function KnowledgeWiki({ tree, onOpenFile }: Props) {
  const files = flattenFiles(tree);
  const groups = groupByFolder(files);
  const folderNames = Object.keys(groups);
  const totalFiles = files.length;
  const totalFolders = folderNames.length;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">知识库</span>
        <button className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="知识图谱">
          <Network className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-4">
        <div className="rounded-lg border border-border bg-[hsl(var(--surface-2))] p-3">
          <div className="text-[11px] uppercase tracking-wider text-subtle mb-2">工作区概览</div>
          <div className="aspect-[4/3] rounded-md bg-background border border-border relative overflow-hidden">
            <svg viewBox="0 0 200 150" className="w-full h-full">
              {/* 动态生成节点 */}
              {folderNames.map((name, i) => {
                const angle = (2 * Math.PI * i) / Math.max(folderNames.length, 1) - Math.PI / 2;
                const cx = 100 + 60 * Math.cos(angle);
                const cy = 75 + 50 * Math.sin(angle);
                return (
                  <g key={name}>
                    <line x1="100" y1="75" x2={cx} y2={cy} stroke="hsl(var(--border))" />
                    <circle cx={cx} cy={cy} r="8" fill={`hsl(var(--primary))`} opacity={0.6 + 0.4 * (i % 2)} />
                    <text x={cx} y={cy + 3} textAnchor="middle" fill="white" fontSize="6" fontWeight="bold">
                      {name.slice(0, 4)}
                    </text>
                  </g>
                );
              })}
              <circle cx="100" cy="75" r="12" fill="hsl(var(--primary))" />
              <text x="100" y="78" textAnchor="middle" fill="white" fontSize="7" fontWeight="bold">WS</text>
            </svg>
          </div>
          <p className="text-xs text-muted-foreground mt-2">{totalFiles} 篇文档 · {totalFolders} 个目录</p>
        </div>

        {totalFiles === 0 && (
          <div className="text-xs text-muted-foreground text-center py-8">
            暂无文档，打开本地目录或创建文件后自动展示
          </div>
        )}

        {folderNames.map((name, i) => (
          <div key={name}>
            <div className="flex items-center justify-between mb-1.5">
              <span className={`text-[11px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${colorMap[i % colorMap.length]}`}>
                <Folder className="w-3 h-3 inline mr-0.5" />{name}
              </span>
              <span className="text-[11px] text-subtle">{groups[name].length}</span>
            </div>
            <ul className="space-y-0.5">
              {groups[name].map(({ path, node }) => (
                <li
                  key={path}
                  className="flex items-center gap-1.5 text-sm py-1 px-1.5 rounded hover:bg-[hsl(var(--surface-2))] cursor-pointer"
                  onClick={() => onOpenFile?.(node)}
                >
                  <FileText className="w-3 h-3 text-subtle shrink-0" />
                  <span className="truncate">{node.name}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
