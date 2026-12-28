import path from "node:path";
import { raw, Router, type IRouter, type Request, type RequestHandler, type Response } from "express";
import { db, videosTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { requireAdmin } from "../lib/auth";
import { storageScope } from "../lib/app-storage";
import { logger } from "../lib/logger";
import { cleanupAfterMutation, lockStorage, queueCleanup, trackUpload } from "../lib/storage-mutations";
import { acceptPiece, beginUpload, cancelUpload, finishUpload, PIECE_BYTES, UploadError, VIDEO_PREFIX, videoRoot } from "../lib/video-files";
import { audit } from "./social";

// The tape shelf in the TV room. Anyone may watch; only administrators add,
// rename or remove tapes.
const router: IRouter = Router();
const LOCK = "videos";
const MAX_NAME = 60;

const parseName = (value: unknown) => {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new UploadError(400, "Write a name on the label.");
  if (name.length > MAX_NAME) throw new UploadError(400, `Keep the name under ${MAX_NAME} characters.`);
  return name;
};
const parseId = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2 ** 31 - 1) throw new UploadError(404, "That tape is gone.");
  return id;
};
const shown = ({ id, name, createdAt }: typeof videosTable.$inferSelect) => ({ id, name, createdAt });

const handle = (run: (req: Request, res: Response) => Promise<void>): RequestHandler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof UploadError) { res.status(error.status).json({ error: error.message }); return; }
    logger.error({ err: error }, "Video request failed");
    res.status(503).json({ error: "The server could not save that. Check its upload directory and try again." });
  }
};

router.get("/videos", async (req, res) => {
  const videos = await db.select().from(videosTable).orderBy(asc(videosTable.id));
  res.set("Cache-Control", "no-store").json({
    canManage: !!req.session.userId && !!req.session.isAdmin, videos: videos.map(shown),
  });
});

router.get("/videos/:id/file", handle(async (req, res) => {
  const [video] = await db.select().from(videosTable).where(eq(videosTable.id, parseId(req)));
  if (!video) throw new UploadError(404, "That tape is gone.");
  // sendFile answers range requests, which seeking (and any playback on iPhones) needs.
  res.sendFile(path.posix.relative(VIDEO_PREFIX, video.objectKey), {
    root: videoRoot(), maxAge: "1h",
    headers: { "Content-Type": video.contentType, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" },
  }, (error) => {
    if (!error || res.headersSent) return; // the viewer stopped watching
    logger.warn({ err: error, videoId: video.id }, "Video file unavailable");
    res.removeHeader("Cache-Control");
    res.status(404).json({ error: "This tape is blank." });
  });
}));

const parsePiece = raw({ type: "application/octet-stream", limit: PIECE_BYTES });
const readPiece: RequestHandler = (req, res, next) => parsePiece(req, res, (error?: any) => {
  if (!error) next();
  else if (!res.headersSent) res.status(error.status ?? 400).json({ error: "That piece did not arrive properly." });
});

router.post("/videos/uploads", requireAdmin, handle(async (req, res) => {
  if (!storageScope().startsWith("local:")) throw new UploadError(503, "Videos can only be added on the self-hosted site.");
  const id = await beginUpload(req.session.userId!, parseName(req.body?.name), req.body?.size);
  res.status(201).json({ id, pieceBytes: PIECE_BYTES });
}));

router.put("/videos/uploads/:id", requireAdmin, readPiece, handle(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new UploadError(415, "Send the piece as application/octet-stream.");
  const received = await acceptPiece(String(req.params.id), req.session.userId!, Number(req.query.offset), req.body);
  res.json({ received });
}));

router.delete("/videos/uploads/:id", requireAdmin, handle(async (req, res) => {
  await cancelUpload(String(req.params.id), req.session.userId!);
  res.json({ ok: true });
}));

router.post("/videos/uploads/:id/finish", requireAdmin, handle(async (req, res) => {
  const video = await finishUpload(String(req.params.id), req.session.userId!, async (details, place) => {
    try {
      return await db.transaction(async (tx) => {
        await lockStorage(tx, LOCK);
        await trackUpload(LOCK, details.objectKey);
        await place();
        const [row] = await tx.insert(videosTable).values(details).returning();
        return row!;
      });
    } finally {
      await cleanupAfterMutation([details.objectKey]); // keeps the file if a tape now points to it
    }
  });
  await audit("videos", "add", req.session.username || "admin", video.name);
  res.status(201).json(shown(video));
}));

router.patch("/videos/:id", requireAdmin, handle(async (req, res) => {
  const [video] = await db.update(videosTable).set({ name: parseName(req.body?.name) }).where(eq(videosTable.id, parseId(req))).returning();
  if (!video) throw new UploadError(404, "That tape is gone.");
  res.json(shown(video));
}));

router.delete("/videos/:id", requireAdmin, handle(async (req, res) => {
  const id = parseId(req);
  const video = await db.transaction(async (tx) => {
    await lockStorage(tx, LOCK);
    const [row] = await tx.delete(videosTable).where(eq(videosTable.id, id)).returning();
    if (row) await queueCleanup(tx, LOCK, row.objectKey);
    return row;
  });
  if (!video) throw new UploadError(404, "That tape is gone.");
  await cleanupAfterMutation([video.objectKey]);
  await audit("videos", "delete", req.session.username || "admin", video.name);
  res.json({ ok: true });
}));

export default router;
