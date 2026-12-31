import { db } from "@workspace/db";
import { sql, type SQL } from "drizzle-orm";
import { lockStorage } from "./storage-mutations";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Most of the site identifies people by username text, so a name somebody gave
// up must never go to a different account: anything still filed under it would
// be theirs. Only the account that gave it up may take it back; a deleted
// account's name has no owner (user_id is null) and is never used again. Names
// freed before this table existed are recovered from the audit log, also
// without an owner.
export const retiredUsernamesSchema = `
  CREATE TABLE IF NOT EXISTS retired_usernames (
    username text PRIMARY KEY,
    user_id integer,
    retired_at timestamp NOT NULL DEFAULT now()
  );
  INSERT INTO retired_usernames (username, retired_at)
  SELECT past.username, max(past.created_at) FROM (
    SELECT actor AS username, created_at FROM chat_audit_log WHERE area = 'user' AND action = 'username'
    UNION ALL
    SELECT target, created_at FROM chat_audit_log WHERE area = 'user' AND action = 'delete'
    UNION ALL
    SELECT target, created_at FROM chat_audit_log
      WHERE area = 'user' AND action = 'credentials' AND body LIKE 'username changed to %'
  ) past
  WHERE NOT EXISTS (SELECT 1 FROM users WHERE users.username = past.username)
  GROUP BY past.username
  ON CONFLICT (username) DO NOTHING;
`;

/** The name cannot be used. The message is safe to show. */
export class UsernameUnavailableError extends Error {}

/**
 * Holds `names` until the transaction ends, so that two sign-ups or renames
 * cannot both decide that the same name is free.
 */
