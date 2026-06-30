import { useEffect, useState } from "react";
import { RefreshCw, RotateCw, Users } from "lucide-react";
import { toast } from "sonner";

import { adminDeleteUser, adminListUsers, adminLoadImage, adminPeekImageName, adminRestartBackend, adminRestartUserHermes, adminResetUserHermes, type AdminUserInfo } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const [resetting, setResetting] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminUserInfo | null>(null);
  const [hermesImage, setHermesImage] = useState("");
  const [hermesImageTar, setHermesImageTar] = useState("");
  const [restartingBackend, setRestartingBackend] = useState(false);
  const [buildingFrontend, setBuildingFrontend] = useState(false);
  const [imageDetected, setImageDetected] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [loadingImage, setLoadingImage] = useState(false);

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

  const resetHermes = async (user: AdminUserInfo) => {
    if (!confirm(`确认重置 ${user.user_id} 的 Hermes？\n将删除容器并清空配置，用户下次登录时自动重建。`)) return;
    setResetting(user.user_id);
    try {
      await adminResetUserHermes(user.user_id);
      toast.success(`已重置 ${user.user_id} 的 Hermes，下次登录将重建`);
      await loadUsers();
    } catch (error: any) {
      toast.error("重置容器失败", { description: error?.message });
    } finally {
      setResetting(null);
    }
  };

  const buildFrontend = async () => {
    if (!confirm("确认构建前端？\n将同步源码、执行 npm run build 并部署 dist。")) return;
    setBuildingFrontend(true);
    try {
      const body: Record<string, string | boolean> = { skip_build: false };
      if (hermesImage) body.hermes_image = hermesImage;
      if (hermesImageTar) body.hermes_image_tar = hermesImageTar;
      const result = await adminRestartBackend(body);
      toast.success(result.message || "前端构建中");
    } catch (error: any) {
      if (error?.name === "TypeError" || error?.message?.includes("fetch")) {
        toast.success("构建任务已提交，请稍后刷新页面");
      } else {
        toast.error("构建前端失败", { description: error?.message });
      }
    } finally {
      setBuildingFrontend(false);
    }
  };

  const restartBackend = async () => {
    if (!confirm("确认重启后端服务？\n重启期间页面将暂时不可用（约 5-10 秒）。")) return;
    setRestartingBackend(true);
    try {
      const body: Record<string, string | boolean> = { skip_build: true };
      if (hermesImage) body.hermes_image = hermesImage;
      if (hermesImageTar) body.hermes_image_tar = hermesImageTar;
      const result = await adminRestartBackend(body);
      toast.success(result.message || "后端正在重启");
    } catch (error: any) {
      if (error?.name === "TypeError" || error?.message?.includes("fetch")) {
        toast.success("后端正在重启，页面即将恢复");
      } else {
        toast.error("重启后端失败", { description: error?.message });
      }
    } finally {
      setRestartingBackend(false);
    }
  };

  const peekImageName = async () => {
    if (!hermesImageTar) {
      toast.error("请先填写 TAR 路径");
      return;
    }
    try {
      const result = await adminPeekImageName(hermesImageTar);
      setHermesImage(result.image_name);
      setImageDetected(true);
      setImageLoaded(false);
      toast.success(`镜像名已检测：${result.image_name}`);
    } catch (error: any) {
      toast.error("检测镜像名失败", { description: error?.message });
    }
  };

  const loadImage = async () => {
    if (!hermesImageTar) {
      toast.error("请先填写 TAR 路径");
      return;
    }
    setLoadingImage(true);
    try {
      const result = await adminLoadImage(hermesImageTar, hermesImage || undefined);
      setHermesImage(result.image_name);
      setImageLoaded(true);
      if (result.already_loaded) {
        toast.info(`镜像已存在，无需重复加载：${result.image_name}`);
      } else {
        toast.success(`镜像已加载：${result.image_name}`);
      }
    } catch (error: any) {
      toast.error("加载镜像失败", { description: error?.message });
    } finally {
      setLoadingImage(false);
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

      {/* 镜像配置 + 一键重启 */}
      <div className="px-4 py-2 border-b border-border bg-[hsl(var(--surface))] flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground shrink-0">镜像配置：</span>
        <Input
          className="h-7 text-xs w-48"
          placeholder="HERMES_IMAGE（如 hermes-test1:v1）"
          value={hermesImage}
          onChange={(e) => setHermesImage(e.target.value)}
        />
        <Button
          size="sm"
          variant={imageDetected && !imageLoaded ? "default" : "outline"}
          className="h-7 gap-1 shrink-0 text-xs"
          disabled={loadingImage}
          onClick={imageDetected && !imageLoaded ? loadImage : peekImageName}
          title={imageDetected && !imageLoaded ? "将镜像 tar 加载到 Docker" : "从 TAR 包中自动检测镜像名"}
        >
          {loadingImage ? (
            <>
              <RefreshCw className="w-3 h-3 animate-spin" />
              加载中
            </>
          ) : imageDetected && !imageLoaded ? (
            "加载镜像"
          ) : (
            "检测"
          )}
        </Button>
        <Input
          className="h-7 text-xs flex-1 min-w-[260px]"
          placeholder="HERMES_IMAGE_TAR（tar.gz 路径）"
          value={hermesImageTar}
          onChange={(e) => setHermesImageTar(e.target.value)}
        />
        <Button
          size="sm"
          variant="default"
          className="h-7 gap-1 shrink-0"
          disabled={buildingFrontend}
          onClick={buildFrontend}
        >
          构建前端
        </Button>
        <Button
          size="sm"
          variant="destructive"
          className="h-7 gap-1 shrink-0"
          disabled={restartingBackend}
          onClick={restartBackend}
        >
          重启后端
        </Button>
      </div>

      <div className="flex-1 overflow-auto p-4">
        <div className="rounded-lg border border-border bg-card overflow-hidden min-w-0">
          <Table className="w-full">
            <TableHeader className="hidden xl:table-header-group">
              <TableRow>
                <TableHead className="w-[150px]">用户</TableHead>
                <TableHead className="min-w-[220px]">Hermes</TableHead>
                <TableHead className="min-w-[180px]">容器</TableHead>
                <TableHead className="w-[90px]">端口</TableHead>
                <TableHead className="min-w-[150px]">镜像</TableHead>
                <TableHead className="w-[90px]">微信</TableHead>
                <TableHead className="w-[170px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="block xl:table-row-group">
              {users.map((user) => (
                <TableRow key={user.user_id} className="block p-3 xl:table-row xl:p-0">
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:w-[150px]">
                    <div className="flex items-center justify-between gap-3 xl:block">
                      <div className="min-w-0">
                        <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">用户</div>
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-medium truncate">{user.user_id}</span>
                          {user.protected && <Badge variant="secondary" className="shrink-0">受保护</Badge>}
                          {!user.workspace_exists && <Badge variant="outline" className="shrink-0">无目录</Badge>}
                        </div>
                      </div>
                      <Badge variant={user.container_running ? "default" : "outline"} className="shrink-0 xl:hidden">
                        {user.container_running ? "运行中" : "未运行"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:max-w-[280px]">
                    <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">Hermes</div>
                    <div className="truncate text-xs text-muted-foreground" title={user.hermes_base || ""}>
                      {user.hermes_base || "-"}
                    </div>
                  </TableCell>
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:min-w-[180px]">
                    <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">容器</div>
                    <div className="space-y-1 min-w-0">
                      <div className="truncate text-xs text-muted-foreground" title={user.container_name || ""}>{user.container_name || "-"}</div>
                      <Badge variant={user.container_running ? "default" : "outline"} className="hidden xl:inline-flex">
                        {user.container_running ? "运行中" : "未运行"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:w-[90px]">
                    <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">端口</div>
                    <span className="text-xs xl:text-sm">{user.port ?? "-"}</span>
                  </TableCell>
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:max-w-[180px]">
                    <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">镜像</div>
                    <div className="truncate text-xs text-muted-foreground" title={user.image || ""}>
                      {user.image || "-"}
                    </div>
                  </TableCell>
                  <TableCell className="block px-0 py-2 xl:table-cell xl:p-4 xl:w-[90px]">
                    <div className="xl:hidden text-[11px] font-medium text-muted-foreground mb-1">微信</div>
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${user.wechat_bound ? "bg-green-500" : "bg-red-400"}`} />
                      {/* <span className="text-xs">{user.wechat_bound ? "已绑定" : "未绑定"}</span> */}
                    </div>
                  </TableCell>
                  <TableCell className="block px-0 pt-3 pb-1 xl:table-cell xl:p-4 xl:w-[170px] xl:text-right">
                    <div className="flex flex-wrap justify-end gap-2 xl:flex-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 flex-1 min-w-[86px] xl:flex-none"
                        disabled={resetting === user.user_id || deleting === user.user_id}
                        onClick={() => resetHermes(user)}
                      >
                        {resetting === user.user_id ? "重置中" : "重置"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 flex-1 min-w-[86px] xl:flex-none"
                        disabled={restarting === user.user_id || deleting === user.user_id || resetting === user.user_id}
                        onClick={() => restartHermes(user)}
                      >
                        {restarting === user.user_id ? "处理中" : user.container_running ? "重启" : "启动"}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-8 flex-1 min-w-[86px] xl:flex-none"
                        disabled={user.protected || deleting === user.user_id || restarting === user.user_id || resetting === user.user_id}
                        onClick={() => setTarget(user)}
                      >
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && users.length === 0 && (
                <TableRow className="block xl:table-row">
                  <TableCell colSpan={7} className="block text-center text-muted-foreground py-10 xl:table-cell">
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
