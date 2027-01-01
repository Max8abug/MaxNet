import { lazy, Suspense, useEffect, useState } from "react";
import { Redirect, Router as WouterRouter, useLocation } from "wouter";
import { DESKTOP_PATH, HIDDEN_PATH, MODERATION_PATH, ROOM_PATH, VAULT_PATH, VIDEOS_PATH, desktopPage, shortcutPath } from "@/lib/desktop-path";
import { Desktop } from "@/components/Desktop";
import { Taskbar } from "@/components/Taskbar";
import { countVisit } from "@/lib/visits";
import { useDesktopStore, type WindowData } from "@/store";
import { THEME_OPTIONS, ThemeProvider, useThemeMode, type AppTheme } from "@/lib/theme";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { useAuth } from "@/lib/auth-store";
import { watchAccount } from "@/lib/account-sync";
import { setTimeZone, useTimeZone } from "@/lib/time-settings";
import { syncServerClock } from "@/lib/server-clock";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileShell } from "@/components/MobileShell";
import { ThemePreferencePrompt } from "@/components/ThemePreferencePrompt";
import { ProfileDialog } from "@/components/ProfileDialog";
import { useProfileDialogStore } from "@/lib/profile-dialog-store";
import { MaxOsSetupSync } from "@/components/MaxOsSetupSync";
import { NEW_GAME_PORTS } from "@/lib/game-ports";

