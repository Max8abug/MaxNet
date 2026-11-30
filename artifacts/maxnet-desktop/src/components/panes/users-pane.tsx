import { useState } from "react";
import type { DesktopState } from "@workspace/api-client-react";
import { Users, MessageCircle, Search } from "lucide-react";
import { PaneFrame, Empty, LoadingCards } from "./pane-frame";
import { MxAvatar } from "@/components/mx-avatar";
import type { View } from "@/lib/maxnet";

export function UsersPane({ state, loading, setView, onLogin }: { state?: DesktopState; loading: boolean; setView: (v: View) => void; onLogin: () => void }) {
  const [q, setQ] = useState("");
  const me = state?.user?.username;
  const users = [...(state?.users ?? [])].filter((u) => u.username.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
  const online = (state?.users ?? []).filter((u) => u.online).length;
  return (
    <PaneFrame title="Users" kicker={online + " online of " + (state?.users.length ?? 0)} icon={<Users className="h-5 w-5" />}>
      <div className="mx-auto max-w-3xl">
        <div className="relative mb-4"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a member" className="w-full rounded-xl border-2 border-foreground bg-card py-2 pl-9 pr-3 outline-none" data-testid="input-user-search" /></div>
        {loading ? <LoadingCards /> : users.length === 0 ? <Empty title="Nobody here by that name." sub="Try a different spelling." /> : (
          <div className="grid gap-3 sm:grid-cols-2">{users.map((u, i) => (
            <div key={u.username} className="pop flex items-start gap-3 rounded-2xl border-2 border-foreground bg-card p-3 transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_hsl(var(--foreground))]" style={{ animationDelay: Math.min(i, 20) * 20 + "ms" }} data-testid={"card-user-" + u.username}>
              <MxAvatar name={u.username} url={u.avatarUrl} online={u.online} size={44} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-bold">{u.username}{u.isAdmin && <span className="rounded bg-accent px-1 font-mono text-[9px] uppercase">admin</span>}{u.username === me && <span className="font-mono text-[10px] text-muted-foreground">you</span>}</p>
                <p className="line-clamp-2 text-xs text-muted-foreground">{u.bio || (u.online ? "online now" : "offline")}</p>
              </div>
              {u.username !== me && (
                <button onClick={() => me ? setView({ kind: "chat", source: "dm", target: u.username }) : onLogin()} title="Message" className="wobble grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2 border-foreground bg-secondary text-secondary-foreground transition hover:-translate-y-0.5" data-testid={"button-message-" + u.username}><MessageCircle className="h-4 w-4" /></button>
              )}
            </div>
          ))}</div>
        )}
      </div>
    </PaneFrame>
  );
}
