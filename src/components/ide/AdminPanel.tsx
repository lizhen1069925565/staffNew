import { useEffect, useState } from "react";
import { Play, RefreshCw, RotateCw, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { adminDeleteUser, adminListUsers, adminRestartUserHermes, type AdminUserInfo } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function AdminPanel() {
  const [users, setUsers] = useState<AdminUserInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [restarting, setRestarting] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminUserInfo | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const data = await adminListUsers();
      setUsers(data.users ?? []);
    } catch (error: any) {
      toast.error("加载用户列表失败", { description: error?.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const confirmDelete = async () => {
    if (!target) return;
    setDeleting(target.user_id);
    try {
      await adminDeleteUser(target.user_id);
      toast.success(`已删除用户 ${target.user_id}`);
      setTarget(null);
      await loadUsers();
    } catch (error: any) {
      toast.error("删除用户失败", { description: error?.message });
    } finally {
      setDeleting(null);
    }
  };

  const restartHermes = async (user: AdminUserInfo) => {
    setRestarting(user.user_id);
    try {
      await adminRestartUserHermes(user.user_id);
      toast.success(`已启动/重启 ${user.user_id} 的 Hermes 容器`);
      await loadUsers();
    } catch (error: any) {
      toast.error("启动/重启容器失败", { description: error?.message });
    } finally {
      setRestarting(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-background">
      <div className="h-12 px-4 border-b border-border flex items-center justify-between bg-[hsl(var(--surface))]">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-primary" />
          <div>
            <h2 className="text-sm font-semibold">用户管理</h2>
            <p className="text-[11px] text-muted-foreground">管理用户工作区和 Hermes 容器实例</p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={loadUsers} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          刷新
        </Button>
      </div>

      <div className="flex-1 overflow-auto p-4">
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>用户</TableHead>
                <TableHead>Hermes</TableHead>
                <TableHead>容器</TableHead>
                <TableHead>端口</TableHead>
                <TableHead>镜像</TableHead>
                <TableHead>微信</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.user_id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{user.user_id}</span>
                      {user.protected && <Badge variant="secondary">受保护</Badge>}
                      {!user.workspace_exists && <Badge variant="outline">无目录</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[260px] truncate text-xs text-muted-foreground">
                    {user.hermes_base || "-"}
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <div className="text-xs text-muted-foreground">{user.container_name || "-"}</div>
                      <Badge variant={user.container_running ? "default" : "outline"}>
                        {user.container_running ? "运行中" : "未运行"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>{user.port ?? "-"}</TableCell>
                  <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">
                    {user.image || "-"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={user.wechat_bound ? "default" : "outline"}>
                      {user.wechat_bound ? "已绑定" : "未绑定"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={restarting === user.user_id || deleting === user.user_id}
                        onClick={() => restartHermes(user)}
                      >
                        {user.container_running ? (
                          <RotateCw className={`w-3.5 h-3.5 mr-1.5 ${restarting === user.user_id ? "animate-spin" : ""}`} />
                        ) : (
                          <Play className={`w-3.5 h-3.5 mr-1.5 ${restarting === user.user_id ? "animate-pulse" : ""}`} />
                        )}
                        {restarting === user.user_id ? "处理中" : user.container_running ? "重启" : "启动"}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={user.protected || deleting === user.user_id || restarting === user.user_id}
                        onClick={() => setTarget(user)}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && users.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-10">
                    暂无用户
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <AlertDialog open={!!target} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除用户？</AlertDialogTitle>
            <AlertDialogDescription>
              确认删除用户 {target?.user_id}？该操作会删除用户工作区文件、用户配置和 Hermes 容器，无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!deleting}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={!!deleting} onClick={confirmDelete}>
              {deleting ? "删除中..." : "确认删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
