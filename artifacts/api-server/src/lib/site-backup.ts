import * as schema from "@workspace/db";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { storageScope } from "./app-storage";
import { readBackupFile } from "./backup-files";
import { BACKUP_LOCK } from "./storage-mutations";

// Parents precede children for restore. Sessions are deliberately excluded.
// CORE is the original version 2 coverage and must stay frozen: it is how a
// restore recognizes backups made before the later tables were added.
const CORE = [
  ["users", "usersTable"], ["ranks", "ranksTable"],
  ["site_settings", "siteSettingsTable"], ["user_pages", "userPagesTable"],
  ["banned_users", "bannedUsersTable"], ["user_ips", "userIpsTable"],
  ["ip_bans", "ipBansTable"], ["device_tokens", "deviceTokensTable"],
  ["device_associations", "deviceAssociationsTable"], ["device_appeals", "deviceAppealsTable"],
  ["drawings", "drawingsTable"], ["chat_messages", "chatMessagesTable"],
  ["guestbook_entries", "guestbookTable"], ["photos", "photosTable"],
  ["news_posts", "newsPostsTable"], ["news_comments", "newsCommentsTable"],
  ["polls", "pollsTable"], ["tracks", "tracksTable"], ["dms", "dmsTable"],
  ["chess_lobbies", "chessLobbiesTable"], ["cafe_settings", "cafeSettingsTable"],
  ["cafe_rooms", "cafeRoomsTable"], ["cafe_objects", "cafeObjectsTable"],
  ["cafe_presence", "cafePresenceTable"], ["cafe_chat", "cafeChatTable"],
  ["forum_threads", "forumThreadsTable"], ["forum_posts", "forumPostsTable"],
  ["youtube_sync", "youtubeSyncTable"], ["blackjack_tables", "blackjackTablesTable"],
  ["flappy_players", "flappyPlayersTable"], ["flappy_scores", "flappyScoresTable"],
  ["visit_counter", "visitCounterTable"], ["chat_audit_log", "chatAuditTable"],
  ["wiki_pages", "wikiPagesTable"], ["wiki_assets", "wikiAssetsTable"],
  ["hosted_sites", "hostedSitesTable"], ["hosted_site_files", "hostedSiteFilesTable"],
] as const;
const ADDED = [
  ["pixel_board_pixels", "pixelBoardPixelsTable"], ["chat_mutes", "chatMutesTable"],
  ["dm_groups", "dmGroupsTable"], ["dm_group_members", "dmGroupMembersTable"],
  ["dm_reports", "dmReportsTable"], ["music_playlists", "musicPlaylistsTable"],
  ["network_news", "networkNewsTable"], ["social_posts", "socialPostsTable"],
  ["social_follows", "socialFollowsTable"], ["social_post_likes", "socialPostLikesTable"],
  ["social_post_comments", "socialPostCommentsTable"], ["social_comment_likes", "socialCommentLikesTable"],
  ["social_comment_reposts", "socialCommentRepostsTable"], ["social_post_reposts", "socialPostRepostsTable"],
  ["social_notifications", "socialNotificationsTable"], ["planner_entries", "plannerEntriesTable"],
  ["personal_youtube_playlists", "personalYouTubePlaylistsTable"],
] as const;
// Newer than both lists above, which must stay as they are to recognize older backups.
const RECENT = [["retired_usernames", "retiredUsernamesTable"]] as const;
// Created only where the companion is hosted (SERVE_STATIC=1).
const COMPANION = [
  ["companion_profiles", "appProfiles"], ["companion_rooms", "appRooms"],
  ["companion_channels", "appChannels"], ["companion_members", "appMembers"],
  ["companion_room_moderators", "appRoomModerators"], ["companion_room_mutes", "appRoomMutes"],
  ["companion_messages", "appMessages"], ["companion_invites", "appInvites"],
  ["companion_notifications", "appNotifications"], ["companion_reads", "appReads"],
] as const;
// Each later addition needs its own entry in GENERATIONS, so backups made
// before it still restore.
const HIDDEN_ROOM = [["hidden_posts", "hiddenPostsTable"]] as const;
const VIDEOS = [["videos", "videosTable"]] as const;
const GLOBE = [["globe_notes", "globeNotesTable"]] as const;
// Short-lived or per-device state. A coverage test requires every schema table
// to be backed up or listed here, so a new table cannot be forgotten silently.
export const EXCLUDED_TABLES = [
  "session", "storage_cleanup", "push_subscriptions", "expo_push_tokens",
  "maxos_sync_codes", "pixel_board_cooldowns", "companion_voice_peers", "companion_voice_signals", "companion_calls", "companion_phones",
  // Worked out again from the posts themselves.
  "moderation_flags", "moderation_cursors",
];

