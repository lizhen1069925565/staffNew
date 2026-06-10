import { useState, useEffect, useCallback } from "react";
import {
  Smartphone, RefreshCw, Wifi, WifiOff, X, Trash2, AlertTriangle, Shield, Users, Loader2, LogOut,
} from "lucide-react";
import { useWechatHealth } from "@/hooks/useWechatHealth";
import { cn } from "@/lib/utils";
import {
  fetchWechatSessions,
  wechatLogoutAccount,
  wechatDeleteAccount,
  adminListWeixinBindings,
  adminCleanupWeixinUser,
  adminCleanupAllWeixin,
  adminDeleteUser,
  type HermesSession,
  type WeixinBinding,
} from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/* ─── 微信连接状态面板（普通用户） ─── */
function WechatStatusPanel({ onClose, onSyncConversations, hermesConnected = false }: { onClose?: () => void; onSyncConversations?: () => Promise<void>; hermesConnected?: boolean }) {
  const [weixinConnected, setWeixinConnected] = useState(false);
  const [ilinkRunning, setIlinkRunning] = useState(false);
  const [wechatSession, setWechatSession] = useState<HermesSession | null>(null);
  const [loading, setLoading] = useState(false);
  // ★ health 状态（共享轮询，不自行调用 wechatHealth）
  const { wechatHealthState: health, stopPolling } = useWechatHealth();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchWechatSessions();
      setWeixinConnected(data.weixin_connected || data.ilink_poll_running || health.connected);
      setIlinkRunning(data.ilink_poll_running);
      if (data.sessions.length > 0) {
        setWechatSession(data.sessions[0]);
      }
    } catch {
      setWeixinConnected(false);
      setIlinkRunning(false);
    }
    setLoading(false);
  }, [health.connected]);

  const [rebinding, setRebinding] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // 断开连接（保留凭证，下次可直接重连）
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      if (health.account_id) {
        await wechatLogoutAccount(health.account_id);
        toast({ title: "已断开微信连接", description: "凭证已保留，重启 Gateway 或重新扫码可直接重连" });
        refresh();
      }
    } catch (err: any) {
      toast({ title: "断开失败", description: err.message, variant: "destructive" });
    } finally {
      setLoggingOut(false);
    }
  };

  // 彻底删除凭证并跳转到微信会话重新扫码
  const handleRebind = async () => {
    setRebinding(true);
    stopPolling(); // ★ 停止轮询，回到未连接状态
    try {
      if (health.account_id) {
        // 尝试删除，账号不存在也继续（无伤大雅）
        try {
          await wechatDeleteAccount(health.account_id);
          toast({ title: "已删除微信凭证" });
        } catch (err: any) {
          // 账号可能已被清理，忽略错误继续流程
          if (!String(err.message).includes("不存在")) throw err;
        }
      }
      // 刷新并跳转到微信会话
      refresh();
      if (onSyncConversations) await onSyncConversations();
    } catch (err: any) {
      toast({
        title: "重新绑定失败",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setRebinding(false);
    }
  };

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 10000);
    // 监听全局微信绑定成功事件，立即刷新
    const onBound = () => { refresh(); };
    window.addEventListener("wechat-bound", onBound);
    return () => { clearInterval(interval); window.removeEventListener("wechat-bound", onBound); };
  }, [refresh]);

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">微信桥接</span>
        <div className="flex items-center gap-1">
          {weixinConnected && <span title="微信已连接"><Wifi className="w-3 h-3 text-green-500" /></span>}
          {!weixinConnected && <span title="未连接"><WifiOff className="w-3 h-3 text-red-400" /></span>}
          <button onClick={refresh} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="刷新">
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
          {weixinConnected ? (
            <div className="rounded-md border border-green-200 bg-green-50 dark:bg-green-900/20 dark:border-green-800 px-3 py-3 text-[11px] text-green-700 dark:text-green-300">
              <div className="flex items-center gap-1.5 font-medium mb-1">
                <Wifi className="w-3.5 h-3.5" /> 微信已连接
              </div>
              <div className="text-green-600 dark:text-green-400 space-y-0.5">
                <div>iLink 长轮询运行中，消息双向同步已启用。</div>
                {health.account_id && <div>Bot: {health.account_id}</div>}
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 px-3 py-3 text-[11px] text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-1.5 font-medium mb-1">
                {health.connected ? <WifiOff className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                {health.connected ? "微信未连接" : hermesConnected ? "微信桥接未就绪" : "Hermes 服务未就绪"}
              </div>
              <div className="text-amber-600 dark:text-amber-400 space-y-0.5">
                {!health.connected && hermesConnected && (
                  <div>Hermes 服务正常，请扫码绑定微信。</div>
                )}
                {!health.connected && !hermesConnected && (
                  <div>请确保 Hermes Agent 已启动并完成微信扫码登录。</div>
                )}
                {health.connected && !weixinConnected && (
                  <div>请点击下方「扫码绑定微信」完成微信关联。</div>
                )}
                {health.error && <div className="text-red-500">错误: {health.error}</div>}
              </div>
            </div>
          )}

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

          {/* 已绑定微信时：断开 / 重新扫码 */}
          {weixinConnected && (
            <div className="space-y-1.5">
              <button
                onClick={handleLogout}
                disabled={loggingOut}
                className="w-full h-8 rounded-md border border-border bg-[hsl(var(--surface-2))] text-xs text-muted-foreground flex items-center justify-center gap-1.5 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200 transition disabled:opacity-60"
                title="断开连接，保留凭证"
              >
                {loggingOut ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <LogOut className="w-3 h-3" />
                )}
                {loggingOut ? "断开中…" : "断开连接"}
              </button>
              <button
                onClick={handleRebind}
                disabled={rebinding}
                className="w-full h-8 rounded-md border border-border bg-[hsl(var(--surface-2))] text-xs text-muted-foreground flex items-center justify-center gap-1.5 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition disabled:opacity-60"
                title="彻底删除凭证并重新扫码登录"
              >
                {rebinding ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Trash2 className="w-3 h-3" />
                )}
                {rebinding ? "重新绑定中…" : "重新扫码登录"}
              </button>
            </div>
          )}

          <div className="text-[10px] text-muted-foreground px-1">
            微信会话已集成到主聊天面板，在对话列表中选择「微信会话」即可发消息，AI 回复自动同步到微信。
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}