/** Stands in when a room or the account terminal cannot be downloaded, so visitors still get the desktop. */
/** In MaxNet Social on a phone's Home Screen, where this page belongs to it and there is no monitor room. */
const onHomeScreen = () => (navigator as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;

function RoomUnavailable({ onEnter, onGone }: { onEnter: () => void; onGone?: () => void; onAccount?: () => void; onHidden?: () => void; onVideos?: () => void; onModerate?: () => void; onQuit?: () => void; onDoor?: () => void }) {
  useEffect(() => { onEnter(); onGone?.(); }, []);
  return <></>;
}
const RoomMenu = lazy(() => import("@/components/RoomMenu").catch(() => ({ default: RoomUnavailable })));

const AccountTerminal = lazy(() => import("@/components/AccountTerminal").catch(() => ({ default: RoomUnavailable })));
const HiddenRoom = lazy(() => import("@/components/HiddenRoom").catch(() => ({ default: RoomUnavailable })));
const VaultRoom = lazy(() => import("@/components/VaultRoom").catch(() => ({ default: RoomUnavailable })));
const ModerationPanel = lazy(() => import("@/components/ModerationPanel").catch(() => ({ default: RoomUnavailable })));
const VideoRoom = lazy(() => import("@/components/VideoRoom").catch(() => ({ default: RoomUnavailable })));

/**
 * The homepage is the monitor room. MaxOS, its app windows and links that open
 * a particular app also arrive at "/", and those go straight to the desktop.
 */
function skipsRoom() {
  const params = new URLSearchParams(window.location.search);
  if ([...params.keys()].some((key) => key === "app" || key.startsWith("maxnet-"))) return true;
  try {
    return !!sessionStorage.getItem("maxnet-os-app-window") || localStorage.getItem("maxnet-os-mode") === "1";
  } catch {
    return false;
  }
}

const OS_APP_WINDOW_INTENTS: Record<string, Partial<WindowData>> = {
    game: { type: "portedgame", title: "Game", width: 960, height: 640 },
    chat: { type: "chat", title: "MaxNet Chatroom", width: 420, height: 500 },
    forum: { type: "forum", title: "MaxNet Forums", width: 600, height: 520 },
    dms: { type: "dms", title: "Direct Messages", width: 460, height: 380 },
    network: { type: "browser", browserView: "feed", title: "the Network", width: 900, height: 640 },
    "network-people": { type: "browser", browserView: "people", title: "Network People", width: 900, height: 640 },
    "network-wiki": { type: "browser", browserView: "wiki", title: "Network Wiki", width: 900, height: 640 },
    gallery: { type: "sharedphotos", title: "Photo Gallery", width: 460, height: 460 },
    users: { type: "userlist", title: "MaxNet Users", width: 480, height: 460 },
    visits: { type: "visits", title: "Visitor Counter", width: 300, height: 200 },
    guestbook: { type: "guestbook", title: "Guestbook", width: 360, height: 440 },
    planner: { type: "planner", title: "Planner", width: 760, height: 640 },
    news: { type: "news", title: "Site News", width: 520, height: 480 },
    games: { type: "gamesmanager", title: "Games Manager", width: 760, height: 560 },
    eaglercraft: { type: "eaglercraft", title: "Eaglercraft", width: 960, height: 640 },
    mypage: { type: "mypage", title: "My Page", width: 760, height: 560 },
    youtube: { type: "youtube", title: "Synced YouTube", width: 480, height: 320 },
    polls: { type: "polls", title: "Polls", width: 420, height: 480 },
    music: { type: "music", title: "Music Player", width: 420, height: 460 },
    playlists: { type: "personalplaylists", title: "My Playlists", width: 700, height: 720 },
    drawing: { type: "drawing", title: "Visitor Drawings", width: 460, height: 440 },
    maxpaint: { type: "maxpaint", title: "MaxPaint", width: 1180, height: 780 },
    pixelboard: { type: "pixelboard", title: "Pixel Place", width: 820, height: 700 },
    settings: { type: "settings", title: "MaxNet Display Settings", width: 480, height: 520 },
    };
    const APP_ONLY_FEATURES = new Set(Object.keys(OS_APP_WINDOW_INTENTS));
    type AppOnlyLaunch = { feature: string; instance: string; gameId?: string };

    const PORTED_GAME_IDS = new Set([
      "gettingoverit",
      "pvz",
      "webfishing",
      "undertale",
      ...NEW_GAME_PORTS.map((port) => port.id),
    ]);

    function parseAppOnlyLaunch(feature: unknown, instance: unknown, gameId?: unknown): AppOnlyLaunch | null {
    if (typeof feature !== "string" || !APP_ONLY_FEATURES.has(feature)) return null;
    if (feature === "game" && (typeof gameId !== "string" || !PORTED_GAME_IDS.has(gameId))) return null;
    const safeInstance = typeof instance === "string" && /^[A-Za-z0-9._-]{1,96}$/.test(instance) ? instance : feature;
    return { feature, instance: safeInstance, ...(feature === "game" ? { gameId: gameId as string } : {}) };
    }

    function loadAppOnlyLaunch(): AppOnlyLaunch | null {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get("maxnet-view") === "app") {
      const fromUrl = parseAppOnlyLaunch(params.get("maxnet-feature"), params.get("maxnet-launch-id"), params.get("maxnet-game-id"));
      if (fromUrl) return fromUrl;
    }
    try {
      const stored = window.sessionStorage.getItem("maxnet-os-app-window");
      if (stored) {
        const value = JSON.parse(stored) as { feature?: unknown; instance?: unknown; gameId?: unknown };
        return parseAppOnlyLaunch(value.feature, value.instance, value.gameId);
      }
    } catch {}
    return null;
    }

    function AppLayout() {
  const [location] = useLocation();
  const page = desktopPage(location) ?? '/';
  const [standaloneLaunch, setStandaloneLaunch] = useState(loadAppOnlyLaunch);
  const isStandaloneApp = standaloneLaunch !== null;
  const standalonePage = standaloneLaunch ? "maxnet-app-" + standaloneLaunch.feature + "-" + standaloneLaunch.instance : page;
  const addWindow = useDesktopStore((s) => s.addWindow);
  const user = useAuth((s) => s.user);
  const refresh = useAuth((s) => s.refresh);
  const refreshRanks = useAuth((s) => s.refreshRanks);
  const refreshSiteSettings = useAuth((s) => s.refreshSiteSettings);
  const timeZone = useTimeZone();
  const isMobile = useIsMobile();
  const { profileOpen, setProfileOpen } = useProfileDialogStore();
  const { setTheme } = useThemeMode();

  // Standalone MaxOS windows omit the website taskbar, so shared account and
  // site settings must initialize from the app shell rather than the taskbar.
  useEffect(() => {
    void refresh();
    void refreshRanks();
    void refreshSiteSettings();
    const onFocus = () => void refreshSiteSettings();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh, refreshRanks, refreshSiteSettings]);

  // Signing in, signing out or editing the account in another tab shows up here.
  useEffect(() => watchAccount(() => void useAuth.getState().sync()), []);

  // MaxOS feature windows launch the existing MaxNet app component without the web desktop shell.
    useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      const intent = params.get("maxnet-feature");
      const requestedTheme = params.get("maxnet-theme");
      const isOsLauncher = params.get("maxnet-os") === "1";
      const appView = params.get("maxnet-view") === "app";
      const requestedLaunch = parseAppOnlyLaunch(intent, params.get("maxnet-launch-id"), params.get("maxnet-game-id"));
      const isStandaloneIntent = appView && requestedLaunch !== null;
      if (!intent && !requestedTheme && !isOsLauncher && !appView) return;

      if (requestedLaunch && appView) {
        setStandaloneLaunch(requestedLaunch);
        try { window.sessionStorage.setItem("maxnet-os-app-window", JSON.stringify(requestedLaunch)); } catch {}
      }
      params.delete("maxnet-feature");
      params.delete("maxnet-theme");
      params.delete("maxnet-os");
      params.delete("maxnet-view");
      params.delete("maxnet-launch-id");
      params.delete("maxnet-game-id");
      const query = params.toString();
      const cleanUrl = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
      window.history.replaceState(window.history.state, "", cleanUrl);

      if (isOsLauncher) window.localStorage.setItem("maxnet-os-mode", "1");
      if (requestedTheme && THEME_OPTIONS.some((option) => option.value === requestedTheme)) {
        setTheme(requestedTheme as AppTheme);
      }
      if (!intent) return;

      if (intent === "signin") {
        window.requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent("maxnet:open-login"));
        });
        return;
      }

      const launchWindow = OS_APP_WINDOW_INTENTS[intent];
      if (launchWindow) {
        if (intent === "news") window.localStorage.setItem("pd-news-opened", "1");
        const targetPage = isStandaloneIntent && requestedLaunch
          ? "maxnet-app-" + requestedLaunch.feature + "-" + requestedLaunch.instance
          : page;
        const existingWindows = useDesktopStore.getState().windows[targetPage] || [];
        if (!isStandaloneIntent || !existingWindows.some((savedWindow) => savedWindow.type === launchWindow.type)) {
          addWindow(targetPage, {
            ...launchWindow,
            ...(isStandaloneIntent ? { state: "max" as const } : {}),
            ...(requestedLaunch?.feature === "game" ? { gameId: requestedLaunch.gameId as WindowData["gameId"] } : {}),
          });
        }
      }
    }, [addWindow, page, setStandaloneLaunch, setTheme]);

    useEffect(() => {
      if (!standaloneLaunch) return;
      document.title = (OS_APP_WINDOW_INTENTS[standaloneLaunch.feature]?.title || "MaxNet") + " — MaxNet";
    }, [standaloneLaunch]);

      useEffect(() => {
    setProfileOpen(false);
  }, [user?.id, setProfileOpen]);

  useEffect(() => {
    if (isMobile || isStandaloneApp) return;
    if (localStorage.getItem("pd-news-opened")) return;
    localStorage.setItem("pd-news-opened", "1");
    // To the right, clear of the starting readme and Street shortcut.
    addWindow(page, { type: "news", title: "Site News", width: 520, height: 480, x: Math.max(370, window.innerWidth - 540), y: 120 });
  }, [addWindow, isMobile, isStandaloneApp, page]);

  // Keep live timers anchored to the server clock instead of a device clock
  // that may be manually set or have a different timezone.
  useEffect(() => {
    void syncServerClock().catch(() => {});
    const timer = window.setInterval(() => { void syncServerClock().catch(() => {}); }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setTimeZone(user?.timeZone);
  }, [user?.timeZone]);

  return (
    // Desktop window z-indices grow as windows receive focus. Keep them local
    // so body-portaled settings dialogs always stay above the entire desktop.
    <div className="w-screen h-[100dvh] relative isolate overflow-hidden bg-background select-none" data-time-zone={timeZone} data-maxnet-app={standaloneLaunch?.feature}>
      {isMobile && !isStandaloneApp ? <MobileShell page={page} /> : (
        <>
          <Desktop page={standalonePage} appOnly={isStandaloneApp} />
          {!isStandaloneApp && <Taskbar page={page} />}
        </>
      )}
      {!isStandaloneApp && <NotificationPrompt />}
      {!isStandaloneApp && <ThemePreferencePrompt />}
      {!isStandaloneApp && profileOpen && user && <ProfileDialog mobile={isMobile} onClose={() => setProfileOpen(false)} />}
      {!isStandaloneApp && <MaxOsSetupSync />}
    </div>
  );
}

