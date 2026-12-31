import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useGetDesktopState, getGetDesktopStateQueryKey, useGetSiteContent, getGetSiteContentQueryKey, useHealthCheck, getHealthCheckQueryKey } from "@workspace/api-client-react";
import { Newspaper, Radio, Tv, MessagesSquare, Brush, Users, Globe, Settings2, LogIn, Power, AlertTriangle, RotateCw, ShieldCheck } from "lucide-react";
import { useVoice } from "@/lib/use-voice";
import { AnalogClock } from "@/components/clock";
import { ConversationPicker } from "@/components/conversation-picker";
import { NotificationsColumn } from "@/components/notifications-column";
import { ChatView } from "@/components/chat-view";
import { VoiceBar } from "@/components/voice-bar";
import { LoginDialog } from "@/components/login-dialog";
import { IN_ANDROID_APP, IN_BROWSER, useSharedAccount } from "@/lib/account";
import { useAndroidApp } from "@/lib/android";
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
import { LoadingCards } from "@/components/panes/pane-frame";
import { errMsg, useAct, type PaneId, type View } from "@/lib/maxnet";
import { cn } from "@/lib/utils";

const GlobePane = lazy(() => import("@/components/panes/globe-pane").then((module) => ({ default: module.GlobePane })));

const TOP: { id: PaneId; label: string; icon: typeof Newspaper }[] = [
  { id: "news", label: "Site News", icon: Newspaper },
  { id: "network", label: "The Network", icon: Radio },
  { id: "youtube", label: "Synced Youtube", icon: Tv },
  { id: "forums", label: "Forums", icon: MessagesSquare },
  { id: "drawing", label: "Drawing Pad", icon: Brush },
  { id: "users", label: "Users", icon: Users },
  { id: "globe", label: "GLOBE", icon: Globe },
  { id: "settings", label: "Profile Settings", icon: Settings2 },
];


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
  useSharedAccount(user?.username, !st.isLoading);
  const voice = useVoice(user?.username);
  const { run } = useAct();
  useAndroidApp({
    username: user?.username, loaded: !!state?.connected && (!!user || !state.notice) && !st.isError, inCall: !!voice.active, view, setView,
    leaveVoice: () => void voice.leave(),
    refresh: () => st.refetch(),
    markRead: (id) => void run({ action: "markRead", source: "notification", target: id }).catch(() => undefined),
  });
  const login = () => setLoginOpen(true);

  const online = !!state?.connected && !st.isError;
  const status = st.isLoading ? "connecting" : !health.isError && online ? "online" : "offline";
  const unreadN = (state?.notifications ?? []).filter((n) => !n.read).length;
  const navItems = capabilities?.canOpen
    ? [...TOP, { id: "moderation" as const, label: "Staff tools", icon: ShieldCheck }]
    : TOP;

  const main = view.kind === "chat" ? <ChatView key={view.source + ("target" in view ? view.target : "")} view={view} state={state} setView={setView} onLogin={login} voice={voice} />
    : view.pane === "news" ? <NewsPane state={state} loading={st.isLoading} onLogin={login} />
    : view.pane === "network" ? <NetworkPane state={state} onLogin={login} />
    : view.pane === "youtube" ? <YoutubePane state={state} onLogin={login} />
    : view.pane === "forums" ? <ForumsPane state={state} onLogin={login} />
    : view.pane === "drawing" ? <DrawingPane state={state} onLogin={login} />
    : view.pane === "users" ? <UsersPane state={state} loading={st.isLoading} setView={setView} onLogin={login} />
    : view.pane === "globe" ? <Suspense fallback={<div className="p-5"><LoadingCards /></div>}><GlobePane state={state} onLogin={login} /></Suspense>
    : view.pane === "moderation" ? <ModerationPane state={state} capabilities={capabilities} capabilitiesLoading={capabilityQuery.isLoading} capabilitiesError={capabilityQuery.error} retryCapabilities={() => capabilityQuery.refetch()} />
    : <SettingsPane state={state} onLogin={login} />;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-3 p-3 lg:grid lg:h-[100dvh] lg:grid-cols-[272px_minmax(0,1fr)_300px] lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden">
      {/* clock, upper left */}
      <section className="sticker rounded-2xl bg-card px-4 py-3">
        <AnalogClock timeZone={user?.timeZone ?? undefined} />
      </section>

      {/* feature icons */}
      <nav className="sticker flex items-center gap-1.5 overflow-x-auto rounded-2xl bg-card p-2 lg:flex-wrap lg:items-start lg:justify-between min-[1400px]:items-center lg:px-3" data-testid="nav-features">
        {navItems.map((t) => {
          const active = view.kind === "pane" && view.pane === t.id; const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => setView({ kind: "pane", pane: t.id })} data-testid={"button-pane-" + t.id}
              className={cn("group flex min-w-[98px] flex-1 lg:min-w-[70px] min-[1400px]:min-w-max min-[1400px]:flex-auto flex-col items-center gap-1 rounded-xl border-2 px-1.5 py-2 transition-all duration-150",
                active ? "border-foreground bg-accent text-accent-foreground" : "border-transparent hover:border-foreground/30")}>
              <span className={cn("grid h-10 w-10 place-items-center rounded-xl border-2 border-foreground", active ? "bg-primary text-primary-foreground" : "bg-background text-primary")}><Icon className="h-5 w-5" /></span>
              <span className="whitespace-nowrap text-center lg:whitespace-normal min-[1400px]:whitespace-nowrap text-[11px] font-bold leading-none tracking-tight">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* brand + status, top right */}
      <section className="sticker titlebar flex items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className={cn("font-display font-extrabold leading-none", user ? "cursor text-3xl" : "text-2xl")} data-testid="text-app-title">MaxNet</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] opacity-85">social</p>
          <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] font-bold" data-testid="status-connection">
            <span className={cn("h-2.5 w-2.5 rounded-full border border-foreground", status === "online" ? "bg-[#3cff6e] pulse-dot" : status === "connecting" ? "bg-foreground/50 pulse-dot" : "bg-destructive")} />{status}
          </p>
        </div>
        {user ? (
          <button onClick={() => setView({ kind: "pane", pane: "settings" })} className="flex flex-col items-center gap-1" title="Your profile" data-testid="button-me">
            <MxAvatar name={user.username} url={user.avatarUrl} size={40} online />
            <span className="max-w-[80px] truncate text-[11px] font-bold">{user.username}</span>
          </button>
        ) : (
          <button onClick={login} className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-foreground bg-card px-2 py-2 text-xs font-bold text-foreground transition " data-testid="button-open-login"><LogIn className="h-4 w-4" />Sign in</button>
        )}
        {IN_BROWSER && !IN_ANDROID_APP && (
          <a href="/" title="Quit to the monitor room" className="flex flex-col items-center gap-0.5 rounded-xl border-2 border-foreground bg-card px-2.5 py-1.5 text-xs font-bold text-foreground transition " data-testid="link-quit"><Power className="h-5 w-5 text-destructive" strokeWidth={3} aria-hidden="true" />Quit</a>
        )}
      </section>

      {/* conversation picker */}
      <aside className="sticker order-3 flex max-h-[45vh] min-h-0 flex-col rounded-2xl bg-sidebar pt-2 lg:order-none lg:max-h-none">
        <ConversationPicker state={state} view={view} setView={setView} signedIn={!!user} onLogin={login} onCreate={() => setCreateOpen(true)} onJoin={() => setJoinOpen(true)} />
        <VoiceBar voice={voice} state={state} setView={setView} />
      </aside>

      {/* main box */}
      <main className="sticker order-2 flex h-[75vh] min-h-0 flex-col overflow-hidden rounded-2xl bg-card lg:order-none lg:h-auto">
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
