import { useEffect, useMemo, useState } from "react";
import { getGetMessagesQueryKey, getGetSiteContentQueryKey, useGetMessages, useGetSiteContent, type DesktopState, type GetMessagesParams } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, Check, ClipboardList, Flag, MessageSquare, RotateCw, ShieldCheck, Trash2, VolumeX, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PaneFrame, Empty, PaneError } from "./pane-frame";
import { errMsg, useSite } from "@/lib/maxnet";

export interface ModerationCapabilities {
  canOpen: boolean;
  canBan: boolean;
  canDeleteMessages: boolean;
  canReviewDmReports: boolean;
  canViewBans: boolean;
  canViewChatMutes: boolean;
  canViewAudit: boolean;
}
type AccountRecord = { id: number; username: string; reason?: string; createdAt?: string; bannedBy?: string; mutedBy?: string };
type AuditRecord = { id: number; area: string; action: string; actor: string; target: string; body: string; createdAt: string };
type DirectMessage = { fromUser: string; toUser: string; body: string; createdAt?: string };
type DMReport = { id: number; messageId: number; reporter: string; reason: string; status: string; createdAt: string; message: DirectMessage | null };
type Props = { state?: DesktopState; capabilities?: ModerationCapabilities; capabilitiesLoading: boolean; capabilitiesError?: unknown; retryCapabilities: () => void };

const BANS = "/bans";
const MUTES = "/chat-mutes";
const REPORTS = "/dms/moderation/reports";
const AUDIT = "/audit";
const GLOBAL: GetMessagesParams = { source: "global" };
const card = "space-y-3 rounded-2xl border-2 border-foreground/20 bg-background/60 p-4";
const button = "inline-flex items-center justify-center gap-2 rounded-xl border-2 border-foreground/25 bg-background px-3 py-2 text-sm font-bold transition hover:border-foreground disabled:opacity-50";

