import { useEffect, useRef, useState } from "react";
import { fetchOnlyOfficeConfig } from "@/lib/api";
import { Loader2, FileWarning, RefreshCw, Eye, Pencil, Quote, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Props {
  /** 工作区内文件相对路径 */
  workspacePath: string;
  /** 工作区名称 */
  ws: string;
  /** 文件名（用于显示） */
  name: string;
  /** 引用选中文本到 AI 对话 */
  onCite?: (text: string) => void;
  /** 直接发送选中文本到 AI 对话 */
  onSendToChat?: (text: string) => void;
}

type Phase = "loading" | "ready" | "error";

/**
 * 基于 OnlyOffice Document Server 的 Word/Excel/PPT 编辑器。
 * 通过动态加载 Document Server 的 API.js 脚本来初始化编辑器。
 */
export function OnlyOfficeEditor({ workspacePath, ws, name, onCite, onSendToChat }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorInstanceRef = useRef<any>(null);
  const connectorRef = useRef<any>(null);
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

  // 深度查找并初始化 Connector
  const ensureConnector = (): any => {
    if (connectorRef.current) return connectorRef.current;
    
    // 优先从 ref 获取，如果没有，尝试从全局 DocsAPI 实例列表中寻找
    let editor = editorInstanceRef.current;
    const DocsAPI = (window as any).DocsAPI;
    
    if (!editor && DocsAPI?.DocEditor?.instances) {
      // 尝试从 OnlyOffice 维护的全局实例列表中找
      const instances = DocsAPI.DocEditor.instances;
      const keys = Object.keys(instances);
      if (keys.length > 0) {
        editor = instances[keys[0]];
        editorInstanceRef.current = editor;
        console.log("[OnlyOffice] Instance recovered from global registry");
      }
    }

    if (!editor) {
      console.warn("[OnlyOffice] No editor instance found yet");
      return null;
    }

    // 检查 createConnector 方法
    if (typeof editor.createConnector !== "function") {
      // 某些版本可能在不同的路径下
      const potentialMethod = editor.createConnector || (editor.Service && editor.Service.createConnector);
      if (typeof potentialMethod !== "function") {
        console.warn("[OnlyOffice] createConnector method missing on instance. Available properties:", Object.keys(editor));
        return null;
      }
      editor.createConnector = potentialMethod; // 修正引用
    }

    try {
      connectorRef.current = editor.createConnector();
      console.log("[OnlyOffice] Connector successfully established");
      
      // 建立连接后，可以尝试监听事件（如果 API 支持）
      try {
        connectorRef.current.attachEvent("onChangeSelection", () => {
          console.log("[OnlyOffice] Selection changed event fired");
          // 可以在这里触发自动获取，但为了性能，我们目前还是在点击时获取最新值
        });
      } catch (e) { /* event might not be supported in all versions */ }
      
      return connectorRef.current;
    } catch (e) {
      console.error("[OnlyOffice] createConnector execution failed:", e);
      return null;
    }
  };

  // 尝试通过 Connector API 获取选中文本
  const tryConnectorGetText = (): Promise<string> => {
    return new Promise((resolve) => {
      const connector = ensureConnector();
      if (!connector) { resolve(""); return; }

      let resolved = false;
      const done = (v: string) => { if (!resolved) { resolved = true; resolve(v); } };
      // 超时兜底
      setTimeout(() => done(""), 2000);

      try {
        connector.callCommand(
          function () {
            // @ts-ignore - Api is a global in OnlyOffice plugin context
            var oDocument = Api.GetDocument(); // eslint-disable-line no-undef
            var oRange = oDocument.GetRangeBySelect();
            return oRange ? oRange.GetText() : "";
          },
          false, false,
          function (result: string) { done(result || ""); },
        );
      } catch {
        try {
          connector.executeMethod("GetSelectedText", null, (text: string) => { done(text || ""); });
        } catch { done(""); }
      }
    });
  };

  // 尝试从剪贴板读取文本
  const tryClipboardRead = async (): Promise<string> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
        return await navigator.clipboard.readText();
      }
    } catch { /* permission denied or not available */ }
    return "";
  };

  // 显示手动粘贴弹窗
  const showPasteDialog = (): Promise<string> => {
    return new Promise((resolve) => {
      const text = window.prompt(
        "请在编辑器中选中文本并复制 (Ctrl+C)，然后在下方粘贴 (Ctrl+V)：",
        "",
      );
      resolve(text?.trim() || "");
    });
  };

  // 获取选中文本：Connector → 剪贴板 → 手动粘贴
  const getSelectedText = async (callback: (text: string) => void) => {
    // 1. 先尝试 Connector API
    let text = await tryConnectorGetText();
    if (text.trim()) { callback(text.trim()); return; }

    // 2. Connector 不可用时的最后手段：尝试剪贴板（不再弹出 prompt，除非绝对必要）
    text = await tryClipboardRead();
    if (text.trim()) { 
      callback(text.trim()); 
      return; 
    }

    toast.error("无法直接获取内容，请先在 Word 中执行【复制 (Ctrl+C)】操作后再试", { duration: 5000 });
  };

  const [clipboardReady, setClipboardReady] = useState(false);

  // 从剪贴板读取并执行回调（二次点击模式）
  const readClipboardAndAct = async (callback: (text: string) => void) => {
    let text = await tryClipboardRead();
    if (text.trim()) {
      callback(text.trim());
      setClipboardReady(false);
      return;
    }
    // 剪贴板也失败，弹窗
    text = await showPasteDialog();
    if (text.trim()) {
      callback(text.trim());
    } else {
      toast.info("未获取到文本");
    }
    setClipboardReady(false);
  };

  const handleCiteToChat = async () => {
    // 先尝试 Connector
    const text = await tryConnectorGetText();
    if (text.trim()) {
      onCite?.(text.trim());
      toast.success("已添加引用到对话", { description: `「${text.trim().slice(0, 40)}${text.trim().length > 40 ? "…" : ""}」` });
      return;
    }
    // Connector 不可用：提示用户复制后再次点击
    if (!clipboardReady) {
      toast.info("请先在编辑器中选中并复制文本 (Ctrl+C)，然后再次点击此按钮", { duration: 4000 });
      setClipboardReady(true);
      return;
    }
    // 第二次点击：从剪贴板读取
    await readClipboardAndAct((t) => {
      onCite?.(t);
      toast.success("已添加引用到对话", { description: `「${t.slice(0, 40)}${t.length > 40 ? "…" : ""}」` });
    });
  };

  const handleSendToChat = async () => {
    const text = await tryConnectorGetText();
    if (text.trim()) {
      onSendToChat?.(text.trim());
      toast.success("已发送到 AI 对话");
      return;
    }
    if (!clipboardReady) {
      toast.info("请先在编辑器中选中并复制文本 (Ctrl+C)，然后再次点击此按钮", { duration: 4000 });
      setClipboardReady(true);
      return;
    }
    await readClipboardAndAct((t) => {
      onSendToChat?.(t);
      toast.success("已发送到 AI 对话");
    });
  };

  // 初始化编辑器
  const initEditor = async (currentMode: "edit" | "view") => {
    setPhase("loading");
    setErrorMsg("");

    // 先销毁旧连接器和实例
    if (connectorRef.current) {
      try { connectorRef.current.disconnect(); } catch { /* ignore */ }
      connectorRef.current = null;
    }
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
            console.log("[OnlyOffice] onAppReady fired, editor instance:", !!editorInstanceRef.current);
            setPhase("ready");
          },
          onDocumentReady: () => {
            console.log("[OnlyOffice] onDocumentReady fired, editor instance:", !!editorInstanceRef.current);
            console.log("[OnlyOffice] createConnector available:", typeof editorInstanceRef.current?.createConnector);
            setPhase("ready");
            // 尝试预创建 Connector（不阻塞，失败时按钮点击会重试）
            try {
              if (editorInstanceRef.current?.createConnector) {
                connectorRef.current = editorInstanceRef.current.createConnector();
                console.log("[OnlyOffice] Connector pre-created in onDocumentReady");
              }
            } catch (e) {
              console.warn("[OnlyOffice] pre-create connector failed (will retry on click):", e);
            }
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
      if (connectorRef.current) {
        try { connectorRef.current.disconnect(); } catch { /* ignore */ }
        connectorRef.current = null;
      }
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
          {/* 引用到对话按钮 */}
          {onCite && (
            <button
              onClick={handleCiteToChat}
              className={cn(
                "h-6 px-2 text-[11px] rounded flex items-center gap-1 transition-colors",
                clipboardReady
                  ? "bg-primary/20 text-primary animate-pulse"
                  : "bg-[hsl(var(--surface-2))] text-muted-foreground hover:bg-primary/10 hover:text-primary",
              )}
              title={clipboardReady ? "已复制？点击此按钮粘贴引用" : "选中并复制文本 (Ctrl+C) 后点击"}
            >
              <Quote className="w-3 h-3" /> {clipboardReady ? "点击粘贴引用" : "引用到对话"}
            </button>
          )}
          {/* 发送到 AI 按钮 */}
          {onSendToChat && (
            <button
              onClick={handleSendToChat}
              className={cn(
                "h-6 px-2 text-[11px] rounded flex items-center gap-1 transition-colors",
                clipboardReady
                  ? "bg-primary/20 text-primary animate-pulse"
                  : "bg-[hsl(var(--surface-2))] text-muted-foreground hover:bg-primary/10 hover:text-primary",
              )}
              title={clipboardReady ? "已复制？点击发送到AI" : "选中并复制文本 (Ctrl+C) 后点击"}
            >
              <Sparkles className="w-3 h-3" /> {clipboardReady ? "点击发送AI" : "发送到AI"}
            </button>
          )}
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