async function lockUsernames(tx: Transaction, names: string[]) {
  for (const name of [...names].sort()) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`username:${name}`}))`);
  }
}

async function exists(tx: Transaction, query: SQL): Promise<boolean> {
  return (await tx.execute(query)).rows.length > 0;
}

async function assertUsernameFree(tx: Transaction, name: string, userId: number | null) {
  if (await exists(tx, sql`SELECT 1 FROM users WHERE username = ${name}`)) {
    throw new UsernameUnavailableError("Username taken");
  }
  // User IDs can be reused after restoring a backup, so the account must also
  // be older than the moment the name was given up.
  if (await exists(tx, sql`
    SELECT 1 FROM retired_usernames r WHERE r.username = ${name} AND NOT EXISTS (
      SELECT 1 FROM users u WHERE u.id = ${userId}::integer AND u.id = r.user_id AND u.created_at <= r.retired_at
    )
  `)) {
    throw new UsernameUnavailableError("That username belonged to another account and cannot be used.");
  }
}

/** Reserves `name` for a new account. Create the account in the same transaction. */
export async function claimNewUsername(tx: Transaction, name: string) {
  await lockUsernames(tx, [name]);
  await assertUsernameFree(tx, name, null);
}

/**
 * Deletes an account and keeps its name out of use for good, because its
 * messages and posts stay filed under it. False if it was renamed or deleted meanwhile.
 */
export async function deleteUser(tx: Transaction, user: { id: number; username: string }): Promise<boolean> {
  await lockUsernames(tx, [user.username]);
  if (!await exists(tx, sql`DELETE FROM users WHERE id = ${user.id} AND username = ${user.username} RETURNING id`)) return false;
  await tx.execute(sql`
    INSERT INTO retired_usernames (username) VALUES (${user.username})
    ON CONFLICT (username) DO UPDATE SET user_id = NULL, retired_at = excluded.retired_at
  `);
  return true;
}

// Every column that holds a username, apart from:
// - planner_entries and personal_youtube_playlists: ON UPDATE CASCADE.
// - chat_audit_log: history, including the record of who used to have which name.
// - companion and device rows that also carry a user ID: moved by ID below.
// tests/rename.integration.ts fails when a new username column is missing here.
const COLUMNS: [table: string, ...columns: string[]][] = [
  ["pixel_board_pixels", "username"], ["pixel_board_cooldowns", "username"],
  ["tracks", "uploader"], ["music_playlists", "created_by"], ["polls", "creator"],
  ["dms", "from_user", "to_user"], ["dm_groups", "created_by"], ["dm_group_members", "username"], ["dm_reports", "reporter"],
  ["user_pages", "username"], ["hosted_sites", "username"], ["hosted_site_files", "username"],
  ["social_posts", "author", "source_page_username"], ["social_follows", "follower", "following"],
  ["social_post_likes", "username"], ["social_post_comments", "author"], ["social_comment_likes", "username"],
  ["social_comment_reposts", "username"], ["social_post_reposts", "username"], ["social_notifications", "username", "actor"],
  ["wiki_pages", "created_by", "updated_by"], ["wiki_assets", "uploaded_by"],
  ["network_news", "author"], ["news_posts", "author"], ["news_comments", "author"],
  ["push_subscriptions", "username"], ["expo_push_tokens", "username"],
  ["cafe_presence", "username"], ["cafe_chat", "author"], ["cafe_rooms", "created_by"], ["cafe_objects", "created_by"],
  ["banned_users", "username", "banned_by"], ["chat_mutes", "username", "muted_by"],
  ["user_ips", "username"], ["ip_bans", "banned_by"],
  ["device_tokens", "flagged_by", "reviewed_by"], ["device_appeals", "reviewed_by"],
  ["moderation_flags", "author", "reviewed_by"],
  ["forum_threads", "author"], ["forum_posts", "author"],
  ["youtube_sync", "set_by"], ["flappy_players", "username"], ["flappy_scores", "username"],
];
// Signed-out visitors post here as "anon", which is also a valid username.
const ANONYMOUS_COLUMNS: typeof COLUMNS = [
  ["drawings", "author"], ["chat_messages", "author"], ["guestbook_entries", "author"],
];
// Unique per username (and `per`). The new name has no account, so a row
// already under it is a leftover and gives way.
const UNIQUE: [table: string, column: string, per?: string][] = [
  ["pixel_board_cooldowns", "username"], ["cafe_presence", "username"], ["flappy_players", "username"], ["chat_mutes", "username"],
  ["social_post_likes", "username", "post_id"], ["social_post_reposts", "username", "post_id"],
  ["social_comment_likes", "username", "comment_id"], ["social_comment_reposts", "username", "comment_id"],
  ["social_follows", "follower", "following"], ["social_follows", "following", "follower"],
];
/** JSON objects keyed by username. */
const VOTES = [["drawings", "votes"], ["polls", "votes"], ["user_pages", "votes"], ["youtube_sync", "skip_votes"]];

async function moveRows(tx: Transaction, from: string, to: string) {
  await tx.execute(sql`
    DELETE FROM social_follows
    WHERE (follower = ${from} AND following = ${to}) OR (follower = ${to} AND following = ${from})
  `);
  for (const [table, column, per] of UNIQUE) {
    const t = sql.identifier(table), c = sql.identifier(column);
    await tx.execute(sql`
      DELETE FROM ${t} stale USING ${t} mine WHERE stale.${c} = ${to} AND mine.${c} = ${from}
      ${per ? sql`AND stale.${sql.identifier(per)} = mine.${sql.identifier(per)}` : sql``}
    `);
  }
  await tx.execute(sql`UPDATE social_posts SET source_page_username = NULL WHERE source_page_username = ${to}`);

  // First, while white_user and black_user still show whether the winner is a
  // player or the word "draw".
  await tx.execute(sql`
    UPDATE chess_lobbies SET
      winner = CASE WHEN winner = ${from} AND ${from} IN (white_user, black_user) THEN ${to} ELSE winner END,
      host_user = CASE WHEN host_user = ${from} THEN ${to} ELSE host_user END,
      white_user = CASE WHEN white_user = ${from} THEN ${to} ELSE white_user END,
      black_user = CASE WHEN black_user = ${from} THEN ${to} ELSE black_user END
    WHERE ${from} IN (host_user, white_user, black_user)
  `);
  for (const [table, ...columns] of from === "anon" ? COLUMNS : [...COLUMNS, ...ANONYMOUS_COLUMNS]) {
    for (const column of columns) {
      const c = sql.identifier(column);
      await tx.execute(sql`UPDATE ${sql.identifier(table)} SET ${c} = ${to} WHERE ${c} = ${from}`);
    }
  }

  for (const [table, column] of VOTES) {
    const c = sql.identifier(column);
    await tx.execute(sql`
      UPDATE ${sql.identifier(table)} SET ${c} = (${c} - ${from}::text) || jsonb_build_object(${to}::text, ${c} -> ${from}::text)
      WHERE jsonb_typeof(${c}) = 'object' AND ${c} ? ${from}::text
    `);
  }
  // JSON lists of objects that name a user under `key`.
  const renamed = (list: SQL, key: string) => sql`(
    SELECT jsonb_agg(CASE WHEN item ->> ${key}::text = ${from} THEN item || jsonb_build_object(${key}::text, ${to}::text) ELSE item END ORDER BY n)
    FROM jsonb_array_elements(${list}) WITH ORDINALITY AS list(item, n)
  )`;
  const names = (key: string) => sql`${JSON.stringify([{ [key]: from }])}::jsonb`;
  await tx.execute(sql`UPDATE chess_lobbies SET chat = ${renamed(sql`chat`, "author")} WHERE chat @> ${names("author")}`);
  await tx.execute(sql`UPDATE youtube_sync SET queue = ${renamed(sql`queue`, "addedBy")} WHERE queue @> ${names("addedBy")}`);
  await tx.execute(sql`
    UPDATE blackjack_tables SET state = jsonb_set(state, '{players}', ${renamed(sql`state -> 'players'`, "username")})
    WHERE state -> 'players' @> ${names("username")}
  `);
}

async function moveCompanionRows(tx: Transaction, userId: number, from: string, to: string) {
  // These tables exist only where the companion is hosted.
  if (!await exists(tx, sql`SELECT 1 WHERE to_regclass('public.companion_rooms') IS NOT NULL`)) return;
  await tx.execute(sql`DELETE FROM companion_profiles WHERE username = ${to} AND user_id <> ${userId}`);
  await tx.execute(sql`UPDATE companion_profiles SET username = ${to} WHERE user_id = ${userId}`);
  await tx.execute(sql`UPDATE companion_rooms SET owner = ${to} WHERE owner_id = ${userId}`);
  await tx.execute(sql`UPDATE companion_members SET username = ${to} WHERE user_id = ${userId}`);
  await tx.execute(sql`UPDATE companion_messages SET author = ${to} WHERE author_id = ${userId}`);
  await tx.execute(sql`UPDATE companion_voice_peers SET username = ${to} WHERE user_id = ${userId}`);
  await tx.execute(sql`UPDATE companion_invites SET recipient = ${to} WHERE recipient = ${from}`);
  await tx.execute(sql`UPDATE companion_voice_signals SET from_user = ${to} WHERE from_user = ${from}`);
  await tx.execute(sql`UPDATE companion_voice_signals SET to_user = ${to} WHERE to_user = ${from}`);
  // Other people's read markers and inbox entries for conversations with this
  // user. The name is part of the key, so unread messages would be announced twice.
  const [oldScope, newScope] = [`dm:${from}`, `dm:${to}`];
  await tx.execute(sql`
    DELETE FROM companion_reads stale USING companion_reads mine
    WHERE stale.scope = ${newScope} AND mine.scope = ${oldScope} AND stale.user_id = mine.user_id
  `);
  await tx.execute(sql`UPDATE companion_reads SET scope = ${newScope} WHERE scope = ${oldScope}`);
  const newId = sql`${`${newScope}:`}::text || substr(mine.id, length(${`${oldScope}:`}::text) + 1)`;
  await tx.execute(sql`
    DELETE FROM companion_notifications stale USING companion_notifications mine
    WHERE mine.source = 'dm' AND mine.target = ${from} AND stale.user_id = mine.user_id AND stale.id = ${newId}
  `);
  await tx.execute(sql`
    UPDATE companion_notifications mine SET id = ${newId}, target = ${to}, title = ${`${to} sent you a message`}
    WHERE mine.source = 'dm' AND mine.target = ${from}
  `);
}

/**
 * Gives an account a new name and moves everything filed under the old one.
 * Runs inside the caller's transaction and throws UsernameUnavailableError.
 */
export async function renameUser(tx: Transaction, user: { id: number; username: string }, to: string) {
  const from = user.username;
  // One rename at a time: two could otherwise deadlock over shared rows such as votes.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('rename-user'))`);
  await lockUsernames(tx, [from, to]);
  // Wait for hosted-site uploads, which file their result under the name they started with.
  for (const name of [from, to].sort()) await lockStorage(tx, name);
  if (!await exists(tx, sql`SELECT 1 FROM users WHERE id = ${user.id} AND username = ${from} FOR UPDATE`)) {
    throw new UsernameUnavailableError("This account was just renamed. Refresh and try again.");
  }
  await assertUsernameFree(tx, to, user.id);
  // A deleted account's ban also keeps its messages from the next person.
  if (await exists(tx, sql`SELECT 1 FROM banned_users WHERE username = ${to}`)) {
    throw new UsernameUnavailableError("That username is not available.");
  }
  if (await exists(tx, sql`SELECT 1 FROM user_pages WHERE username = ${to}`)) {
    throw new UsernameUnavailableError("That username already has a personal page.");
  }
  if (await exists(tx, sql`
    SELECT 1 FROM hosted_sites WHERE username = ${to} UNION ALL SELECT 1 FROM hosted_site_files WHERE username = ${to} LIMIT 1
  `)) {
    throw new UsernameUnavailableError("That username already has a website.");
  }

  await tx.execute(sql`UPDATE users SET username = ${to} WHERE id = ${user.id}`);
  await tx.execute(sql`DELETE FROM retired_usernames WHERE username = ${to}`);
  await tx.execute(sql`
    INSERT INTO retired_usernames (username, user_id) VALUES (${from}, ${user.id})
    ON CONFLICT (username) DO UPDATE SET user_id = excluded.user_id, retired_at = excluded.retired_at
  `);
  await tx.execute(sql`UPDATE device_associations SET username = ${to} WHERE user_id = ${user.id}`);
  await tx.execute(sql`UPDATE device_appeals SET username = ${to} WHERE user_id = ${user.id}`);
  await moveRows(tx, from, to);
  await moveCompanionRows(tx, user.id, from, to);
}
