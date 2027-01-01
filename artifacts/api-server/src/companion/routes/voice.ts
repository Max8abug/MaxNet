import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { VoiceActionBody, GetVoiceEventsQueryParams, GetVoiceEventsResponse } from "../validation";
import { identity, requireIdentity, HttpError, type Identity } from "../lib/maxnet";
import { CALL_ROOM, answerCall, callAccess, callsOf, endCall, startCall } from "../lib/calls";
import { channelAccess, roomAccess, ensureRoomNotMuted, isRoomMuted } from "../lib/companion";

const router: IRouter = Router();
export const voiceAccess = (user: Identity, room: string, channel: string) => room === CALL_ROOM ? callAccess(user, channel) : channelAccess(user, room, channel, "voice");

router.get("/desktop/call", async (req, res): Promise<void> => {
  const user = await identity(req);
  res.setHeader("Cache-Control", "no-store");
  res.json(user ? await callsOf(user, typeof req.query.id === "string" ? req.query.id : undefined) : { incoming: null, state: null });
});

router.post("/desktop/call", async (req, res): Promise<void> => {
  const user = await requireIdentity(req);
  const { action, to, id } = (req.body ?? {}) as Record<string, unknown>;
  if (action === "start" && typeof to === "string") { res.json(await startCall(user, to)); return; }
  if (typeof id !== "string" || !["accept", "decline", "end"].includes(String(action))) throw new HttpError(400, "Invalid call.");
  if (action === "end") await endCall(user, id); else await answerCall(user, id, action === "accept");
  res.json({ ok: true });
});

/** Who is in each voice channel of a room, for its members. */
router.get("/desktop/voice/people", async (req, res): Promise<void> => {
  const user = await requireIdentity(req), room = typeof req.query.room === "string" ? req.query.room : "";
  await roomAccess(user, room);
  const { rows } = await pool.query(`SELECT channel_id,array_agg(username ORDER BY username) AS people FROM companion_voice_peers
    WHERE room_id=$1 AND last_seen>now()-interval '35 seconds' GROUP BY channel_id`, [room]);
  res.setHeader("Cache-Control", "no-store");
  res.json(Object.fromEntries(rows.map((row) => [row.channel_id, row.people])));
});

router.get("/desktop/voice", async (req, res): Promise<void> => {
  const input = GetVoiceEventsQueryParams.safeParse(req.query);
  if (!input.success) throw new HttpError(400, "Invalid voice channel.");
  const { room, channel, after } = input.data;
  const user = await requireIdentity(req);
  await voiceAccess(user, room, channel);
  if (await isRoomMuted(user, room)) throw new HttpError(409, "You are muted in this room. Ask the owner or a moderator to unmute you.");
  const peers = await pool.query(`SELECT username FROM companion_voice_peers
    WHERE room_id=$1 AND channel_id=$2 AND last_seen>now()-interval '35 seconds' ORDER BY username`, [room, channel]);
  const joined = peers.rows.some(p => p.username === user.username);
  if (!joined) throw new HttpError(409, "Your voice connection expired. Please rejoin.");
  const events = await pool.query(`SELECT id,from_user AS "from",kind,payload FROM companion_voice_signals
    WHERE room_id=$1 AND channel_id=$2 AND to_user=$3 AND id>$4 AND created_at>now()-interval '2 minutes'
    ORDER BY id LIMIT 200`, [room, channel, user.username, Math.max(0, after ?? 0)]);
  res.json(GetVoiceEventsResponse.parse({ participants: peers.rows.map(p => p.username), events: events.rows }));
});

router.post("/desktop/voice", async (req, res): Promise<void> => {
  const input = VoiceActionBody.safeParse(req.body);
  if (!input.success) throw new HttpError(400, "Invalid voice signal.");
  const d = input.data;
  const user = await requireIdentity(req);
  if (d.kind === "leave") {
    await pool.query("DELETE FROM companion_voice_peers WHERE user_id=$1 AND room_id=$2 AND channel_id=$3", [user.id, d.room, d.channel]);
    if (d.room === CALL_ROOM) await endCall(user, d.channel);
    res.json({ ok: true });
    return;
  }
  await voiceAccess(user, d.room, d.channel);
  await ensureRoomNotMuted(user, d.room);
  if (d.kind === "join") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM companion_rooms WHERE id=$1 FOR UPDATE", [d.room]);
      const muted = await client.query("SELECT 1 FROM companion_room_mutes WHERE room_id=$1 AND user_id=$2", [d.room, user.id]);
      if (muted.rowCount) throw new HttpError(403, "You are muted in this room.");
      await client.query("SELECT id FROM companion_channels WHERE id=$1 FOR UPDATE", [d.channel]);
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM companion_voice_peers
        WHERE channel_id=$1 AND user_id<>$2 AND last_seen>now()-interval '35 seconds'`, [d.channel, user.id]);
      if (rows[0].n >= 8) throw new HttpError(400, "This voice channel is full (8 people maximum).");
      await client.query(`DELETE FROM companion_voice_signals WHERE from_user=$1 OR to_user=$1 OR created_at<now()-interval '2 minutes'`, [user.username]);
      await client.query(`INSERT INTO companion_voice_peers (user_id,username,room_id,channel_id)
        VALUES ($1,$2,$3,$4) ON CONFLICT (user_id) DO UPDATE SET username=$2,room_id=$3,channel_id=$4,last_seen=now()`,
      [user.id, user.username, d.room, d.channel]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  } else if (d.kind === "heartbeat") {
    const updated = await pool.query(`UPDATE companion_voice_peers SET last_seen=now()
      WHERE user_id=$1 AND room_id=$2 AND channel_id=$3 AND last_seen>now()-interval '35 seconds'`, [user.id, d.room, d.channel]);
    if (!updated.rowCount) throw new HttpError(409, "Your voice connection expired. Please rejoin.");
  } else {
    if (!d.to || !d.payload || JSON.stringify(d.payload).length > 64000) throw new HttpError(400, "Invalid signaling payload.");
    const peers = await pool.query(`SELECT username FROM companion_voice_peers
      WHERE room_id=$1 AND channel_id=$2 AND username=ANY($3::text[]) AND last_seen>now()-interval '35 seconds'`, [d.room, d.channel, [user.username, d.to]]);
    if (peers.rows.length !== 2) throw new HttpError(409, "The other person is no longer in this voice channel.");
    await pool.query(`INSERT INTO companion_voice_signals (room_id,channel_id,from_user,to_user,kind,payload)
      VALUES ($1,$2,$3,$4,$5,$6)`, [d.room, d.channel, user.username, d.to, d.kind, JSON.stringify(d.payload)]);
  }
  res.json({ ok: true });
});

export default router;
