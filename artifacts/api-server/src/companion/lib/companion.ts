import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { HttpError, type Identity } from "./maxnet";
import { canChangeRoomModerator, canModerateRoomMember, type RoomRole } from "./room-moderation";

export async function registerProfile(user: Identity) {
  await pool.query(`INSERT INTO companion_profiles (user_id, username) VALUES ($1,$2)
    ON CONFLICT (user_id) DO UPDATE SET username=$2,last_seen=now()`, [user.id, user.username]);
}

export async function roomAccess(user: Identity, roomId: string, ownerOnly = false) {
  const { rows } = await pool.query(`SELECT r.* FROM companion_rooms r
    JOIN companion_members m ON m.room_id=r.id
    WHERE r.id=$1 AND m.user_id=$2`, [roomId, user.id]);
  if (!rows[0]) throw new HttpError(404, "Room not found, or you are not a member.");
  if (ownerOnly && rows[0].owner_id !== user.id) throw new HttpError(403, "Only the room owner can do that.");
  return rows[0];
}

export async function channelAccess(user: Identity, roomId: string, channelId: string, kind = "text") {
  await roomAccess(user, roomId);
  const { rows } = await pool.query("SELECT * FROM companion_channels WHERE id=$1 AND room_id=$2 AND kind=$3", [channelId, roomId, kind]);
  if (!rows[0]) throw new HttpError(404, `${kind === "voice" ? "Voice" : "Text"} channel not found.`);
  return rows[0];
}

export async function isRoomMuted(user: Identity, roomId: string) {
  const { rowCount } = await pool.query(
    "SELECT 1 FROM companion_room_mutes WHERE room_id=$1 AND user_id=$2",
    [roomId, user.id],
  );
  return !!rowCount;
}

export async function ensureRoomNotMuted(user: Identity, roomId: string) {
  if (await isRoomMuted(user, roomId)) throw new HttpError(403, "You are muted in this room.");
}

export async function roomAvatarFor(user: Identity, roomId: string) {
  const { rows } = await pool.query(`SELECT r.avatar_media_key,r.avatar_media_type
    FROM companion_rooms r JOIN companion_members m ON m.room_id=r.id
    WHERE r.id=$1 AND m.user_id=$2`, [roomId, user.id]);
  if (!rows[0]?.avatar_media_key) throw new HttpError(404, "Room picture not found.");
  return rows[0] as { avatar_media_key: string; avatar_media_type: string };
}

