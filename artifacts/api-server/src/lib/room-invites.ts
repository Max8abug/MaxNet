import { pool } from "@workspace/db";

/** An invitation to a Social room, as shown under the direct message that brought it. */
export type RoomInvite = { room: string; roomName: string; state: "waiting" | "joined" | "over"; code?: string };

export const INVITE_TEXT = "You're invited to the room ";
export const inviteText = (room: string) => `${INVITE_TEXT}"${room}" in Social. Open Social and press Accept invite.`;

type Sent = (from: string, to: string, text: string, title: string, url: string) => void;
let tell: Sent = () => {};
/** Lets the website announce what Social sends someone, like its own messages. */
export const onMessageSent = (listener: Sent) => { tell = listener; };
export const announceMessage = (from: string, to: string, text: string, title: string, url = "/desktop") => tell(from, to, text, title, url);

/** Invites one person by sending them a direct message. Says why not if that can't be done. */
export async function invitePerson(from: { id: number; username: string }, name: string, room: { id: string; name: string }, code: string): Promise<{ error: string } | { id: number; username: string }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // One at a time for each room, so pressing twice sends one.
    await client.query("SELECT id FROM companion_rooms WHERE id=$1 FOR UPDATE", [room.id]);
    const stop = async (error: string) => { await client.query("ROLLBACK"); return { error }; };
    if ((await client.query("SELECT 1 FROM banned_users WHERE username=$1", [from.username])).rowCount) return await stop("You are banned.");
    const person = (await client.query("SELECT id,username FROM users WHERE lower(username)=lower($1) ORDER BY username=$1 DESC LIMIT 1", [name])).rows[0];
    if (!person) return await stop(`Nobody here is called ${name}. Check the spelling.`);
    if ((await client.query("SELECT 1 FROM companion_members WHERE room_id=$1 AND user_id=$2", [room.id, person.id])).rowCount) return await stop(`${person.username} is already in this room.`);
    const waiting = await client.query("SELECT 1 FROM companion_invites i JOIN dms ON dms.id=i.dm_id WHERE i.room_id=$1 AND i.recipient=$2 AND i.expires_at>now()", [room.id, person.username]);
    if (waiting.rowCount) return await stop(`${person.username} already has an invitation to this room in their DMs.`);
    const text = inviteText(room.name);
    const message = await client.query("INSERT INTO dms (from_user,to_user,body) VALUES ($1,$2,$3) RETURNING id", [from.username, person.username, text]);
    await client.query(`INSERT INTO companion_invites (code,room_id,recipient,created_by,expires_at,dm_id)
      VALUES ($1,$2,$3,$4,now()+interval '7 days',$5)`, [code, room.id, person.username, from.id, message.rows[0].id]);
    await client.query("COMMIT");
    announceMessage(from.username, person.username, text, `${from.username} invited you to a room`);
    return person;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

/** The invitations among these messages. Only the person invited gets the code. */
export async function invitesIn(messages: number[], reader: string): Promise<Map<number, RoomInvite>> {
  if (!messages.length) return new Map();
  const { rows } = await pool.query(`SELECT i.dm_id,i.code,i.recipient,i.expires_at>now() AS open,r.id,r.name,
      EXISTS (SELECT 1 FROM companion_members m WHERE m.room_id=r.id AND m.username=i.recipient) AS joined
    FROM companion_invites i JOIN companion_rooms r ON r.id=i.room_id WHERE i.dm_id=ANY($1::int[])`, [messages]);
  return new Map(rows.map((row) => {
    const state = row.joined ? "joined" as const : row.open ? "waiting" as const : "over" as const;
    return [row.dm_id, { room: row.id, roomName: row.name, state, ...(state === "waiting" && row.recipient === reader ? { code: row.code } : {}) }];
  }));
}
