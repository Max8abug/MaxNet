import { Router, type IRouter } from "express";
import { bannedUsersTable, db, globeNotesTable, userIpsTable, usersTable } from "@workspace/db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { findBlockedPhrase, getBlockedPhrases } from "../lib/content-filter";
import { isLocal } from "../lib/client-address";
import { getClientIp } from "../lib/ip-tracking";
import { locate, type Place } from "../lib/places";
import { getUserPermissions } from "./ranks";
import { audit, isBanned, isChatMuted } from "./social";

// The globe in Social. Everyone sees where people have used the site from while signed in, as the
// main city of the area and how many people, never who or their address. A name
// only appears on a note its author chose to leave.
const router: IRouter = Router();
const MAX_NOTE = 140;

const shown = and(eq(usersTable.showOnGlobe, true), isNull(bannedUsersTable.id));
const canDelete = async (session: { isAdmin?: boolean; username?: string }) =>
  !!session.isAdmin || (await getUserPermissions(session.username)).includes("deleteMessages");

/** Where this account has signed in from, and where it is now, which comes first. */
async function placesOf(username: string, ip: string, isAdmin = false): Promise<Place[]> {
  const rows = await db.select({ ip: userIpsTable.ip }).from(userIpsTable)
    .where(eq(userIpsTable.username, username)).orderBy(desc(userIpsTable.lastSeen));
  const ips = [ip, ...rows.map((row) => row.ip)];
  const known = ips.filter((address) => !isLocal(address));
  const places = await Promise.all((known.length ? known : ips).map((address) => locate(address, isAdmin)));
  return [...new Map(places.flatMap((place) => (place ? [[place.key, place] as const] : []))).values()];
}

router.get("/globe", async (req, res) => {
  const { userId, username } = req.session;
  const [visits, notes, [me], own, moderator, here] = await Promise.all([
    db.select({ user: usersTable.id, ip: userIpsTable.ip, isAdmin: usersTable.isAdmin }).from(userIpsTable)
      .innerJoin(usersTable, eq(usersTable.username, userIpsTable.username))
      .leftJoin(bannedUsersTable, eq(bannedUsersTable.username, usersTable.username)).where(shown),
    db.select({ note: globeNotesTable, author: usersTable.username }).from(globeNotesTable)
      .innerJoin(usersTable, eq(usersTable.id, globeNotesTable.userId))
      .leftJoin(bannedUsersTable, eq(bannedUsersTable.username, usersTable.username)).where(shown)
      .orderBy(desc(globeNotesTable.createdAt), desc(globeNotesTable.id)),
    userId ? db.select({ visible: usersTable.showOnGlobe }).from(usersTable).where(eq(usersTable.id, userId)) : [],
    userId ? placesOf(username!, getClientIp(req), req.session.isAdmin) : [],
    userId ? canDelete(req.session) : false,
    userId ? locate(getClientIp(req), req.session.isAdmin) : null,
  ]);
  const dots = new Map<string, Place & { people: Set<number> }>();
  const dot = (place: Place, user: number) => {
    if (!dots.has(place.key)) dots.set(place.key, { ...place, people: new Set() });
    dots.get(place.key)!.people.add(user);
  };
  // Administrators run the server, so with only a private address they are taken to be at home with it.
  const elsewhere = new Set(visits.filter((visit) => !isLocal(visit.ip)).map((visit) => visit.user));
  const located = await Promise.all(visits.map((visit) => locate(visit.ip, visit.isAdmin && !elsewhere.has(visit.user))));
  located.forEach((place, i) => { if (place) dot(place, visits[i]!.user); });
  for (const { note } of notes) dot({ key: note.place, lat: note.lat, lon: note.lon, city: note.city, country: note.country }, note.userId);
  res.set("Cache-Control", "no-store").json({
    places: [...dots.values()].map((place) => ({ ...place, people: place.people.size })),
    notes: notes.map(({ note, author }) => ({ id: note.id, place: note.place, author, body: note.body, createdAt: note.createdAt })),
    me: me ? { visible: me.visible, here: here?.key ?? null, places: own, canDelete: moderator } : null,
  });
});

// One note per person and place. Writing another replaces it.
router.post("/globe/notes", requireAuth, async (req, res) => {
  const username = req.session.username!;
  const body = typeof req.body?.body === "string" ? req.body.body.replace(/\s+/g, " ").trim() : "";
  if (!body) { res.status(400).json({ error: "Write something first." }); return; }
  if (body.length > MAX_NOTE) { res.status(413).json({ error: `Keep it under ${MAX_NOTE} characters.` }); return; }
  if (!req.session.isAdmin) {
    if (await isBanned(username)) { res.status(403).json({ error: "You are banned." }); return; }
    if (await isChatMuted(username)) { res.status(403).json({ error: "You are muted." }); return; }
  }
  if (findBlockedPhrase(body, await getBlockedPhrases("chat"))) { res.status(400).json({ error: "That contains a blocked word or phrase." }); return; }
  const place = (await placesOf(username, getClientIp(req), req.session.isAdmin)).find((own) => own.key === req.body.place);
  if (!place) { res.status(400).json({ error: "You can only leave a note somewhere you have used the site from." }); return; }
  const [me] = await db.select({ visible: usersTable.showOnGlobe }).from(usersTable).where(eq(usersTable.id, req.session.userId!));
  if (!me?.visible) { res.status(409).json({ error: "You are hidden from the globe. Show yourself first." }); return; }
  const { key, ...where } = place;
  const createdAt = new Date();
  const [note] = await db.insert(globeNotesTable).values({ userId: req.session.userId!, place: key, ...where, body, createdAt })
    .onConflictDoUpdate({ target: [globeNotesTable.userId, globeNotesTable.place], set: { body, createdAt } }).returning();
  res.json({ id: note!.id });
});

router.delete("/globe/notes/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) { res.status(400).json({ error: "bad id" }); return; }
  const [found] = await db.select({ userId: globeNotesTable.userId, body: globeNotesTable.body, author: usersTable.username })
    .from(globeNotesTable).innerJoin(usersTable, eq(usersTable.id, globeNotesTable.userId)).where(eq(globeNotesTable.id, id));
  if (!found) { res.status(404).json({ error: "not found" }); return; }
  const own = found.userId === req.session.userId;
  if (!own && !await canDelete(req.session)) { res.status(403).json({ error: "That is not your note." }); return; }
  await db.delete(globeNotesTable).where(eq(globeNotesTable.id, id));
  if (!own) await audit("globe", "delete", req.session.username!, found.author, found.body);
  res.json({ ok: true });
});

router.patch("/globe/visibility", requireAuth, async (req, res) => {
  if (typeof req.body?.visible !== "boolean") { res.status(400).json({ error: "visible must be true or false" }); return; }
  await db.update(usersTable).set({ showOnGlobe: req.body.visible }).where(eq(usersTable.id, req.session.userId!));
  res.json({ ok: true });
});

export default router;
