import { useState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Plus, Trash2, Copy, ChevronRight, QrCode, Mail, MessageSquare, Send, Webhook,
  Sparkle, Loader2, CheckCircle2, AlertCircle, RefreshCw, Inbox, ArrowUpRight,
  Eye, EyeOff,
} from "lucide-react";
import {
  type AgentConfigBundle, type Channel, type ChannelType, type WeChatVariant,
  CHANNEL_META, CHANNEL_TEMPLATES, WECHAT_VARIANT_META, newId, dispatchToChannel,
} from "@/lib/agentConfig";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QRCodeSVG } from "qrcode.react";
import { setupWeixin } from "@/lib/api";

const TYPE_ICONS: Record<ChannelType, typeof Mail> = {
  email: Mail,
  wechat: MessageSquare,
  telegram: Send,
  webhook: Webhook,
};

const STATUS_META = {
  disconnected: { label: "未连接", cls: "bg-muted text-muted-foreground", Icon: AlertCircle },
  pending: { label: "待扫码", cls: "bg-warning/15 text-warning", Icon: Loader2 },
  connected: { label: "已连接", cls: "bg-success/15 text-success", Icon: CheckCircle2 },
  error: { label: "错误", cls: "bg-destructive/15 text-destructive", Icon: AlertCircle },
};