export async function setRoomModerator(user: Identity, roomId: string, username: string, enabled: boolean) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const room = await client.query(`SELECT r.id,r.owner_id FROM companion_rooms r
      JOIN companion_members actor ON actor.room_id=r.id AND actor.user_id=$2
      WHERE r.id=$1 FOR UPDATE OF r`, [roomId, user.id]);
    if (!room.rows[0]) throw new HttpError(404, "Room not found, or you are not a member.");
    const actorRole: RoomRole = room.rows[0].owner_id === user.id ? "owner" : "member";
    if (actorRole !== "owner") throw new HttpError(403, "Only the room owner can assign moderators.");

    const target = await client.query(`SELECT room_id,user_id FROM companion_members
      WHERE room_id=$1 AND lower(username)=lower($2) FOR UPDATE`, [roomId, username]);
    if (!target.rows[0]) throw new HttpError(404, "That member is not in this room.");
    if (!canChangeRoomModerator(actorRole, Number(target.rows[0].user_id) === Number(room.rows[0].owner_id) ? "owner" : "member", room.rows[0].id, target.rows[0].room_id)) {
      throw new HttpError(403, "The room owner cannot be assigned as a moderator.");
    }
    if (enabled) {
      await client.query(`INSERT INTO companion_room_moderators (room_id,user_id,assigned_by)
        VALUES ($1,$2,$3) ON CONFLICT (room_id,user_id) DO NOTHING`, [roomId, target.rows[0].user_id, user.id]);
    } else {
      await client.query("DELETE FROM companion_room_moderators WHERE room_id=$1 AND user_id=$2", [roomId, target.rows[0].user_id]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function moderateRoomMember(
  user: Identity,
  roomId: string,
  username: string,
  action: "kick" | "mute" | "unmute",
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const room = await client.query(`SELECT r.id,r.owner_id,
        EXISTS (SELECT 1 FROM companion_room_moderators am WHERE am.room_id=r.id AND am.user_id=$2) AS actor_moderator
      FROM companion_rooms r
      JOIN companion_members actor ON actor.room_id=r.id AND actor.user_id=$2
      WHERE r.id=$1 FOR UPDATE OF r`, [roomId, user.id]);
    if (!room.rows[0]) throw new HttpError(404, "Room not found, or you are not a member.");
    const actorRole: RoomRole = room.rows[0].owner_id === user.id ? "owner" : room.rows[0].actor_moderator ? "moderator" : "member";
    const target = await client.query(`SELECT member.room_id,member.user_id,member.username,
        EXISTS (SELECT 1 FROM companion_room_moderators tm WHERE tm.room_id=member.room_id AND tm.user_id=member.user_id) AS target_moderator
      FROM companion_members member
      WHERE member.room_id=$1 AND lower(member.username)=lower($2)
      FOR UPDATE OF member`, [roomId, username]);
    if (!target.rows[0]) throw new HttpError(404, "That member is not in this room.");
    const targetRole: RoomRole = Number(target.rows[0].user_id) === Number(room.rows[0].owner_id)
      ? "owner"
      : target.rows[0].target_moderator ? "moderator" : "member";
    if (!canModerateRoomMember(actorRole, targetRole, room.rows[0].id, target.rows[0].room_id)) {
      throw new HttpError(403, "Only the room owner and moderators can manage regular members.");
    }

    if (action === "mute") {
      await client.query(`INSERT INTO companion_room_mutes (room_id,user_id,muted_by)
        VALUES ($1,$2,$3) ON CONFLICT (room_id,user_id) DO NOTHING`, [roomId, target.rows[0].user_id, user.id]);
      await client.query("DELETE FROM companion_voice_peers WHERE room_id=$1 AND user_id=$2", [roomId, target.rows[0].user_id]);
      await client.query(`DELETE FROM companion_voice_signals WHERE room_id=$1
        AND (lower(from_user)=lower($2) OR lower(to_user)=lower($2))`, [roomId, target.rows[0].username]);
    } else if (action === "unmute") {
      await client.query("DELETE FROM companion_room_mutes WHERE room_id=$1 AND user_id=$2", [roomId, target.rows[0].user_id]);
    } else {
      await client.query("DELETE FROM companion_voice_peers WHERE room_id=$1 AND user_id=$2", [roomId, target.rows[0].user_id]);
      await client.query(`DELETE FROM companion_voice_signals WHERE room_id=$1
        AND (lower(from_user)=lower($2) OR lower(to_user)=lower($2))`, [roomId, target.rows[0].username]);
      await client.query(`DELETE FROM companion_reads WHERE user_id=$2
        AND scope IN (SELECT 'room:'||id FROM companion_channels WHERE room_id=$1)`, [roomId, target.rows[0].user_id]);
      await client.query("DELETE FROM companion_members WHERE room_id=$1 AND user_id=$2", [roomId, target.rows[0].user_id]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function roomsFor(user: Identity) {
  const { rows } = await pool.query(`SELECT r.id,r.name,r.description,r.owner,
    CASE WHEN r.avatar_media_key IS NOT NULL THEN '/companion/api/desktop/room-avatar/'||r.id ELSE NULL END AS "avatarUrl",
    COALESCE((SELECT json_agg(json_build_object('id',c.id,'name',c.name,'kind',c.kind) ORDER BY c.created_at,c.id)
      FROM companion_channels c WHERE c.room_id=r.id),'[]') as channels,
    COALESCE((SELECT json_agg(m.username ORDER BY m.joined_at)
      FROM companion_members m WHERE m.room_id=r.id),'[]') as members,
    COALESCE((SELECT json_agg(member.username ORDER BY member.joined_at)
      FROM companion_room_moderators moderator JOIN companion_members member
        ON member.room_id=moderator.room_id AND member.user_id=moderator.user_id
      WHERE moderator.room_id=r.id),'[]') as moderators,
    COALESCE((SELECT json_agg(member.username ORDER BY member.joined_at)
      FROM companion_room_mutes muted JOIN companion_members member
        ON member.room_id=muted.room_id AND member.user_id=muted.user_id
      WHERE muted.room_id=r.id),'[]') as "mutedMembers",
    (SELECT count(*)::int FROM companion_messages msg JOIN companion_channels ch ON ch.id=msg.channel_id
      WHERE ch.room_id=r.id AND msg.author_id<>$1 AND msg.created_at>
        COALESCE((SELECT rd.last_read FROM companion_reads rd WHERE rd.user_id=$1 AND rd.scope='room:'||ch.id),membership.joined_at)) as unread
    FROM companion_rooms r JOIN companion_members membership ON membership.room_id=r.id
    WHERE membership.user_id=$1 ORDER BY r.created_at`, [user.id]);
  return rows.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0));
}

export async function createRoom(user: Identity, name: string, description: string) {
  const client = await pool.connect();
  const id = randomUUID();
  try {
    await client.query("BEGIN");
    // Serialize per-owner room creation to enforce the quota across parallel requests.
    await client.query("SELECT pg_advisory_xact_lock($1)", [user.id]);
    const { rows } = await client.query("SELECT count(*)::int AS n FROM companion_rooms WHERE owner_id=$1", [user.id]);
    if (rows[0].n >= 25) throw new HttpError(400, "You can own up to 25 rooms.");
    await client.query("INSERT INTO companion_rooms (id,name,description,owner_id,owner) VALUES ($1,$2,$3,$4,$5)", [id, name, description, user.id, user.username]);
    await client.query("INSERT INTO companion_members (room_id,user_id,username) VALUES ($1,$2,$3)", [id, user.id, user.username]);
    await client.query("INSERT INTO companion_channels (id,room_id,name,kind) VALUES ($1,$2,'general','text'),($3,$2,'Lounge','voice')", [randomUUID(), id, randomUUID()]);
    await client.query("COMMIT");
    return id;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function upsertNotification(n: {
  id: string; userId: number; kind: string; title: string; body: string; source: string; target: string;
  channel?: string; inviteCode?: string; createdAt?: string;
}) {
  await pool.query(`INSERT INTO companion_notifications (id,user_id,kind,title,body,source,target,channel,invite_code,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::timestamptz,now())) ON CONFLICT DO NOTHING`,
  [n.id, n.userId, n.kind, n.title, n.body.slice(0, 280), n.source, n.target, n.channel ?? null, n.inviteCode ?? null, n.createdAt ?? null]);
}

/** Keeps members' inboxes in step when a news post is edited, or removed (null). */
export async function updateNewsNotifications(newsId: string, news: { title?: string; body?: string } | null) {
  const id = `news:${newsId}`;
  try {
    if (!news) await pool.query("DELETE FROM companion_notifications WHERE id=$1", [id]);
    else await pool.query("UPDATE companion_notifications SET title=$2,body=$3 WHERE id=$1", [id, news.title || "Site news", (news.body || "").slice(0, 280)]);
  } catch { /* the post itself has already been changed */ }
}

/** Removes a room message for the owner, a room moderator, or a site admin who is in the room. Returns its stored attachment. */
export async function deleteRoomMessage(user: Identity, roomId: string, channelId: string, messageId: string): Promise<string | null> {
  const room = await roomAccess(user, roomId);
  await channelAccess(user, roomId, channelId);
  if (room.owner_id !== user.id && !user.isAdmin) {
    const { rowCount } = await pool.query("SELECT 1 FROM companion_room_moderators WHERE room_id=$1 AND user_id=$2", [roomId, user.id]);
    if (!rowCount) throw new HttpError(403, "Only the room owner and moderators can delete messages.");
  }
  const { rows } = await pool.query("DELETE FROM companion_messages WHERE id=$1 AND channel_id=$2 RETURNING media_object_key", [messageId, channelId]);
  if (!rows[0]) throw new HttpError(404, "That message is already gone.");
  await pool.query("DELETE FROM companion_notifications WHERE id=$1", [`room:${messageId}`]);
  return rows[0].media_object_key ?? null;
}

export async function notificationsFor(user: Identity) {
  const { rows } = await pool.query(`SELECT id,kind,title,body,source,target,channel,invite_code AS "inviteCode",
    (read_at IS NOT NULL) AS read, created_at AS "createdAt"
    FROM companion_notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, [user.id]);
  return rows.map(n => ({ ...n, createdAt: new Date(n.createdAt).toISOString(), channel: n.channel ?? undefined, inviteCode: n.inviteCode ?? undefined }));
}

export async function markRead(user: Identity, source: string, target: string, channel?: string) {
  const scope = `${source}:${source === "room" ? channel : target}`;
  if (source === "room") await channelAccess(user, target, channel || "");
  await pool.query(`INSERT INTO companion_reads (user_id,scope,last_read) VALUES ($1,$2,now())
    ON CONFLICT (user_id,scope) DO UPDATE SET last_read=now()`, [user.id, scope]);
  if (source === "notification") {
    await pool.query("UPDATE companion_notifications SET read_at=now() WHERE user_id=$1 AND id=$2", [user.id, target]);
  } else {
    await pool.query(`UPDATE companion_notifications SET read_at=now()
      WHERE user_id=$1 AND source=$2 AND target=$3 AND ($4::text IS NULL OR channel=$4)`, [user.id, source, target, channel ?? null]);
  }
}
