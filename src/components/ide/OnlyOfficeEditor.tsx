import { useEffect, useRef, useState } from "react";
import { fetchOnlyOfficeConfig } from "@/lib/api";
import { Loader2, FileWarning, RefreshCw, Eye, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  /** 工作区内文件相对路径 */
  workspacePath: string;
  /** 工作区名称 */
  ws: string;
  /** 文件名（用于显示） */
  name: string;
}

type Phase = "loading" | "ready" | "error";

/**
 * 基于 OnlyOffice Document Server 的 Word/Excel/PPT 编辑器。
 * 通过动态加载 Document Server 的 API.js 脚本来初始化编辑器。
 */
export function OnlyOfficeEditor({ workspacePath, ws, name }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorInstanceRef = useRef<any>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [mode, setMode] = useState<"edit" | "view">("edit");
  const [docServerUrl, setDocServerUrl] = useState("");
  const [containerId] = useState(() => `onlyoffice-${Math.random().toString(36).substring(2, 10)}`);

  // 加载 OnlyOffice API 脚本
  const loadScript = (url: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const scriptUrl = `${url}/web-apps/apps/api/documents/api.js`;
      // 检查是否已加载
      const existing = document.querySelector(`script[src="${scriptUrl}"]`);
      if (existing) {
        resolve();
        return;
      }
      const script = document.createElement("script");
      script.src = scriptUrl;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`无法加载 OnlyOffice API 脚本: ${scriptUrl}`));
      document.head.appendChild(script);
    });
  };

  // 初始化编辑器
  const initEditor = async (currentMode: "edit" | "view") => {
    setPhase("loading");
    setErrorMsg("");

    // 先销毁旧实例
    if (editorInstanceRef.current) {
      try {
        editorInstanceRef.current.destroyEditor();
      } catch { /* ignore */ }
      editorInstanceRef.current = null;
    }

    try {
      // 获取后端配置
      const data = await fetchOnlyOfficeConfig(workspacePath, ws, currentMode);
      setDocServerUrl(data.documentServerUrl);

      // 加载 Document Server 的 JS API
      await loadScript(data.documentServerUrl);

      // 确保 DocsAPI 全局可用
      const DocsAPI = (window as any).DocsAPI;
      if (!DocsAPI) {
        throw new Error("OnlyOffice API 加载失败，DocsAPI 不可用");
      }

      // 清理容器
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }

      // 创建编辑器实例
      editorInstanceRef.current = new DocsAPI.DocEditor(containerId, {
        ...data.config,
        events: {
          onAppReady: () => {
            setPhase("ready");
          },
          onDocumentReady: () => {
            setPhase("ready");
          },
          onError: (event: any) => {
            console.error("[OnlyOffice] Error:", event);
            setErrorMsg(event?.data?.message || "编辑器出错");
            setPhase("error");
          },
        },
      });
    } catch (e: any) {
      console.error("[OnlyOffice] Init failed:", e);
      setErrorMsg(e?.message || "初始化编辑器失败");
      setPhase("error");
    }
  };

  // 当 workspacePath / ws / mode 改变时重新初始化
  useEffect(() => {
    initEditor(mode);

    return () => {
      if (editorInstanceRef.current) {
        try {
          editorInstanceRef.current.destroyEditor();
        } catch { /* ignore */ }
        editorInstanceRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspacePath, ws, mode]);

  const toggleMode = () => {
    setMode((prev) => (prev === "edit" ? "view" : "edit"));
  };

  if (phase === "error") {
    return (
      <div className="h-full grid place-items-center bg-[hsl(var(--surface-2))] p-6">
        <div className="max-w-md text-center space-y-3">
          <FileWarning className="w-8 h-8 mx-auto text-warning" />
          <h3 className="text-sm font-semibold">无法加载 {name}</h3>
          <p className="text-xs text-muted-foreground whitespace-pre-line">{errorMsg}</p>
          <p className="text-xs text-muted-foreground">
            请确保 OnlyOffice Document Server 已启动并可访问。
          </p>
          <button
            onClick={() => initEditor(mode)}
            className="mt-2 h-8 px-3 text-xs rounded-md border border-border hover:bg-background flex items-center gap-1 mx-auto"
          >
            <RefreshCw className="w-3 h-3" /> 重试
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-background">
      {/* 工具栏 */}
      <div className="h-9 px-3 border-b border-border bg-[hsl(var(--surface))] flex items-center justify-between text-xs">
        <span className="truncate text-muted-foreground">{name}</span>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleMode}
            className={cn(
              "h-6 px-2 text-[11px] rounded flex items-center gap-1 transition-colors",
              mode === "edit"
                ? "bg-primary/10 text-primary hover:bg-primary/20"
                : "bg-[hsl(var(--surface-2))] text-muted-foreground hover:bg-[hsl(var(--surface-2))]/80",
            )}
            title={mode === "edit" ? "切换到预览模式" : "切换到编辑模式"}
          >
            {mode === "edit" ? (
              <><Pencil className="w-3 h-3" /> 编辑中</>
            ) : (
              <><Eye className="w-3 h-3" /> 预览中</>
            )}
          </button>
        </div>
      </div>

      {/* 编辑器容器 */}
      <div className="flex-1 min-h-0 relative">
        {phase === "loading" && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-[hsl(var(--surface-2))]">
            <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
              正在加载 OnlyOffice 编辑器…
            </div>
          </div>
        )}
        <div
          id={containerId}
          ref={containerRef}
          className="w-full h-full"
        />
      </div>
    </div>
  );
}
