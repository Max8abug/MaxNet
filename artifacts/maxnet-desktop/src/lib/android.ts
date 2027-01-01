import { useEffect, useRef, useState } from "react";
import type { View } from "./maxnet";

// The private line to the Android app around this page (android/.../MainActivity.java).
// Everywhere else nothing ever arrives here.
type Heard = { type: "open"; source: string; target?: string; channel?: string; id?: string } | { type: "back" } | { type: "leaveVoice" } | { type: "canUpdate" } | { type: "update"; result: UpdateResult };
export type UpdateResult = "none" | "found" | "failed";

let port: MessagePort | null = null;
let hear: ((message: Heard) => void) | null = null;
const latest = new Map<string, object>();

/** For a notification tapped in the app on a Home Screen (home-screen.ts), which means the same. */
export const hearFrom = (message: Heard) => hear?.(message);

export const APP_VERSION = /\bMaxNetApp\/([\w.]+)/.exec(navigator.userAgent)?.[1] ?? null;
let canUpdate = false;
const askers = new Set<(result: UpdateResult | null) => void>();

/** Lets someone look for a newer app by hand. When there is one, the app itself offers it. */
export function useAppUpdate() {
  const [able, setAble] = useState(canUpdate), [result, setResult] = useState<UpdateResult | "looking" | null>(null);
  useEffect(() => {
    const hearResult = (next: UpdateResult | null) => { setAble(canUpdate); if (next) setResult(next); };
    askers.add(hearResult);
    hearResult(null);
    return () => { askers.delete(hearResult); };
  }, []);
  useEffect(() => {
    if (result !== "looking") return undefined;
    const timer = setTimeout(() => setResult("failed"), 50_000);
    return () => clearTimeout(timer);
  }, [result]);
  return { able, result, check: () => { setResult("looking"); port?.postMessage('{"type":"checkUpdate"}'); } };
}

const send = (message: { type: string }) => {
  latest.set(message.type, message);
  port?.postMessage(JSON.stringify(message));
};

if (/\bMaxNetApp\//.test(navigator.userAgent)) {
  window.addEventListener("message", (event) => {
    // The app itself has no window. A video or other page in a frame does.
    if (event.data !== "maxnet-app" || event.source || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      const message = JSON.parse(data) as Heard;
      if (message.type === "canUpdate") { canUpdate = true; askers.forEach((tell) => tell(null)); }
      else if (message.type === "update") askers.forEach((tell) => tell(message.result));
      else hear?.(message);
    };
    port.postMessage('{"type":"ready"}');
    for (const type of ["voice", "user"]) if (latest.has(type)) port.postMessage(JSON.stringify(latest.get(type)));
  });
}

interface Page { username: string | undefined; loaded: boolean; inCall: boolean; setView: (view: View) => void; leaveVoice: () => void; back: () => boolean; showPinboard: () => void; markRead: (id: string) => void; answer: (call: string) => void }

export function useAndroidApp(page: Page) {
  const current = useRef(page);
  current.current = page;
  useEffect(() => { if (page.loaded) send({ type: "user", name: page.username ?? null } as { type: string }); }, [page.loaded, page.username]);
  useEffect(() => { send({ type: "voice", on: page.inCall } as { type: string }); }, [page.inCall]);
  useEffect(() => {
    hear = (message) => {
      const { setView, leaveVoice, back, showPinboard, markRead, answer } = current.current;
      if (message.type === "leaveVoice") leaveVoice();
      else if (message.type === "back") {
        const open = document.querySelector("[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open],[role=listbox][data-state=open]");
        if (open) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        else if (!back()) port?.postMessage('{"type":"leaveApp"}');
      } else if (message.type === "open") {
        port?.postMessage('{"type":"opened"}');
        const { source, target, channel, id } = message;
        if (source === "call") { if (id) answer(id); return; } // answered on the phone's own screen
        if (source === "news") setView({ kind: "pane", pane: "news" });
        else if (source === "dm" && target) setView({ kind: "chat", source, target });
        else if (source === "room" && target) setView({ kind: "chat", source, target, channel });
        else if (source === "global") setView({ kind: "chat", source });
        // Several at once are listed in the Pinboard. An invitation is accepted there.
        if (source === "pinboard" || source === "invite") showPinboard();
        else if (id) markRead(id);
      }
    };
    return () => { hear = null; };
  }, []);
}