function SiteEntry() {
  const [location, navigate] = useLocation();
  // Only for the address the visitor arrived at, so Quit still reaches the room.
  const [skipRoom, setSkipRoom] = useState(skipsRoom);
  useEffect(() => { if (location !== ROOM_PATH) setSkipRoom(false); }, [location]);
  const inRoom = location === ROOM_PATH && !skipRoom;
  // The room stays on top while it fades out over the freshly opened desktop.
  const [leavingRoom, setLeavingRoom] = useState(false);

  // Counted here so visitors who only see the room are included.
  useEffect(() => { void countVisit(); }, []);

  const enterDesktop = () => {
    setLeavingRoom(inRoom);
    navigate(DESKTOP_PATH);
  };

  if (location === "/account") {
    return (
      <Suspense key="account" fallback={<div className="fixed inset-0 bg-black" />}>
        <AccountTerminal onEnter={enterDesktop} onQuit={() => { if (onHomeScreen()) window.location.assign("/companion/"); else navigate(ROOM_PATH); }} />
      </Suspense>
    );
  }

  if (location === HIDDEN_PATH) {
    return (
      <Suspense key="hidden" fallback={<div className="fixed inset-0 bg-black" />}>
        <HiddenRoom onEnter={enterDesktop} onQuit={() => navigate(ROOM_PATH)} onDoor={() => navigate(VAULT_PATH)} />
      </Suspense>
    );
  }

  if (location === VAULT_PATH) {
    return (
      <Suspense key="vault" fallback={<div className="fixed inset-0 bg-black" />}>
        <VaultRoom onEnter={enterDesktop} onQuit={() => navigate(HIDDEN_PATH, { replace: true })} />
      </Suspense>
    );
  }

  if (location === VIDEOS_PATH) {
    return (
      <Suspense key="videos" fallback={<div className="fixed inset-0 bg-black" />}>
        <VideoRoom onEnter={enterDesktop} onQuit={() => navigate(ROOM_PATH)} />
      </Suspense>
    );
  }

  if (location === MODERATION_PATH) {
    return (
      <Suspense key="moderation" fallback={<div className="fixed inset-0 bg-black" />}>
        <ModerationPanel onEnter={enterDesktop} onQuit={() => navigate(ROOM_PATH)} />
      </Suspense>
    );
  }

  // Addresses from before the desktop moved: "/room" and pages such as "/about".
  if (!inRoom && desktopPage(location) === null) {
    const to = location === "/room" ? ROOM_PATH : shortcutPath(location) + window.location.search + window.location.hash;
    return <Redirect to={to} replace />;
  }

  return (
    <>
      {!inRoom && <AppLayout />}
      {(inRoom || leavingRoom) && (
        <Suspense key="room" fallback={<div className="fixed inset-0 bg-black" />}>
          <RoomMenu
            onEnter={enterDesktop}
            onGone={() => setLeavingRoom(false)}
            onAccount={() => navigate("/account")}
            onHidden={() => navigate(HIDDEN_PATH)}
            onVideos={() => navigate(VIDEOS_PATH)}
            onModerate={() => navigate(MODERATION_PATH)}
          />
        </Suspense>
      )}
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <SiteEntry />
      </WouterRouter>
    </ThemeProvider>
  );
}

export default App;
