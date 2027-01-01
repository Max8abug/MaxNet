import { Router, type IRouter, type Request } from "express";
import { pool } from "@workspace/db";
import { HttpError, requireIdentity } from "../lib/maxnet";
import { isRoomMuted } from "../lib/companion";
import { voiceAccess } from "./voice";
import { ACTIVITIES } from "../activities";
import { act, look, start, stop } from "../activities/engine";

const router: IRouter = Router();
const placeOf = (room: string, channel: string) => JSON.stringify([room, channel]);
const peopleIn = async (place: string): Promise<string[]> => {
  const { rows } = await pool.query(`SELECT username FROM companion_voice_peers
    WHERE room_id=$1 AND channel_id=$2 AND last_seen>now()-interval '35 seconds' ORDER BY username`, JSON.parse(place));
  return rows.map((row) => row.username);
};
/** Only for people who are in the call right now. */
async function inCall(req: Request, from: Record<string, unknown>) {
  const { room, channel } = from;
  if (typeof room !== "string" || typeof channel !== "string") throw new HttpError(400, "Which call?");
  const user = await requireIdentity(req);
  await voiceAccess(user, room, channel);
  if (await isRoomMuted(user, room)) throw new HttpError(403, "You are muted in this room.");
  const place = placeOf(room, channel), people = await peopleIn(place);
  if (!people.includes(user.username)) throw new HttpError(409, "Join the call first.");
  return { place, people, who: user.username };
}

router.get("/desktop/activity", async (req, res): Promise<void> => {
  const { place, who } = await inCall(req, req.query);
  const { id = "", after = "", seen = "" } = req.query as Record<string, string>;
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  res.setHeader("Cache-Control", "no-store");
  const reply = await look(place, who, String(id), Number(after) || 0, String(seen), 20_000, gone.signal);
  if (!gone.signal.aborted) res.json(reply);
});
router.post("/desktop/activity", async (req, res): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { place, people, who } = await inCall(req, body);
  if (body.action === "start") {
    const kind = String(body.kind);
    if (!Object.hasOwn(ACTIVITIES, kind)) throw new HttpError(400, "There is no such activity.");
    start(place, kind, ACTIVITIES[kind], people, who, peopleIn);
  } else if (body.action === "stop") stop(place, String(body.id));
  else if (body.action === "act" && body.move && typeof body.move === "object") act(place, String(body.id), who, people, body.move as Record<string, unknown>);
  else throw new HttpError(400, "Unknown action.");
  res.json({ ok: true });
});
export default router;
