import { DESKTOP_PATH, ROOM_PATH, shortcutPath } from "../lib/desktop-path";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDesktopStore } from '../store';
import { useLocation } from 'wouter';
import { useAuth, userColor } from '../lib/auth-store';
import { LoginDialog } from './LoginDialog';
import { useProfileDialogStore } from '../lib/profile-dialog-store';
import { useThemeMode } from '../lib/theme';
import { Toaster } from './Toaster';
import { fetchDMConversations, fetchChat, fetchNews, fetchNotificationSettings } from '../lib/api';
import { isFeatureHiddenFromLaunchers } from '@workspace/feature-registry';
import {
  enablePushNotifications,
  registerServiceWorker,
  pushToast,
  showBrowserNotification,
  notificationPermission,
} from '../lib/notifications';
import { ChevronRight, MonitorUp, Power } from 'lucide-react';
import { PixelIcon, windowIcon, type PixelIconName } from '../lib/pixel-icons';
import { StartMenu, tidyMenu, type MenuList } from './StartMenu';
import { formatLocalTime } from '../lib/dates';
import { useServerNow } from '../lib/server-clock';
import { fetchDueReminders } from '../lib/planner-api';
import type { ArchivableFeatureId } from '@workspace/feature-registry';
import { WindowOverview } from './WindowOverview';
import { DesktopDownloadDialog } from './DesktopDownloadDialog';

const ADMIN_ICONS: Record<string, PixelIconName> = {
  'Pending Game Ports': 'joystick', 'Manage Ranks': 'shield', 'Manage Accounts': 'key', 'Site Settings': 'gear',
  'Feature Archive': 'folder', 'Theme Lab': 'palette', 'Site Backup / Restore': 'floppy', Diagnostics: 'pulse',
};

