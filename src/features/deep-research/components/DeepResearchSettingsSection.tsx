/**
 * 嵌入到「后端 API 设置」对话框的额外区块。
 * 在基调文件 BackendSettingsDialog.tsx 中只需:
 *   import { DeepResearchSettingsSection } from "@/features/deep-research/components/DeepResearchSettingsSection";
 *   ...<DeepResearchSettingsSection />
 */
import { useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FolderTree, User } from "lucide-react";
import {
  getDeepResearchWorkspacePath,
  setDeepResearchWorkspacePath,
  getDeepResearchUserId,
  setDeepResearchUserId,
  DR_WS_PATH_LOCKED,
  DR_USER_ID_LOCKED,
} from "../settings";

/** 在 dialog 卸载/保存时调用即可,实际写入是即时的(blur 时) */
export function DeepResearchSettingsSection() {
  const [wsPath, setWsPath] = useState(getDeepResearchWorkspacePath);
  const [userId, setUserId] = useState(getDeepResearchUserId);

  // 进入时同步一次,防止外部修改
  useEffect(() => {
    setWsPath(getDeepResearchWorkspacePath());
    setUserId(getDeepResearchUserId());
  }, []);

  const persistPath = () => setDeepResearchWorkspacePath(wsPath);
  const persistUser = () => setDeepResearchUserId(userId);

  return (
    <div className="space-y-4 pt-2 border-t border-border">
      <div className="space-y-2">
        <Label htmlFor="dr-ws-path" className="flex items-center gap-2">
          <FolderTree className="h-3.5 w-3.5 text-primary" />
          深度研究工作区路径
        </Label>
        <Input
          id="dr-ws-path"
          value={wsPath}
          onChange={(e) => setWsPath(e.target.value)}
          onBlur={persistPath}
          placeholder="/data/research_workspaces"
          disabled={DR_WS_PATH_LOCKED}
        />
        <p className="text-xs text-muted-foreground">
          深度研究服务器上的目录。完整路径为
          <code className="mx-1">{`{path}/{userId}/{sessionId}`}</code>
          {DR_WS_PATH_LOCKED && <span className="ml-1 text-primary">(由环境变量 VITE_DR_WORKSPACE_PATH 锁定)</span>}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="dr-user-id" className="flex items-center gap-2">
          <User className="h-3.5 w-3.5 text-primary" />
          用户 ID(全局统一)
        </Label>
        <Input
          id="dr-user-id"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          onBlur={persistUser}
          placeholder="default-user"
          disabled={DR_USER_ID_LOCKED}
        />
        <p className="text-xs text-muted-foreground">
          深度研究 + 对话共用,作为 user_id / 目录段使用。
          {DR_USER_ID_LOCKED && <span className="ml-1 text-primary">(由环境变量 VITE_DR_USER_ID 锁定)</span>}
        </p>
      </div>
    </div>
  );
}
