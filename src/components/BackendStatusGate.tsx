import { useEffect, useState } from "react";
import { getApiBase, setApiBase } from "@/lib/api";
import { AlertCircle, CheckCircle2, Loader2, Server, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

type Status = "checking" | "online" | "offline";

interface Props {
  children: React.ReactNode;
}

async function pingBackend(base: string, timeoutMs = 4000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}/api/hermes/health`, {
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 在挂载真正的 IDE 之前,先检查 v-writer Python 后端是否可达。
 * 后端不可达时显示设置界面,允许用户填入后端地址。
 */
export function BackendStatusGate({ children }: Props) {
  const [status, setStatus] = useState<Status>("checking");
  const [bypass, setBypass] = useState(false);
  const [input, setInput] = useState(getApiBase());
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let aborted = false;
    (async () => {
      const ok = await pingBackend(getApiBase());
      if (!aborted) setStatus(ok ? "online" : "offline");
    })();
    return () => {
      aborted = true;
    };
  }, []);

  const handleTestAndSave = async () => {
    const value = input.trim().replace(/\/+$/, "");
    if (!value) {
      toast.error("请输入后端地址");
      return;
    }
    setTesting(true);
    const ok = await pingBackend(value);
    setTesting(false);
    if (ok) {
      setApiBase(value);
      toast.success("后端连接成功!");
      setStatus("online");
    } else {
      toast.error("无法连接,请检查地址是否正确、后端是否运行,以及是否有 CORS 问题");
    }
  };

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
          <div className="space-y-1 flex-1">
            <p className="font-medium">
              {status === "checking" ? "正在检测后端服务..." : "无法连接到后端"}
            </p>
            <p className="text-sm text-muted-foreground break-all">
              当前地址:<code>{getApiBase()}</code>
            </p>
          </div>
        </div>

        {status === "offline" && (
          <div className="space-y-5 text-sm">
            <div className="space-y-2">
              <Label htmlFor="api-base" className="flex items-center gap-2 font-medium">
                <Settings className="h-4 w-4" />
                后端 API 地址
              </Label>
              <Input
                id="api-base"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="https://your-backend.example.com"
                onKeyDown={(e) => e.key === "Enter" && handleTestAndSave()}
              />
              <p className="text-xs text-muted-foreground">
                填入你部署的 Python 后端公网地址,无需 <code>/api</code> 后缀。
                设置会保存在浏览器本地。
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button onClick={handleTestAndSave} disabled={testing}>
                {testing ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    正在测试...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    测试并保存
                  </>
                )}
              </Button>
              <Button variant="outline" onClick={() => setBypass(true)}>
                跳过(界面将无数据)
              </Button>
            </div>

            <div className="border-t pt-4 space-y-2 text-xs text-muted-foreground leading-relaxed">
              <p className="font-medium text-foreground">还没有部署后端?</p>
              <p>
                v-writer 的 Python 后端代码在
                <code className="mx-1">github.com/xsun15/v-writer</code> 的
                <code className="mx-1">backend/</code> 目录,需要部署到一台公网服务器
                (如 Railway / Fly.io / 自有 VPS)。
              </p>
              <p>
                ⚠️ 如果后端没有开启 <strong>CORS</strong> 允许本预览域名访问,
                浏览器会拒绝请求。后端需要返回:
                <code className="block mt-1 p-2 bg-muted rounded">
                  Access-Control-Allow-Origin: *
                </code>
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
