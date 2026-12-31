import { PixelIcon, windowIcon } from '../lib/pixel-icons';
import type { ComponentType, CSSProperties, RefObject } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutGrid,
  LogIn,
  Gamepad2,
  Globe,
  Image,
  Link2,
  DatabaseBackup,
  Activity,
  Settings,
  ShieldCheck,
  UserCog,
  MessageCircle,
  MessagesSquare,
  Music,
  Newspaper,
  CalendarDays,
  Pencil,
  Power,
  Paintbrush,
  Send,
  StickyNote,
  UserRound,
  Users,
  Vote,
  Youtube,
} from 'lucide-react';
import { useLocation } from 'wouter';
import { Window } from './Window';
import { useDesktopStore, type WindowData } from '../store';
import { isArchivableFeatureId, isFeatureHiddenFromLaunchers } from '@workspace/feature-registry';
import { useAuth } from '../lib/auth-store';
import { useThemeMode } from '../lib/theme';
import { formatLocalTime } from '../lib/dates';
import { fetchDueReminders } from '../lib/planner-api';
import { useServerNow } from '../lib/server-clock';
import { ROOM_PATH } from '../lib/desktop-path';
import { useMobileUnread } from '../lib/use-mobile-unread';
import { useProfileDialogStore } from '../lib/profile-dialog-store';
import { ImageViewerHost } from './ImageViewer';
import { LoginDialog } from './LoginDialog';
import { DesktopDownloadDialog } from './DesktopDownloadDialog';
import type { NewGamePortId } from '../lib/game-ports';
import type { WindowType } from '../store';

type MobileWindowProps = {
  window: WindowData;
  page: string;
  boundsRef: RefObject<HTMLDivElement | null>;
  mobile?: boolean;
  mode?: 'mobile';
  onMobileClose: () => void;
};

// Launcher sections, in display order. The colour tints that section's icons.
const GROUPS = {
  talk: { label: 'Talk', color: '#000080' },
  media: { label: 'Watch & listen', color: '#8b1a1a' },
  make: { label: 'Play & make', color: '#0b6b3a' },
  desk: { label: 'Desk', color: '#5b3a8c' },
  admin: { label: 'Administrator tools', color: '#7a4a00' },
} as const;
type GroupId = keyof typeof GROUPS;

type AppDefinition = {
  label: string;
  type: WindowType;
  icon: typeof Newspaper;
  group: GroupId;
  adminOnly?: boolean;
  gameId?: NewGamePortId;
};

const EMPTY_WINDOWS: WindowData[] = [];

const APPS: AppDefinition[] = [
  { label: 'Chatbox', type: 'chat', icon: MessageCircle, group: 'talk' },
  { label: 'Direct Messages', type: 'dms', icon: Send, group: 'talk' },
  { label: 'Forum', type: 'forum', icon: MessagesSquare, group: 'talk' },
  { label: 'the Network', type: 'browser', icon: Globe, group: 'talk' },
  { label: 'Users', type: 'userlist', icon: Users, group: 'talk' },
  { label: 'My Page', type: 'mypage', icon: UserRound, group: 'talk' },
  { label: 'YouTube', type: 'youtube', icon: Youtube, group: 'media' },
  { label: 'Music', type: 'music', icon: Music, group: 'media' },
  { label: 'My Playlists', type: 'personalplaylists', icon: Music, group: 'media' },
  { label: 'Photo Gallery', type: 'sharedphotos', icon: Image, group: 'media' },
  { label: 'Games Manager', type: 'gamesmanager', icon: Gamepad2, group: 'make' },
  { label: 'Pixel Place', type: 'pixelboard', icon: Image, group: 'make' },
  { label: 'MaxPaint', type: 'maxpaint', icon: Paintbrush, group: 'make' },
  { label: 'Drawings', type: 'drawing', icon: Pencil, group: 'make' },
  { label: 'Polls', type: 'polls', icon: Vote, group: 'make' },
  { label: 'Planner', type: 'planner', icon: CalendarDays, group: 'desk' },
  { label: 'Site News', type: 'news', icon: Newspaper, group: 'desk' },
  { label: 'Settings', type: 'settings', icon: Settings, group: 'desk' },
  { label: 'Notes', type: 'text', icon: StickyNote, group: 'desk' },
  { label: 'Guestbook', type: 'guestbook', icon: BookOpen, group: 'desk' },
  { label: 'Visitor Counter', type: 'visits', icon: BarChart3, group: 'desk' },
  { label: 'Shortcut', type: 'link', icon: Link2, group: 'desk' },
  { label: 'Ranks Admin', type: 'ranksadmin', icon: ShieldCheck, group: 'admin', adminOnly: true },
  { label: 'Account Admin', type: 'accountadmin', icon: UserCog, group: 'admin', adminOnly: true },
  { label: 'Site Settings', type: 'sitesettings', icon: Settings, group: 'admin', adminOnly: true },
  { label: 'Feature Archive', type: 'featurearchive', icon: Settings, group: 'admin', adminOnly: true },
  { label: 'Pending Game Ports', type: 'gameportreview', icon: Gamepad2, group: 'admin', adminOnly: true },
  { label: 'Theme Lab', type: 'themelab', icon: Settings, group: 'admin', adminOnly: true },
  { label: 'Backup / Restore', type: 'sitebackup', icon: DatabaseBackup, group: 'admin', adminOnly: true },
  { label: 'Diagnostics', type: 'diagnostics', icon: Activity, group: 'admin', adminOnly: true },
];

