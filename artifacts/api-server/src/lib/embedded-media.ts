import { createHash } from "node:crypto";
import type { Request, Response } from "express";

// Older messages and all profile pictures are kept in the database as "data:" addresses. Lists that are asked
// for every few seconds must not carry them, so they name an address the browser asks for once and keeps.
const EMBEDDED = /^data:(image\/(?:jpe?g|png|gif|webp)|video\/(?:mp4|webm))(?:;[^,;]+)*;base64,/;
const version = (value: string) => createHash("sha1").update(value).digest("hex").slice(0, 12);

/** What a list should say: `path` for something kept in the database, anything else as it is. */
export function linked(value: string | null | undefined, path: string): string | null {
  if (!value) return null;
  return EMBEDDED.test(value) ? `${path}?v=${version(value)}` : value;
}
export const avatarLink = (username: string, value: string | null | undefined) => linked(value, `/api/users/${encodeURIComponent(username)}/avatar`);

export function sendEmbedded(req: Request, res: Response, value: string | null | undefined, shared: boolean): void {
  const found = value ? EMBEDDED.exec(value) : null;
  if (!found) { res.status(404).end(); return; }
  const bytes = Buffer.from(value!.slice(found[0].length), "base64");
  const current = req.query.v === version(value!);
  res.set({
    "Content-Type": found[1]!, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Accept-Ranges": "bytes",
    "Cache-Control": `${shared ? "public" : "private"}, ${current ? "max-age=31536000, immutable" : "no-cache"}`,
  });
  const ranges = req.range(bytes.length); // some browsers play no video without this
  if (ranges === -1) { res.status(416).set("Content-Range", `bytes */${bytes.length}`).end(); return; }
  if (Array.isArray(ranges) && ranges.type === "bytes" && ranges.length === 1) {
    const { start, end } = ranges[0]!;
    res.status(206).set("Content-Range", `bytes ${start}-${end}/${bytes.length}`).end(bytes.subarray(start, end + 1));
    return;
  }
  res.end(bytes);
}
