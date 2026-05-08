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
import { CheckCircle2, Loader2, AlertCircle, Server, Telescope } from "lucide-react";
import {
  getApiBase,
  setApiBase,
  getResearchApiBase,
  setResearchApiBase,
} from "@/lib/apiBase";
import { toast } from "sonner";
import { DeepResearchSettingsSection } from "@/features/deep-research";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type TestState = "idle" | "testing" | "ok" | "fail";

async function pingHealth(base: string, path: string): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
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
  const [mainValue, setMainValue] = useState(getApiBase());
  const [researchValue, setResearchValue] = useState(getResearchApiBase());
  const [mainTest, setMainTest] = useState<TestState>("idle");
  const [researchTest, setResearchTest] = useState<TestState>("idle");

  const handleTest = async (
    which: "main" | "research",
  ) => {
    const raw = which === "main" ? mainValue : researchValue;
    const v = raw.trim().replace(/\/+$/, "");
    if (!v) {
      toast.error("请输入后端地址");
      return;
    }
    const setState = which === "main" ? setMainTest : setResearchTest;
    setState("testing");
    // 主接口探活 /api/hermes/health,深度研究探活根路径
    const ok = await pingHealth(
      v,
      which === "main" ? "/api/hermes/health" : "/v1/models",
    );
    if (!ok && which === "research") {
      // 回退试一下根路径
      const ok2 = await pingHealth(v, "/");
      setState(ok2 ? "ok" : "fail");
      return;
    }
    setState(ok ? "ok" : "fail");
  };

  const handleSave = () => {
    setApiBase(mainValue.trim().replace(/\/+$/, ""));
    setResearchApiBase(researchValue.trim().replace(/\/+$/, ""));
    toast.success("已保存,正在刷新...");
    setTimeout(() => window.location.reload(), 500);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>后端 API 设置</DialogTitle>
          <DialogDescription>
            分别配置主后端和深度研究后端地址。设置保存在浏览器本地。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-2">
          {/* ── 主后端 ── */}
          <div className="space-y-2">
            <Label htmlFor="api-base" className="flex items-center gap-2">
              <Server className="h-3.5 w-3.5 text-primary" />
              主后端地址
            </Label>
            <Input
              id="api-base"
              value={mainValue}
              onChange={(e) => {
                setMainValue(e.target.value);
                setMainTest("idle");
              }}
              placeholder="https://your-backend.example.com"
              onKeyDown={(e) => e.key === "Enter" && handleTest("main")}
            />
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                用于聊天、模板、技能等。探活 <code>/api/hermes/health</code>
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleTest("main")}
                disabled={mainTest === "testing"}
                className="h-7 text-xs"
              >
                {mainTest === "testing" ? (
                  <>
                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    测试中
                  </>
                ) : (
                  "测试"
                )}
              </Button>
            </div>
            {mainTest === "ok" && (
              <div className="flex items-center gap-2 text-xs text-success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                连接成功
              </div>
            )}
            {mainTest === "fail" && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5" />
                无法连接,请检查地址、运行状态及 CORS
              </div>
            )}
          </div>

          {/* ── 深度研究后端 ── */}
          <div className="space-y-2">
            <Label htmlFor="research-base" className="flex items-center gap-2">
              <Telescope className="h-3.5 w-3.5 text-primary" />
              深度研究接口地址
            </Label>
            <Input
              id="research-base"
              value={researchValue}
              onChange={(e) => {
                setResearchValue(e.target.value);
                setResearchTest("idle");
              }}
              placeholder="https://research-backend.example.com"
              onKeyDown={(e) => e.key === "Enter" && handleTest("research")}
            />
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                用于 <code>/v1/chat/completions</code> 流式深度研究。留空则使用主后端。
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleTest("research")}
                disabled={researchTest === "testing"}
                className="h-7 text-xs"
              >
                {researchTest === "testing" ? (
                  <>
                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    测试中
                  </>
                ) : (
                  "测试"
                )}
              </Button>
            </div>
            {researchTest === "ok" && (
              <div className="flex items-center gap-2 text-xs text-success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                连接成功
              </div>
            )}
            {researchTest === "fail" && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5" />
                无法连接,请检查地址、运行状态及 CORS
              </div>
            )}
          </div>

          <DeepResearchSettingsSection />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={handleSave}>保存并刷新</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
