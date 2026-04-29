import { useState, useEffect, useCallback } from "react";
import {
  Smartphone, RefreshCw, Wifi, WifiOff, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  fetchWechatSessions,
  type HermesSession,
} from "@/lib/api";
import { ScrollArea } from "@/components/ui/scroll-area";

/* ─── 主面板：微信连接状态（纯状态查看，聊天已集成到主面板） ─── */
export function WechatPanel({ onClose }: { onClose?: () => void }) {
  const [weixinConnected, setWeixinConnected] = useState(false);
  const [ilinkRunning, setIlinkRunning] = useState(false);
  const [wechatSession, setWechatSession] = useState<HermesSession | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchWechatSessions();
      setWeixinConnected(data.weixin_connected || data.ilink_poll_running);
      setIlinkRunning(data.ilink_poll_running);
      if (data.sessions.length > 0) {
        setWechatSession(data.sessions[0]);
      }
    } catch {
      setWeixinConnected(false);
      setIlinkRunning(false);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 10000);
    return () => clearInterval(interval);
  }, [refresh]);

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">微信桥接</span>
        <div className="flex items-center gap-1">
          {weixinConnected && <span title="微信已连接"><Wifi className="w-3 h-3 text-green-500" /></span>}
          {!weixinConnected && <span title="未连接"><WifiOff className="w-3 h-3 text-red-400" /></span>}
          <button
            onClick={refresh}
            className="p-1 rounded hover:bg-[hsl(var(--surface-2))]"
            title="刷新"
          >
            <RefreshCw className={cn("w-3 h-3 text-muted-foreground", loading && "animate-spin")} />
          </button>
          {onClose && (
            <button onClick={onClose} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]">
              <X className="w-3 h-3 text-muted-foreground" />
            </button>
          )}
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-3">
          {/* 连接状态 */}
          {weixinConnected ? (
            <div className="rounded-md border border-green-200 bg-green-50 dark:bg-green-900/20 dark:border-green-800 px-3 py-3 text-[11px] text-green-700 dark:text-green-300">
              <div className="flex items-center gap-1.5 font-medium mb-1">
                <Wifi className="w-3.5 h-3.5" /> 微信已连接
              </div>
              <div className="text-green-600 dark:text-green-400">
                iLink 长轮询运行中，消息双向同步已启用。
              </div>
              {ilinkRunning && (
                <div className="mt-1.5 text-[10px] text-green-500">iLink Poll: 运行中</div>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 px-3 py-3 text-[11px] text-red-700 dark:text-red-300">
              <div className="flex items-center gap-1.5 font-medium mb-1">
                <WifiOff className="w-3.5 h-3.5" /> 微信未连接
              </div>
              <div className="text-red-600 dark:text-red-400">
                请确保 Hermes Agent 已启动并完成微信扫码登录。
              </div>
            </div>
          )}

          {/* 微信会话信息 */}
          {wechatSession && (
            <div className="rounded-md border border-border px-3 py-2">
              <div className="flex items-center gap-2 mb-1">
                <Smartphone className="w-3.5 h-3.5 text-green-500" />
                <span className="text-xs font-medium">微信会话</span>
                {weixinConnected && (
                  <span className="text-[8px] px-1 py-0.5 rounded border border-green-300 text-green-600">同步</span>
                )}
              </div>
              <div className="text-[10px] text-muted-foreground space-y-0.5">
                <div>消息数: {wechatSession.message_count ?? "-"}</div>
                <div>最后活跃: {wechatSession.updated_at ?? "-"}</div>
              </div>
            </div>
          )}

          {/* 操作提示 */}
          <div className="text-[10px] text-muted-foreground px-1">
            微信会话已集成到主聊天面板，在对话列表中选择「微信会话」即可发消息，AI 回复自动同步到微信。
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