function array<T>(value: unknown): T[] { return Array.isArray(value) ? value as T[] : []; }
function time(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function ModerationPane({ state, capabilities, capabilitiesLoading, capabilitiesError, retryCapabilities }: Props) {
  const site = useSite();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [banUser, setBanUser] = useState("");
  const [banReason, setBanReason] = useState("");
  const [muteUser, setMuteUser] = useState("");
  const [muteReason, setMuteReason] = useState("");
  const [chatSearch, setChatSearch] = useState("");
  const [reportSearch, setReportSearch] = useState("");
  const bansQuery = useGetSiteContent({ path: BANS }, { query: { queryKey: getGetSiteContentQueryKey({ path: BANS }), enabled: !!capabilities?.canViewBans, refetchInterval: 20_000 } });
  const mutesQuery = useGetSiteContent({ path: MUTES }, { query: { queryKey: getGetSiteContentQueryKey({ path: MUTES }), enabled: !!capabilities?.canViewChatMutes, refetchInterval: 20_000 } });
  const reportsQuery = useGetSiteContent({ path: REPORTS }, { query: { queryKey: getGetSiteContentQueryKey({ path: REPORTS }), enabled: !!capabilities?.canReviewDmReports, refetchInterval: 20_000 } });
  const auditQuery = useGetSiteContent({ path: AUDIT }, { query: { queryKey: getGetSiteContentQueryKey({ path: AUDIT }), enabled: !!capabilities?.canViewAudit, refetchInterval: 20_000 } });
  const messagesQuery = useGetMessages(GLOBAL, { query: { queryKey: getGetMessagesQueryKey(GLOBAL), enabled: !!capabilities?.canDeleteMessages, refetchInterval: 10_000 } });
  useEffect(() => {
    if (!capabilities?.canViewBans) void queryClient.removeQueries({ queryKey: getGetSiteContentQueryKey({ path: BANS }), exact: true });
    if (!capabilities?.canViewChatMutes) void queryClient.removeQueries({ queryKey: getGetSiteContentQueryKey({ path: MUTES }), exact: true });
    if (!capabilities?.canReviewDmReports) void queryClient.removeQueries({ queryKey: getGetSiteContentQueryKey({ path: REPORTS }), exact: true });
    if (!capabilities?.canViewAudit) void queryClient.removeQueries({ queryKey: getGetSiteContentQueryKey({ path: AUDIT }), exact: true });
  }, [capabilities?.canViewBans, capabilities?.canViewChatMutes, capabilities?.canReviewDmReports, capabilities?.canViewAudit, queryClient]);
  const bans = array<AccountRecord>(bansQuery.data);
  const mutes = array<AccountRecord>(mutesQuery.data);
  const reports = array<DMReport>(reportsQuery.data);
  const auditEntries = array<AuditRecord>(auditQuery.data);
  const messages = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    const rows = messagesQuery.data ?? [];
    return q ? rows.filter(row => row.author.toLowerCase().includes(q) || row.body.toLowerCase().includes(q)) : rows;
  }, [messagesQuery.data, chatSearch]);
  const visibleReports = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return q ? reports.filter(report => [report.reporter, report.reason, report.message?.fromUser, report.message?.toUser, report.message?.body].some(value => value?.toLowerCase().includes(q))) : reports;
  }, [reports, reportSearch]);

  const perform = async (path: string, method: "POST" | "PATCH" | "DELETE", payload: Record<string, unknown>, refresh: string[], success: string) => {
    setNotice(null);
    try {
      await site.run(path, method, payload, refresh);
      setNotice({ error: false, text: success });
      return true;
    } catch (error) {
      setNotice({ error: true, text: errMsg(error) });
      return false;
    }
  };

  const accountAction = (kind: "ban" | "unban" | "mute" | "unmute", username: string, reason = "") => {
    const target = username.trim();
    if (!target) { setNotice({ error: true, text: "Enter a MaxNet username first." }); return; }
    const confirmText = kind === "ban" ? `Ban ${target} from MaxNet?`
      : kind === "unban" ? `Remove ${target}'s MaxNet ban?`
      : kind === "mute" ? `Mute ${target} in MaxNet site chat?`
      : `Remove ${target}'s site chat mute?`;
    if (!window.confirm(confirmText)) return;
    const isBan = kind === "ban" || kind === "unban";
    const path = kind === "ban" || kind === "mute"
      ? (isBan ? BANS : MUTES)
      : `${isBan ? BANS : MUTES}/${encodeURIComponent(target)}`;
    const method = kind === "ban" || kind === "mute" ? "POST" : "DELETE";
    const refresh = [isBan ? BANS : MUTES];
    const message = kind === "ban" ? `${target} is now banned from MaxNet.`
      : kind === "unban" ? `The ban for ${target} was removed.`
      : kind === "mute" ? `${target} is now muted in site chat.`
      : `The chat mute for ${target} was removed.`;
    void perform(path, method, method === "POST" ? { username: target, reason } : {}, refresh, message).then(succeeded => {
      if (!succeeded) return;
      if (kind === "ban" || kind === "unban") { setBanUser(""); setBanReason(""); }
      if (kind === "mute" || kind === "unmute") { setMuteUser(""); setMuteReason(""); }
    });
  };

  if (!capabilities?.canOpen) {
    return <PaneFrame title="Staff moderation" kicker="MaxNet staff tools" icon={<ShieldCheck className="h-5 w-5" />}>
      {capabilitiesLoading ? <div className={card}>Checking your MaxNet staff permissions…</div>
        : capabilitiesError ? <PaneError error={capabilitiesError} retry={retryCapabilities} />
        : <div className={card}><h2 className="font-display text-xl font-extrabold">Staff access required</h2><p className="text-sm text-muted-foreground">This area requires existing MaxNet moderation permissions.</p></div>}
    </PaneFrame>;
  }

  return (
    <PaneFrame title="Staff moderation" kicker="MaxNet staff tools" icon={<ShieldCheck className="h-5 w-5" />}>
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-primary/30 bg-primary/5 p-3 text-sm">
          <ShieldCheck className="h-4 w-4 shrink-0 text-primary" /><p className="flex-1">Actions are checked by MaxNet using your existing staff permissions. Changes apply to the website.</p>
          <button type="button" className={button} onClick={() => { void retryCapabilities(); }}><RotateCw className="h-4 w-4" />Refresh access</button>
        </div>
        {notice && <div className={`flex gap-2 rounded-xl border-2 p-3 text-sm ${notice.error ? "border-destructive/50 bg-destructive/10" : "border-primary/30 bg-primary/5"}`} role={notice.error ? "alert" : "status"} aria-live="polite">
          {notice.error ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <Check className="h-4 w-4 shrink-0" />}{notice.text}
        </div>}

        {capabilities.canBan && <section className={`${card} grid gap-4 lg:grid-cols-2`}>
          <div className="space-y-3">
            <div className="flex items-center gap-2"><Ban className="h-4 w-4 text-destructive" /><h2 className="font-display text-lg font-extrabold">Account bans</h2></div>
            <p className="text-sm text-muted-foreground">Uses the existing MaxNet ban and unban actions, including their audit records.</p>
            <label className="block space-y-1 text-sm font-semibold">Username
              <Input list="staff-user-suggestions" value={banUser} onChange={event => setBanUser(event.target.value)} maxLength={32} placeholder="MaxNet username" />
            </label>
            <label className="block space-y-1 text-sm font-semibold">Reason <span className="font-normal text-muted-foreground">(optional)</span>
              <textarea className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm" rows={2} maxLength={200} value={banReason} onChange={event => setBanReason(event.target.value)} placeholder="Reason recorded by MaxNet" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${button} border-destructive/50 text-destructive`} disabled={site.pending} onClick={() => accountAction("ban", banUser, banReason)}><Ban className="h-4 w-4" />Ban account</button>
              <button type="button" className={button} disabled={site.pending} onClick={() => accountAction("unban", banUser)}>Remove ban</button>
            </div>
            {capabilities.canViewBans ? <List title="Current bans" loading={bansQuery.isLoading} error={bansQuery.error} retry={() => { void bansQuery.refetch(); }} rows={bans} empty="No accounts are banned." render={row =>
              <AccountRow key={row.id} record={row} actor={row.bannedBy} action="Unban" onAction={() => accountAction("unban", row.username)} />}
            /> : <p className="rounded-lg bg-muted/60 p-2 text-xs text-muted-foreground">The banned-account list is admin-only. You can remove a ban by entering the username.</p>}
          </div>
          {capabilities.canViewChatMutes && <div className="space-y-3 border-t border-foreground/15 pt-4 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <div className="flex items-center gap-2"><VolumeX className="h-4 w-4 text-primary" /><h2 className="font-display text-lg font-extrabold">Site chat mutes</h2></div>
            <p className="text-sm text-muted-foreground">Mutes affect MaxNet site chat and retain the website's audit behavior.</p>
            <label className="block space-y-1 text-sm font-semibold">Username
              <Input list="staff-user-suggestions" value={muteUser} onChange={event => setMuteUser(event.target.value)} maxLength={32} placeholder="MaxNet username" />
            </label>
            <label className="block space-y-1 text-sm font-semibold">Reason <span className="font-normal text-muted-foreground">(optional)</span>
              <textarea className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm" rows={2} maxLength={200} value={muteReason} onChange={event => setMuteReason(event.target.value)} placeholder="Reason recorded by MaxNet" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={site.pending} onClick={() => accountAction("mute", muteUser, muteReason)}><VolumeX className="h-4 w-4" />Mute in chat</button>
              <button type="button" className={button} disabled={site.pending} onClick={() => accountAction("unmute", muteUser)}>Remove mute</button>
            </div>
            <List title="Current chat mutes" loading={mutesQuery.isLoading} error={mutesQuery.error} retry={() => { void mutesQuery.refetch(); }} rows={mutes} empty="No users are muted." render={row =>
              <AccountRow key={row.id} record={row} actor={row.mutedBy} action="Unmute" onAction={() => accountAction("unmute", row.username)} />}
            />
          </div>}
          <datalist id="staff-user-suggestions">{(state?.users ?? []).map(user => <option key={user.username} value={user.username} />)}</datalist>
        </section>}

        {capabilities.canDeleteMessages && <section className={card}>
          <div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-primary" /><h2 className="font-display text-lg font-extrabold">Site chat messages</h2></div>
          <p className="text-sm text-muted-foreground">Search the latest 60 messages in shared Global chat. Message removals are recorded by MaxNet.</p>
          <Input value={chatSearch} onChange={event => setChatSearch(event.target.value)} placeholder="Search author or message" aria-label="Search site chat messages" />
          {messagesQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading site chat…</p>
            : messagesQuery.isError ? <PaneError error={messagesQuery.error} retry={() => { void messagesQuery.refetch(); }} />
            : messages.length ? <div className="space-y-2">{messages.map(message => <article key={message.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-foreground/15 bg-background p-3">
              <div className="min-w-0 flex-1"><p className="font-bold">{message.author} <time className="text-xs font-normal text-muted-foreground">{time(message.createdAt)}</time></p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.body || (message.imageUrl ? "[image message]" : "[empty message]")}</p></div>
              <button type="button" className={`${button} border-destructive/50 text-destructive`} disabled={site.pending || !Number.isFinite(Number(message.id))}
                onClick={() => {
                  const id = Number(message.id);
                  if (window.confirm(`Delete this message from ${message.author}?`)) {
                    void perform(`/chat/${id}`, "DELETE", {}, [], "The site chat message was deleted.").then(() => queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(GLOBAL) }));
                  }
                }} aria-label={`Delete message from ${message.author}`}><Trash2 className="h-4 w-4" />Delete</button>
            </article>)}</div>
            : <Empty title="No matching messages." sub={chatSearch ? "Try another search." : "The site Global chat is empty."} />}
        </section>}

        {capabilities.canReviewDmReports && <section className={card}>
          <div className="flex items-center gap-2"><Flag className="h-4 w-4 text-primary" /><h2 className="font-display text-lg font-extrabold">Direct-message reports</h2></div>
          <p className="text-sm text-muted-foreground">The report queue and its controls remain admin-only.</p>
          <Input value={reportSearch} onChange={event => setReportSearch(event.target.value)} placeholder="Search reporter, reason, or message" aria-label="Search direct-message reports" />
          {reportsQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading reports…</p>
            : reportsQuery.isError ? <PaneError error={reportsQuery.error} retry={() => { void reportsQuery.refetch(); }} />
            : visibleReports.length ? <div className="space-y-3">{visibleReports.map(report => <article key={report.id} className="rounded-xl border border-foreground/15 bg-background p-3">
              <p className="flex flex-wrap items-center gap-2"><strong>Report #{report.id}</strong><span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{report.status}</span><time className="text-xs text-muted-foreground">{time(report.createdAt)}</time></p>
              <p className="mt-2 text-sm"><strong>Reporter:</strong> {report.reporter} · <strong>Reason:</strong> {report.reason || "—"}</p>
              {report.message ? <div className="mt-2 rounded-lg bg-muted/50 p-3 text-sm"><p className="font-bold">{report.message.fromUser} → {report.message.toUser}</p><p className="mt-1 whitespace-pre-wrap break-words">{report.message.body || "[empty message]"}</p></div> : <p className="mt-2 text-sm italic text-muted-foreground">The reported message was removed.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {report.status !== "resolved" && <button type="button" className={button} disabled={site.pending} onClick={() => { void perform(`/dms/moderation/reports/${report.id}`, "PATCH", { status: "resolved" }, [REPORTS], `Report #${report.id} marked resolved.`); }}><Check className="h-4 w-4" />Resolve</button>}
                {report.status !== "dismissed" && <button type="button" className={button} disabled={site.pending} onClick={() => { void perform(`/dms/moderation/reports/${report.id}`, "PATCH", { status: "dismissed" }, [REPORTS], `Report #${report.id} dismissed.`); }}><X className="h-4 w-4" />Dismiss</button>}
                {report.message && <button type="button" className={`${button} border-destructive/50 text-destructive`} disabled={site.pending} onClick={() => {
                  if (window.confirm(`Delete this reported message from ${report.message!.fromUser}?`)) {
                    void perform(`/dms/moderation/messages/${report.messageId}`, "DELETE", {}, [REPORTS], "The reported direct message was deleted.");
                  }
                }}><Trash2 className="h-4 w-4" />Delete message</button>}
              </div>
            </article>)}</div> : <Empty title="No matching reports." sub={reportSearch ? "Try another search." : "There are no reports to review."} />}
        </section>}

        {capabilities.canViewAudit && <section className={card}>
          <div className="flex items-center gap-2"><ClipboardList className="h-4 w-4 text-primary" /><h2 className="font-display text-lg font-extrabold">Admin audit log</h2></div>
          <p className="text-sm text-muted-foreground">The full audit view is admin-only.</p>
          {auditQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading audit events…</p>
            : auditQuery.isError ? <PaneError error={auditQuery.error} retry={() => { void auditQuery.refetch(); }} />
            : auditEntries.length ? <div className="space-y-2">{auditEntries.map(entry => <article key={entry.id} className="rounded-xl border border-foreground/15 bg-background p-3 text-sm">
              <p><strong>{entry.action}</strong> <span className="text-muted-foreground">{entry.area}</span> <time className="text-xs text-muted-foreground">{time(entry.createdAt)}</time></p>
              <p className="mt-1"><strong>{entry.actor}</strong>{entry.target ? ` → ${entry.target}` : ""}</p>{entry.body && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{entry.body}</p>}
            </article>)}</div> : <Empty title="No audit events." sub="There are no events in the available history." />}
        </section>}
      </div>
    </PaneFrame>
  );
}

function List({ title, loading, error, retry, rows, empty, render }: { title: string; loading: boolean; error: unknown; retry: () => void; rows: AccountRecord[]; empty: string; render: (row: AccountRecord) => React.ReactNode }) {
  return <div className="space-y-2 border-t border-foreground/15 pt-3"><h3 className="text-sm font-bold">{title}</h3>
    {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : error ? <PaneError error={error} retry={retry} /> : rows.length ? <div className="space-y-2">{rows.map(render)}</div> : <p className="text-sm text-muted-foreground">{empty}</p>}
  </div>;
}

function AccountRow({ record, actor, action, onAction }: { record: AccountRecord; actor?: string; action: string; onAction: () => void }) {
  return <div className="flex flex-wrap items-center gap-2 rounded-lg border border-foreground/15 bg-background p-2">
    <div className="min-w-0 flex-1"><p className="font-bold">{record.username}</p><p className="text-xs text-muted-foreground">{[actor && `by ${actor}`, record.reason, time(record.createdAt)].filter(Boolean).join(" · ") || "No reason recorded"}</p></div>
    <button type="button" className={button} onClick={onAction}>{action}</button>
  </div>;
}
