import { useMemo, useState } from "react";
import type { DesktopState, Notification } from "@workspace/api-client-react";
import { Bell, CheckCheck, Megaphone, AtSign, Mail, Ticket, Loader2 } from "lucide-react";
import { useAct, errMsg, ago, type View } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const KIND = {
  news: { icon: Megaphone, color: "bg-accent", label: "News" },
  dm: { icon: Mail, color: "bg-secondary text-secondary-foreground", label: "DMs" },
  mention: { icon: AtSign, color: "bg-primary text-primary-foreground", label: "Mentions" },
  invite: { icon: Ticket, color: "bg-[hsl(262_45%_80%)]", label: "Invites" },
} as const;
type Filter = "all" | "unread" | keyof typeof KIND;

export function NotificationsColumn({ state, setView, signedIn }: { state?: DesktopState; setView: (v: View) => void; signedIn: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const { run, pending } = useAct();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const all = state?.notifications ?? [];
  const list = useMemo(() => all.filter((n) => filter === "all" ? true : filter === "unread" ? !n.read : n.kind === filter)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [all, filter]);
  const unread = all.filter((n) => !n.read).length;

  const markOne = async (n: Notification) => {
    if (n.read || !signedIn) return;
    try { await run({ action: "markRead", source: "notification", target: n.id }); } catch (e) { toast({ title: "Couldn't mark read", description: errMsg(e), variant: "destructive" }); }
  };
  const open = async (n: Notification) => {
    if (n.kind === "invite") { await markOne(n); return; }
    if (n.kind === "news") setView({ kind: "pane", pane: "news" });
    else if (n.kind === "dm") setView({ kind: "chat", source: "dm", target: n.target });
    else if (n.source === "room") setView({ kind: "chat", source: "room", target: n.target, channel: n.channel });
    else if (n.source === "dm") setView({ kind: "chat", source: "dm", target: n.target });
    else setView({ kind: "chat", source: "global" });
    markOne(n);
  };
  const acceptInvite = async (n: Notification) => {
    if (!n.inviteCode) return;
    setBusy(n.id);
    try { await run({ action: "joinRoom", code: n.inviteCode }); await markOne(n); toast({ title: "Invite accepted", description: n.title }); if (n.target) setView({ kind: "chat", source: "room", target: n.target }); }
    catch (e) { toast({ title: "Couldn't join", description: errMsg(e), variant: "destructive" }); }
    finally { setBusy(null); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Bell className="h-4 w-4" />
        <h2 className="font-display text-xl font-extrabold">Pinboard</h2>
        {unread > 0 && <span className="rounded-full bg-primary px-2 font-mono text-xs font-bold text-primary-foreground" data-testid="text-unread-count">{unread}</span>}
        {signedIn && unread > 0 && (
          <button onClick={async () => { try { await run({ action: "markAllRead" }); toast({ title: "All caught up" }); } catch (e) { toast({ title: "Couldn't mark all read", description: errMsg(e), variant: "destructive" }); } }}
            disabled={pending} className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-card" data-testid="button-mark-all-read">
            <CheckCheck className="h-3.5 w-3.5" />all read
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1 px-3 py-2.5">
        {(["all", "unread", "news", "dm", "mention", "invite"] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} data-testid={"filter-" + f}
            className={cn("rounded-full border-2 px-2.5 py-0.5 text-xs font-bold capitalize transition", filter === f ? "border-foreground bg-foreground text-background" : "border-foreground/25 hover:border-foreground")}>
            {f === "all" || f === "unread" ? f : KIND[f].label}
          </button>
        ))}
      </div>
      <div className="scroll-thin min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 pb-4">
        {list.length === 0 && (
          <div className="mt-8 rotate-[-1.5deg] rounded-xl border-2 border-dashed border-foreground/40 p-5 text-center">
            <p className="font-display text-lg italic">Nothing pinned here.</p>
            <p className="mt-1 text-xs text-muted-foreground">{filter === "all" ? "News and pings from the network land on this board." : "No " + filter + " notes right now."}</p>
          </div>
        )}
        {list.map((n, i) => {
          const K = KIND[n.kind] ?? KIND.news; const Icon = K.icon;
          return (
            <div key={n.id} className={cn("pop group relative rounded-xl border-2 border-foreground bg-card p-3 transition hover:-translate-y-0.5", !n.read && "shadow-[3px_3px_0_hsl(var(--primary))]")}
              style={{ animationDelay: Math.min(i, 10) * 30 + "ms", transform: `rotate(${((i * 37) % 5 - 2) * 0.25}deg)` }} data-testid={"card-notification-" + n.id}>
              <button className="block w-full text-left" onClick={() => open(n)} data-testid={"button-open-notification-" + n.id}>
                <div className="flex items-start gap-2">
                  <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 border-foreground", K.color)}><Icon className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2"><p className={cn("truncate text-sm", !n.read ? "font-extrabold" : "font-semibold")}>{n.title}</p></div>
                    <p className="line-clamp-3 text-xs text-muted-foreground">{n.body}</p>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{ago(n.createdAt)}{!n.read && <span className="ml-2 text-primary">new</span>}</p>
                  </div>
                </div>
              </button>
              {n.kind === "invite" && n.inviteCode && signedIn && (
                <button onClick={() => acceptInvite(n)} disabled={busy === n.id} className="sticker sticker-hover mt-2 flex w-full items-center justify-center gap-1 rounded-lg bg-secondary py-1 text-xs font-bold text-secondary-foreground" data-testid={"button-accept-invite-" + n.id}>
                  {busy === n.id && <Loader2 className="h-3 w-3 animate-spin" />}Accept invite
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
