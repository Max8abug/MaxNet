import assert from "node:assert/strict";
import * as schema from "@workspace/db";
import { pool } from "@workspace/db";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { CORE_TABLES, COMPANION_TABLES, EXCLUDED_TABLES, GENERATIONS, TABLES } from "../src/lib/site-backup";

const FILE_TABLES = ["wiki_pages", "wiki_assets", "hosted_sites", "hosted_site_files"];
const rowCount = async (table: string) =>
  Number((await pool.query(`SELECT count(*) AS n FROM "${table}"`)).rows[0].n);

// Startup must create every table the code uses, and every table must be backed
// up in full or excluded on purpose.
export async function checkSchemaCoverage() {
  const declared = Object.values(schema).filter(value => value instanceof PgTable).map(table => getTableConfig(table as PgTable));
  const live = new Map<string, string[]>();
  for (const row of (await pool.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'")).rows) {
    live.set(row.table_name, [...(live.get(row.table_name) ?? []), row.column_name]);
  }
  const backedUp = new Set(TABLES.map(t => t.name));
  for (const table of declared) {
    assert(live.has(table.name), `startup does not create ${table.name}`);
    assert(backedUp.has(table.name) !== EXCLUDED_TABLES.includes(table.name),
      `${table.name} must be either backed up or listed in EXCLUDED_TABLES`);
    assert.deepEqual([...live.get(table.name)!].sort(), table.columns.map(c => c.name).sort(), `columns of ${table.name}`);
  }
  console.log(`PASS: startup creates all ${declared.length} declared tables; each is backed up or deliberately excluded`);
}

// At least one row in every table added after the original version 2 format.
export async function seedLaterTables(admin: string) {
  const later = TABLES.filter(t => !CORE_TABLES.includes(t));
  await pool.query("INSERT INTO companion_rooms (id, name, owner_id, owner, avatar_media_key) VALUES ('room', 'Room', 1, $1, 'avatar')", [admin]);
  await pool.query("INSERT INTO companion_channels (id, room_id, name, kind) VALUES ('channel', 'room', 'general', 'text')");
  await pool.query("INSERT INTO companion_members (room_id, user_id, username) VALUES ('room', 1, $1)", [admin]);
  await pool.query("INSERT INTO companion_room_moderators (room_id, user_id, assigned_by) VALUES ('room', 1, 1)");
  await pool.query("INSERT INTO companion_room_mutes (room_id, user_id, muted_by) VALUES ('room', 1, 1)");
  await pool.query("INSERT INTO companion_messages (channel_id, author_id, author, body) VALUES ('channel', 1, $1, 'hello')", [admin]);
  await pool.query("INSERT INTO companion_invites (code, room_id, created_by, expires_at) VALUES ('code', 'room', 1, now())");
  await pool.query("INSERT INTO companion_voice_peers (user_id, username, room_id, channel_id) VALUES (1, $1, 'room', 'channel')", [admin]);
  await pool.query("INSERT INTO planner_entries (username, kind, title, day, remind_at) VALUES ($1, 'note', 'Plan', '2026-01-02', now())", [admin]);
  await pool.query(`INSERT INTO personal_youtube_playlists (username, name, tracks) VALUES ($1, 'Mix', '[{"id":"a","videoId":"b","title":"c"}]')`, [admin]);
  for (const t of later) {
    if (await rowCount(t.name)) continue;
    // Fill only the required columns; the values just have to survive a round trip.
    const columns = getTableConfig(t.table).columns.filter(c => c.notNull && !c.hasDefault);
    const values = columns.map(c => c.dataType === "number" ? 1 : c.dataType === "date" ? new Date() : c.dataType === "json" ? "{}" : "value");
    await pool.query(`INSERT INTO "${t.name}" (${columns.map(c => `"${c.name}"`)}) VALUES (${columns.map((_, i) => `$${i + 1}`)})`, values);
  }
  for (const t of later) assert(await rowCount(t.name), `no fixture row in ${t.name}`);
}

// Backups made before the later tables existed must restore without erasing them.
export async function checkOlderBackups(admin: string, payload: any, request: (route: string, body?: any, status?: number) => Promise<any>, prepare: (payload: any) => Promise<string>) {
  const later = TABLES.filter(t => !CORE_TABLES.includes(t)).map(t => t.name);
  const pick = (names: string[]) => Object.fromEntries(names.map(name => [name, payload.tables[name]]));
  const counts = (tables: any) => Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, (rows as any[]).length]));
  const upload = async (sessionId: string, tables: any) => {
    for (const [table, rows] of Object.entries(tables)) {
      if ((rows as any[]).length) await request("/admin/import/rows", { sessionId, table, rows });
    }
  };
  const addStranger = async () => {
    await pool.query("INSERT INTO users (username, password_hash) VALUES ('stranger', 'x')");
    await pool.query("INSERT INTO planner_entries (username, kind, title, day) VALUES ('stranger', 'note', 'Gone', '2026-01-02')");
  };
  const before = Object.fromEntries(await Promise.all(later.map(async name => [name, await rowCount(name)])));
  const check = async (label: string) => {
    assert.equal(await rowCount("users"), payload.tables.users.length, label);
    for (const name of later) assert.equal(await rowCount(name), before[name], `${label}: ${name} preserved`);
    // The next planner ID must not collide with a preserved row.
    await pool.query("INSERT INTO planner_entries (username, kind, title, day) VALUES ($1, 'note', 'Probe', '2026-01-02')", [admin]);
    await pool.query("DELETE FROM planner_entries WHERE title = 'Probe'");
  };

  const core = pick(CORE_TABLES.map(t => t.name));
  await addStranger();
  const v2 = await request("/admin/import/begin", { confirm: true, version: 2, fileSessionId: await prepare(payload), tableCounts: counts(core) });
  await upload(v2.sessionId, core);
  await request("/admin/import/commit", { sessionId: v2.sessionId });
  await check("older version 2");

  // From an installation that does not host the companion.
  const site = pick(TABLES.filter(t => !COMPANION_TABLES.includes(t)).map(t => t.name));
  const siteOnly = await request("/admin/import/begin", { confirm: true, version: 2, fileSessionId: await prepare(payload), tableCounts: counts(site) });
  await upload(siteOnly.sessionId, site);
  await request("/admin/import/commit", { sessionId: siteOnly.sessionId });
  await check("version 2 without companion");

  // From before retired usernames, then before the hidden room, then before videos, then before the globe, with and without the companion.
  for (const [index, generation] of GENERATIONS.slice(1, 9).entries()) {
    const older = pick(generation.map(t => t.name));
    assert(!older.globe_notes);
    assert.equal(!older.videos, index < 6);
    assert.equal(!older.hidden_posts, index < 4);
    assert.equal(!older.retired_usernames, index < 2);
    const begun = await request("/admin/import/begin", { confirm: true, version: 2, fileSessionId: await prepare(payload), tableCounts: counts(older) });
    await upload(begun.sessionId, older);
    await request("/admin/import/commit", { sessionId: begun.sessionId });
    await check(`version 2 without ${["retired usernames", "the hidden room", "videos", "the globe"][index >> 1]}`);
  }

  const { users: _users, ...truncated } = counts(core);
  await request("/admin/import/begin", { confirm: true, version: 2, fileSessionId: await prepare(payload), tableCounts: truncated }, 400);

  const legacy = pick(CORE_TABLES.map(t => t.name).filter(name => !FILE_TABLES.includes(name)));
  await addStranger();
  const v1 = await request("/admin/import/begin", { confirm: true, version: 1 });
  assert.equal(await rowCount("users"), payload.tables.users.length + 1, "legacy staging leaves live rows alone");
  await upload(v1.sessionId, legacy);
  await request("/admin/import/commit", { sessionId: v1.sessionId });
  await check("legacy version 1");
  assert(await rowCount("wiki_pages"));

  await addStranger();
  await request("/admin/import", { confirm: true, tables: legacy });
  await check("legacy single request");
  console.log("PASS: older version 2, companion-less, and legacy backups restore atomically and keep tables they do not contain");
}