const LAUNCHABLE = new Set<string>(APPS.map((app) => app.type));
const DOCK_TYPES: WindowType[] = ['chat', 'dms', 'forum'];
const DOCK_LABELS: Partial<Record<WindowType, string>> = { chat: 'Chat', dms: 'DMs', forum: 'Forum' };

const MobileWindow = Window as unknown as ComponentType<MobileWindowProps>;

function createWindowData(app: AppDefinition): Partial<WindowData> {
  return {
    type: app.type,
    ...(app.gameId ? { gameId: app.gameId } : {}),
    title: app.label,
    x: 0,
    y: 0,
    width: 360,
    height: 680,
    state: 'normal',
    ...(app.type === 'link'
      ? { linkLabel: 'Open Home', linkTarget: '/' }
      : {}),
  };
}

const TYPING_FIELDS = 'textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file])';

export function MobileShell({ page }: { page: string }) {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) return;
    // The dock returns a moment after typing stops, never during the tap that
    // stopped it: that would move "Send" out from under the finger.
    let idle = 0;
    const timer = window.setInterval(() => {
      idle = document.activeElement?.matches(TYPING_FIELDS) ? 0 : idle + 1;
      if (idle === 2) setTyping(false);
    }, 250);
    return () => window.clearInterval(timer);
  }, [typing]);
  const boundsRef = useRef<HTMLDivElement>(null);
  const homeMainRef = useRef<HTMLElement>(null);
  const homeScroll = useRef(0);
  // Screens opened on top of each other, e.g. Users → a member's page.
  const [stack, setStackState] = useState<string[]>([]);
  const stackRef = useRef<string[]>([]);
  const historyEntries = useRef(0);
  const ignorePop = useRef(false);
  const lastTop = useRef<{ page: string; zIndex: number } | null>(null);
  const openWindowId = stack[stack.length - 1] ?? null;
  const [loginOpen, setLoginOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [plannerDue, setPlannerDue] = useState(0);
  const user = useAuth((state) => state.user);
  const logout = useAuth((state) => state.logout);
  const setProfileOpen = useProfileDialogStore((state) => state.setProfileOpen);
  const [, setLocation] = useLocation();
  const siteSettings = useAuth((state) => state.siteSettings);
  const refreshSiteSettings = useAuth((state) => state.refreshSiteSettings);
  const refreshFeatureArchives = useAuth((state) => state.refreshFeatureArchives);
  // Preserve startup/focus branding refresh without sending images on each poll.
  useEffect(() => {
    void refreshSiteSettings();
    const onFocus = () => void refreshSiteSettings();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshSiteSettings]);
  useEffect(() => {
    const timer = setInterval(() => void refreshFeatureArchives(), 15_000);
    const onFocus = () => void refreshFeatureArchives();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [refreshFeatureArchives]);
  const { darkMode, legacy } = useThemeMode();
  const serverNow = useServerNow();
  const savedWindows = useDesktopStore(
    (state) => state.windows[page] ?? EMPTY_WINDOWS,
  );
  const windows = savedWindows.filter((window) => !isFeatureHiddenFromLaunchers(window.type));
  const addWindow = useDesktopStore((state) => state.addWindow);
  const updateWindow = useDesktopStore((state) => state.updateWindow);
  const removeWindow = useDesktopStore((state) => state.removeWindow);
  const bringToFront = useDesktopStore((state) => state.bringToFront);
  const setActivePage = useDesktopStore((state) => state.setActivePage);

  const openWindow = useMemo(
    () => windows.find((candidate) => candidate.id === openWindowId) ?? null,
    [openWindowId, windows],
  );
  const apps = useMemo(() => {
    return APPS.filter((app) =>
      (!app.adminOnly || user?.isAdmin) &&
      (!isArchivableFeatureId(app.type) || !(siteSettings.archivedFeatures || []).includes(app.type)),
    );
  }, [user?.isAdmin, siteSettings.archivedFeatures]);
  const personalBackground = darkMode ? user?.darkBackgroundUrl : user?.backgroundUrl;
  const backgroundUrl = personalBackground ?? (darkMode
    ? (siteSettings.mobileDarkBackgroundDataUrl || siteSettings.darkBackgroundDataUrl)
    : (siteSettings.mobileBackgroundDataUrl || siteSettings.backgroundDataUrl));
  const wallpaperStyle: CSSProperties = backgroundUrl
    ? {
      backgroundImage: `linear-gradient(rgba(4, 8, 20, .14), rgba(4, 8, 20, .14)), url(${backgroundUrl})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    }
    : {};

  const unread = useMobileUnread(user?.username, openWindow?.type);

  const setStack = (next: string[]) => {
    // Pages opened from inside an app are one-off; don't let them pile up.
    const saved = useDesktopStore.getState().windows[page] ?? [];
    for (const id of stackRef.current) {
      const closed = !next.includes(id) && saved.find((candidate) => candidate.id === id);
      if (closed && !LAUNCHABLE.has(closed.type)) removeWindow(page, id);
    }
    stackRef.current = next;
    setStackState(next);
    setActivePage(page);
  };
  // Each open screen gets a history entry, so the phone's own Back button or
  // gesture closes it instead of leaving the site.
  const pushHistory = () => {
    history.pushState({ ...history.state, mobileApp: true }, '');
    historyEntries.current += 1;
  };
  const showApp = (id: string) => {
    if (stackRef.current.length === 0) pushHistory();
    setStack([id]);
  };
  const goBack = () => {
    if (historyEntries.current > 0 && history.state?.mobileApp) history.back();
    else setStack(stackRef.current.slice(0, -1));
  };
  const goHome = () => {
    setStack([]);
    if (historyEntries.current > 0 && history.state?.mobileApp) {
      ignorePop.current = true;
      history.go(-historyEntries.current);
    }
    historyEntries.current = 0;
  };
  const setStackRef = useRef(setStack);
  setStackRef.current = setStack;
  useEffect(() => {
    const onPop = () => {
      if (ignorePop.current) { ignorePop.current = false; return; }
      historyEntries.current = Math.max(0, historyEntries.current - 1);
      if (stackRef.current.length > 0) setStackRef.current(stackRef.current.slice(0, -1));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Apps open other windows themselves (a game, a member's page, a photo).
  // There is no desktop to show those on, so bring them up as the next screen.
  useEffect(() => {
    const top = savedWindows.reduce<WindowData | null>((best, w) => (!best || w.zIndex > best.zIndex ? w : best), null);
    const previous = lastTop.current;
    lastTop.current = { page, zIndex: top?.zIndex ?? 0 };
    if (!top || !previous || previous.page !== page || top.zIndex <= previous.zIndex) return;
    const current = stackRef.current;
    if (current.length === 0 || current[current.length - 1] === top.id) return;
    pushHistory();
    setStackRef.current([...current.filter((id) => id !== top.id), top.id]);
  }, [savedWindows, page]);

  useEffect(() => {
    if (!openWindow && homeMainRef.current) homeMainRef.current.scrollTop = homeScroll.current;
  }, [openWindow]);

  const launchApp = (app: AppDefinition) => {
    const currentWindows = useDesktopStore.getState().windows[page] ?? [];
    const existing = currentWindows.find((candidate) => candidate.type === app.type && candidate.gameId === app.gameId);

    if (existing) {
      updateWindow(page, existing.id, {
        state: 'normal',
        title: existing.title || app.label,
      });
      bringToFront(page, existing.id);
      showApp(existing.id);
      return;
    }

    addWindow(page, createWindowData(app));
    const createdWindows = useDesktopStore.getState().windows[page] ?? [];
    const created = [...createdWindows]
      .reverse()
      .find((candidate) => candidate.type === app.type && candidate.gameId === app.gameId);

    if (created) {
      bringToFront(page, created.id);
      showApp(created.id);
    }
  };

  useEffect(() => {
    setPlannerDue(0);
    if (!user) return;
    let alive = true;
    const tick = async () => {
      try {
        const due = await fetchDueReminders();
        if (alive) setPlannerDue(due.length);
      } catch { /* Planner shows request errors when opened. */ }
    };
    void tick();
    const timer = setInterval(tick, 30_000);
    return () => { alive = false; clearInterval(timer); };
  }, [user?.username]);

  useEffect(() => {
    if (!user) return;
    const planner = APPS.find(app => app.type === 'planner')!;
    if (new URLSearchParams(location.search).get("app") === "planner") {
      launchApp(planner);
      const url = new URL(location.href);
      url.searchParams.delete("app");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    }
    if (!("serviceWorker" in navigator)) return;
    const handler = (event: MessageEvent) => {
      const target = { "open-planner": "planner", "open-dms": "dms", "open-site-news": "news" }[String(event.data?.type)];
      const app = target && APPS.find((candidate) => candidate.type === target);
      if (app) launchApp(app);
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => navigator.serviceWorker.removeEventListener("message", handler);
  }, [user?.username, page, launchApp]);

  const reminderBanner = plannerDue > 0 ? (
    <button type="button" className="win98-button min-h-10 shrink-0 px-2 py-1 text-sm font-bold"
      onClick={() => launchApp(APPS.find(app => app.type === 'planner')!)}>
      {plannerDue} planner reminder{plannerDue === 1 ? "" : "s"} due — open Planner
    </button>
  ) : null;

  const badgeFor = (type: WindowType) => (type === 'chat' ? unread.chat : type === 'dms' ? unread.dms : type === 'planner' ? plannerDue : 0);
  const badge = (type: WindowType) => {
    const count = badgeFor(type);
    return count > 0 ? <span className="mobile-badge" data-testid={`badge-${type}`}>{count > 99 ? '99+' : count}</span> : null;
  };

  const renderIcon = (app: AppDefinition) => {
    const Icon = app.icon;
    const count = badgeFor(app.type);
    return (
      <button
        key={app.gameId ?? app.type}
        type="button"
        className="mobile-icon"
        onClick={() => launchApp(app)}
        data-testid={`button-launch-${app.type}${app.gameId ? `-${app.gameId}` : ''}`}
        aria-label={`Open ${app.label}${count ? `, ${count} new` : ''}`}
      >
        <span className="mobile-tile" style={{ color: GROUPS[app.group].color }}>
          {legacy ? <Icon strokeWidth={1.8} aria-hidden="true" /> : <PixelIcon name={windowIcon(app.type)} size={32} />}
          {badge(app.type)}
        </span>
        <span className="mobile-icon-label">{app.label}</span>
      </button>
    );
  };

  const dock = (
    <nav className="mobile-dock" aria-label="Quick launch" data-testid="mobile-dock">
      <button type="button" className={`win98-button ${openWindow ? '' : 'is-active'}`} onClick={goHome}
        aria-current={openWindow ? undefined : 'page'} data-testid="button-dock-apps">
        <LayoutGrid aria-hidden="true" />Apps
      </button>
      {DOCK_TYPES.map((type) => {
        const app = apps.find((candidate) => candidate.type === type);
        if (!app) return null;
        const Icon = app.icon;
        const active = openWindow?.type === type;
        return (
          <button key={type} type="button" className={`win98-button ${active ? 'is-active' : ''}`} onClick={() => launchApp(app)}
            aria-current={active ? 'page' : undefined} data-testid={`button-dock-${type}`}>
            <Icon aria-hidden="true" />{DOCK_LABELS[type]}{badge(type)}
          </button>
        );
      })}
      <button type="button" className="win98-button mobile-quit" onClick={() => setLocation(ROOM_PATH)}
        aria-label="Quit to the monitor room" data-testid="button-mobile-quit">
        <Power className="text-red-700 dark:text-red-400" strokeWidth={3} aria-hidden="true" />Quit
      </button>
    </nav>
  );

  if (openWindow) {
    return (
      <div className="mobile-shell relative flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden" style={wallpaperStyle} data-own-background={backgroundUrl ? "" : undefined} data-testid="mobile-app-view">
        {reminderBanner}
        <div ref={boundsRef} className="mobile-window-stage relative min-h-0 flex-1 overflow-hidden" data-testid="mobile-window-stage"
          data-typing={typing || undefined}
          onFocus={(event) => { if (event.target.matches(TYPING_FIELDS)) setTyping(true); }}>
          <MobileWindow
            key={openWindow.id}
            window={openWindow}
            page={page}
            boundsRef={boundsRef}
            mobile
            mode="mobile"
            onMobileClose={goBack}
          />
        </div>
        {dock}
        <ImageViewerHost />
      </div>
    );
  }

  return (
    <div className="mobile-shell flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden" style={wallpaperStyle} data-own-background={backgroundUrl ? "" : undefined} data-testid="mobile-home-screen">
      <header className="mobile-phone-status flex shrink-0 items-center justify-between gap-3 px-3" data-testid="mobile-status-bar">
        <h1 className="truncate">{siteSettings.siteName || 'MaxNet'}</h1>
        <span className="mobile-phone-time shrink-0">{formatLocalTime(serverNow)}</span>
      </header>
      {reminderBanner}

      <main ref={homeMainRef} className="mobile-home-main min-h-0 flex-1 overflow-y-auto overscroll-contain p-3"
        onScroll={(event) => { homeScroll.current = event.currentTarget.scrollTop; }}>
        <section className="mobile-account" data-testid="mobile-account">
          {user ? (
            <>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setProfileOpen(true)} data-testid="button-mobile-profile">
                {user.avatarUrl
                  ? <img src={user.avatarUrl} alt="" className="win98-inset h-11 w-11 shrink-0 object-cover" />
                  : <span className="win98-inset flex h-11 w-11 shrink-0 items-center justify-center bg-white text-lg font-bold">{user.username[0]?.toUpperCase()}</span>}
                <span className="min-w-0">
                  <span className="block truncate text-base font-bold">{user.isAdmin ? '★ ' : ''}{user.username}</span>
                  <span className="block truncate text-xs">{user.rank ? `${user.rank} · ` : ''}Edit profile</span>
                </span>
              </button>
              <button type="button" className="win98-button min-h-10 shrink-0 px-3 text-sm" onClick={() => void logout()} data-testid="button-mobile-logout">Log Out</button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold">Welcome, guest</span>
                <span className="block text-xs">Log in to chat, post and save your theme.</span>
              </span>
              <button type="button" className="win98-button flex min-h-11 shrink-0 items-center gap-2 px-4 font-bold" onClick={() => setLoginOpen(true)} data-testid="button-mobile-login">
                <LogIn className="h-4 w-4" aria-hidden="true" />Log In
              </button>
            </>
          )}
        </section>

        {/Android/.test(navigator.userAgent) && (
          <button type="button" className="win98-button mt-2 flex min-h-11 w-full items-center justify-center gap-2 px-4 font-bold" onClick={() => setDownloadOpen(true)} data-testid="button-mobile-get-app">
            <PixelIcon name="download" size={20} />Get the Android app
          </button>
        )}

        {(Object.keys(GROUPS) as GroupId[]).map((group) => {
          const items = apps.filter((app) => app.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group} aria-labelledby={`mobile-group-${group}`} data-testid={group === 'admin' ? 'admin-app-grid' : `app-grid-${group}`}>
              <h2 id={`mobile-group-${group}`} className="mobile-section-label">{GROUPS[group].label}<span className="mobile-section-rule" aria-hidden="true" /></h2>
              <div className="mobile-app-grid">{items.map(renderIcon)}</div>
            </section>
          );
        })}

        {siteSettings.customButtons.length > 0 && (
          <section aria-labelledby="mobile-group-links">
            <h2 id="mobile-group-links" className="mobile-section-label">Links<span className="mobile-section-rule" aria-hidden="true" /></h2>
            <div className="flex flex-wrap gap-2">
              {siteSettings.customButtons.map((button) => (
                <a key={`${button.label}-${button.url}`} className="win98-button inline-flex min-h-10 items-center px-3 text-sm" href={button.url} target="_blank" rel="noopener noreferrer">{button.label}</a>
              ))}
            </div>
          </section>
        )}
      </main>
      {dock}
      {loginOpen && <LoginDialog onClose={() => setLoginOpen(false)} />}
      {downloadOpen && <DesktopDownloadDialog onClose={() => setDownloadOpen(false)} />}
    </div>
  );
}
