// Tells other open MaxNet tabs (MaxNet Social, the website, the account terminal)
// that the signed-in account changed. photo-desktop/src/lib/account-sync.ts
// uses the same channel name.
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("maxnet-account");

export function announceAccountChange() { channel?.postMessage("changed"); }

/** Runs `onChange` when another tab changes the account, and when this tab is looked at again. */
export function watchAccount(onChange: () => void) {
  const visible = () => { if (document.visibilityState === "visible") onChange(); };
  channel?.addEventListener("message", onChange);
  window.addEventListener("focus", onChange);
  window.addEventListener("pageshow", onChange);
  document.addEventListener("visibilitychange", visible);
  return () => {
    channel?.removeEventListener("message", onChange);
    window.removeEventListener("focus", onChange);
    window.removeEventListener("pageshow", onChange);
    document.removeEventListener("visibilitychange", visible);
  };
}
