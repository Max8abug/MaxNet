import { Router, type IRouter } from "express";
import { db, pixelBoardCooldownsTable, pixelBoardPixelsTable } from "@workspace/db";
import { eq, gte } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { isBanned } from "./social";

const router: IRouter = Router();
const BOARD_SIZE = 128;
const COOLDOWN_MS = 10_000;
export const PIXEL_BOARD_PALETTE = [
  "#ffffff", "#c2c2c2", "#888888", "#222222",
  "#ff99aa", "#e50000", "#e59500", "#a06a42",
  "#e5d900", "#94e044", "#02be01", "#00d3dd",
  "#0083c7", "#0000ea", "#cf6ee4", "#820080",
] as const;

router.get("/pixel-board", async (req, res) => {
  const sinceQuery = req.query.since;
  let since: number | undefined;
  if (sinceQuery !== undefined) {
    since = Number(sinceQuery);
    if (!Number.isFinite(since) || since < 0) {
      res.status(400).json({ error: "Invalid update cursor." });
      return;
    }
  }

  const pixels = since === undefined
    ? await db.select().from(pixelBoardPixelsTable)
    : await db.select().from(pixelBoardPixelsTable)
      .where(gte(pixelBoardPixelsTable.updatedAt, new Date(Math.max(0, since - 1_000))));
  let cooldownUntil: number | null = null;
  if (req.session.username) {
    const [cooldown] = await db.select().from(pixelBoardCooldownsTable)
      .where(eq(pixelBoardCooldownsTable.username, req.session.username)).limit(1);
    if (cooldown) {
      const until = cooldown.lastPlacedAt.getTime() + COOLDOWN_MS;
      if (until > Date.now()) cooldownUntil = until;
    }
  }
  res.json({
    size: BOARD_SIZE,
    cooldownMs: COOLDOWN_MS,
    palette: PIXEL_BOARD_PALETTE,
    pixels,
    serverTime: Date.now(),
    cooldownUntil,
  });
});

router.post("/pixel-board", requireAuth, async (req, res) => {
  const { x, y, color, adminCooldownBypass = false } = req.body ?? {};
  if (!Number.isInteger(x) || !Number.isInteger(y)
    || x < 0 || y < 0 || x >= BOARD_SIZE || y >= BOARD_SIZE
    || typeof color !== "string" || !(PIXEL_BOARD_PALETTE as readonly string[]).includes(color)
    || typeof adminCooldownBypass !== "boolean") {
    res.status(400).json({ error: "Choose a valid board pixel and palette color." });
    return;
  }

  const username = req.session.username!;
  if (adminCooldownBypass && !req.session.isAdmin) {
    res.status(403).json({ error: "Only admins can bypass the pixel cooldown." });
    return;
  }
  if (await isBanned(username)) {
    res.status(403).json({ error: "Your account cannot place pixels." });
    return;
  }

  const bypassCooldown = adminCooldownBypass && req.session.isAdmin === true;
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    if (bypassCooldown) {
      const [pixel] = await tx.insert(pixelBoardPixelsTable)
        .values({ x, y, color, username, updatedAt: now })
        .onConflictDoUpdate({
          target: [pixelBoardPixelsTable.x, pixelBoardPixelsTable.y],
          set: { color, username, updatedAt: now },
        })
        .returning();
      return { pixel, cooldownUntil: 0 };
    }

    await tx.insert(pixelBoardCooldownsTable)
      .values({ username, lastPlacedAt: new Date(0) })
      .onConflictDoNothing();
    const [cooldown] = await tx.select().from(pixelBoardCooldownsTable)
      .where(eq(pixelBoardCooldownsTable.username, username))
      .for("update");
    const cooldownUntil = cooldown.lastPlacedAt.getTime() + COOLDOWN_MS;
    if (cooldownUntil > now.getTime()) return { cooldownUntil };

    const [pixel] = await tx.insert(pixelBoardPixelsTable)
      .values({ x, y, color, username, updatedAt: now })
      .onConflictDoUpdate({
        target: [pixelBoardPixelsTable.x, pixelBoardPixelsTable.y],
        set: { color, username, updatedAt: now },
      })
      .returning();
    await tx.update(pixelBoardCooldownsTable)
      .set({ lastPlacedAt: now })
      .where(eq(pixelBoardCooldownsTable.username, username));
    return { pixel, cooldownUntil: now.getTime() + COOLDOWN_MS };
  });

  if (!("pixel" in result)) {
    res.status(429).json({
      error: "Your next pixel is not ready yet.",
      cooldownUntil: result.cooldownUntil,
    });
    return;
  }
  res.json({ pixel: result.pixel, cooldownUntil: result.cooldownUntil });
});

export default router;
