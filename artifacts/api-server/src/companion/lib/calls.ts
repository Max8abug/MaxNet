import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { HttpError, type Identity } from "./maxnet";
import { announceMessage } from "../../lib/room-invites";

/** The voice "room" of every call; its channel is the call's id. */
export const CALL_ROOM = "call";
export const MISSED_TEXT = "\u{1F4DE} Missed call";
const RINGS = "45 seconds";

/** Ends what nobody ended: unanswered ringing, and answered calls that one side dropped out of. */
async function settle(userId: number) {
  const unanswered = await pool.query(`UPDATE companion_calls SET state='missed'
    WHERE (caller_id=$1 OR callee_id=$1) AND state='ringing' AND created_at<now()-interval '${RINGS}' RETURNING id`, [userId]);
  for (const call of unanswered.rows) await sayMissed(call.id);
  await pool.query(`UPDATE companion_calls c SET state='ended'
    WHERE (caller_id=$1 OR callee_id=$1) AND state='answered' AND answered_at<now()-interval '40 seconds'
      AND (SELECT count(*) FROM companion_voice_peers p WHERE p.room_id='${CALL_ROOM}' AND p.channel_id=c.id AND p.last_seen>now()-interval '35 seconds')<2`, [userId]);
}

async function sayMissed(id: string) {
  const { rows } = await pool.query(`INSERT INTO dms (from_user,to_user,body)
    SELECT a.username,b.username,$2 FROM companion_calls c JOIN users a ON a.id=c.caller_id JOIN users b ON b.id=c.callee_id WHERE c.id=$1
    RETURNING from_user,to_user`, [id, MISSED_TEXT]);
  if (rows[0]) announceMessage(rows[0].from_user, rows[0].to_user, MISSED_TEXT, `Missed call from ${rows[0].from_user}`);
}

export async function startCall(user: Identity, name: string): Promise<{ id: string; with: string }> {
  await settle(user.id);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if ((await client.query("SELECT 1 FROM banned_users WHERE username=$1", [user.username])).rowCount) throw new HttpError(403, "You are banned.");
    const other = (await client.query("SELECT id,username FROM users WHERE username=$1", [name])).rows[0];
    if (!other) throw new HttpError(404, "Nobody here has that name.");
    if (other.id === user.id) throw new HttpError(400, "You can't call yourself.");
    // The same two locks in the same order, so two people calling each other at once end up in one call.
    for (const id of [user.id, other.id].sort((a, b) => a - b)) await client.query("SELECT pg_advisory_xact_lock(746219084,$1)", [id]);
    const open = await client.query("SELECT id,caller_id,callee_id,state FROM companion_calls WHERE state IN ('ringing','answered') AND (caller_id=ANY($1::int[]) OR callee_id=ANY($1::int[]))", [[user.id, other.id]]);
    const mutual = open.rows.find((call) => call.state === "ringing" && call.caller_id === other.id && call.callee_id === user.id);
    if (mutual) {
      await client.query("UPDATE companion_calls SET state='answered',answered_at=now() WHERE id=$1", [mutual.id]);
      await client.query("COMMIT");
      return { id: mutual.id, with: other.username };
    }
    if (open.rows.some((call) => call.caller_id === user.id || call.callee_id === user.id)) throw new HttpError(409, "You are already in a call.");
    if (open.rowCount) throw new HttpError(409, `${other.username} is in another call.`);
    const tries = await client.query("SELECT count(*)::int AS n FROM companion_calls WHERE caller_id=$1 AND callee_id=$2 AND state IN ('missed','declined') AND created_at>now()-interval '10 minutes'", [user.id, other.id]);
    if (tries.rows[0].n >= 3) throw new HttpError(429, `${other.username} hasn't answered. Try again in a few minutes.`);
    const id = randomUUID();
    await client.query("DELETE FROM companion_calls WHERE created_at<now()-interval '1 day' AND state NOT IN ('ringing','answered')");
    await client.query("INSERT INTO companion_calls (id,caller_id,callee_id) VALUES ($1,$2,$3)", [id, user.id, other.id]);
    await client.query("COMMIT");
    announceMessage(user.username, other.username, "Open Social to answer.", `${user.username} is calling you`, "/companion/");
    return { id, with: other.username };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function answerCall(user: Identity, id: string, accept: boolean) {
  await settle(user.id);
  const { rowCount } = await pool.query(`UPDATE companion_calls SET state=$3,answered_at=CASE WHEN $3='answered' THEN now() END
    WHERE id=$1 AND callee_id=$2 AND state='ringing'`, [id, user.id, accept ? "answered" : "declined"]);
  if (!rowCount && accept) throw new HttpError(409, "That call is already over.");
}

/** Either side hangs up. Before an answer that makes it a missed call. */
export async function endCall(user: Identity, id: string) {
  const { rows } = await pool.query(`UPDATE companion_calls c SET state=CASE WHEN c.state='ringing' THEN 'missed' ELSE 'ended' END
    FROM (SELECT id,state FROM companion_calls WHERE id=$1 FOR UPDATE) before
    WHERE c.id=before.id AND (c.caller_id=$2 OR (c.callee_id=$2 AND c.state='answered')) AND c.state IN ('ringing','answered') RETURNING before.state`, [id, user.id]);
  if (rows[0]?.state === "ringing") await sayMissed(id);
}

/** Who is calling now, and how the call this page is in goes. */
export async function callsOf(user: Identity, id?: string) {
  await settle(user.id);
  const ringing = await pool.query(`SELECT c.id,u.username AS "from" FROM companion_calls c JOIN users u ON u.id=c.caller_id
    WHERE c.callee_id=$1 AND c.state='ringing' ORDER BY c.created_at DESC LIMIT 1`, [user.id]);
  const mine = id ? await pool.query("SELECT state FROM companion_calls WHERE id=$1 AND (caller_id=$2 OR callee_id=$2)", [id, user.id]) : null;
  return { incoming: ringing.rows[0] ?? null, state: id ? mine?.rows[0]?.state ?? "ended" : null };
}

/** The caller waits in the call from the start. The other person comes in by answering. */
export async function callAccess(user: Identity, id: string) {
  const { rowCount } = await pool.query(`SELECT 1 FROM companion_calls
    WHERE id=$1 AND ((caller_id=$2 AND state IN ('ringing','answered')) OR (callee_id=$2 AND state='answered'))`, [id, user.id]);
  if (!rowCount) throw new HttpError(410, "This call has ended.");
}
