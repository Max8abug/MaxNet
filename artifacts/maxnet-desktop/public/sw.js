// MaxNet Social on a Home Screen. A push only says that something is new; what it is, this asks the site itself.
// The Android app does the same (android/.../Alerts.java).
const MEMORY = "maxnet-notices";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function remember(change) {
  const store = await caches.open(MEMORY), kept = await store.match("memory");
  const memory = Object.assign({ since: Date.now() - 15 * 60_000, told: [] }, kept && (await kept.json()), change);
  if (change) await store.put("memory", new Response(JSON.stringify(memory)));
  return memory;
}
const pages = () => self.clients.matchAll({ type: "window" });
const show = (title, options) => self.registration.showNotification(title, { icon: "icon-192.png", ...options });

/** An iPhone stops the pushes of an app that answers one with nothing. So this shows something and takes it away again. */
async function showNothing() {
  await show("MaxNet", { body: "You're all caught up.", tag: "nothing", silent: true });
  for (const one of await self.registration.getNotifications({ tag: "nothing" })) one.close();
}

async function look() {
  const open = (await pages()).filter((page) => page.visibilityState === "visible");
  if (open.length) { for (const page of open) page.postMessage({ type: "look" }); await showNothing(); return; } // the page shows it
  let reply, ahead = 0;
  try {
    const answer = await fetch("api/desktop/alerts", { credentials: "same-origin", cache: "no-store", headers: { "X-MaxNet-Background": "1" } });
    if (!answer.ok) throw new Error(String(answer.status));
    const date = Date.parse(answer.headers.get("date") || "");
    if (date) ahead = Date.now() - date; // this phone's clock can be wrong
    reply = await answer.json();
  } catch { await show("MaxNet", { body: "Something new is waiting for you.", tag: "unknown", data: {} }); return; }
  if (!reply.user) { // signed out meanwhile
    const subscription = await self.registration.pushManager.getSubscription();
    if (subscription) await fetch("api/desktop/phone/browser", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription, on: false }) }).catch(() => undefined);
    await showNothing();
    return;
  }
  const memory = await remember();
  const fresh = reply.alerts.filter((one) => !memory.told.includes(one.id) && Date.parse(one.createdAt) + ahead > memory.since);
  if (reply.call && !memory.told.includes("call:" + reply.call.id)) {
    await show(reply.call.from + " is calling", { body: "Tap to answer.", tag: "call", renotify: true, requireInteraction: true, data: { source: "call" } });
  } else if (!reply.call) for (const one of await self.registration.getNotifications({ tag: "call" })) one.close();
  // One for each conversation, which a newer message replaces. The newest comes last, so it ends up on top.
  const latest = new Map();
  for (const one of fresh.slice().reverse()) latest.set([one.kind, one.source, one.target, one.channel].join(":"), one);
  for (const [tag, one] of latest) {
    const source = one.kind === "news" || one.kind === "invite" ? one.kind : one.source;
    await show(one.title, { body: one.body, tag, renotify: true, data: { source, target: one.target, channel: one.channel, id: one.id } });
  }
  if (!latest.size && !(reply.call && !memory.told.includes("call:" + reply.call.id))) await showNothing();
  await remember({ told: [...reply.alerts.map((one) => one.id), ...(reply.call ? ["call:" + reply.call.id] : [])] });
  if (self.navigator.setAppBadge) await self.navigator.setAppBadge(reply.alerts.length).catch(() => undefined);
}
let turn = Promise.resolve(); // one after the other, so nothing is told twice
self.addEventListener("push", (event) => { turn = turn.then(look, look); event.waitUntil(turn); });

// The page says when somebody last looked at it. What came before that is no news.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "seen") event.waitUntil((async () => {
    await remember({ since: Date.now() - 15_000 });
    for (const one of await self.registration.getNotifications()) one.close();
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const about = event.notification.data || {};
  event.waitUntil((async () => {
    const page = (await pages())[0];
    if (page) { await page.focus().catch(() => undefined); page.postMessage({ type: "open", ...about }); return; }
    const words = new URLSearchParams(Object.entries(about).filter(([, value]) => value));
    await self.clients.openWindow("./" + (about.source ? "?open&" + words : ""));
  })());
});
