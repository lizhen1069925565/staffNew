import { useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";
import { AlertCircle, CheckCircle2, Loader2, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Status = "checking" | "online" | "offline";

interface Props {
  children: React.ReactNode;
}

/**
 * 在挂载真正的 IDE 之前,先检查 v-writer Python 后端是否可达。
 * 后端不可达时显示引导页,避免页面被无限失败的请求淹没。
 */
export function BackendStatusGate({ children }: Props) {
  const [status, setStatus] = useState<Status>("checking");
  const [bypass, setBypass] = useState(false);

  useEffect(() => {
    let aborted = false;
    const check = async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res = await fetch(`${API_BASE}/api/hermes/health`, {
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!aborted) setStatus(res.ok ? "online" : "offline");
      } catch {
        if (!aborted) setStatus("offline");
      }
    };
    check();
    return () => {
      aborted = true;
    };
  }, []);

  if (bypass || status === "online") return <>{children}</>;

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <Card className="max-w-2xl w-full p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="rounded-full bg-primary/10 p-3">
            <Server className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold">V-Writer</h1>
            <p className="text-sm text-muted-foreground">
              一个基于 AI 的中文写作 IDE
            </p>
          </div>
        </div>

        <div className="rounded-lg border bg-muted/40 p-4 flex items-start gap-3">
          {status === "checking" ? (
            <Loader2 className="h-5 w-5 mt-0.5 animate-spin text-muted-foreground" />
          ) : (
            <AlertCircle className="h-5 w-5 mt-0.5 text-destructive" />
          )}
          <div className="space-y-1">
            <p className="font-medium">
              {status === "checking"
                ? "正在检测后端服务..."
                : "无法连接到 Python 后端"}
            </p>
            <p className="text-sm text-muted-foreground break-all">
              地址:<code>{API_BASE}</code>
            </p>
          </div>
        </div>

        {status === "offline" && (
          <div className="space-y-4 text-sm leading-relaxed">
            <p>
              V-Writer 的前端已成功导入到 Lovable,但它依赖一个独立的
              <strong> Python (FastAPI) 后端</strong>来管理工作区、文档、模板、AI
              对话等所有数据。
            </p>

            <div>
              <p className="font-medium mb-2">你有两种方式让它跑起来:</p>
              <ol className="list-decimal pl-5 space-y-2">
                <li>
                  <strong>本地运行后端</strong>:克隆
                  <code className="mx-1">xsun15/v-writer</code> 仓库,进入
                  <code className="mx-1">backend/</code> 目录,运行
                  <code className="mx-1">uvicorn main:app --port 8000</code>,
                  然后刷新本页。
                </li>
                <li>
                  <strong>部署后端到服务器</strong>(如 Railway / Fly.io /
                  自有服务器),拿到公网地址后,在 Lovable 项目根目录的
                  <code className="mx-1">.env</code> 加一行:
                  <pre className="mt-2 rounded bg-muted p-2 text-xs overflow-x-auto">
VITE_API_BASE=https://your-backend.example.com
                  </pre>
                </li>
              </ol>
            </div>

            <p className="text-muted-foreground text-xs">
              💡 长期方案:把后端逻辑用 Lovable Cloud 的 Edge Functions 重写,
              即可一键部署、无需独立服务器。
            </p>

            <div className="flex items-center gap-2 pt-2">
              <Button onClick={() => window.location.reload()}>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                重新检测
              </Button>
              <Button variant="outline" onClick={() => setBypass(true)}>
                仍然进入(界面将无数据)
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
