import { useEffect, useRef } from "react";
import type { View } from "./maxnet";

// The private line to the Android app around this page (android/.../MainActivity.java).
// Everywhere else nothing ever arrives here.
type Heard = { type: "open"; source: string; target?: string; channel?: string; id?: string } | { type: "back" } | { type: "leaveVoice" };

let port: MessagePort | null = null;
let hear: ((message: Heard) => void) | null = null;
const latest = new Map<string, object>();

const send = (message: { type: string }) => {
  latest.set(message.type, message);
  port?.postMessage(JSON.stringify(message));
};

if (/\bMaxNetApp\//.test(navigator.userAgent)) {
  window.addEventListener("message", (event) => {
    // The app itself has no window. A video or other page in a frame does.
    if (event.data !== "maxnet-app" || event.source || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = ({ data }) => hear?.(JSON.parse(data));
    port.postMessage('{"type":"ready"}');
    for (const type of ["voice", "user"]) if (latest.has(type)) port.postMessage(JSON.stringify(latest.get(type)));
  });
}

interface Page { username: string | undefined; loaded: boolean; inCall: boolean; view: View; setView: (view: View) => void; leaveVoice: () => void; refresh: () => Promise<unknown>; markRead: (id: string) => void }

export function useAndroidApp(page: Page) {
  const current = useRef(page);
  current.current = page;
  useEffect(() => { if (page.loaded) send({ type: "user", name: page.username ?? null } as { type: string }); }, [page.loaded, page.username]);
  useEffect(() => { send({ type: "voice", on: page.inCall } as { type: string }); }, [page.inCall]);
  useEffect(() => {
    hear = (message) => {
      const { view, setView, leaveVoice, refresh, markRead } = current.current;
      if (message.type === "leaveVoice") leaveVoice();
      else if (message.type === "back") {
        const open = document.querySelector("[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open],[role=listbox][data-state=open]");
        if (open) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        else if (view.kind !== "chat" || view.source !== "global") setView({ kind: "chat", source: "global" });
        else port?.postMessage('{"type":"leaveApp"}');
      } else if (message.type === "open") {
        port?.postMessage('{"type":"opened"}');
        const { source, target, channel, id } = message;
        if (source === "news") setView({ kind: "pane", pane: "news" });
        else if (source === "dm" && target) setView({ kind: "chat", source, target });
        else if (source === "room" && target) setView({ kind: "chat", source, target, channel });
        else if (source === "global") setView({ kind: "chat", source });
        // Several at once are listed in the Pinboard. An invitation is accepted there.
        if (source === "pinboard" || source === "invite") {
          const show = () => document.querySelector("[data-testid=column-notifications]")?.scrollIntoView();
          show();
          // Again once what is new has made the page longer.
          void refresh().then(() => setTimeout(show, 50));
        } else {
          document.querySelector("main")?.scrollIntoView();
          if (id) markRead(id);
        }
      }
    };
    return () => { hear = null; };
  }, []);
}
