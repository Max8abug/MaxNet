import { useEffect, useRef, useState } from "react";
import { useGetDesktopState, getGetDesktopStateQueryKey, useGetSiteContent, getGetSiteContentQueryKey, useHealthCheck, getHealthCheckQueryKey } from "@workspace/api-client-react";
import { Newspaper, Radio, Tv, MessagesSquare, Brush, Users, Settings2, LogIn, Power, AlertTriangle, RotateCw, ShieldCheck } from "lucide-react";
import { useVoice } from "@/lib/use-voice";
import { AnalogClock } from "@/components/clock";
import { ConversationPicker } from "@/components/conversation-picker";
import { NotificationsColumn } from "@/components/notifications-column";
import { ChatView } from "@/components/chat-view";
import { VoiceBar } from "@/components/voice-bar";
import { LoginDialog } from "@/components/login-dialog";
import { CreateRoomDialog, JoinRoomDialog } from "@/components/room-dialogs";
import { MxAvatar } from "@/components/mx-avatar";
import { NewsPane } from "@/components/panes/news-pane";
import { NetworkPane } from "@/components/panes/network-pane";
import { YoutubePane } from "@/components/panes/youtube-pane";
import { ForumsPane } from "@/components/panes/forums-pane";
import { DrawingPane } from "@/components/panes/drawing-pane";
import { UsersPane } from "@/components/panes/users-pane";
import { SettingsPane } from "@/components/panes/settings-pane";
import { ModerationPane, type ModerationCapabilities } from "@/components/panes/moderation-pane";
import { errMsg, type PaneId, type View } from "@/lib/maxnet";
import { cn } from "@/lib/utils";

const TOP: { id: PaneId; label: string; icon: typeof Newspaper; tint: string }[] = [
  { id: "news", label: "Site News", icon: Newspaper, tint: "bg-[hsl(44_72%_39%)] text-[#fff6d8]" },
  { id: "network", label: "The Network", icon: Radio, tint: "bg-[hsl(8_58%_39%)] text-[#fff0e8]" },
  { id: "youtube", label: "Synced Youtube", icon: Tv, tint: "bg-[hsl(177_53%_31%)] text-[#e2fffb]" },
  { id: "forums", label: "Forums", icon: MessagesSquare, tint: "bg-[hsl(263_42%_43%)] text-[#f7efff]" },
  { id: "drawing", label: "Drawing Pad", icon: Brush, tint: "bg-[hsl(329_48%_43%)] text-[#fff0f7]" },
  { id: "users", label: "Users", icon: Users, tint: "bg-[hsl(202_56%_37%)] text-[#eaf7ff]" },
  { id: "settings", label: "Profile Settings", icon: Settings2, tint: "bg-[hsl(258_24%_39%)] text-[#f5efff]" },
];

// The installed app has no monitor room to go back to.
const IN_BROWSER = !/\bElectron\//.test(navigator.userAgent);

