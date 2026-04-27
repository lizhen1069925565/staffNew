import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { getApiBase, setApiBase } from "@/lib/api";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type TestState = "idle" | "testing" | "ok" | "fail";

async function pingBackend(base: string): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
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

export function BackendSettingsDialog({ open, onOpenChange }: Props) {
  const [value, setValue] = useState(getApiBase());
  const [test, setTest] = useState<TestState>("idle");

  const handleTest = async () => {
    const v = value.trim().replace(/\/+$/, "");
    if (!v) {
      toast.error("请输入后端地址");
      return;
    }
    setTest("testing");
    const ok = await pingBackend(v);
    setTest(ok ? "ok" : "fail");
  };

  const handleSave = () => {
    const v = value.trim().replace(/\/+$/, "");
    setApiBase(v);
    toast.success("已保存,正在刷新...");
    setTimeout(() => window.location.reload(), 500);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>后端 API 设置</DialogTitle>
          <DialogDescription>
            配置 v-writer Python 后端的公网地址。设置保存在浏览器本地。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="api-base">后端地址</Label>
            <Input
              id="api-base"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setTest("idle");
              }}
              placeholder="https://your-backend.example.com"
              onKeyDown={(e) => e.key === "Enter" && handleTest()}
            />
            <p className="text-xs text-muted-foreground">
              无需 <code>/api</code> 后缀。后端需开启 CORS 允许本域名访问。
            </p>
          </div>

          {test === "ok" && (
            <div className="flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="h-4 w-4" />
              连接成功!可以保存。
            </div>
          )}
          {test === "fail" && (
            <div className="flex items-center gap-2 text-sm text-destructive">
              <AlertCircle className="h-4 w-4" />
              无法连接,请检查地址、后端运行状态及 CORS 配置。
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleTest} disabled={test === "testing"}>
            {test === "testing" ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                测试中...
              </>
            ) : (
              "测试连接"
            )}
          </Button>
          <Button onClick={handleSave}>保存并刷新</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