export function ChannelsSection({
  bundle, onChange,
}: { bundle: AgentConfigBundle; onChange: (b: AgentConfigBundle) => void }) {
  const channels = bundle.channels ?? [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const setAll = (next: Channel[]) => onChange({ ...bundle, channels: next });

  const addFromTemplate = (i: number) => {
    const tpl = CHANNEL_TEMPLATES[i];
    const c: Channel = { ...tpl.build(), id: newId("ch") };
    setAll([...channels, c]);
    setEditingId(c.id);
    toast.success(`已新建 ${tpl.label}`);
  };
  const addBlank = (type: ChannelType) => {
    const c: Channel = {
      id: newId("ch"), type, name: CHANNEL_META[type].label,
      enabled: true, autoPush: true, inboundEnabled: false, status: "disconnected",
      ...(type === "email" && { email: { protocol: "lovable-cloud", fromAddress: "", toAddress: "" } }),
      ...(type === "wechat" && { wechat: { variant: "personal-qr", bridgeUrl: "https://bridge.openclaw.ai", recipient: "filehelper" } }),
      ...(type === "telegram" && { telegram: { botToken: "", chatId: "" } }),
      ...(type === "webhook" && { webhook: { url: "", method: "POST", bodyTemplate: '{"text": "{{content}}"}' } }),
    };
    setAll([...channels, c]);
    setEditingId(c.id);
  };
  const update = (id: string, patch: Partial<Channel>) =>
    setAll(channels.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const remove = (id: string) => setAll(channels.filter((c) => c.id !== id));
  const duplicate = (c: Channel) => {
    const copy: Channel = { ...c, id: newId("ch"), name: `${c.name} 副本`, status: "disconnected" };
    setAll([...channels, copy]);
  };
  const testPush = async (c: Channel) => {
    const r = await dispatchToChannel(c, { title: "测试推送", content: "这是一条来自 V-Staffl 的测试消息。", conversation: "Test" });
    if (r.skipped) toast.warning("已跳过：channel 未启用或未开启自动推送");
    else toast.success(`已推送到 ${c.name}`);
  };

  const editing = channels.find((c) => c.id === editingId) ?? null;

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-2">
        <p className="text-xs text-muted-foreground flex-1">
          配置 channel 后，AI 回复会自动推送到勾选了「自动推送」的入口；入站消息可触发 AI 回话（OpenClaw 风格）。
        </p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="h-7 gap-1"><Sparkle className="w-3.5 h-3.5" />模板</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-xs">从模板快速新建</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {CHANNEL_TEMPLATES.map((t, i) => (
              <DropdownMenuItem key={t.label} onClick={() => addFromTemplate(i)} className="text-xs">
                <span className="mr-1.5">{CHANNEL_META[t.type].emoji}</span>{t.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" className="h-7 gap-1"><Plus className="w-3.5 h-3.5" />新建</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {(Object.keys(CHANNEL_META) as ChannelType[]).map((t) => (
              <DropdownMenuItem key={t} onClick={() => addBlank(t)} className="text-xs">
                <span className="mr-1.5">{CHANNEL_META[t].emoji}</span>{CHANNEL_META[t].label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {channels.length === 0 && (
        <div className="border border-dashed border-border rounded-md p-6 text-center space-y-3">
          <div className="text-xs text-subtle">还没有任何 channel。试试这些常用入口：</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {CHANNEL_TEMPLATES.map((t, i) => (
              <Button key={t.label} size="sm" variant="outline" onClick={() => addFromTemplate(i)} className="h-7 text-xs">
                <span className="mr-1">{CHANNEL_META[t.type].emoji}</span>{t.label}
              </Button>
            ))}
          </div>
        </div>
      )}

      {channels.map((c) => {
        const Icon = TYPE_ICONS[c.type];
        const st = STATUS_META[c.status];
        const StIcon = st.Icon;
        return (
          <div key={c.id} className="rounded-lg border border-border bg-background p-2.5">
            <div className="flex items-center gap-2">
              <button onClick={() => setEditingId(c.id)} className="flex items-center gap-2 flex-1 min-w-0 text-left group">
                <div className="w-8 h-8 rounded-md bg-[hsl(var(--surface-2))] grid place-items-center shrink-0">
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold truncate group-hover:text-primary">{c.name}</span>
                    <Badge variant="secondary" className="text-[10px] shrink-0">{CHANNEL_META[c.type].label}</Badge>
                    {c.type === "wechat" && c.wechat && (
                      <Badge variant="outline" className="text-[10px] shrink-0">{WECHAT_VARIANT_META[c.wechat.variant].label.split("（")[0]}</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[10px] text-subtle">
                    <span className={cn("flex items-center gap-0.5 px-1 rounded", st.cls)}>
                      <StIcon className={cn("w-2.5 h-2.5", c.status === "pending" && "animate-spin")} />
                      {st.label}
                    </span>
                    {c.autoPush && <span className="flex items-center gap-0.5"><ArrowUpRight className="w-2.5 h-2.5" />自动出站</span>}
                    {c.inboundEnabled && <span className="flex items-center gap-0.5"><Inbox className="w-2.5 h-2.5" />入站</span>}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-subtle shrink-0" />
              </button>
              <Switch checked={c.enabled} onCheckedChange={(v) => update(c.id, { enabled: v })} />
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => testPush(c)} title="测试推送">
                <Send className="w-3.5 h-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => duplicate(c)}><Copy className="w-3.5 h-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(c.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
            </div>
          </div>
        );
      })}

      <ChannelEditor
        channel={editing}
        open={!!editing}
        onOpenChange={(v) => !v && setEditingId(null)}
        onSave={(c) => update(c.id, c)}
      />
    </div>
  );
}

/* -------- Editor (二级 Sheet) -------- */
function ChannelEditor({
  channel, open, onOpenChange, onSave,
}: { channel: Channel | null; open: boolean; onOpenChange: (v: boolean) => void; onSave: (c: Channel) => void }) {
  const [draft, setDraft] = useState<Channel | null>(channel);
  const [scanOpen, setScanOpen] = useState(false);
  useEffect(() => { setDraft(channel); }, [channel]);
  if (!draft) return null;
  const patch = (p: Partial<Channel>) => setDraft({ ...draft, ...p });
  const save = () => { if (draft) { onSave(draft); toast.success("已保存"); onOpenChange(false); } };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[520px] sm:max-w-[520px] p-0 flex flex-col">
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-border">
          <SheetTitle className="text-sm flex items-center gap-2">
            <span>{CHANNEL_META[draft.type].emoji}</span>编辑 Channel
          </SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4 space-y-3">
          <Field label="名称">
            <Input value={draft.name} onChange={(e) => patch({ name: e.target.value })} className="h-8 text-sm" />
          </Field>

          <div className="grid grid-cols-2 gap-2">
            <ToggleRow label="启用" checked={draft.enabled} onChange={(v) => patch({ enabled: v })} />
            <ToggleRow label="自动出站推送" checked={draft.autoPush} onChange={(v) => patch({ autoPush: v })} />
            <ToggleRow label="入站消息触发 AI" checked={draft.inboundEnabled} onChange={(v) => patch({ inboundEnabled: v })} />
            <div className="text-[11px] text-subtle px-2 py-1.5">
              {draft.inboundEnabled ? "✓ 收到此 channel 消息时会作为指令交给 AI 处理" : "仅出站，AI 回复 → channel"}
            </div>
          </div>

          {draft.type === "email" && <EmailFields draft={draft} patch={patch} />}
          {draft.type === "wechat" && <WeChatFields draft={draft} patch={patch} onScan={() => setScanOpen(true)} />}
          {draft.type === "telegram" && <TelegramFields draft={draft} patch={patch} />}
          {draft.type === "webhook" && <WebhookFields draft={draft} patch={patch} />}
        </div>

        <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>取消</Button>
          <Button size="sm" onClick={save}>保存</Button>
        </div>
      </SheetContent>

      {draft.type === "wechat" && (
        <WeChatScanDialog
          open={scanOpen}
          onOpenChange={setScanOpen}
          channel={draft}
          onConnected={(info) =>
            patch({
              status: "connected",
              wechat: { ...(draft.wechat ?? { variant: "personal-qr" }), nickname: info.nickname, sessionToken: info.token },
              lastSyncAt: Date.now(),
            })
          }
        />
      )}
    </Sheet>
  );
}

/* -------- Email -------- */
function EmailFields({ draft, patch }: { draft: Channel; patch: (p: Partial<Channel>) => void }) {
  const e = draft.email!;
  const set = (p: Partial<typeof e>) => patch({ email: { ...e, ...p } });
  const [showPwd, setShowPwd] = useState(false);
  return (
    <div className="space-y-3 pt-1">
      <Field label="协议">
        <Select value={e.protocol} onValueChange={(v) => set({ protocol: v as typeof e.protocol })}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="lovable-cloud" className="text-sm">Lovable Cloud（推荐，零配置）</SelectItem>
            <SelectItem value="smtp+imap" className="text-sm">自定义 SMTP + IMAP</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="发件人地址"><Input value={e.fromAddress} onChange={(ev) => set({ fromAddress: ev.target.value })} className="h-8 text-sm font-mono" placeholder="ai@example.com" /></Field>
        <Field label="发件人名称"><Input value={e.fromName ?? ""} onChange={(ev) => set({ fromName: ev.target.value })} className="h-8 text-sm" placeholder="V-Staffl AI" /></Field>
      </div>
      <Field label="默认收件人（推送目标）">
        <Input value={e.toAddress} onChange={(ev) => set({ toAddress: ev.target.value })} className="h-8 text-sm font-mono" placeholder="me@example.com" />
      </Field>

      {e.protocol === "smtp+imap" && (
        <>
          <div className="text-[11px] font-medium text-muted-foreground mt-2">SMTP 出站</div>
          <div className="grid grid-cols-[1fr_90px_70px] gap-2">
            <Input value={e.smtpHost ?? ""} onChange={(ev) => set({ smtpHost: ev.target.value })} className="h-8 text-sm font-mono" placeholder="smtp.example.com" />
            <Input value={e.smtpPort ?? 465} onChange={(ev) => set({ smtpPort: Number(ev.target.value) })} className="h-8 text-sm font-mono" type="number" placeholder="465" />
            <label className="text-[11px] flex items-center gap-1 px-2 border border-input rounded-md">
              <input type="checkbox" checked={e.smtpSecure ?? true} onChange={(ev) => set({ smtpSecure: ev.target.checked })} />SSL
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input value={e.smtpUser ?? ""} onChange={(ev) => set({ smtpUser: ev.target.value })} className="h-8 text-sm font-mono" placeholder="用户名" />
            <div className="relative">
              <Input value={e.smtpPassword ?? ""} onChange={(ev) => set({ smtpPassword: ev.target.value })} className="h-8 text-sm font-mono pr-8" type={showPwd ? "text" : "password"} placeholder="授权码 / 密码" />
              <button onClick={() => setShowPwd(!showPwd)} className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle">
                {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {draft.inboundEnabled && (
            <>
              <div className="text-[11px] font-medium text-muted-foreground mt-2">IMAP 入站（轮询新邮件作为指令）</div>
              <div className="grid grid-cols-[1fr_90px_1fr] gap-2">
                <Input value={e.imapHost ?? ""} onChange={(ev) => set({ imapHost: ev.target.value })} className="h-8 text-sm font-mono" placeholder="imap.example.com" />
                <Input value={e.imapPort ?? 993} onChange={(ev) => set({ imapPort: Number(ev.target.value) })} className="h-8 text-sm font-mono" type="number" />
                <Input value={e.imapFolder ?? "INBOX"} onChange={(ev) => set({ imapFolder: ev.target.value })} className="h-8 text-sm font-mono" placeholder="INBOX" />
              </div>
              <Field label="允许的发件人白名单（每行一个，留空 = 任何人）">
                <Textarea
                  rows={3}
                  value={(e.allowedSenders ?? []).join("\n")}
                  onChange={(ev) => set({ allowedSenders: ev.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
                  className="text-xs font-mono resize-none"
                  placeholder="boss@example.com"
                />
              </Field>
            </>
          )}
        </>
      )}
      {e.protocol === "lovable-cloud" && (
        <div className="rounded-md border border-border bg-[hsl(var(--surface-2))] p-2 text-[11px] text-muted-foreground">
          ℹ️ 出站走 Lovable Cloud 内置邮件服务，需要先在 Cloud → Emails 配置发件域名。
          入站邮件需要 Inbound 域名，暂未启用。
        </div>
      )}
    </div>
  );
}

/* -------- WeChat -------- */
function WeChatFields({ draft, patch, onScan }: { draft: Channel; patch: (p: Partial<Channel>) => void; onScan: () => void }) {
  const w = draft.wechat!;
  const set = (p: Partial<typeof w>) => patch({ wechat: { ...w, ...p } });
  const meta = WECHAT_VARIANT_META[w.variant];
  const [hermesSetupLoading, setHermesSetupLoading] = useState(false);

  const handleHermesSetup = async () => {
    setHermesSetupLoading(true);
    try {
      const result = await setupWeixin();
      toast.success(result.message);
      if (result.accounts) {
        patch({ status: "connected", wechat: { ...w, nickname: result.accounts[0]?.bot_id } });
      }
    } catch (err: any) {
      toast.error("Hermes 微信设置失败", { description: err.message });
    } finally {
      setHermesSetupLoading(false);
    }
  };

  return (
    <div className="space-y-3 pt-1">
      {/* ★ Hermes 微信扫码设置 */}
      <div className="flex items-center gap-2 p-3 rounded-md border border-border bg-background">
        <div className="flex-1">
          <div className="text-xs font-medium">Hermes 微信设置</div>
          <div className="text-[11px] text-subtle mt-0.5">通过 Hermes gateway setup 触发微信扫码</div>
        </div>
        <Button size="sm" variant="outline" onClick={handleHermesSetup} disabled={hermesSetupLoading} className="gap-1 h-8">
          {hermesSetupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          触发扫码
        </Button>
      </div>
      <Field label="微信形态">
        <Select value={w.variant} onValueChange={(v) => set({ variant: v as WeChatVariant })}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(WECHAT_VARIANT_META) as WeChatVariant[]).map((k) => (
              <SelectItem key={k} value={k} className="text-sm">{WECHAT_VARIANT_META[k].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="rounded-md border border-border bg-[hsl(var(--surface-2))] p-2 text-[11px] text-muted-foreground">{meta.hint}</div>

      {(w.variant === "personal-qr" || w.variant === "open-web") && (
        <>
          {w.variant === "personal-qr" && (
            <Field label="桥接服务地址">
              <Input value={w.bridgeUrl ?? ""} onChange={(e) => set({ bridgeUrl: e.target.value })} className="h-8 text-sm font-mono" placeholder="https://bridge.openclaw.ai" />
            </Field>
          )}
          {w.variant === "personal-qr" && (
            <Field label="默认接收对象（filehelper / 群名 / 备注名）">
              <Input value={w.recipient ?? ""} onChange={(e) => set({ recipient: e.target.value })} className="h-8 text-sm" placeholder="filehelper" />
            </Field>
          )}
          <div className="flex items-center gap-2 p-3 rounded-md border border-border bg-background">
            <div className="flex-1">
              <div className="text-xs font-medium">扫码登录</div>
              <div className="text-[11px] text-subtle mt-0.5">
                {w.nickname ? <>已绑定：<b className="text-foreground">{w.nickname}</b></> : "尚未扫码"}
              </div>
            </div>
            <Button size="sm" onClick={onScan} className="gap-1 h-8">
              <QrCode className="w-3.5 h-3.5" />{w.nickname ? "重新扫码" : "扫码登录"}
            </Button>
          </div>
        </>
      )}

      {w.variant === "work" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="CorpID"><Input value={w.corpId ?? ""} onChange={(e) => set({ corpId: e.target.value })} className="h-8 text-sm font-mono" /></Field>
          <Field label="AgentID"><Input value={w.agentId ?? ""} onChange={(e) => set({ agentId: e.target.value })} className="h-8 text-sm font-mono" /></Field>
          <Field label="Secret"><Input value={w.appSecret ?? ""} type="password" onChange={(e) => set({ appSecret: e.target.value })} className="h-8 text-sm font-mono col-span-2" /></Field>
        </div>
      )}
      {w.variant === "official" && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="AppID"><Input value={w.appId ?? ""} onChange={(e) => set({ appId: e.target.value })} className="h-8 text-sm font-mono" /></Field>
          <Field label="AppSecret"><Input value={w.appSecret ?? ""} type="password" onChange={(e) => set({ appSecret: e.target.value })} className="h-8 text-sm font-mono" /></Field>
        </div>
      )}
    </div>
  );
}

/* -------- Telegram -------- */
function TelegramFields({ draft, patch }: { draft: Channel; patch: (p: Partial<Channel>) => void }) {
  const t = draft.telegram!;
  const set = (p: Partial<typeof t>) => patch({ telegram: { ...t, ...p } });
  return (
    <div className="space-y-3 pt-1">
      <Field label="Bot Token"><Input value={t.botToken} onChange={(e) => set({ botToken: e.target.value })} className="h-8 text-sm font-mono" type="password" placeholder="123456:ABC..." /></Field>
      <Field label="Chat ID"><Input value={t.chatId} onChange={(e) => set({ chatId: e.target.value })} className="h-8 text-sm font-mono" placeholder="@username 或 -1001234567" /></Field>
    </div>
  );
}

/* -------- Webhook -------- */
function WebhookFields({ draft, patch }: { draft: Channel; patch: (p: Partial<Channel>) => void }) {
  const h = draft.webhook!;
  const set = (p: Partial<typeof h>) => patch({ webhook: { ...h, ...p } });
  return (
    <div className="space-y-3 pt-1">
      <Field label="URL"><Input value={h.url} onChange={(e) => set({ url: e.target.value })} className="h-8 text-sm font-mono" placeholder="https://hooks.slack.com/..." /></Field>
      <Field label="方法">
        <Select value={h.method ?? "POST"} onValueChange={(v) => set({ method: v as "POST" | "PUT" })}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="POST" className="text-sm">POST</SelectItem>
            <SelectItem value="PUT" className="text-sm">PUT</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Body 模板（{{content}} {{title}}）">
        <Textarea rows={4} value={h.bodyTemplate ?? ""} onChange={(e) => set({ bodyTemplate: e.target.value })} className="text-xs font-mono resize-none" />
      </Field>
    </div>
  );
}

/* -------- 微信扫码 Dialog（优先 Hermes iLink Bot，不可用时回退 mock）-------- */
function WeChatScanDialog({
  open, onOpenChange, channel, onConnected,
}: {
  open: boolean; onOpenChange: (v: boolean) => void; channel: Channel;
  onConnected: (info: { nickname: string; token: string }) => void;
}) {
  type QrStatus = "loading" | "waiting" | "scaned" | "confirmed" | "scaned_but_redirect" | "expired" | "error";
  const [status, setStatus] = useState<QrStatus>("loading");
  const [seconds, setSeconds] = useState(180);
  const [qrcodeToken, setQrcodeToken] = useState<string>("");
  const [qrScanUrl, setQrScanUrl] = useState<string>("");
  const [accountId, setAccountId] = useState<string>("");
  const [useMock, setUseMock] = useState(false);
  const tickRef = useRef<number | null>(null);
  const pollRef = useRef<number | null>(null);

  const variant = channel.wechat?.variant ?? "personal-qr";
  const bridgeUrl = channel.wechat?.bridgeUrl;
  const botType = variant === "open-web" ? "open" : "ilink";
  const API = "";

  const clearTimers = () => {
    if (tickRef.current) window.clearInterval(tickRef.current);
    if (pollRef.current) window.clearInterval(pollRef.current);
  };

  // 真实 API：获取二维码
  const fetchQrReal = async (): Promise<string | null> => {
    setStatus("loading");
    try {
      const res = await fetch(`${API}/api/wechat/qrcode?bot_type=${botType}`);
      if (!res.ok) throw new Error("API error");
      const data = await res.json();
      const token = data.qrcode ?? "";
      const scanUrl = data.qrcode_img_content ?? "";
      if (!token || !scanUrl) throw new Error("empty response");
      setQrcodeToken(token);
      setQrScanUrl(scanUrl);
      setStatus("waiting");
      setSeconds(180);
      return token;
    } catch { setUseMock(true); return null; }
  };

  // 真实 API：轮询状态
  const startPollReal = (token: string) => {
    pollRef.current = window.setInterval(async () => {
      try {
        const res = await fetch(`${API}/api/wechat/qrcode-status?qrcode=${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = await res.json();
        const s = data.status ?? "";
        if (s === "scaned" || s === "scaned_but_redirect") setStatus("scaned");
        else if (s === "confirmed") {
          const ilinkBotId = data.ilink_bot_id ?? `bot_${Math.random().toString(36).slice(2, 10)}`;
          const botToken = data.bot_token ?? `tok_${Date.now().toString(36)}`;
          setAccountId(ilinkBotId);
          setStatus("confirmed");
          onConnected({ nickname: "微信用户", token: botToken });
          clearTimers();
        }
      } catch { /* 静默 */ }
    }, 2000);
  };

  // mock 回退
  const fetchQrMock = () => {
    const token = `qr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    let scanUrl = "";
    if (variant === "open-web") {
      scanUrl = `https://open.weixin.qq.com/connect/qrconnect?appid=${channel.wechat?.appId ?? "DEMO_APPID"}&redirect_uri=${encodeURIComponent("https://V-Staffl.app/wx/cb")}&response_type=code&scope=snsapi_login&state=${token}`;
    } else {
      const base = (bridgeUrl ?? "https://bridge.openclaw.ai").replace(/\/$/, "");
      scanUrl = `${base}/ilink/bot/get_bot_qrcode?bot_type=${botType}&qrcode=${token}`;
    }
    setQrcodeToken(token);
    setQrScanUrl(scanUrl);
    setStatus("waiting");
    setSeconds(180);
  };

  const startPollMock = () => {
    const startedAt = Date.now();
    pollRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (elapsed > 6000 && elapsed < 9000) setStatus((s) => (s === "waiting" ? "scaned" : s));
      else if (elapsed >= 9000) {
        const ilinkBotId = `bot_${Math.random().toString(36).slice(2, 10)}`;
        const botToken = `tok_${Date.now().toString(36)}`;
        setAccountId(ilinkBotId);
        setStatus("confirmed");
        const nickname = variant === "personal-qr" ? "我的微信" : variant === "open-web" ? "开放平台用户" : "已扫码用户";
        onConnected({ nickname, token: botToken });
        clearTimers();
      }
    }, 1000);
  };

  const reset = async () => {
    clearTimers();
    setStatus("loading");
    setQrcodeToken("");
    setQrScanUrl("");
    if (!useMock) {
      const token = await fetchQrReal();
      if (token) { startPollReal(token); return; }
      // fetchQrReal 失败已设 useMock=true
    }
    // mock 模式
    fetchQrMock();
    startPollMock();
  };

  useEffect(() => {
    if (!open) return;
    reset();
    tickRef.current = window.setInterval(() => setSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (seconds === 0 && status !== "confirmed") setStatus("expired");
  }, [seconds, status]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2"><QrCode className="w-4 h-4" />微信扫码登录</DialogTitle>
          <DialogDescription className="text-xs">
            {variant === "personal-qr"
              ? <>用微信「扫一扫」扫描下方二维码（桥接：<code className="text-[10px]">{bridgeUrl}</code>）</>
              : "用微信「扫一扫」扫描下方二维码（开放平台 OAuth2）"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-4">
          <div className="relative">
            <div className="w-44 h-44 bg-white rounded-md border border-border p-2 grid place-items-center">
              {qrScanUrl && (
                <QRCodeSVG
                  value={qrScanUrl}
                  size={160}
                  level="M"
                  includeMargin={false}
                  imageSettings={{
                    src:
                      "data:image/svg+xml;utf8," +
                      encodeURIComponent(
                        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect width='24' height='24' rx='4' fill='%2307C160'/><path d='M8.5 10.5c0-2 1.7-3.5 3.8-3.5 1.6 0 3 .9 3.5 2.2-.2 0-.4-.1-.6-.1-2.2 0-4 1.6-4 3.7 0 .4.1.7.2 1-1.7-.3-2.9-1.7-2.9-3.3zm-2 5.7L7.7 15c.6.3 1.2.4 1.9.4 2.4 0 4.3-1.7 4.3-3.8s-1.9-3.8-4.3-3.8S5.3 9.5 5.3 11.6c0 1.1.5 2 1.4 2.7l-.2 1.9zm10.6-3.7c0-1.7-1.7-3.1-3.7-3.1s-3.7 1.4-3.7 3.1 1.7 3.1 3.7 3.1c.5 0 1-.1 1.5-.3l1 .5-.1-1.1c.8-.6 1.3-1.4 1.3-2.2z' fill='white'/></svg>`
                      ),
                    height: 28,
                    width: 28,
                    excavate: true,
                  }}
                />
              )}
            </div>
            {status === "loading" && (
              <div className="absolute inset-0 grid place-items-center bg-white/80 rounded-md">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            )}
            {status === "scaned" && (
              <div className="absolute inset-0 grid place-items-center bg-foreground/70 rounded-md text-white text-xs gap-1">
                <CheckCircle2 className="w-8 h-8 text-success" />
                已扫描，请在手机上确认
              </div>
            )}
            {status === "confirmed" && (
              <div className="absolute inset-0 grid place-items-center bg-success/90 rounded-md text-white text-xs gap-1">
                <CheckCircle2 className="w-8 h-8" />登录成功
              </div>
            )}
            {status === "expired" && (
              <div className="absolute inset-0 grid place-items-center bg-foreground/70 rounded-md text-white text-xs">
                二维码已过期
              </div>
            )}
          </div>

          <div className="text-[11px] text-subtle text-center space-y-1">
            {status === "waiting" && <div>请打开微信 → 扫一扫 · 剩余 {seconds}s</div>}
            {status === "loading" && <div>正在请求二维码…</div>}
            {status === "confirmed" && accountId && (
              <div className="text-success">微信连接成功，account_id={accountId}</div>
            )}
            {qrcodeToken && status !== "loading" && (
              <div className="font-mono text-[10px] text-subtle/70 truncate max-w-[260px]">qrcode: {qrcodeToken}</div>
            )}
          </div>

          {status === "expired" && (
            <Button size="sm" variant="outline" onClick={reset} className="gap-1"><RefreshCw className="w-3.5 h-3.5" />重新生成</Button>
          )}
          {status === "confirmed" && (
            <Button size="sm" onClick={() => onOpenChange(false)}>完成</Button>
          )}
        </div>

        <div className="text-[10px] text-subtle border-t border-border pt-2">
          {useMock
            ? "当前为模拟模式（Hermes iLink Bot 未连接），扫码后会自动模拟确认。"
            : <>流程对齐 hermes-agent <code>gateway/platforms/weixin.py</code>：<code>get_bot_qrcode</code> → 长轮询 <code>get_qrcode_status</code> → 持久化 <code>ilink_bot_id</code> + <code>bot_token</code></>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-[11px] text-muted-foreground mb-1 block">{label}</Label>
      {children}
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border border-border bg-background text-xs cursor-pointer">
      <span>{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
