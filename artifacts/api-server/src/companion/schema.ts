import { pool } from "@workspace/db";

// Additive and transactional: never push/drop/replace the website schema.
// Keep aligned with lib/db/src/schema/companion.ts.
export const companionSchema = `
CREATE TABLE IF NOT EXISTS companion_profiles (
  user_id integer PRIMARY KEY, username text NOT NULL UNIQUE,
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS companion_rooms (
  id text PRIMARY KEY, name text NOT NULL, description text NOT NULL DEFAULT '',
  owner_id integer NOT NULL, owner text NOT NULL,
  avatar_media_key text, avatar_media_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE companion_rooms ADD COLUMN IF NOT EXISTS avatar_media_key text;
ALTER TABLE companion_rooms ADD COLUMN IF NOT EXISTS avatar_media_type text;
CREATE TABLE IF NOT EXISTS companion_channels (
  id text PRIMARY KEY, room_id text NOT NULL REFERENCES companion_rooms(id) ON DELETE CASCADE,
  name text NOT NULL, kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS companion_members (
  room_id text NOT NULL REFERENCES companion_rooms(id) ON DELETE CASCADE,
  user_id integer NOT NULL, username text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (room_id,user_id)
);
CREATE TABLE IF NOT EXISTS companion_room_moderators (
  room_id text NOT NULL, user_id integer NOT NULL, assigned_by integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (room_id,user_id),
  FOREIGN KEY (room_id,user_id) REFERENCES companion_members(room_id,user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS companion_room_mutes (
  room_id text NOT NULL, user_id integer NOT NULL, muted_by integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (room_id,user_id),
  FOREIGN KEY (room_id,user_id) REFERENCES companion_members(room_id,user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS companion_messages (
  id serial PRIMARY KEY, channel_id text NOT NULL REFERENCES companion_channels(id) ON DELETE CASCADE,
  author_id integer NOT NULL, author text NOT NULL, body text NOT NULL,
  media_object_key text, media_type text, media_external_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE companion_messages ADD COLUMN IF NOT EXISTS media_object_key text;
ALTER TABLE companion_messages ADD COLUMN IF NOT EXISTS media_type text;
ALTER TABLE companion_messages ADD COLUMN IF NOT EXISTS media_external_url text;
CREATE INDEX IF NOT EXISTS companion_message_channel_time ON companion_messages(channel_id,id);
CREATE TABLE IF NOT EXISTS companion_invites (
  code text PRIMARY KEY, room_id text NOT NULL REFERENCES companion_rooms(id) ON DELETE CASCADE,
  recipient text, created_by integer NOT NULL, expires_at timestamptz NOT NULL
);
ALTER TABLE companion_invites ADD COLUMN IF NOT EXISTS dm_id integer;
CREATE TABLE IF NOT EXISTS companion_notifications (
  id text NOT NULL, user_id integer NOT NULL, kind text NOT NULL, title text NOT NULL,
  body text NOT NULL, source text NOT NULL, target text NOT NULL, channel text,
  invite_code text, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id,user_id)
);
CREATE TABLE IF NOT EXISTS companion_reads (
  user_id integer NOT NULL, scope text NOT NULL, last_read timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,scope)
);
CREATE TABLE IF NOT EXISTS companion_voice_peers (
  user_id integer PRIMARY KEY, username text NOT NULL,
  room_id text NOT NULL,
  channel_id text NOT NULL,
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS companion_voice_signals (
  id serial PRIMARY KEY, room_id text NOT NULL,
  channel_id text NOT NULL,
  from_user text NOT NULL, to_user text NOT NULL, kind text NOT NULL, payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companion_signal_recipient ON companion_voice_signals(to_user,id);
CREATE TABLE IF NOT EXISTS companion_calls (
  id text PRIMARY KEY, caller_id integer NOT NULL, callee_id integer NOT NULL,
  state text NOT NULL DEFAULT 'ringing', created_at timestamptz NOT NULL DEFAULT now(), answered_at timestamptz
);
CREATE INDEX IF NOT EXISTS companion_call_people ON companion_calls(callee_id,caller_id,created_at);
CREATE TABLE IF NOT EXISTS companion_phones (
  token text PRIMARY KEY, user_id integer NOT NULL, seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companion_phone_owner ON companion_phones(user_id);
-- A call between two people is in no room, so these no longer have to name one.
ALTER TABLE companion_voice_peers DROP CONSTRAINT IF EXISTS companion_voice_peers_room_id_fkey, DROP CONSTRAINT IF EXISTS companion_voice_peers_channel_id_fkey,
  DROP CONSTRAINT IF EXISTS companion_voice_peers_room_id_companion_rooms_id_fk, DROP CONSTRAINT IF EXISTS companion_voice_peers_channel_id_companion_channels_id_fk;
ALTER TABLE companion_voice_signals DROP CONSTRAINT IF EXISTS companion_voice_signals_room_id_fkey, DROP CONSTRAINT IF EXISTS companion_voice_signals_channel_id_fkey,
  DROP CONSTRAINT IF EXISTS companion_voice_signals_room_id_companion_rooms_id_fk, DROP CONSTRAINT IF EXISTS companion_voice_signals_channel_id_companion_channels_id_fk;
`;

export async function ensureCompanionSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(746219083)");
    await client.query(companionSchema);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
