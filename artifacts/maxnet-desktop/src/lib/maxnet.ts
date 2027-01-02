import { useEffect, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { announceAccountChange } from "./account-sync";
import { forgetMessages } from "./sending";
import {
  useDesktopAction,
  useSiteAction,
  getGetDesktopStateQueryKey,
  getGetSiteContentQueryKey,
  type DesktopActionInput,
  type DesktopState,
  type SiteActionInputMethod,
} from "@workspace/api-client-react";

export type View =
  | { kind: "chat"; source: "global" }
  | { kind: "chat"; source: "room"; target: string; channel?: string }
  | { kind: "chat"; source: "dm"; target: string }
  | { kind: "pane"; pane: PaneId };

export type PaneId = "news" | "network" | "youtube" | "forums" | "drawing" | "users" | "globe" | "settings" | "moderation";

export function errMsg(e: unknown): string {
  if (!e) return "Something went wrong.";
  const anyE = e as { data?: { error?: string; message?: string }; message?: string };
  if (anyE.data && typeof anyE.data === "object") {
    if (anyE.data.error) return anyE.data.error;
    if (anyE.data.message) return anyE.data.message;
  }
  if (anyE.message) return anyE.message;
  return String(e);
}

export function initials(name: string) {
  const p = name.replace(/[^a-zA-Z0-9 _-]/g, "").split(/[ _-]+/).filter(Boolean);
  if (p.length >= 2) return (p[0][0] + p[1][0]).toUpperCase();
  return (name.slice(0, 2) || "?").toUpperCase();
}

export function toMs(v: unknown): number {
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string") { const t = Date.parse(v); return isNaN(t) ? 0 : t; }
  return 0;
}

export function ago(v: unknown): string {
  const t = toMs(v);
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 86400 * 7) return Math.floor(s / 86400) + "d ago";
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function str(o: unknown, ...keys: string[]): string {
  if (!o || typeof o !== "object") return "";
  for (const k of keys) {
    const v = (o as Record<string, unknown>)[k];
    if (typeof v === "string" && v) return v;
    if (typeof v === "number") return String(v);
  }
  return "";
}
export function num(o: unknown, ...keys: string[]): number {
  if (!o || typeof o !== "object") return 0;
  for (const k of keys) {
    const v = (o as Record<string, unknown>)[k];
    if (typeof v === "number") return v;
  }
  return 0;
}

export function useAct() {
  const qc = useQueryClient();
  const m = useDesktopAction();
  const run = async (input: DesktopActionInput) => {
    const r = await m.mutateAsync({ data: input });
    if (!r || r.ok === false) throw new Error("The MaxNet site refused that request.");
    if (input.action === "login" || input.action === "logout") {
      forgetMessages();
      qc.setQueryData<DesktopState>(getGetDesktopStateQueryKey(), current => current
        ? { ...current, user: null, rooms: [], conversations: [], notifications: [] }
        : current);
      await qc.resetQueries({ queryKey: ["/api/desktop/messages"] });
      await qc.resetQueries({ queryKey: ["/api/desktop/site"] });
    }
    const state = qc.invalidateQueries({ queryKey: getGetDesktopStateQueryKey() });
    if (input.action === "deleteMessage" || input.action === "login" || input.action === "logout") {
      await qc.invalidateQueries({ queryKey: ["/api/desktop/messages"] });
    }
    await state;
    if (input.action === "login" || input.action === "logout") {
      await qc.invalidateQueries({ queryKey: ["/api/desktop/site"] });
      announceAccountChange();
    }
    return r;
  };
  return { run, pending: m.isPending };
}

export function useSite() {
  const qc = useQueryClient();
  const m = useSiteAction();
  const run = async (path: string, method: SiteActionInputMethod, payload: Record<string, unknown>, refresh: string[]) => {
    const r = await m.mutateAsync({ data: { path, method, payload } });
    for (const p of refresh) await qc.invalidateQueries({ queryKey: getGetSiteContentQueryKey({ path: p }) });
    if (path.startsWith("/chat/")) await qc.invalidateQueries({ queryKey: ["/api/desktop/messages"] });
    if (/^\/news(\/\d+)?$/.test(path)) await qc.invalidateQueries({ queryKey: getGetDesktopStateQueryKey() });
    if (path === "/auth/profile") {
      await qc.invalidateQueries({ queryKey: getGetDesktopStateQueryKey() });
      announceAccountChange();
    }
    return r;
  };
  return { run, pending: m.isPending };
}

export const SCREENS = ["green", "grey", "dark"] as const;
export type Screen = (typeof SCREENS)[number];
export type LocalPreferences = { h24: boolean; compact: boolean; rankColors: boolean; screen: Screen };

export function applyTheme(screen: Screen) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.screen = screen;
    document.documentElement.classList.toggle("dark", screen !== "grey");
  }
}

export function getPrefs(): LocalPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem("maxnet-prefs") || "{}") as Partial<LocalPreferences>;
    return {
      h24: typeof stored.h24 === "boolean" ? stored.h24 : false,
      compact: typeof stored.compact === "boolean" ? stored.compact : false,
      rankColors: stored.rankColors === true,
      screen: SCREENS.find((screen) => screen === stored.screen) ?? "green",
    };
  } catch {
    return { h24: false, compact: false, rankColors: false, screen: "green" };
  }
}
export function setPrefs(p: LocalPreferences) {
  localStorage.setItem("maxnet-prefs", JSON.stringify(p));
  applyTheme(p.screen);
  window.dispatchEvent(new Event("maxnet-prefs"));
}

/** Gives the colour of someone's rank for their name in a chat, while that is switched on. */
export function useRankColor(state?: DesktopState): (name: string) => CSSProperties | undefined {
  const [prefs, setP] = useState(getPrefs);
  useEffect(() => {
    const changed = () => setP(getPrefs());
    window.addEventListener("maxnet-prefs", changed);
    return () => window.removeEventListener("maxnet-prefs", changed);
  }, []);
  return (name) => {
    const color = prefs.rankColors && (state?.user?.username === name ? state.user : state?.users.find((one) => one.username === name))?.rankColor;
    return color ? { color: prefs.screen === "grey" ? color.light : color.dark, textShadow: prefs.screen === "green" ? `0 0 6px ${color.dark}61` : undefined } : undefined;
  };
}
