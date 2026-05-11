/**
 * DocTree 包装组件:在原有文件树下方追加深度研究文件树。
 *
 * 使用方式(在 Index.tsx 中):
 *   1. 将 `import { DocTree } from "@/components/ide/DocTree"` 替换为
 *      `import { CustomDocTree } from "@/features/deep-research/components/CustomDocTree"`
 *   2. 将 `<DocTree ... />` 替换为 `<CustomDocTree ... />`
 *
 * Props 与 DocTree 完全一致,DeepResearchDocSection 复用传入的 onOpen。
 */
import { DocTree } from "@/components/ide/DocTree";
import { DeepResearchDocSection } from "./DeepResearchDocSection";
import type { DocNode } from "@/data/mock";

interface Props {
  tree: DocNode[];
  activeId: string | null;
  ws: string;
  onOpen: (doc: DocNode) => void;
  onUpload?: (file: File) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onDownload?: (node: DocNode) => void;
  onImportDirectory?: (nodes: DocNode[], rootName: string) => void;
  onCreateFile?: (parentNode?: DocNode) => void;
  onCreateFolder?: (parentNode?: DocNode) => void;
  onAddToChat?: (doc: DocNode) => void;
}

export function CustomDocTree(props: Props) {
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-auto">
        <DocTree {...props} />
      </div>
      <DeepResearchDocSection onOpen={props.onOpen} activeId={props.activeId} />
    </div>
  );
}
