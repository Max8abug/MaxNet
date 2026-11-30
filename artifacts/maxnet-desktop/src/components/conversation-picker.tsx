import { useMemo, useState } from "react";
import type { DesktopState } from "@workspace/api-client-react";
import { Globe2, Plus, LogIn, Users, MessageCircle, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { MxAvatar } from "@/components/mx-avatar";
import { ago, type View } from "@/lib/maxnet";
import { cn } from "@/lib/utils";

function Badge({ n }: { n: number }) {
  if (!n) return null;
  return <span className="pop ml-auto min-w-[22px] rounded-full border-2 border-foreground bg-primary px-1.5 text-center font-mono text-[11px] font-bold leading-[18px] text-primary-foreground">{n > 99 ? "99+" : n}</span>;
}

export function ConversationPicker({ state, view, setView, signedIn, onLogin, onCreate, onJoin }: {
  state?: DesktopState; view: View; setView: (v: View) => void; signedIn: boolean; onLogin: () => void; onCreate: () => void; onJoin: () => void;
}) {
  const [q, setQ] = useState("");
  const rooms = useMemo(() => [...(state?.rooms ?? [])].sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || b.unread - a.unread || a.name.localeCompare(b.name)), [state?.rooms]);
  const dms = useMemo(() => [...(state?.conversations ?? [])].sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || Date.parse(b.lastAt) - Date.parse(a.lastAt)), [state?.conversations]);
  const others = (state?.users ?? []).filter((u) => u.username !== state?.user?.username && u.username.toLowerCase().includes(q.toLowerCase()));
  const is = (s: string, t?: string) => view.kind === "chat" && view.source === s && (t === undefined || ("target" in view && view.target === t));
  const item = (active: boolean) => cn("group flex w-full items-center gap-2.5 rounded-xl border-2 px-2.5 py-2 text-left transition-all duration-150",
    active ? "border-foreground bg-card shadow-[3px_3px_0_hsl(var(--foreground))] -translate-x-0.5 -translate-y-0.5" : "border-transparent hover:border-foreground/30 hover:bg-card/60");
  const head = "mb-1.5 mt-4 flex items-center gap-2 px-1 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <button className={item(is("global"))} onClick={() => setView({ kind: "chat", source: "global" })} data-testid="button-conversation-global">
          <span className="grid h-9 w-9 place-items-center rounded-xl border-2 border-foreground bg-secondary text-secondary-foreground"><Globe2 className="h-4 w-4" /></span>
          <span className="min-w-0"><span className="block font-bold">Global</span><span className="block truncate text-xs text-muted-foreground">Everyone on MaxNet</span></span>
          <span className="ml-auto h-2 w-2 rounded-full bg-secondary pulse-dot" />
        </button>

        <div className={head}><Users className="h-3 w-3" />Rooms
          {signedIn && <span className="ml-auto flex gap-1">
            <button onClick={onJoin} className="rounded-md px-1.5 py-0.5 hover:bg-card hover:text-foreground" data-testid="button-open-join">join</button>
            <button onClick={onCreate} className="rounded-md p-0.5 hover:bg-card hover:text-foreground" title="Create room" data-testid="button-open-create"><Plus className="h-3.5 w-3.5" /></button>
          </span>}
        </div>
        {!signedIn ? (
          <button onClick={onLogin} className="w-full rounded-xl border-2 border-dashed border-foreground/40 p-3 text-left text-xs text-muted-foreground transition hover:border-foreground hover:text-foreground" data-testid="button-signin-rooms">
            <LogIn className="mb-1 h-4 w-4" />Sign in to see your private rooms and DMs.
          </button>
        ) : rooms.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">No rooms yet. Start one, or ask a friend for a code.</p>
        ) : rooms.map((r) => (
          <button key={r.id} className={item(is("room", r.id))} onClick={() => setView({ kind: "chat", source: "room", target: r.id })} data-testid={"button-room-" + r.id}>
            <span className="grid h-9 w-9 place-items-center rounded-xl border-2 border-foreground bg-accent font-display text-lg font-extrabold">{r.name.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0"><span className={cn("block truncate", r.unread ? "font-extrabold" : "font-semibold")}>{r.name}</span><span className="block truncate text-xs text-muted-foreground">{r.members.length} member{r.members.length === 1 ? "" : "s"}</span></span>
            <Badge n={r.unread} />
          </button>
        ))}

        {signedIn && <>
          <div className={head}><MessageCircle className="h-3 w-3" />Direct
            <Popover>
              <PopoverTrigger asChild><button className="ml-auto rounded-md p-0.5 hover:bg-card hover:text-foreground" title="New message" data-testid="button-new-dm"><Plus className="h-3.5 w-3.5" /></button></PopoverTrigger>
              <PopoverContent align="start" className="sticker w-64 rounded-xl bg-card p-2">
                <div className="relative mb-2"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone" className="h-9 border-2 border-foreground pl-8" data-testid="input-dm-search" /></div>
                <div className="scroll-thin max-h-64 overflow-y-auto">
                  {others.length === 0 && <p className="p-2 text-xs text-muted-foreground">Nobody matches.</p>}
                  {others.map((u) => (
                    <button key={u.username} onClick={() => setView({ kind: "chat", source: "dm", target: u.username })} className="flex w-full items-center gap-2 rounded-lg p-1.5 text-left text-sm hover:bg-accent/40" data-testid={"button-dm-user-" + u.username}>
                      <MxAvatar name={u.username} url={u.avatarUrl} online={u.online} size={26} />{u.username}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          {dms.length === 0 ? <p className="px-2 text-xs text-muted-foreground">Quiet in here. Press + to message someone.</p> : dms.map((c) => {
            const u = state?.users.find((x) => x.username === c.username);
            return (
              <button key={c.username} className={item(is("dm", c.username))} onClick={() => setView({ kind: "chat", source: "dm", target: c.username })} data-testid={"button-dm-" + c.username}>
                <MxAvatar name={c.username} url={u?.avatarUrl} online={u?.online} size={36} />
                <span className="min-w-0 flex-1"><span className="flex items-baseline gap-1"><span className={cn("truncate", c.unread ? "font-extrabold" : "font-semibold")}>{c.username}</span><span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{ago(c.lastAt)}</span></span><span className="block truncate text-xs text-muted-foreground">{c.lastBody}</span></span>
                <Badge n={c.unread} />
              </button>
            );
          })}
        </>}
      </div>
    </div>
  );
}