export function Taskbar({ page }: { page: string }) {
  const { addWindow, isStringMode, setStringMode, resetState, windows, toggleWindowState, bringToFront } = useDesktopStore();
  const [startOpen, setStartOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [desktopDownloadOpen, setDesktopDownloadOpen] = useState(false);
  useEffect(() => {
    const openLogin = () => setLoginOpen(true);
    window.addEventListener("maxnet:open-login", openLogin);
    return () => window.removeEventListener("maxnet:open-login", openLogin);
  }, []);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const setProfileOpen = useProfileDialogStore(state => state.setProfileOpen);
  const [, setLocation] = useLocation();
  const { user, ranks, logout, siteSettings, refreshFeatureArchives } = useAuth();
  const { darkMode, legacy } = useThemeMode();
  const serverNow = useServerNow();
  const wins = (windows[page] || []).filter((window) => !isFeatureHiddenFromLaunchers(window.type));
  const [dmUnread, setDmUnread] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  // Keep launch entries in sync with administrator archiving changes.
  useEffect(() => {
    const timer = setInterval(() => void refreshFeatureArchives(), 15_000);
    const onFocus = () => void refreshFeatureArchives();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [refreshFeatureArchives]);
  // Poll for DM and chat unread counts. Treat the badge as cleared while a window of that type is open and not minimized.
  const dmsOpen = wins.some(w => w.type === 'dms' && (w.state || 'normal') !== 'min');
  const chatOpen = wins.some(w => w.type === 'chat' && (w.state || 'normal') !== 'min');
  const newsOpen = wins.some(w => w.type === 'news' && (w.state || 'normal') !== 'min');
  const plannerAlerted = useRef(new Set<string>());
  useEffect(() => {
    plannerAlerted.current.clear();
    if (!user) return;
    let alive = true;
    const tick = async () => {
      try {
        const due = await fetchDueReminders();
        if (!alive) return;
        for (const reminder of due) {
          const key = `${reminder.id}:${reminder.remindAt}`;
          if (plannerAlerted.current.has(key)) continue;
          plannerAlerted.current.add(key);
          pushToast({ title: "Planner reminder", body: reminder.title || "Your planner reminder is due.", kind: "planner" });
        }
      } catch { /* The Planner window exposes fetch failures and retry. */ }
    };
    void tick();
    const timer = setInterval(tick, 30_000);
    return () => { alive = false; clearInterval(timer); };
  }, [user?.username]);

  function openPlanner() {
    const existing = wins.find(w => w.type === 'planner');
    if (existing) {
      if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
      bringToFront(page, existing.id);
    } else {
      addWindow(page, { type: 'planner', title: 'Planner', width: 760, height: 640 });
    }
  }

  function openPersonalPlaylists() {
    const existing = wins.find(w => w.type === 'personalplaylists');
    if (existing) {
      if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
      bringToFront(page, existing.id);
    } else {
      addWindow(page, { type: 'personalplaylists', title: 'My Playlists', width: 700, height: 720 });
    }
    setStartOpen(false);
  }

  useEffect(() => {
    if (!user || new URLSearchParams(location.search).get("app") !== "planner") return;
    const current = useDesktopStore.getState().windows[page] || [];
    if (!current.some(w => w.type === "planner")) {
      addWindow(page, { type: 'planner', title: 'Planner', width: 760, height: 640 });
    }
    const url = new URL(location.href);
    url.searchParams.delete("app");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  }, [user?.username, page, addWindow]);

  // Per-conversation timestamp of the last message we've already alerted on.
  // Lives in a ref so updates between polls don't trigger re-renders, and so
  // the Taskbar doesn't spam toasts for messages it has already shown.
  const dmAlertedRef = useRef<Record<string, string>>({});
  // Skip the very first poll after mount — otherwise every existing unread
  // would be replayed as a notification on every page load.
  const dmFirstLoadRef = useRef(true);
  // Highest chat message id we've already alerted on for an @mention. Same
  // first-load guard as DMs so old @mentions in history don't replay on reload.
  const chatMentionMaxIdRef = useRef(0);
  const chatFirstLoadRef = useRef(true);
  const newsMaxIdRef = useRef(0);
  const newsFirstLoadRef = useRef(true);
  const notificationPrefsRef = useRef<any>({ push: { directMessages: true, chat: "mentions", siteNews: true } });
  useEffect(() => {
    if (!user) {
      notificationPrefsRef.current = { push: { directMessages: true, chat: "mentions", siteNews: true } };
      return;
    }
    let alive = true;
    void fetchNotificationSettings().then((result) => {
      if (alive) notificationPrefsRef.current = {
        push: { directMessages: true, chat: "mentions", siteNews: true, ...result.preferences?.push },
      };
    }).catch(() => {});
    return () => { alive = false; };
  }, [user?.username]);
  useEffect(() => {
    if (!user) {
      setDmUnread(0);
      setChatUnread(0);
      dmAlertedRef.current = {};
      dmFirstLoadRef.current = true;
      chatFirstLoadRef.current = true;
      chatMentionMaxIdRef.current = 0;
      newsFirstLoadRef.current = true;
      newsMaxIdRef.current = 0;
      return;
    }
    let alive = true;
    const tick = async () => {
      try {
        const conv = await fetchDMConversations();
        if (!alive) return;
        const total = conv.reduce((s, c) => s + (c.unread || 0), 0);
        setDmUnread(dmsOpen ? 0 : total);

        // Alert on conversations whose newest message is newer than what
        // we've already announced. We only fire when the DM window isn't
        // open and focused (no point notifying about a window the user is
        // staring at), and only for incoming messages with unread > 0.
        const tabHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        if (dmFirstLoadRef.current) {
          for (const c of conv) dmAlertedRef.current[c.partner] = c.lastAt || "";
          dmFirstLoadRef.current = false;
        } else {
          for (const c of conv) {
            const prev = dmAlertedRef.current[c.partner] || "";
            if ((c.unread || 0) > 0 && c.lastAt && c.lastAt > prev) {
              dmAlertedRef.current[c.partner] = c.lastAt;
              if ((!dmsOpen || tabHidden) && notificationPrefsRef.current.push.directMessages !== false) {
                pushToast({ title: `${c.partner} sent you a message`, body: c.lastBody || "", kind: "dm" });
                showBrowserNotification(`New message from ${c.partner}`, c.lastBody || "", { tag: `dm:${c.partner}` });
              }
            } else if (!prev && c.lastAt) {
              // First time we've seen this conversation — record the timestamp without alerting.
              dmAlertedRef.current[c.partner] = c.lastAt;
            }
          }
        }
      } catch {}
      try {
        const ch = await fetchChat();
        if (!alive) return;
        const lastSeen = Number(localStorage.getItem('chatLastSeenId') || '0');
        const newest = ch.length > 0 ? Math.max(...ch.map(m => m.id)) : 0;
        if (chatOpen) {
          if (newest > lastSeen) localStorage.setItem('chatLastSeenId', String(newest));
          setChatUnread(0);
        } else {
          const unread = ch.filter(m => m.id > lastSeen && m.author !== user.username).length;
          setChatUnread(unread);
        }

        // @-mention notifications. Fire when a chat message newer than what
        // we've already announced contains a word-boundary @<my-username>
        // (case-insensitive). The first poll just records the high-water
        // mark so historical mentions don't replay on every page load.
        const tabHidden2 = typeof document !== "undefined" && document.visibilityState === "hidden";
        if (chatFirstLoadRef.current) {
          chatMentionMaxIdRef.current = newest;
          chatFirstLoadRef.current = false;
        } else {
          const mentionRe = new RegExp(`(^|\\W)@${user.username.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\b`, 'i');
          const freshMentions = ch.filter(m =>
            m.id > chatMentionMaxIdRef.current &&
            m.author !== user.username &&
            mentionRe.test(m.body || ""),
          );
          const chatMode = notificationPrefsRef.current.push.chat;
          const fresh = chatMode === "all"
            ? ch.filter(m => m.id > chatMentionMaxIdRef.current && m.author !== user.username)
            : chatMode === "mentions" ? freshMentions : [];
          chatMentionMaxIdRef.current = Math.max(chatMentionMaxIdRef.current, newest);
          if (!chatOpen || tabHidden2) {
            for (const m of fresh) {
              const mention = mentionRe.test(m.body || "");
              const title = mention ? `${m.author} mentioned you in chat` : `${m.author} posted in chat`;
              pushToast({ title: mention ? `${m.author} mentioned you` : `${m.author} posted in chat`, body: m.body || "", kind: "info" });
              showBrowserNotification(title, m.body || "", { tag: `chat-mention:${m.author}` });
            }
          }
        }
      } catch {}
      try {
        const news = await fetchNews();
        if (!alive) return;
        const newest = news.length > 0 ? Math.max(...news.map((post) => post.id)) : 0;
        const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        if (newsFirstLoadRef.current) {
          newsMaxIdRef.current = newest;
          newsFirstLoadRef.current = false;
        } else {
          const fresh = news
            .filter((post) => post.id > newsMaxIdRef.current && post.author !== user.username)
            .sort((a, b) => a.id - b.id);
          newsMaxIdRef.current = Math.max(newsMaxIdRef.current, newest);
          if ((!newsOpen || hidden) && notificationPrefsRef.current.push.siteNews !== false) {
            for (const post of fresh) {
              const summary = post.title || post.body.replace(/\s+/g, " ").trim().slice(0, 160) || "A new announcement was posted.";
              pushToast({ title: "New site news", body: summary, kind: "info" });
              showBrowserNotification("New site news", summary, { tag: `site-news:${post.id}` });
            }
          }
        }
      } catch {}
    };
    void tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [user, dmsOpen, chatOpen, newsOpen]);

  // Service-worker registration + listening for the SW's "open DMs" message
  // (sent when a user clicks a system push notification while the tab is
  // already open). Only attempted once per session.
  useEffect(() => {
    if (!user) return;
    void registerServiceWorker();
    if (!("serviceWorker" in navigator)) return;
    const handler = (ev: MessageEvent) => {
        if (ev.data?.type === "open-planner") openPlanner();
        if (ev.data?.type === "open-dms") {
        const existing = wins.find(w => w.type === 'dms');
        if (existing) {
          if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
          bringToFront(page, existing.id);
        } else {
          addWindow(page, { type: 'dms', title: 'Direct Messages', width: 460, height: 380 });
        }
      }
        if (ev.data?.type === "open-site-news") {
          const existing = wins.find(w => w.type === 'news');
          if (existing) {
            if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
            bringToFront(page, existing.id);
          } else {
            addWindow(page, { type: 'news', title: 'Site News', width: 520, height: 480 });
          }
        }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => { navigator.serviceWorker.removeEventListener("message", handler); };
  }, [user, page, wins, addWindow, toggleWindowState, bringToFront]);

  // If a visitor allowed browser notifications before logging in, link the
  // existing browser subscription to their account as soon as authentication
  // becomes available. No permission prompt is triggered here.
  useEffect(() => {
    if (!user || notificationPermission() !== "granted") return;
    void enablePushNotifications();
  }, [user]);

  async function turnOnNotifications() {
    setStartOpen(false);
    const r = await enablePushNotifications();
    if (r.ok) {
      pushToast({
        title: "Notifications enabled",
        body: r.reason || "You'll be alerted when someone messages you, even with the site closed.",
      });
    } else {
      const cur = notificationPermission();
      if (cur === "denied") {
        alert("Notifications are blocked for this site. Re-enable them in your browser's site settings, then try again.");
      } else {
        alert(r.reason || "Could not enable notifications.");
      }
    }
  }

  const open = (data: any) => { addWindow(page, data); setStartOpen(false); };
  type StartMenuItem = {
    label: string;
    act: () => void;
    badge?: 'dm' | 'chat';
    feature?: ArchivableFeatureId;
    protected?: boolean;
  };

  const infoItems: StartMenuItem[] = [
    { label: "Open Planner", feature: 'planner', act: () => { openPlanner(); setStartOpen(false); } },
    { label: "Open Site News", feature: 'news', act: () => open({ type: 'news', title: 'Site News', width: 520, height: 480 }) },
    { label: "Open Photo Gallery", feature: 'sharedphotos', act: () => open({ type: 'sharedphotos', title: 'Photo Gallery', width: 460, height: 460 }) },
    { label: "Browse Users", feature: 'userlist', act: () => open({ type: 'userlist', title: 'Users', width: 480, height: 400 }) },
    { label: "Add Visitor Counter", feature: 'visits', act: () => open({ type: 'visits', title: 'Visitor Counter', width: 260, height: 180 }) },
    { label: "Add Guestbook", feature: 'guestbook', act: () => open({ type: 'guestbook', title: 'Guestbook', width: 320, height: 380 }) },
  ];

  const gameItems: StartMenuItem[] = [
    { label: "Games Manager", feature: "gamesmanager", act: () => open({ type: 'gamesmanager', title: 'Games Manager', width: 760, height: 560 }) },
  ];
  if (user?.isAdmin) gameItems.push({
    label: "★ Pending Game Ports",
    protected: true,
    act: () => open({ type: 'gameportreview', title: 'Pending Game Ports', width: 620, height: 560 }),
  });

  const socialItems: StartMenuItem[] = [
    { label: "My Page Editor", feature: 'mypage', act: () => open({ type: 'mypage', title: user ? `${user.username}'s page` : 'My Page', width: 760, height: 560 }) },
    { label: "Open Forum", feature: 'forum', act: () => open({ type: 'forum', title: 'Forum', width: 460, height: 420 }) },
    { label: "Add Chatbox", feature: 'chat', badge: 'chat', act: openChat },
    { label: "Open DMs", feature: 'dms', badge: 'dm', act: () => open({ type: 'dms', title: 'Direct Messages', width: 460, height: 380 }) },
    { label: "Add Synced YouTube", feature: 'youtube', act: () => open({ type: 'youtube', title: 'YouTube', width: 480, height: 320 }) },
    { label: "the Network", feature: 'browser', act: () => open({ type: 'browser', title: 'the Network', width: 760, height: 560 }) },
    { label: "Open Polls", feature: 'polls', act: () => open({ type: 'polls', title: 'Polls', width: 380, height: 420 }) },
    { label: "Open Music Player", feature: 'music', act: () => open({ type: 'music', title: 'Music Player', width: 360, height: 380 }) },
    { label: "Open My Playlists", feature: 'personalplaylists', act: openPersonalPlaylists },
    { label: "Add Drawing Pad", feature: 'drawing', act: () => open({ type: 'drawing', title: 'Visitor Drawings', width: 460, height: 440 }) },
    { label: "Open Pixel Place", feature: 'pixelboard', act: () => open({ type: 'pixelboard', title: 'Pixel Place', width: 820, height: 700 }) },
    { label: "Open MaxPaint", feature: 'maxpaint', act: () => open({ type: 'maxpaint', title: 'MaxPaint', width: 1180, height: 780 }) },
  ];

  const settingsItems: StartMenuItem[] = [
    { label: "Settings", protected: true, act: () => open({ type: 'settings', title: 'Settings', width: 420, height: 460 }) },
    { label: "Add Link Shortcut", feature: 'link', act: () => open({ type: 'link', title: 'Shortcut', linkLabel: 'Go to About', linkTarget: '/about', width: 200, height: 150 }) },
    { label: "Add Text Note", feature: 'text', act: () => open({ type: 'text', title: 'Notes', content: 'Write something here...', width: 300, height: 200 }) },
    { label: "Reset All Desktops", protected: true, act: () => { resetState(); setStartOpen(false); } },
  ];
  if (user) settingsItems.push({ label: "🔔 Enable Notifications", protected: true, act: () => void turnOnNotifications() });
  if (user?.isAdmin) settingsItems.push({ label: "★ Manage Ranks", protected: true, act: () => open({ type: 'ranksadmin', title: 'Ranks Admin', width: 480, height: 500 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Manage Accounts", protected: true, act: () => open({ type: 'accountadmin', title: 'Account Admin', width: 430, height: 470 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Site Settings", protected: true, act: () => open({ type: 'sitesettings', title: 'Site Settings', width: 420, height: 400 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Feature Archive", protected: true, act: () => open({ type: 'featurearchive', title: 'Feature Archive', width: 550, height: 520 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Theme Lab", protected: true, act: () => open({ type: 'themelab', title: 'Theme Lab', width: 780, height: 640 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Site Backup / Restore", protected: true, act: () => open({ type: 'sitebackup', title: 'Site Backup', width: 480, height: 420 }) });
  if (user?.isAdmin) settingsItems.push({ label: "★ Diagnostics", protected: true, act: () => open({ type: 'diagnostics', title: 'Server Diagnostics', width: 640, height: 460 }) });

  const downloadItems: StartMenuItem[] = [
    { label: "Download MaxNet Desktop", protected: true, act: () => { setStartOpen(false); setDesktopDownloadOpen(true); } },
  ];

  const archivedFeatures = new Set(siteSettings.archivedFeatures || []);

  // The cascading menu of the current themes, sorted into folders the way old Windows did it.
  const closeStart = useCallback(() => setStartOpen(false), []);
  const everyItem = [...infoItems, ...gameItems, ...socialItems, ...settingsItems];
  const app = (feature: ArchivableFeatureId, label: string, unread?: number): MenuList => {
    const item = everyItem.find((candidate) => candidate.feature === feature);
    return item && !archivedFeatures.has(feature) ? [{ label, icon: windowIcon(feature), act: item.act, unread }] : [];
  };
  const go = (path: string) => () => { setLocation(path); setStartOpen(false); };
  const startMenu = tidyMenu([
    { label: 'Get MaxNet Desktop', icon: 'download', act: () => { setStartOpen(false); setDesktopDownloadOpen(true); } },
    '-',
    { label: 'Programs', icon: 'programs', items: [
      { label: 'Accessories', icon: 'folder', items: [
        ...app('planner', 'Planner'), ...app('maxpaint', 'MaxPaint'), ...app('drawing', 'Drawing Pad'),
        '-', ...app('text', 'Text Note'), ...app('link', 'Link Shortcut'), ...app('visits', 'Visitor Counter'),
      ] },
      { label: 'Community', icon: 'folder', items: [
        ...app('chat', 'Chatbox', chatUnread), ...app('dms', 'Direct Messages', dmUnread), ...app('forum', 'Forum'), ...app('browser', 'the Network'),
        '-', ...app('mypage', 'My Page'), ...app('userlist', 'Users'), ...app('polls', 'Polls'), ...app('guestbook', 'Guestbook'),
      ] },
      { label: 'Games', icon: 'folder', items: [
        ...app('gamesmanager', 'Games Manager'), ...app('pixelboard', 'Pixel Place'),
      ] },
      { label: 'Media', icon: 'folder', items: [
        ...app('music', 'Music Player'), ...app('personalplaylists', 'My Playlists'), ...app('youtube', 'Synced YouTube'), ...app('sharedphotos', 'Photo Gallery'),
      ] },
      '-',
      ...app('news', 'Site News'),
    ] },
    { label: 'Places', icon: 'folder', items: [
      { label: 'Home', icon: 'home', act: go(DESKTOP_PATH) },
      { label: 'Street', icon: 'signpost', act: go(shortcutPath('/street')) },
      { label: 'About', icon: 'info', act: go(shortcutPath('/about')) },
    ] },
    { label: 'Settings', icon: 'gear', items: [
      { label: 'Desktop Settings', icon: 'gear', act: () => open({ type: 'settings', title: 'Settings', width: 420, height: 460 }) },
      ...(user ? [{ label: 'Enable Notifications', icon: 'bell' as const, act: () => void turnOnNotifications() }] : []),
      '-',
      { label: 'Reset All Desktops', icon: 'bomb', act: () => { resetState(); setStartOpen(false); } },
    ] },
    ...(user?.isAdmin ? [{ label: 'Admin Tools', icon: 'shield' as const, items: [...gameItems, ...settingsItems]
      .filter((item) => item.label.startsWith('★'))
      .map((item) => ({ label: item.label.slice(2), icon: ADMIN_ICONS[item.label.slice(2)] ?? ('gear' as const), act: item.act })) }] : []),
    '-',
    user
      ? { label: `Log Off ${user.username}`, icon: 'key', act: () => { setStartOpen(false); void logout(); } }
      : { label: 'Log In', icon: 'key', act: () => { setStartOpen(false); setLoginOpen(true); } },
    { label: 'Quit', icon: 'power', act: go(ROOM_PATH), testId: 'button-start-quit' },
  ]);
  const categoryMenus: { label: string; items: StartMenuItem[] }[] = [
    { label: 'Info', items: infoItems },
    { label: 'Games', items: gameItems },
    { label: 'Social', items: socialItems },
    { label: 'Downloads', items: downloadItems },
    { label: 'Settings', items: settingsItems },
  ].map(category => ({ ...category, items: category.items.filter(item => !item.feature || !archivedFeatures.has(item.feature)) }))
    .filter(category => category.items.length > 0);
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [submenuTop, setSubmenuTop] = useState<number | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!openCategory) {
      setSubmenuTop(null);
      return;
    }

    const placeSubmenu = () => {
      const submenu = submenuRef.current;
      const anchor = submenu?.parentElement;
      if (!submenu || !anchor) return;

      const anchorRect = anchor.getBoundingClientRect();
      const submenuRect = submenu.getBoundingClientRect();
      const viewportPadding = 4;
      // Keep the folder above the taskbar instead of letting it overlap or
      // continue below the visible desktop.
      const taskbarHeight = 40;
      const bottomLimit = Math.max(viewportPadding, window.innerHeight - taskbarHeight);
      const highestAllowedTop = Math.max(
        viewportPadding,
        bottomLimit - submenuRect.height,
      );

      const top = Math.min(
          Math.max(viewportPadding, anchorRect.top - 2),
          highestAllowedTop,
        );

      // Keep the submenu as a descendant of its category so pointer events
      // continue to work even when the folder is shifted upward.
      setSubmenuTop(top - anchorRect.top);
    };

    placeSubmenu();
    window.addEventListener('resize', placeSubmenu);
    window.addEventListener('scroll', placeSubmenu, true);

    const resizeObserver = typeof ResizeObserver !== 'undefined' && submenuRef.current
      ? new ResizeObserver(placeSubmenu)
      : null;
    if (resizeObserver && submenuRef.current) resizeObserver.observe(submenuRef.current);

    return () => {
      window.removeEventListener('resize', placeSubmenu);
      window.removeEventListener('scroll', placeSubmenu, true);
      resizeObserver?.disconnect();
    };
  }, [openCategory]);

  const selectCategory = (category: string | null) => {
    setOpenCategory(category);
    setSubmenuTop(null);
  };

  const hoverCategory = (category: string) => {
    // When a lower folder is shifted upward, the pointer can pass over other
    // category rows on its way to the folder. Do not let those rows replace
    // the folder the user is already navigating.
    if (openCategory === category) return;
    if (submenuTop !== null && submenuTop < -2) return;
    selectCategory(category);
  };

  const colorStyle = user ? { color: userColor(user, ranks) || undefined } : {};
  const totalUnread = dmUnread + chatUnread;
  // Keep the light logo out of dark mode. When no alternate logo is configured,
  // the neutral default mark below is safer than displaying a low-contrast
  // light-mode asset on the dark taskbar.
  const startMenuLogo = darkMode ? siteSettings.darkLogoDataUrl : siteSettings.logoDataUrl;

  function Badge({ count }: { count: number }) {
    if (!count) return null;
    return (
      <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center border border-white shadow">
        {count > 99 ? '99+' : count}
      </span>
    );
  }

  function openDms() {
    const existing = wins.find(w => w.type === 'dms');
    if (existing) {
      if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
      bringToFront(page, existing.id);
    } else {
      addWindow(page, { type: 'dms', title: 'Direct Messages', width: 460, height: 380 });
    }
  }
  function openChat() {
    const existing = wins.find(w => w.type === 'chat');
    if (existing) {
      if ((existing.state || 'normal') === 'min') toggleWindowState(page, existing.id, 'min');
      bringToFront(page, existing.id);
    } else {
      addWindow(page, { type: 'chat', title: 'Chatbox', width: 360, height: 420 });
    }
    setStartOpen(false);
  }
  function recoverOffscreenWindows() {
    setOverviewOpen(true);
  }
  return (
    <div className="taskbar absolute bottom-0 left-0 right-0 h-10 bg-[#c0c0c0] border-t-2 border-t-white flex items-center px-1 z-[9999] shadow-[inset_0_1px_0_#dfdfdf]">
      <div className="relative">
        <button
          aria-expanded={startOpen}
          className={`start-button win98-button h-8 px-2 mr-2 flex items-center gap-2 font-bold ${startOpen ? 'border-t-black border-l-black border-r-white border-b-white shadow-[inset_1px_1px_#808080]' : ''}`}
          onClick={() => {
            setStartOpen(!startOpen);
            setOpenCategory(null);
          }}
        >
          {startMenuLogo
            ? <img src={startMenuLogo} alt="logo" className="w-5 h-5 object-contain" />
            : legacy ? <div className="w-5 h-5 bg-gradient-to-br from-blue-600 to-green-500 shadow-inner" />
              : <PixelIcon name="computer" />}
          Start
          <Badge count={totalUnread} />
        </button>
        {startOpen && !legacy && <StartMenu list={startMenu} siteName={siteSettings.siteName || 'Portfolio 98'} onClose={closeStart} />}
        {startOpen && legacy && (
          <div className="absolute bottom-full left-0 mb-2 w-72 bg-[#c0c0c0] win98-menu flex p-1" data-testid="start-menu" style={{ maxHeight: 'calc(100dvh - 4rem)' }}>
            <div className="start-rail w-8 bg-gradient-to-b from-[#000080] to-[#1084d0] flex flex-col justify-end p-1 shrink-0">
              <span className="text-white font-bold -rotate-90 transform origin-bottom-left whitespace-nowrap mb-8 text-xl">{siteSettings.siteName || 'Portfolio 98'}</span>
            </div>
            <div
              className="flex-1 flex flex-col p-1 gap-0.5"
              style={{ maxHeight: 'calc(100dvh - 4.5rem)' }}
              onMouseLeave={(event) => {
                const nextTarget = event.relatedTarget;
                if (nextTarget instanceof Node && submenuRef.current?.contains(nextTarget)) return;
                selectCategory(null);
              }}
            >
              {!archivedFeatures.has("planner") && <button type="button" className="w-full text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm"
                onClick={() => { openPlanner(); setStartOpen(false); }} data-testid="button-start-planner">
                Planner
              </button>}
              {!archivedFeatures.has("personalplaylists") && <button type="button" className="w-full text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm"
                onClick={openPersonalPlaylists} data-testid="button-start-playlists">
                My Playlists
              </button>}
              {categoryMenus.map((category) => (
                <div
                  key={category.label}
                  className="relative"
                  onMouseEnter={() => hoverCategory(category.label)}
                  onFocus={() => hoverCategory(category.label)}
                >
                  <button
                    type="button"
                    className="w-full text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm relative flex items-center justify-between gap-6"
                    aria-haspopup="menu"
                    aria-expanded={openCategory === category.label}
                    onClick={() => {
                      // Hover/focus may already have opened this category.
                      // Clicking it must not immediately dismiss its submenu.
                      if (openCategory !== category.label) selectCategory(category.label);
                    }}
                  >
                    <span>{category.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                  {openCategory === category.label && (
                    <div
                      ref={submenuRef}
                      className="absolute left-[calc(100%-1px)] z-50 w-64 bg-[#c0c0c0] win98-menu p-1"
                      role="menu"
                      aria-label={`${category.label} menu`}
                      style={{
                        top: submenuTop ?? -2,
                        maxHeight: 'calc(100dvh - 4.5rem)',
                        overflowY: 'auto',
                        visibility: submenuTop !== null ? 'visible' : 'hidden',
                      }}
                    >
                      {category.items.map((it) => (
                        <button
                          key={it.label}
                          type="button"
                          role="menuitem"
                          className="w-full text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm relative whitespace-nowrap"
                          onPointerDown={(event) => {
                            // Activate before the parent hover cleanup can
                            // dismiss a submenu that has been shifted upward.
                            event.preventDefault();
                            event.stopPropagation();
                            it.act();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              event.stopPropagation();
                              it.act();
                            }
                          }}
                        >
                          {it.label}
                          {it.badge === 'dm' && <span className="absolute right-2 top-1/2 -translate-y-1/2"><Badge count={dmUnread} /></span>}
                          {it.badge === 'chat' && <span className="absolute right-2 top-1/2 -translate-y-1/2"><Badge count={chatUnread} /></span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div className="h-[2px] w-full border-t border-t-[#808080] border-b border-b-white my-1" />
              <button className="text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm" onClick={() => { setLocation(DESKTOP_PATH); setStartOpen(false); }}>Go to Home</button>
              <button className="text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm" onClick={() => { setLocation(shortcutPath('/street')); setStartOpen(false); }}>Go to Street</button>
              <button className="text-left px-3 py-1 hover:bg-[#000080] hover:text-white text-sm" onClick={() => { setLocation(shortcutPath('/about')); setStartOpen(false); }}>Go to About</button>
              <div className="h-[2px] w-full border-t border-t-[#808080] border-b border-b-white my-1" />
              <button
                type="button"
                className="win98-button w-full h-12 shrink-0 flex items-center justify-center gap-3 text-xl font-bold"
                onClick={() => { setStartOpen(false); setLocation(ROOM_PATH); }}
                title="Leave the desktop and return to the monitor room"
                data-testid="button-start-quit"
              >
                <Power className="h-6 w-6 text-red-700 dark:text-red-400" strokeWidth={3} aria-hidden="true" />
                Quit
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="taskbar-divider h-[80%] w-[2px] border-l border-l-[#808080] border-r border-r-white mx-1" />

      <button
        className={`win98-button h-8 px-2 flex items-center gap-1 ${isStringMode ? 'border-t-black border-l-black border-r-white border-b-white shadow-[inset_1px_1px_#808080] bg-gray-300' : ''}`}
        onClick={() => setStringMode(!isStringMode)}
      >
        <div className="w-3 h-3 bg-red-600 rounded-full" />
        {isStringMode ? 'Cancel' : 'String'}
      </button>
      <button
        type="button"
        className="win98-button h-8 px-2 ml-1 flex items-center gap-1 text-xs whitespace-nowrap"
        onClick={recoverOffscreenWindows}
        title="Open a zoomed-out desktop view to reposition windows"
        aria-label="Open desktop overview to recover off-screen windows"
        data-testid="button-recover-windows"
      >
        {legacy ? <MonitorUp className="w-4 h-4" aria-hidden="true" /> : <PixelIcon name="windows" />}
        Recover windows
      </button>

      <div className="flex items-center gap-1 ml-1">
        {user && (
          <>
            <button className="win98-button h-8 px-2 text-xs relative" onClick={openDms} title="Direct Messages">
              {legacy ? '✉ DMs' : <><PixelIcon name="mail" />DMs</>}
              <Badge count={dmUnread} />
            </button>
            <button className="win98-button h-8 px-2 text-xs relative" onClick={openChat} title="Chatbox">
              {legacy ? '💬 Chat' : <><PixelIcon name="chat" />Chat</>}
              <Badge count={chatUnread} />
            </button>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 ml-1 flex-1 overflow-x-auto">
        {wins.filter(w => (w.state || 'normal') === 'min').map(w => (
          <button key={w.id} className="win98-button h-7 px-2 max-w-[140px] truncate text-xs" onClick={() => { toggleWindowState(page, w.id, 'min'); bringToFront(page, w.id); }}>
            {!legacy && <PixelIcon name={windowIcon(w.type)} />}
            {legacy ? w.title : <span className="truncate">{w.title}</span>}
          </button>
        ))}
      </div>

      {siteSettings.customButtons.map((button) => (
        <a
          key={`${button.label}-${button.url}`}
          className="win98-button h-8 px-2 text-xs max-w-[132px] truncate"
          href={button.url}
          target="_blank"
          rel="noopener noreferrer"
          title={button.url}
        >
          {button.label}
        </a>
      ))}

      {user ? (
        <div className="flex items-center gap-1 mr-2">
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="w-7 h-7 win98-inset object-cover cursor-pointer" onClick={() => setProfileOpen(true)} />
          ) : (
            <button className="win98-button h-8 px-2 text-xs" onClick={() => setProfileOpen(true)}>Profile</button>
          )}
          <span className="taskbar-user text-xs px-1 font-bold" style={colorStyle}>
            {user.isAdmin ? '★ ' : ''}{user.username}{user.rank && ` [${user.rank}]`}
          </span>
          <button className="win98-button h-8 px-2 text-xs" onClick={() => void logout()}>Log Out</button>
        </div>
      ) : (
        <button className="win98-button h-8 px-3 mr-2" onClick={() => setLoginOpen(true)}>Log In</button>
      )}

      <div className="taskbar-clock win98-inset h-8 px-3 flex items-center text-xs">
        {formatLocalTime(serverNow)}
      </div>

      {desktopDownloadOpen && <DesktopDownloadDialog onClose={() => setDesktopDownloadOpen(false)} />}
      {loginOpen && <LoginDialog onClose={() => setLoginOpen(false)} />}
      <Toaster onClick={(toast) => toast.kind === "planner" ? openPlanner() : openDms()} />
      {overviewOpen && <WindowOverview page={page} onClose={() => setOverviewOpen(false)} />}
    </div>
  );
}