export interface BackupTable { name: string; pgName: string; table: any }
const resolve = (list: readonly (readonly [string, keyof typeof schema])[]): BackupTable[] =>
  list.map(([name, table]) => ({ name, pgName: name, table: schema[table] as any }));
export const CORE_TABLES = resolve(CORE);
const ADDED_TABLES = resolve(ADDED);
export const COMPANION_TABLES = resolve(COMPANION);
const RECENT_TABLES = resolve(RECENT);
const BEFORE_HIDDEN_ROOM = [...CORE_TABLES, ...ADDED_TABLES, ...RECENT_TABLES];
const BEFORE_VIDEOS = [...BEFORE_HIDDEN_ROOM, ...resolve(HIDDEN_ROOM)];
const BEFORE_GLOBE = [...BEFORE_VIDEOS, ...resolve(VIDEOS)];
const SITE_TABLES = [...BEFORE_GLOBE, ...resolve(GLOBE)];
export const TABLES = [...SITE_TABLES, ...COMPANION_TABLES];
// What a complete version 2 backup may contain, by the age and kind of installation.
export const GENERATIONS = [
  CORE_TABLES, [...CORE_TABLES, ...ADDED_TABLES], [...CORE_TABLES, ...ADDED_TABLES, ...COMPANION_TABLES],
  BEFORE_HIDDEN_ROOM, [...BEFORE_HIDDEN_ROOM, ...COMPANION_TABLES],
  BEFORE_VIDEOS, [...BEFORE_VIDEOS, ...COMPANION_TABLES],
  BEFORE_GLOBE, [...BEFORE_GLOBE, ...COMPANION_TABLES],
  SITE_TABLES, TABLES,
];

type Executor = Pick<typeof db, "execute">;

// Tables a new backup of this installation contains.
export async function activeTables(executor: Executor): Promise<BackupTable[]> {
  const result = await executor.execute<{ present: boolean }>(
    sql`SELECT to_regclass('public.companion_rooms') IS NOT NULL AS present`,
  );
  return result.rows[0]?.present ? TABLES : SITE_TABLES;
}

// Match a version 2 manifest to a known coverage generation. Anything else is
// a truncated or foreign file. Returns null instead of guessing.
export function tablesForManifest(counts: unknown): BackupTable[] | null {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return null;
  const manifest = counts as Record<string, unknown>;
  const names = Object.keys(manifest);
  const covered = GENERATIONS.find(list =>
    list.length === names.length && list.every(t => Object.hasOwn(manifest, t.name)));
  if (!covered || covered.some(t => !Number.isSafeInteger(manifest[t.name]) || (manifest[t.name] as number) < 0)) return null;
  return covered;
}

