import { Upload, X, CheckCircle2, AlertCircle, Loader2, Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

export type UploadStatus = "pending" | "uploading" | "done" | "error" | "skipped" | "cancelled";

export interface UploadItem {
  relpath: string;
  size: number;
  loaded: number;
  status: UploadStatus;
  error?: string;
}

interface Props {
  visible: boolean;
  items: UploadItem[];
  onCancel: () => void;
  onClose: () => void;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function UploadProgressOverlay({ visible, items, onCancel, onClose }: Props) {
  if (!visible) return null;

  const totalSize = items.reduce((s, i) => s + i.size, 0);
  const totalLoaded = items.reduce((s, i) => {
    if (i.status === "done") return s + i.size;
    if (i.status === "uploading") return s + i.loaded;
    return s;
  }, 0);
  const overallPct = totalSize > 0 ? Math.min(100, Math.round((totalLoaded / totalSize) * 100)) : 0;

  const doneCount = items.filter((i) => i.status === "done").length;
  const errorCount = items.filter((i) => i.status === "error").length;
  const skippedCount = items.filter((i) => i.status === "skipped").length;
  const cancelledCount = items.filter((i) => i.status === "cancelled").length;
  const inFlight = items.some((i) => i.status === "uploading" || i.status === "pending");
  const finished = !inFlight;

  return (
    <div className="fixed bottom-4 right-4 z-50 w-[380px] rounded-lg border border-border bg-background shadow-xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 h-9 border-b border-border bg-[hsl(var(--surface-2))]">
        <Upload className={cn("w-3.5 h-3.5", inFlight ? "text-primary animate-pulse" : "text-muted-foreground")} />
        <div className="flex-1 text-xs font-medium">
          {inFlight ? `正在上传 ${doneCount}/${items.length}` : `上传完成 ${doneCount}/${items.length}`}
        </div>
        {finished ? (
          <button
            onClick={onClose}
            className="p-0.5 rounded hover:bg-[hsl(var(--surface))]"
            title="关闭"
          >
            <X className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11px]"
            onClick={onCancel}
          >
            <Ban className="w-3 h-3 mr-1" /> 取消
          </Button>
        )}
      </div>

      {/* Overall bar */}
      <div className="px-3 pt-2 pb-1">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
          <span>
            {formatSize(totalLoaded)} / {formatSize(totalSize)}
          </span>
          <span className="font-medium text-foreground">{overallPct}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
          <div
            className={cn(
              "h-full transition-all duration-150",
              errorCount > 0 || cancelledCount > 0 ? "bg-amber-500" : "bg-primary",
            )}
            style={{ width: `${overallPct}%` }}
          />
        </div>
        {(errorCount > 0 || skippedCount > 0 || cancelledCount > 0) && (
          <div className="text-[10px] text-muted-foreground mt-1">
            {errorCount > 0 && <span className="text-destructive">失败 {errorCount} </span>}
            {skippedCount > 0 && <span className="text-amber-500">跳过 {skippedCount} </span>}
            {cancelledCount > 0 && <span className="text-muted-foreground">取消 {cancelledCount}</span>}
          </div>
        )}
      </div>

      {/* Item list */}
      <ScrollArea className="max-h-[240px]">
        <div className="px-3 py-2 space-y-1.5">
          {items.map((it, idx) => {
            const pct = it.size > 0 ? Math.min(100, Math.round((it.loaded / it.size) * 100)) : 0;
            return (
              <div key={`${it.relpath}-${idx}`} className="text-[11px]">
                <div className="flex items-center gap-1.5 mb-0.5">
                  {it.status === "done" && <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />}
                  {it.status === "error" && <AlertCircle className="w-3 h-3 text-destructive shrink-0" />}
                  {it.status === "skipped" && <AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />}
                  {it.status === "cancelled" && <Ban className="w-3 h-3 text-muted-foreground shrink-0" />}
                  {it.status === "uploading" && <Loader2 className="w-3 h-3 text-primary animate-spin shrink-0" />}
                  {it.status === "pending" && <div className="w-3 h-3 rounded-full border border-muted-foreground/40 shrink-0" />}
                  <span className="truncate font-mono flex-1" title={it.relpath}>{it.relpath}</span>
                  <span className="text-muted-foreground shrink-0">
                    {it.status === "skipped"
                      ? "跳过"
                      : it.status === "cancelled"
                        ? "已取消"
                        : it.status === "error"
                          ? "失败"
                          : it.status === "done"
                            ? formatSize(it.size)
                            : `${pct}%`}
                  </span>
                </div>
                {(it.status === "uploading" || it.status === "pending" || it.status === "done") && (
                  <div className="h-0.5 rounded-full bg-[hsl(var(--surface-2))] overflow-hidden ml-4.5">
                    <div
                      className={cn(
                        "h-full transition-all duration-150",
                        it.status === "done" ? "bg-emerald-500" : "bg-primary",
                      )}
                      style={{ width: `${it.status === "done" ? 100 : pct}%` }}
                    />
                  </div>
                )}
                {it.status === "error" && it.error && (
                  <div className="ml-4.5 text-[10px] text-destructive truncate" title={it.error}>{it.error}</div>
                )}
                {it.status === "skipped" && it.error && (
                  <div className="ml-4.5 text-[10px] text-amber-500/80">{it.error}</div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}