export default function Home() {
  const [view, setView] = useState<View>({ kind: "chat", source: "global" });
  const [loginOpen, setLoginOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const st = useGetDesktopState({ query: { queryKey: getGetDesktopStateQueryKey(), refetchInterval: 15000 } });
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), refetchInterval: 30000 } });
  const state = st.data;
  const user = state?.user ?? null;
  const capabilityPath = "/moderation/capabilities";
  const capabilityQuery = useGetSiteContent({ path: capabilityPath }, {
    query: { queryKey: getGetSiteContentQueryKey({ path: capabilityPath }), enabled: !!user, refetchInterval: 30_000 },
  });
  const capabilities = capabilityQuery.isError ? undefined : capabilityQuery.data as ModerationCapabilities | undefined;
  const lastUser = useRef<string | null>(null);
  useEffect(() => {
    if (lastUser.current !== null && lastUser.current !== user?.username) setView({ kind: "chat", source: "global" });
    lastUser.current = user?.username ?? null;
  }, [user?.username]);
  useEffect(() => {
    if (view.kind === "pane" && view.pane === "moderation" && !capabilityQuery.isLoading && (!user || !capabilities?.canOpen)) {
      setView({ kind: "chat", source: "global" });
    }
  }, [view, capabilityQuery.isLoading, capabilities?.canOpen, user?.username]);
  const voice = useVoice(user?.username);
  const login = () => setLoginOpen(true);

  const online = !!state?.connected && !st.isError;
  const status = st.isLoading ? "connecting" : !health.isError && online ? "online" : "offline";
  const unreadN = (state?.notifications ?? []).filter((n) => !n.read).length;
  const navItems = capabilities?.canOpen
    ? [...TOP, { id: "moderation" as const, label: "Staff tools", icon: ShieldCheck, tint: "bg-[hsl(263_52%_32%)] text-[#f5efff]" }]
    : TOP;

  const main = view.kind === "chat" ? <ChatView key={view.source + ("target" in view ? view.target : "")} view={view} state={state} setView={setView} onLogin={login} voice={voice} />
    : view.pane === "news" ? <NewsPane state={state} loading={st.isLoading} onLogin={login} />
    : view.pane === "network" ? <NetworkPane state={state} onLogin={login} />
    : view.pane === "youtube" ? <YoutubePane state={state} onLogin={login} />
    : view.pane === "forums" ? <ForumsPane state={state} onLogin={login} />
    : view.pane === "drawing" ? <DrawingPane state={state} onLogin={login} />
    : view.pane === "users" ? <UsersPane state={state} loading={st.isLoading} setView={setView} onLogin={login} />
    : view.pane === "moderation" ? <ModerationPane state={state} capabilities={capabilities} capabilitiesLoading={capabilityQuery.isLoading} capabilitiesError={capabilityQuery.error} retryCapabilities={() => capabilityQuery.refetch()} />
    : <SettingsPane state={state} onLogin={login} />;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-3 p-3 lg:grid lg:h-[100dvh] lg:grid-cols-[272px_minmax(0,1fr)_300px] lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden">
      {/* clock, upper left */}
      <section className="sticker rounded-2xl bg-card px-4 py-3" style={{ boxShadow: "3px 3px 0 hsl(var(--foreground))" }}>
        <AnalogClock timeZone={user?.timeZone ?? undefined} />
      </section>

      {/* seven feature icons */}
      <nav className="sticker flex items-center gap-1.5 overflow-x-auto rounded-2xl bg-card p-2 lg:justify-between lg:px-3" data-testid="nav-features">
        {navItems.map((t) => {
          const active = view.kind === "pane" && view.pane === t.id; const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => setView({ kind: "pane", pane: t.id })} data-testid={"button-pane-" + t.id}
              className={cn("wobble group flex min-w-[78px] flex-1 flex-col items-center gap-1 rounded-xl border-2 px-1.5 py-2 transition-all duration-150",
                active ? "-translate-y-0.5 border-foreground bg-background shadow-[3px_3px_0_hsl(var(--foreground))]" : "border-transparent hover:-translate-y-0.5 hover:border-foreground/30")}>
              <span className={cn("grid h-10 w-10 place-items-center rounded-xl border-2 border-foreground", t.tint)}><Icon className="h-5 w-5" /></span>
              <span className="whitespace-nowrap text-[11px] font-bold leading-none">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* brand + status, top right */}
      <section className="sticker flex items-center gap-3 rounded-2xl bg-[#e7bc3c] px-4 py-3 text-[#2d2144]" style={{ backgroundImage: "repeating-linear-gradient(-45deg, transparent 0 12px, hsl(263 38% 22% / .08) 12px 24px)" }}>
        <div className="min-w-0 flex-1">
          <p className="font-display text-3xl font-extrabold leading-none tracking-tight" data-testid="text-app-title">MaxNet</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] opacity-85">desktop companion</p>
          <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] font-bold" data-testid="status-connection">
            <span className={cn("h-2.5 w-2.5 rounded-full border border-primary-foreground", status === "online" ? "bg-accent pulse-dot" : status === "connecting" ? "bg-primary-foreground/50 pulse-dot" : "bg-foreground")} />{status}
          </p>
        </div>
        {user ? (
          <button onClick={() => setView({ kind: "pane", pane: "settings" })} className="flex flex-col items-center gap-1" title="Your profile" data-testid="button-me">
            <MxAvatar name={user.username} url={user.avatarUrl} size={40} online />
            <span className="max-w-[80px] truncate text-[11px] font-bold">{user.username}</span>
          </button>
        ) : (
          <button onClick={login} className="flex items-center gap-1.5 rounded-xl border-2 border-foreground bg-card px-3 py-2 text-sm font-bold text-foreground shadow-[2px_2px_0_hsl(var(--foreground))] transition hover:-translate-y-0.5" data-testid="button-open-login"><LogIn className="h-4 w-4" />Sign in</button>
        )}
        {IN_BROWSER && (
          <a href="/room" title="Quit to the monitor room" className="flex flex-col items-center gap-0.5 rounded-xl border-2 border-foreground bg-card px-2.5 py-1.5 text-xs font-bold text-foreground shadow-[2px_2px_0_hsl(var(--foreground))] transition hover:-translate-y-0.5" data-testid="link-quit"><Power className="h-5 w-5 text-red-700" strokeWidth={3} aria-hidden="true" />Quit</a>
        )}
      </section>

      {/* conversation picker */}
      <aside className="sticker order-3 flex max-h-[45vh] min-h-0 flex-col rounded-2xl bg-sidebar pt-2 lg:order-none lg:max-h-none">
        <ConversationPicker state={state} view={view} setView={setView} signedIn={!!user} onLogin={login} onCreate={() => setCreateOpen(true)} onJoin={() => setJoinOpen(true)} />
        <VoiceBar voice={voice} state={state} setView={setView} />
      </aside>

      {/* main box */}
      <main className="sticker order-2 flex h-[75vh] min-h-0 flex-col overflow-hidden rounded-2xl bg-card lg:order-none lg:h-auto" style={{ boxShadow: "5px 5px 0 hsl(var(--foreground))" }}>
        {(state?.notice || st.isError) && (
          <div className="flex items-center gap-2 border-b-2 border-foreground bg-accent px-4 py-2 text-sm" data-testid="text-notice">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{st.isError ? "Can't reach the companion service: " + errMsg(st.error) : state?.notice}</span>
            {st.isError && <button onClick={() => st.refetch()} className="flex items-center gap-1 font-bold" data-testid="button-retry-state"><RotateCw className="h-3.5 w-3.5" />retry</button>}
          </div>
        )}
        <div key={view.kind === "pane" ? view.pane : "chat"} className="pop min-h-0 flex-1">{main}</div>
      </main>

      {/* notifications */}
      <aside className="sticker order-4 flex max-h-[60vh] min-h-0 flex-col rounded-2xl bg-sidebar lg:order-none lg:max-h-none" data-testid="column-notifications" aria-label={unreadN + " unread notifications"}>
        <NotificationsColumn state={state} setView={setView} signedIn={!!user} />
      </aside>

      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} siteUrl={state?.siteUrl} />
      <CreateRoomDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => setView({ kind: "chat", source: "room", target: id })} />
      <JoinRoomDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </div>
  );
}
