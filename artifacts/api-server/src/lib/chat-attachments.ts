import { randomUUID } from "node:crypto";

const imageTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/webm"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const extensionByMime: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
};
const mimeByExtension = Object.fromEntries(Object.entries(extensionByMime).map(([mime, extension]) => [extension, mime]));

export type ParsedChatAttachment = {
  bytes: Buffer;
  mime: string;
  kind: "image" | "video";
};

export function parseChatAttachment(value: unknown): ParsedChatAttachment | null {
  if (typeof value !== "string") return null;
  const match = /^data:(image\/(?:jpeg|png|gif|webp)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/]*={0,2})$/.exec(value);
  if (!match) return null;
  const mime = match[1]!;
  const encoded = match[2]!;
  const bytes = Buffer.from(encoded, "base64");
  const maxBytes = imageTypes.has(mime) ? 3 * 1024 * 1024 : 6 * 1024 * 1024;
  if (!bytes.length || bytes.length > maxBytes || bytes.toString("base64") !== encoded) return null;
  return { bytes, mime, kind: imageTypes.has(mime) ? "image" : "video" };
}

export function newChatMediaKey(scope: "chat" | "dms" | "companion-chat" | "companion-room-avatar", mime: string) {
  const extension = extensionByMime[mime];
  if (!extension) throw new Error("Unsupported chat media type.");
  const id = `${randomUUID()}.${extension}`;
  return { id, key: `${scope}/${id}` };
}

export function chatMediaId(scope: "chat" | "dms", key: string | null | undefined): string | null {
  if (!key) return null;
  const [prefix, id, extra] = key.split("/");
  const match = id?.match(/^([0-9a-f-]{36})\.([a-z0-9]+)$/i);
  return prefix === scope && !extra && match && uuidPattern.test(match[1]!) && mimeByExtension[match[2]!] ? id! : null;
}

export function chatMediaMime(id: string): string | null {
  const extension = id.split(".").at(-1)?.toLowerCase();
  return extension ? mimeByExtension[extension] ?? null : null;
}

export function chatMediaExtension(mime: string): string | null {
  return extensionByMime[mime] ?? null;
}

export function isValidChatMediaId(id: string): boolean {
  const match = id.match(/^([0-9a-f-]{36})\.([a-z0-9]+)$/i);
  return !!match && uuidPattern.test(match[1]!) && !!mimeByExtension[match[2]!];
}

export function isKlipyGifUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "static.klipy.com" || !url.pathname.toLowerCase().endsWith(".gif")) return null;
    return url.toString();
  } catch {
    return null;
  }
}
