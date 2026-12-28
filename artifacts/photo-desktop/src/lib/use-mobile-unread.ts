import { useEffect, useState } from "react";
import { fetchChat, fetchDMConversations } from "./api";
import type { WindowType } from "../store";

const POLL_MS = 15_000;

/** Unread chat and DM counts for the phone launcher. The desktop taskbar keeps
 * its own; both share `chatLastSeenId`, so reading on one clears the other. */
export function useMobileUnread(username: string | undefined, openType: WindowType | undefined) {
  const [counts, setCounts] = useState({ chat: 0, dms: 0 });
  const chatOpen = openType === "chat";
  const dmsOpen = openType === "dms";
  useEffect(() => {
    if (!username) { setCounts({ chat: 0, dms: 0 }); return; }
    let alive = true;
    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      const [chat, dms] = await Promise.allSettled([fetchChat(), fetchDMConversations()]);
      if (!alive) return;
      setCounts((previous) => {
        const next = { ...previous };
        if (chat.status === "fulfilled") {
          const seen = Number(localStorage.getItem("chatLastSeenId") || "0");
          next.chat = chatOpen ? 0 : chat.value.filter((m) => m.id > seen && m.author !== username).length;
        }
        if (dms.status === "fulfilled") next.dms = dmsOpen ? 0 : dms.value.reduce((sum, c) => sum + (c.unread || 0), 0);
        return next;
      });
      if (chatOpen && chat.status === "fulfilled") {
        const newest = chat.value.reduce((max, m) => Math.max(max, m.id), 0);
        if (newest > Number(localStorage.getItem("chatLastSeenId") || "0")) localStorage.setItem("chatLastSeenId", String(newest));
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [username, chatOpen, dmsOpen]);
  return counts;
}
