// The monitor room is "/", the desktop is "/desktop", and every other desktop
// page a shortcut opens is "/desktop/<name>". Saved windows and shortcuts keep
// their original page keys ("/", "/about"), so nothing stored needs migrating.
export const ROOM_PATH = "/";
export const DESKTOP_PATH = "/desktop";
/** The hidden room behind the smashed monitor. Nothing else links to it. */
export const HIDDEN_PATH = "/hearth";
/** The room behind the little door in the hidden room. Opens only for visitors who entered the code. */
export const VAULT_PATH = "/hearth/below";
/** The television and tape shelf. */
export const VIDEOS_PATH = "/videos";
/** The administrators' page behind the visitor counter. */
export const MODERATION_PATH = "/moderation";

const isDesktopPath = (path: string) => path === DESKTOP_PATH || path.startsWith(DESKTOP_PATH + "/");

/** The saved-window key for a desktop address, or null for any other address. */
export function desktopPage(path: string): string | null {
  if (!isDesktopPath(path)) return null;
  return path.slice(DESKTOP_PATH.length).replace(/\/+$/, "") || "/";
}

/** Where a shortcut leads. Accepts "about", "/about" and "/desktop/about" alike. */
export function shortcutPath(target: string): string {
  const path = "/" + target.trim().replace(/^\/+/, "");
  if (isDesktopPath(path)) return path;
  return path === "/" ? DESKTOP_PATH : DESKTOP_PATH + path;
}

/** Full web addresses are not desktop pages. */
export const isWebAddress = (target: string) => /^https?:\/\//i.test(target.trim());
