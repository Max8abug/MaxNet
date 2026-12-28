import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { localStorageRoot } from "./local-storage";

// Videos are far larger than other uploads, so they arrive in pieces that are
// written straight to disk. That also keeps every request short: Node cuts off
// requests after five minutes, and reverse proxies limit their size.
export const VIDEO_PREFIX = "videos/";
export const PIECE_BYTES = 4 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 8_000_000_000;
const SPARE_BYTES = 1_000_000_000; // never fill the server's disk completely
const IDLE_MS = 15 * 60_000;
const MAX_ACTIVE = 4;

export const videoRoot = () => path.join(localStorageRoot(), VIDEO_PREFIX);
const incomingRoot = () => path.join(localStorageRoot(), VIDEO_PREFIX, "incoming");

export class UploadError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type Upload = { id: string; owner: number; name: string; size: number; received: number; touched: number; busy: boolean; file: string };
const uploads = new Map<string, Upload>();

/** Removes abandoned pieces, including any left by a restart. */
async function sweep() {
  const now = Date.now();
  for (const [id, upload] of uploads) if (!upload.busy && now - upload.touched > IDLE_MS) uploads.delete(id);
  for (const name of await readdir(incomingRoot())) {
    if (uploads.has(name)) continue;
    const file = path.join(incomingRoot(), name);
    const info = await stat(file).catch(() => null);
    if (info && now - info.mtimeMs > IDLE_MS) await rm(file, { force: true });
  }
}

export async function beginUpload(owner: number, name: string, size: number): Promise<string> {
  if (!Number.isSafeInteger(size) || size <= 0) throw new UploadError(400, "Choose a video file.");
  if (size > MAX_VIDEO_BYTES) throw new UploadError(413, "A video cannot be larger than 8 GB.");
  await mkdir(incomingRoot(), { recursive: true, mode: 0o700 });
  await sweep();
  if (uploads.size >= MAX_ACTIVE) throw new UploadError(429, "Too many videos are uploading. Wait for one to finish.");
  const disk = await statfs(incomingRoot());
  const promised = [...uploads.values()].reduce((sum, upload) => sum + upload.size - upload.received, 0);
  if (disk.bavail * disk.bsize - promised - size < SPARE_BYTES) throw new UploadError(507, "The server does not have enough free space for this video.");
  const id = randomUUID();
  const file = path.join(incomingRoot(), id);
  uploads.set(id, { id, owner, name, size, received: 0, touched: Date.now(), busy: false, file });
  try {
    await (await open(file, "wx", 0o600)).close();
  } catch (error) {
    uploads.delete(id);
    throw error;
  }
  return id;
}

/** Nothing else may touch an upload while `run` works on it. */
async function claim<T>(id: string, owner: number, run: (upload: Upload) => Promise<T>): Promise<T> {
  const upload = uploads.get(id);
  if (!upload || upload.owner !== owner) throw new UploadError(404, "This upload has expired. Start again.");
  if (upload.busy) throw new UploadError(423, "Still saving the previous piece.");
  upload.busy = true;
  upload.touched = Date.now();
  try { return await run(upload); } finally { upload.busy = false; }
}

/** Returns how much has arrived. A piece for any other offset is ignored, so the sender can carry on from there. */
export function acceptPiece(id: string, owner: number, offset: number, bytes: Buffer): Promise<number> {
  return claim(id, owner, async (upload) => {
    if (offset !== upload.received) return upload.received;
    if (!bytes.length || offset + bytes.length > upload.size) throw new UploadError(400, "That piece does not belong to this video.");
    const file = await open(upload.file, "r+");
    try {
      for (let done = 0; done < bytes.length;) done += (await file.write(bytes, done, bytes.length - done, offset + done)).bytesWritten;
    } finally { await file.close(); }
    return upload.received += bytes.length;
  });
}

/** Recognizes the containers browsers play, from the file's first bytes. */
export function videoType(head: Buffer): { extension: string; contentType: string } | null {
  if (head.toString("latin1", 4, 8) === "ftyp") return { extension: "mp4", contentType: "video/mp4" };
  if (head.readUInt32BE(0) === 0x1a45dfa3) return { extension: "webm", contentType: "video/webm" };
  return null;
}

/** Checks a complete upload, then hands `save` its details and a function that puts the file in place. */
export function finishUpload<T>(
  id: string, owner: number,
  save: (video: { name: string; objectKey: string; contentType: string; sizeBytes: number }, place: () => Promise<void>) => Promise<T>,
): Promise<T> {
  return claim(id, owner, async (upload) => {
    if (upload.received !== upload.size) throw new UploadError(409, "The video has not finished uploading.");
    const file = await open(upload.file, "r+");
    const head = Buffer.alloc(16);
    try { await file.read(head, 0, 16, 0); await file.sync(); } finally { await file.close(); }
    const type = videoType(head);
    if (!type) {
      uploads.delete(id);
      await rm(upload.file, { force: true });
      throw new UploadError(415, "That is not an MP4 or WebM video.");
    }
    const objectKey = `${VIDEO_PREFIX}${id}.${type.extension}`;
    const result = await save(
      { name: upload.name, objectKey, contentType: type.contentType, sizeBytes: upload.size },
      () => rename(upload.file, path.join(localStorageRoot(), objectKey)),
    );
    uploads.delete(id);
    return result;
  });
}

export async function cancelUpload(id: string, owner: number) {
  await claim(id, owner, async (upload) => {
    uploads.delete(id);
    await rm(upload.file, { force: true });
  });
}
