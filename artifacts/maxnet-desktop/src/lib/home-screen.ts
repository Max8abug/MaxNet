import { useEffect, useSyncExternalStore } from "react";
import { IN_ANDROID_APP, IN_BROWSER } from "./account";
import { hearFrom } from "./android";

// MaxNet Social as an app on a Home Screen, above all on iPhones, which have no other. public/sw.js is its other half.
const apple = navigator as Navigator & { standalone?: boolean };
/** Opened from its own icon, without the browser around it. */
export const INSTALLED = IN_BROWSER && !IN_ANDROID_APP && (apple.standalone === true || window.matchMedia("(display-mode: standalone)").matches);
// An iPad says it is a Mac, but no Mac has a touch screen.
const ON_APPLE_PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const CAN_INSTALL = ON_APPLE_PHONE && IN_BROWSER && !INSTALLED;

export type Notices = "off" | "on" | "busy" | "refused" | "impossible";
const WANTED = "maxnet-notices", URL_ = `${import.meta.env.BASE_URL}api/desktop/phone/browser`;
const able = INSTALLED && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let now: Notices = !able ? "impossible" : Notification.permission === "denied" ? "refused" : localStorage.getItem(WANTED) === "on" && Notification.permission === "granted" ? "on" : "off";
const watchers = new Set<() => void>();
const set = (next: Notices) => { now = next; watchers.forEach((tell) => tell()); };
export const useNotices = () => useSyncExternalStore((tell) => { watchers.add(tell); return () => { watchers.delete(tell); }; }, () => now);

if (INSTALLED && "serviceWorker" in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
// Otherwise Chrome on Android offers this instead of the real app.
window.addEventListener("beforeinstallprompt", (event) => event.preventDefault());

async function subscribed(make: boolean): Promise<PushSubscription | null> {
  const { pushManager } = await navigator.serviceWorker.ready, kept = await pushManager.getSubscription();
  if (!make) return kept;
  const { key } = await fetch(URL_).then((reply) => reply.json()) as { key: string };
  const bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (one) => one.charCodeAt(0));
  const before = kept?.options.applicationServerKey;
  if (kept && before && new Uint8Array(before).join() === bytes.join()) return kept;
  await kept?.unsubscribe(); // made for a site that was set up anew
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
}
async function tell(subscription: PushSubscription, on: boolean) {
  const reply = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription, on }) });
  if (!reply.ok) throw new Error((await reply.json().catch(() => ({}))).error || "The site didn't answer. Try again.");
}
/** When the page comes and when it goes: until then somebody was looking. */
const seen = () => void navigator.serviceWorker.ready.then(({ active }) => active?.postMessage({ type: "seen" }));

/** Has to come straight from a tap: an iPhone asks for permission only then. */
export async function turnOn() {
  const before = now;
  set("busy");
  try {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") { set(answer === "denied" ? "refused" : "off"); return; }
    await tell((await subscribed(true))!, true);
    localStorage.setItem(WANTED, "on");
    set("on"); seen();
  } catch (problem) { set(before); throw problem; }
}
export async function turnOff() {
  localStorage.removeItem(WANTED);
  set("off");
  const subscription = await subscribed(false);
  if (subscription) { await tell(subscription, false); await subscription.unsubscribe(); }
}

/** Keeps the site knowing whose phone this is, and hears what was tapped. */
export function useHomeScreen({ username, loaded, unread, refresh }: { username: string | undefined; loaded: boolean; unread: number; refresh: () => void }) {
  useEffect(() => {
    if (!able || !loaded || now !== "on") return;
    void (username ? subscribed(true).then((one) => one && tell(one, true)) : subscribed(false).then((one) => one && tell(one, false))).catch(() => undefined); // tried again at the next start
  }, [username, loaded]);
  useEffect(() => { if (INSTALLED && loaded) void (navigator as { setAppBadge?: (count: number) => Promise<void> }).setAppBadge?.(unread).catch(() => undefined); }, [unread, loaded]);
  useEffect(() => {
    const words = new URLSearchParams(location.search);
    if (words.has("open")) {
      history.replaceState(history.state, "", location.pathname);
      if (words.get("source") !== "call") hearFrom({ type: "open", source: words.get("source") ?? "", target: words.get("target") ?? undefined, channel: words.get("channel") ?? undefined, id: words.get("id") ?? undefined });
    }
    if (!able) return undefined;
    const hear = ({ data }: MessageEvent) => {
      if (data?.type === "look") refresh();
      // A call rings on the page, where a tap answers it. Without one an iPhone lets no voice through.
      if (data?.type === "open") { refresh(); if (data.source && data.source !== "call") hearFrom(data); }
    };
    navigator.serviceWorker.addEventListener("message", hear);
    document.addEventListener("visibilitychange", seen);
    seen();
    return () => { navigator.serviceWorker.removeEventListener("message", hear); document.removeEventListener("visibilitychange", seen); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