// Empty the covered tables inside the caller's transaction. PostgreSQL refuses
// to truncate a table referenced by one that is not truncated too, and CASCADE
// would silently erase rows the backup never contained (e.g. planner entries
// when restoring an older backup). Set those rows aside; the returned function
// puts back every row whose parent exists after the restore.
export async function clearTables(tx: Executor, covered: BackupTable[]): Promise<() => Promise<void>> {
  const names = covered.map(t => t.pgName);
  const list = sql.join(names.map(name => sql`${name}`), sql`, `);
  const links = await tx.execute<{ child: string; parent: string; child_columns: string[]; parent_columns: string[] }>(sql`
    SELECT child.relname AS child, parent.relname AS parent,
      (SELECT json_agg(a.attname ORDER BY k.n) FROM unnest(c.conkey) WITH ORDINALITY k(num, n)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS child_columns,
      (SELECT json_agg(a.attname ORDER BY k.n) FROM unnest(c.confkey) WITH ORDINALITY k(num, n)
        JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num) AS parent_columns
    FROM pg_constraint c
    JOIN pg_class child ON child.oid = c.conrelid
    JOIN pg_class parent ON parent.oid = c.confrelid
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND parent.relname IN (${list}) AND child.relname NOT IN (${list})
  `);
  const dependents = [...new Set(links.rows.map(link => link.child))];
  for (const child of dependents) {
    await tx.execute(sql.raw(`CREATE TEMP TABLE "restore_keep_${child}" ON COMMIT DROP AS TABLE public."${child}"`));
  }
  // Sequences are restarted explicitly after inserting, so no RESTART IDENTITY
  // here: it would also reset the preserved tables' sequences.
  await tx.execute(sql.raw(`TRUNCATE TABLE ${[...names, ...dependents].map(name => `"${name}"`).join(", ")}`));
  return async () => {
    for (const child of dependents) {
      const parents = links.rows.filter(link => link.child === child).map(link =>
        `EXISTS (SELECT 1 FROM public."${link.parent}" p WHERE ${link.child_columns
          .map((column, i) => `p."${link.parent_columns[i]}" = k."${column}"`).join(" AND ")})`);
      await tx.execute(sql.raw(
        `INSERT INTO public."${child}" SELECT k.* FROM "restore_keep_${child}" k WHERE ${parents.join(" AND ")}`,
      ));
    }
  };
}

export const EXCLUDED = [
  "login sessions", "unreferenced storage objects", "storage cleanup queue",
  "server configuration and secrets", "external URL resources",
  "chat, DM, social and companion attachment files (their records are included)",
  "video files from the tape shelf (their names are included)",
  "push subscriptions and device tokens", "pixel cooldowns, sync codes and live voice state",
];

// No schema repair, cleanup, authentication or session operations here. Every
// required table and referenced byte must be readable or the entire export fails.
export async function exportSiteBackup(write: (chunk: string) => Promise<void>) {
  const counts: Record<string, number> = {};
  let fileCount = 0;
  let fileBytes = 0;
  await db.transaction(async tx => {
    await tx.execute(sql`SET LOCAL lock_timeout = '30s'`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BACKUP_LOCK}, 0)`);
    const tables = await activeTables(tx);
    await tx.execute(sql.raw(`LOCK TABLE ${tables.map(t => `"${t.pgName}"`).join(", ")} IN SHARE MODE`));
    const fileRefs = new Map<string, number>();
    await write(`{"version":2,"exportedAt":${JSON.stringify(new Date().toISOString())},"storageBackend":${JSON.stringify(storageScope().startsWith("local:") ? "local" : "replit")},"tables":{`);
    for (const [index, t] of tables.entries()) {
      if (index) await write(",");
      await write(`${JSON.stringify(t.name)}:[`);
      let rows: any[];
      try {
        rows = await tx.select().from(t.table);
      } catch (error: any) {
        throw new Error(`Cannot back up ${t.name}: ${error?.message || "select failed"}`);
      }
      counts[t.name] = rows.length;
      for (const [rowIndex, row] of rows.entries()) {
        if (t.name === "wiki_assets" || t.name === "hosted_site_files") {
          if (typeof row.objectKey !== "string" || !row.objectKey ||
              !Number.isSafeInteger(row.size) || row.size < 0) throw new Error("Invalid storage reference.");
          if (fileRefs.has(row.objectKey) && fileRefs.get(row.objectKey) !== row.size) throw new Error("Conflicting storage sizes.");
          fileRefs.set(row.objectKey, row.size);
        }
        if (rowIndex) await write(",");
        await write(JSON.stringify(row));
      }
      await write("]");
    }
    await write('},"files":[');
    for (const [key, size] of fileRefs) {
      const file = await readBackupFile(key, size);
      if (fileCount) await write(",");
      await write(JSON.stringify(file));
      fileCount++;
      fileBytes += size;
    }
    await write(`],"complete":true,"excluded":${JSON.stringify(EXCLUDED)}}`);
  }, { isolationLevel: "read committed" });
  return { counts, fileCount, fileBytes };
}
