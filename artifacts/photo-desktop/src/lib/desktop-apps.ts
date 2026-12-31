import { useEffect, useMemo, useState } from "react";
import { isArchivableFeatureId } from "@workspace/feature-registry";
import { fetchPortedGameApprovals } from "./api";
import { useAuth } from "./auth-store";
import { NEW_GAME_PORTS, type NewGamePortId } from "./game-ports";
import { cartridge, windowIcon, type PixelIconName } from "./pixel-icons";
import { useDesktopStore, type WindowData, type WindowType } from "../store";

export type Game = { id: string; title: string; type: WindowType; gameId?: NewGamePortId; steamId?: string };
export const GAMES: Game[] = [
  { id: "chess", title: "Chess", type: "chess" },
  { id: "blackjack", title: "Blackjack", type: "blackjack" },
  { id: "flappy-bird", title: "Flappy Bird", type: "flappy", steamId: "1536610" },
  { id: "geometry-dash", title: "Geometry Dash", type: "geometry", steamId: "322170" },
  { id: "poker", title: "Poker", type: "poker" },
  { id: "eaglercraft", title: "Eaglercraft", type: "eaglercraft" },
  { id: "new-club-penguin", title: "New Club Penguin", type: "newcp" },
  { id: "terraria", title: "Terraria", type: "terraria", steamId: "105600" },
  { id: "gettingoverit", title: "Getting Over It", type: "gettingoverit", steamId: "240720" },
  { id: "pvz", title: "Plants vs. Zombies", type: "pvz", steamId: "3590" },
  { id: "webfishing", title: "Web Fishing", type: "webfishing" },
  { id: "undertale", title: "Undertale", type: "undertale", steamId: "391540" },
  ...NEW_GAME_PORTS.map(port => ({ id: port.id, title: port.title, type: "portedgame" as const, gameId: port.id, steamId: ({
    amongus: "945360", cuphead: "268910", deltarune: "1671210", gangbeasts: "285900",
    untitledgoose: "837470", oneshot: "420530", nightinthewoods: "481510", tattletail: "568090",
    tabs: "508440", daddygame: "427730", webbalatro: "2379780",
  } as Record<string, string>)[port.id] })),
];

export function gameWindow(game: Game, preview = false): Partial<WindowData> {
  return {
    type: game.type,
    ...(game.gameId ? { gameId: game.gameId, gamePreview: preview } : {}),
    title: game.title,
    width: game.type === "terraria" ? 1100 : 1000,
    height: 700,
  };
}

const isArchived = (feature: WindowType, archived: readonly string[] | undefined) =>
  isArchivableFeatureId(feature) && !!archived?.includes(feature);

/** The games this person can open: not archived, and approved unless they review ports. */
export function availableGames({ archived, approved, isAdmin }: { archived: readonly string[] | undefined; approved: readonly string[]; isAdmin: boolean }): Game[] {
  return GAMES.filter((game) =>
    (!game.gameId || approved.includes(game.id) || isAdmin) && !isArchived(game.type, archived));
}

export const APP_FOLDERS = ["Community", "Media", "Accessories", "Desktop", "Games", "Admin Tools", "Games awaiting approval"] as const;
export interface DesktopApp {
  /** Saved with a shortcut: never rename. */
  key: string;
  label: string;
  icon: PixelIconName;
  folder: (typeof APP_FOLDERS)[number];
  window: Partial<WindowData>;
  /** Opens another window each time instead of returning to the one already open. */
  many?: boolean;
}

export const MY_COMPUTER: DesktopApp = {
  key: "mycomputer", label: "My Computer", icon: "mycomputer", folder: "Desktop",
  window: { type: "mycomputer", title: "My Computer", width: 640, height: 470 },
};

const app = (folder: DesktopApp["folder"], type: WindowType, label: string, width: number, height: number, more: Partial<WindowData> = {}): DesktopApp => ({
  key: type, label, icon: windowIcon(type), folder, window: { type, title: label, width, height, ...more }, many: type === "text" || type === "link",
});