/* ─── Admin 微信绑定管理面板 ─── */
function AdminWechatPanel() {
  const [bindings, setBindings] = useState<WeixinBinding[]>([]);
  const [wslAccounts, setWslAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmUser, setConfirmUser] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminListWeixinBindings();
      setBindings(data.bindings);
      setWslAccounts(data.wsl_accounts);
    } catch (err: any) {
      toast({ title: "加载失败", description: err.message, variant: "destructive" });
    }
    setLoading(false);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const handleCleanupUser = async (userId: string) => {
    setCleaning(true);
    try {
      const result = await adminCleanupWeixinUser(userId);
      toast({ title: "清理成功", description: result.message });
      setConfirmUser(null);
      refresh();
    } catch (err: any) {
      toast({ title: "清理失败", description: err.message, variant: "destructive" });
    }
    setCleaning(false);
  };

  const handleCleanupAll = async () => {
    setCleaning(true);
    try {
      const result = await adminCleanupAllWeixin();
      toast({ title: "全部清理成功", description: result.message });
      setConfirmAll(false);
      refresh();
    } catch (err: any) {
      toast({ title: "清理失败", description: err.message, variant: "destructive" });
    }
    setCleaning(false);
  };

  const handleDeleteUser = async (userId: string) => {
    setCleaning(true);
    try {
      const result = await adminDeleteUser(userId);
      toast({ title: "用户已删除", description: result.message });
      setConfirmDeleteUser(null);
      refresh();
    } catch (err: any) {
      toast({ title: "删除失败", description: err.message, variant: "destructive" });
    }
    setCleaning(false);
  };

  const boundUsers = bindings.filter((b) => b.bound);
  const unboundUsers = bindings.filter((b) => !b.bound);

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="flex items-center justify-between px-3 h-9 border-b border-border shrink-0">
        <div className="flex items-center gap-1.5">
          <Shield className="w-3 h-3 text-primary" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-subtle">微信绑定管理</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={refresh} className="p-1 rounded hover:bg-[hsl(var(--surface-2))]" title="刷新">
            <RefreshCw className={cn("w-3 h-3 text-muted-foreground", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-3">
          {/* 统计 */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Users className="w-3.5 h-3.5" />
              <span>已绑定 {boundUsers.length} / {bindings.length} 个用户</span>
            </div>
            {boundUsers.length > 0 && (
              <button
                onClick={() => setConfirmAll(true)}
                disabled={cleaning}
                className="h-6 px-2 rounded text-[10px] font-medium bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition disabled:opacity-50 dark:bg-red-900/20 dark:border-red-800 dark:text-red-400"
              >
                全部清理
              </button>
            )}
          </div>

          {/* WSL 账号 */}
          {wslAccounts.length > 0 && (
            <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-900/20 dark:border-blue-800 px-3 py-2">
              <div className="text-[10px] font-medium text-blue-700 dark:text-blue-300 mb-1">
                WSL 微信账号文件 ({wslAccounts.length})
              </div>
              {wslAccounts.map((acc, i) => (
                <div key={i} className="text-[9px] text-blue-600 dark:text-blue-400 ml-2">
                  {acc.account_id || acc.bot_id || `账号${i + 1}`}
                </div>
              ))}
            </div>
          )}

          {/* 已绑定用户列表 */}
          {boundUsers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">已绑定</div>
              {boundUsers.map((b) => (
                <div key={b.user_id} className="rounded-md border border-border px-3 py-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-3 h-3 text-green-500" />
                      <span className="text-xs font-medium">{b.user_id}</span>
                      {b.poll_running && (
                        <span className="text-[8px] px-1 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                          运行中
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => setConfirmUser(b.user_id)}
                      disabled={cleaning}
                      className="h-6 px-2 rounded text-[10px] font-medium bg-orange-50 text-orange-600 border border-orange-200 hover:bg-orange-100 transition disabled:opacity-50 dark:bg-orange-900/20 dark:border-orange-800 dark:text-orange-400"
                    >
                      <Trash2 className="w-3 h-3 inline mr-0.5" /> 清理
                    </button>
                  </div>
                  <div className="mt-1 text-[10px] text-muted-foreground space-y-0.5">
                    <div>Bot ID: {b.bot_id || "-"}</div>
                    <div>微信用户: {b.wx_user_id || "-"}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 未绑定用户列表 */}
          {unboundUsers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">未绑定</div>
              {unboundUsers.map((b) => {
                const isProtected = ["admin"].includes(b.user_id);
                return (
                  <div
                    key={b.user_id}
                    className={cn(
                      "rounded-md border px-3 py-2",
                      b.is_orphan
                        ? "border-amber-300 bg-amber-50/40 dark:bg-amber-900/10 dark:border-amber-800"
                        : "border-dashed border-border opacity-80"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <WifiOff className="w-3 h-3 text-muted-foreground" />
                        <span className="text-xs">{b.user_id}</span>
                        {b.is_orphan && (
                          <span className="text-[8px] px-1 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                            孤儿(无 profile)
                          </span>
                        )}
                        {b.has_profile && (
                          <span className="text-[8px] px-1 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            profile 存在
                          </span>
                        )}
                      </div>
                      {!isProtected && (
                        <button
                          onClick={() => setConfirmDeleteUser(b.user_id)}
                          disabled={cleaning}
                          className="h-6 px-2 rounded text-[10px] font-medium bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition disabled:opacity-50 dark:bg-red-900/20 dark:border-red-800 dark:text-red-400"
                        >
                          <Trash2 className="w-3 h-3 inline mr-0.5" /> 删除
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {bindings.length === 0 && !loading && (
            <div className="text-center py-8 text-xs text-muted-foreground">
              暂无用户数据
            </div>
          )}
        </div>
      </ScrollArea>

      {/* 确认清理单个用户对话框 */}
      <Dialog open={!!confirmUser} onOpenChange={(v) => !v && setConfirmUser(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-orange-500" />
              确认清理微信绑定
            </DialogTitle>
            <DialogDescription>
              将清理用户 <span className="font-semibold text-foreground">{confirmUser}</span> 的微信绑定状态，包括：
              <br />• 停止该用户的 iLink 轮询
              <br />• 删除本地状态文件
              <br />• 清理 WSL 中的微信账号文件和 .env 配置
              <br />• 停止对应的 Hermes gateway 进程
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmUser(null)} disabled={cleaning}>取消</Button>
            <Button variant="destructive" size="sm" onClick={() => confirmUser && handleCleanupUser(confirmUser)} disabled={cleaning}>
              {cleaning ? "清理中..." : "确认清理"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 确认清理全部对话框 */}
      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-500" />
              确认清理所有微信绑定
            </DialogTitle>
            <DialogDescription>
              将清理 <span className="font-semibold text-foreground">{boundUsers.length}</span> 个用户的微信绑定状态，包括：
              <br />• 停止所有 iLink 轮询
              <br />• 重置所有用户的绑定状态
              <br />• 清理 WSL 中的所有微信账号文件
              <br />• 清理所有 profile .env 中的 WEIXIN 配置
              <br />• 停止所有 Hermes gateway 进程
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmAll(false)} disabled={cleaning}>取消</Button>
            <Button variant="destructive" size="sm" onClick={handleCleanupAll} disabled={cleaning}>
              {cleaning ? "清理中..." : "全部清理"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 确认彻底删除用户对话框 */}
      <Dialog open={!!confirmDeleteUser} onOpenChange={(v) => !v && setConfirmDeleteUser(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-500" />
              确认彻底删除用户
            </DialogTitle>
            <DialogDescription>
              将彻底删除用户 <span className="font-semibold text-foreground">{confirmDeleteUser}</span>，包括：
              <br />• 删除 ilink_state / ilink_messages 文件
              <br />• 删除对应的 hermes profile 与目录
              <br />• 停掉对应的 gateway 进程
              <br />• 清理内存映射
              <br />⚠️ 操作不可恢复，请谨慎确认
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmDeleteUser(null)} disabled={cleaning}>取消</Button>
            <Button variant="destructive" size="sm" onClick={() => confirmDeleteUser && handleDeleteUser(confirmDeleteUser)} disabled={cleaning}>
              {cleaning ? "删除中..." : "彻底删除"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── 主面板：根据用户角色切换 ─── */
export function WechatPanel({ onClose, currentUser, onSyncConversations, hermesConnected }: { onClose?: () => void; currentUser?: string; onSyncConversations?: () => Promise<void>; hermesConnected?: boolean }) {
  if (currentUser === "admin") {
    return <AdminWechatPanel />;
  }
  return <WechatStatusPanel onClose={onClose} onSyncConversations={onSyncConversations} hermesConnected={hermesConnected} />;
}