const APPS: DesktopApp[] = [
  app("Community", "chat", "Chatbox", 360, 420),
  app("Community", "dms", "Direct Messages", 460, 380),
  app("Community", "forum", "Forum", 460, 420),
  app("Community", "browser", "the Network", 760, 560),
  app("Community", "userlist", "Users", 480, 400),
  app("Community", "mypage", "My Page", 760, 560),
  app("Community", "polls", "Polls", 380, 420),
  app("Community", "guestbook", "Guestbook", 320, 380),
  app("Media", "music", "Music Player", 360, 380),
  app("Media", "personalplaylists", "My Playlists", 700, 720),
  app("Media", "youtube", "Synced YouTube", 480, 320, { title: "YouTube" }),
  app("Media", "sharedphotos", "Photo Gallery", 460, 460),
  app("Accessories", "maxpaint", "MaxPaint", 1180, 780),
  app("Accessories", "drawing", "Drawing Pad", 460, 440, { title: "Visitor Drawings" }),
  app("Accessories", "pixelboard", "Pixel Place", 820, 700),
  app("Accessories", "planner", "Planner", 760, 640),
  app("Accessories", "text", "Text Note", 300, 200, { title: "Notes", content: "Write something here..." }),
  app("Accessories", "link", "Link Shortcut", 200, 150, { title: "Shortcut", linkLabel: "Go to About", linkTarget: "/about" }),
  app("Desktop", "news", "Site News", 520, 480),
  app("Desktop", "visits", "Visitor Counter", 260, 180),
  app("Desktop", "settings", "Settings", 420, 460),
  app("Games", "gamesmanager", "Games Manager", 760, 560),
  app("Admin Tools", "gameportreview", "Pending Game Ports", 620, 560),
  app("Admin Tools", "ranksadmin", "Manage Ranks", 480, 500, { title: "Ranks Admin" }),
  app("Admin Tools", "accountadmin", "Manage Accounts", 430, 470, { title: "Account Admin" }),
  app("Admin Tools", "sitesettings", "Site Settings", 420, 400),
  app("Admin Tools", "featurearchive", "Feature Archive", 550, 520),
  app("Admin Tools", "themelab", "Theme Lab", 780, 640),
  app("Admin Tools", "sitebackup", "Site Backup", 480, 420),
  app("Admin Tools", "diagnostics", "Diagnostics", 640, 460, { title: "Server Diagnostics" }),
];
const BY_KEY = new Map(APPS.map((item) => [item.key, item]));

/** How a window of this type opens. */
export const appWindow = (type: string) => BY_KEY.get(type)!.window;

/** Every app and game this person can open. */
export function useDesktopApps(): DesktopApp[] {
  const isAdmin = useAuth((state) => !!state.user?.isAdmin);
  const archived = useAuth((state) => state.siteSettings.archivedFeatures);
  const [approved, setApproved] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    fetchPortedGameApprovals().then((result) => { if (live) setApproved(result.approvedGamePorts); }).catch(() => {});
    return () => { live = false; };
  }, []);

  return useMemo(() => {
    const games = availableGames({ archived, approved, isAdmin }).map((game): DesktopApp => {
      const pending = !!game.gameId && !approved.includes(game.id);
      return {
        key: game.gameId ? `portedgame:${game.gameId}` : game.type,
        label: game.title,
        icon: game.gameId ? cartridge(game.title, GAMES.indexOf(game)) : windowIcon(game.type),
        folder: pending ? "Games awaiting approval" : "Games",
        window: gameWindow(game, pending),
      };
    });
    return [...APPS, ...games].filter((item) =>
      (item.folder !== "Admin Tools" || isAdmin)
      // Ported games have no archive ID of their own; they belong to the Games Manager.
      && !isArchived(item.window.type === "portedgame" ? "gamesmanager" : item.window.type!, archived));
  }, [isAdmin, archived, approved]);
}

/** Opens an app, or brings back its window if there is one. */
export function launchApp(page: string, item: DesktopApp) {
  const { windows, addWindow, updateWindow, bringToFront } = useDesktopStore.getState();
  const open = item.many ? undefined
    : windows[page]?.find((candidate) => candidate.type === item.window.type && candidate.gameId === item.window.gameId);
  if (!open) return addWindow(page, item.window);
  if (open.state === "min") updateWindow(page, open.id, { state: "normal" });
  bringToFront(page, open.id);
}
