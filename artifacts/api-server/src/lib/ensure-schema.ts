import { pool } from "@workspace/db";
import { logger } from "./logger";
import { cleanupSchema } from "./storage-mutations";
import { plannerSchema } from "./planner-reminders";
import { renameableUsersSchema } from "./renameable-users";
import { retiredUsernamesSchema } from "./rename-user";
import { personalPlaylistsSchema } from "./personal-playlists";

/**
 * Idempotent production-safe schema bootstrap.
 *
 * Why this exists:
 *   The user deploys by pushing to GitHub and then deploying. There is no
 *   `drizzle-kit push` step in that pipeline, so whenever a schema change
 *   ships in code without a corresponding DB migration, the production
 *   database falls behind and any route that touches the new
 *   table/column 500s with "relation does not exist" or "column does not
 *   exist". Before this bootstrap, that's exactly how /api/news started
 *   failing in prod after the news_posts table was added in code.
 *
 * What it does:
 *   Runs `CREATE TABLE IF NOT EXISTS` for every Drizzle-managed table and
 *   `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for columns that were added
 *   after a table's initial creation. Both forms are no-ops if the
 *   table/column is already there, so the script is safe to run on every
 *   server start, on a fresh DB, or on a stale prod DB.
 *
 * This file is the canonical place to add new tables/columns going
 * forward — keep it in sync with `lib/db/src/schema/social.ts` whenever
 * the schema changes.
 */
export async function ensureSchema(): Promise<void> {
  const sql = `
    CREATE TABLE IF NOT EXISTS users (
      id serial PRIMARY KEY,
      username text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      is_admin boolean NOT NULL DEFAULT false,
      avatar_url text,
      bio text NOT NULL DEFAULT '',
      service_preference text,
      background_url text,
      dark_background_url text,
      background_color text,
      rank text,
      time_zone text,
      cafe_avatar jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS cafe_avatar jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS show_on_globe boolean NOT NULL DEFAULT true;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rank text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS time_zone text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS service_preference text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS display_theme text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamp;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_hash text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_expires_at timestamp;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notification_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS background_url text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS dark_background_url text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS background_color text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen timestamp NOT NULL DEFAULT now();

    CREATE TABLE IF NOT EXISTS maxos_sync_codes (
      code_hash text PRIMARY KEY,
      state_hash text NOT NULL,
      payload jsonb NOT NULL,
      expires_at timestamp NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS maxos_sync_codes_expires_at_idx ON maxos_sync_codes(expires_at);

    -- NOTE: VAPID columns for site_settings are added further below, AFTER
    -- the CREATE TABLE IF NOT EXISTS site_settings statement. Adding them
    -- here would crash with relation site_settings does not exist on a
    -- fresh DB because this bootstrap runs as a single transaction and the
    -- table does not exist at this point.

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id serial PRIMARY KEY,
      username text NOT NULL,
      endpoint text NOT NULL UNIQUE,
      p256dh text NOT NULL,
      auth text NOT NULL,
      user_agent text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_username_idx ON push_subscriptions (username);

    CREATE TABLE IF NOT EXISTS drawings (
      id serial PRIMARY KEY,
      author text NOT NULL DEFAULT 'anon',
      data_url text NOT NULL,
      votes jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE drawings ADD COLUMN IF NOT EXISTS author text NOT NULL DEFAULT 'anon';
    ALTER TABLE drawings ADD COLUMN IF NOT EXISTS data_url text NOT NULL DEFAULT '';
    ALTER TABLE drawings ADD COLUMN IF NOT EXISTS votes jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE drawings ADD COLUMN IF NOT EXISTS created_at timestamp NOT NULL DEFAULT now();

    CREATE TABLE IF NOT EXISTS chat_messages (
      id serial PRIMARY KEY,
      author text NOT NULL DEFAULT 'anon',
      room text NOT NULL DEFAULT 'lobby',
      body text NOT NULL,
      image_url text,
      video_url text,
      image_object_key text,
      video_object_key text,
      reply_to integer,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS room text NOT NULL DEFAULT 'lobby';
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS image_url text;
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS video_url text;
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS image_object_key text;
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS video_object_key text;
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reply_to integer;
    CREATE INDEX IF NOT EXISTS chat_messages_room_id_idx ON chat_messages (room, id);

    CREATE TABLE IF NOT EXISTS visit_counter (
      id serial PRIMARY KEY,
      count integer NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS ranks (
      id serial PRIMARY KEY,
      name text NOT NULL UNIQUE,
      color text NOT NULL DEFAULT '#888888',
      permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
      tier integer NOT NULL DEFAULT 1,
      site_storage_limit_bytes bigint NOT NULL DEFAULT 1073741824,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE ranks ADD COLUMN IF NOT EXISTS site_storage_limit_bytes bigint NOT NULL DEFAULT 1073741824;

    CREATE TABLE IF NOT EXISTS tracks (
      id serial PRIMARY KEY,
      uploader text NOT NULL,
      title text NOT NULL,
      data_url text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS music_playlists (
      id serial PRIMARY KEY,
      name text NOT NULL,
      created_by text NOT NULL,
      track_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE music_playlists ADD COLUMN IF NOT EXISTS track_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS polls (
      id serial PRIMARY KEY,
      question text NOT NULL,
      creator text NOT NULL,
      options jsonb NOT NULL DEFAULT '[]'::jsonb,
      votes jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS dms (
      id serial PRIMARY KEY,
      from_user text NOT NULL,
      to_user text NOT NULL,
      group_id integer,
      body text NOT NULL DEFAULT '',
      image_url text,
      video_url text,
      image_object_key text,
      video_object_key text,
      read_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS group_id integer;
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS image_url text;
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS video_url text;
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS image_object_key text;
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS video_object_key text;
    ALTER TABLE dms ADD COLUMN IF NOT EXISTS read_at timestamp;

    CREATE TABLE IF NOT EXISTS dm_groups (
      id serial PRIMARY KEY,
      name text NOT NULL,
      created_by text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS dm_group_members (
      id serial PRIMARY KEY,
      group_id integer NOT NULL,
      username text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS dm_group_members_group_idx ON dm_group_members (group_id);
    CREATE INDEX IF NOT EXISTS dm_group_members_username_idx ON dm_group_members (username);

    CREATE TABLE IF NOT EXISTS dm_reports (
      id serial PRIMARY KEY,
      message_id integer NOT NULL,
      reporter text NOT NULL,
      reason text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'open',
      created_at timestamp NOT NULL DEFAULT now(),
      reviewed_at timestamp
    );

    CREATE TABLE IF NOT EXISTS chess_lobbies (
      id serial PRIMARY KEY,
      name text NOT NULL,
      host_user text NOT NULL,
      white_user text,
      black_user text,
      fen text NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves jsonb NOT NULL DEFAULT '[]'::jsonb,
      status text NOT NULL DEFAULT 'waiting',
      winner text,
      chat jsonb NOT NULL DEFAULT '[]'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS user_pages (
      username text PRIMARY KEY,
      data_url text NOT NULL,
      elements jsonb NOT NULL DEFAULT '[]'::jsonb,
      votes jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE user_pages ADD COLUMN IF NOT EXISTS elements jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE user_pages ADD COLUMN IF NOT EXISTS votes jsonb NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS social_posts (
      id serial PRIMARY KEY,
      author text NOT NULL,
      body text NOT NULL DEFAULT '',
      media_object_key text,
      external_media_url text,
      media_type text,
      source_page_username text UNIQUE,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS external_media_url text;
    CREATE INDEX IF NOT EXISTS social_posts_author_created_idx ON social_posts (author, created_at);
    CREATE TABLE IF NOT EXISTS network_bot_photos (
      source_url text PRIMARY KEY,
      source_uploaded_at timestamptz,
      first_seen_at timestamptz NOT NULL DEFAULT now(),
      posted_at timestamptz,
      scheduled_at timestamptz,
      is_new boolean NOT NULL DEFAULT false
    );
    ALTER TABLE network_bot_photos ADD COLUMN IF NOT EXISTS is_new boolean NOT NULL DEFAULT false;
    ALTER TABLE network_bot_photos ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
    CREATE TABLE IF NOT EXISTS network_bot_schedule (
      id smallint PRIMARY KEY CHECK (id = 1),
      initialized_at timestamptz NOT NULL,
      last_new_photo_at timestamptz NOT NULL,
      rollout_ends_at timestamptz NOT NULL,
      next_random_post_at timestamptz NOT NULL,
      backlog_day date NOT NULL DEFAULT CURRENT_DATE,
      backlog_daily_target integer NOT NULL DEFAULT 4,
      backlog_posted_today integer NOT NULL DEFAULT 0
    );
    ALTER TABLE network_bot_schedule ADD COLUMN IF NOT EXISTS backlog_day date NOT NULL DEFAULT CURRENT_DATE;
    ALTER TABLE network_bot_schedule ADD COLUMN IF NOT EXISTS backlog_daily_target integer NOT NULL DEFAULT 4;
    ALTER TABLE network_bot_schedule ADD COLUMN IF NOT EXISTS backlog_posted_today integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS social_follows (
      id serial PRIMARY KEY,
      follower text NOT NULL,
      following text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT social_follows_pair_unique UNIQUE (follower, following)
    );
    CREATE TABLE IF NOT EXISTS social_post_likes (
      id serial PRIMARY KEY,
      post_id integer NOT NULL,
      username text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT social_post_likes_pair_unique UNIQUE (post_id, username)
    );
    CREATE TABLE IF NOT EXISTS social_post_comments (
      id serial PRIMARY KEY,
      post_id integer NOT NULL,
      parent_comment_id integer,
      author text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE social_post_comments ADD COLUMN IF NOT EXISTS parent_comment_id integer;
    CREATE INDEX IF NOT EXISTS social_post_comments_post_created_idx ON social_post_comments (post_id, created_at);
    CREATE TABLE IF NOT EXISTS social_comment_likes (
      id serial PRIMARY KEY,
      comment_id integer NOT NULL,
      username text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT social_comment_likes_pair_unique UNIQUE (comment_id, username)
    );
    CREATE TABLE IF NOT EXISTS social_comment_reposts (
      id serial PRIMARY KEY,
      comment_id integer NOT NULL,
      username text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT social_comment_reposts_pair_unique UNIQUE (comment_id, username)
    );
    CREATE TABLE IF NOT EXISTS social_post_reposts (
      id serial PRIMARY KEY,
      post_id integer NOT NULL,
      username text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT social_post_reposts_pair_unique UNIQUE (post_id, username)
    );
    CREATE TABLE IF NOT EXISTS social_notifications (
      id serial PRIMARY KEY,
      username text NOT NULL,
      actor text NOT NULL,
      post_id integer,
      kind text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      read_at timestamp
    );
    CREATE INDEX IF NOT EXISTS social_notifications_user_created_idx ON social_notifications (username, created_at);
    CREATE TABLE IF NOT EXISTS network_news (
      id serial PRIMARY KEY,
      author text NOT NULL,
      title text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS network_news_created_idx ON network_news (created_at);

    CREATE TABLE IF NOT EXISTS wiki_pages (
      slug text PRIMARY KEY,
      title text NOT NULL,
      content text NOT NULL DEFAULT '',
      created_by text NOT NULL,
      updated_by text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS wiki_assets (
      id serial PRIMARY KEY,
      page_slug text NOT NULL,
      object_key text NOT NULL,
      file_name text NOT NULL,
      content_type text NOT NULL,
      size integer NOT NULL,
      uploaded_by text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS wiki_assets_page_idx ON wiki_assets (page_slug);

    CREATE TABLE IF NOT EXISTS hosted_sites (
      username text PRIMARY KEY,
      active boolean NOT NULL DEFAULT false,
      entry_path text NOT NULL DEFAULT 'index.html',
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS hosted_site_files (
      id serial PRIMARY KEY,
      username text NOT NULL,
      path text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      size integer NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT hosted_site_files_username_path_unique UNIQUE (username, path)
    );
    CREATE INDEX IF NOT EXISTS hosted_site_files_username_idx ON hosted_site_files (username);

    CREATE TABLE IF NOT EXISTS expo_push_tokens (
      id serial PRIMARY KEY,
      username text NOT NULL,
      token text NOT NULL UNIQUE,
      platform text NOT NULL DEFAULT 'ios',
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS expo_push_tokens_username_idx ON expo_push_tokens (username);

    CREATE TABLE IF NOT EXISTS cafe_presence (
      username text PRIMARY KEY,
      x integer NOT NULL DEFAULT 200,
      y integer NOT NULL DEFAULT 200,
      avatar jsonb NOT NULL DEFAULT '{}'::jsonb,
      last_seen timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE cafe_presence ADD COLUMN IF NOT EXISTS avatar jsonb NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS cafe_chat (
      id serial PRIMARY KEY,
      author text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS cafe_settings (
      id serial PRIMARY KEY,
      theme text NOT NULL DEFAULT 'cafe'
    );

    CREATE TABLE IF NOT EXISTS cafe_rooms (
      id serial PRIMARY KEY,
      slug text NOT NULL UNIQUE,
      name text NOT NULL,
      background_data_url text NOT NULL,
      floor_color text NOT NULL DEFAULT '#444444',
      created_by text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS cafe_objects (
      id serial PRIMARY KEY,
      room text NOT NULL,
      name text NOT NULL,
      x integer NOT NULL,
      y integer NOT NULL,
      width integer NOT NULL DEFAULT 48,
      height integer NOT NULL DEFAULT 48,
      emoji text,
      drawing_data_url text,
      action_type text NOT NULL,
      action_value text NOT NULL,
      created_by text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS guestbook_entries (
      id serial PRIMARY KEY,
      author text NOT NULL DEFAULT 'anon',
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS hidden_posts (
      id serial PRIMARY KEY,
      kind text NOT NULL,
      name text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS hidden_posts_kind_idx ON hidden_posts (kind, id);

    CREATE TABLE IF NOT EXISTS videos (
      id serial PRIMARY KEY,
      name text NOT NULL,
      object_key text NOT NULL UNIQUE,
      content_type text NOT NULL,
      size_bytes bigint NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS globe_notes (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      place text NOT NULL,
      lat double precision NOT NULL,
      lon double precision NOT NULL,
      city text NOT NULL,
      country text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT globe_notes_user_place_key UNIQUE (user_id, place)
    );

    CREATE TABLE IF NOT EXISTS moderation_flags (
      id serial PRIMARY KEY,
      source text NOT NULL,
      item_id integer NOT NULL,
      version text NOT NULL,
      author text NOT NULL,
      place text NOT NULL DEFAULT '',
      chat text,
      body text NOT NULL DEFAULT '',
      reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
      severity integer NOT NULL,
      status text NOT NULL DEFAULT 'open',
      created_at timestamp NOT NULL DEFAULT now(),
      reviewed_at timestamp,
      reviewed_by text
    );
    CREATE UNIQUE INDEX IF NOT EXISTS moderation_flags_item_idx ON moderation_flags (source, item_id, version);
    CREATE INDEX IF NOT EXISTS moderation_flags_status_idx ON moderation_flags (status, id);
    CREATE TABLE IF NOT EXISTS moderation_cursors (
      source text PRIMARY KEY,
      last_id integer NOT NULL
    );

    CREATE TABLE IF NOT EXISTS photos (
      id serial PRIMARY KEY,
      caption text NOT NULL DEFAULT '',
      data_url text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS banned_users (
      id serial PRIMARY KEY,
      username text NOT NULL UNIQUE,
      banned_by text NOT NULL,
      reason text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS user_ips (
      id serial PRIMARY KEY,
      username text NOT NULL,
      ip text NOT NULL,
      first_seen timestamp NOT NULL DEFAULT now(),
      last_seen timestamp NOT NULL DEFAULT now(),
      hits integer NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS user_ips_username_idx ON user_ips (username);
    CREATE INDEX IF NOT EXISTS user_ips_ip_idx ON user_ips (ip);

    CREATE TABLE IF NOT EXISTS ip_bans (
      id serial PRIMARY KEY,
      ip text NOT NULL UNIQUE,
      banned_by text NOT NULL DEFAULT 'admin',
      reason text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS device_tokens (
      id serial PRIMARY KEY,
      token_hash text NOT NULL UNIQUE,
      status text NOT NULL DEFAULT 'active',
      reason text NOT NULL DEFAULT '',
      flagged_by text,
      first_seen timestamp NOT NULL DEFAULT now(),
      last_seen timestamp NOT NULL DEFAULT now(),
      reviewed_at timestamp,
      reviewed_by text
    );
    CREATE INDEX IF NOT EXISTS device_tokens_status_idx ON device_tokens (status);

    CREATE TABLE IF NOT EXISTS device_associations (
      id serial PRIMARY KEY,
      device_token_id integer NOT NULL,
      user_id integer NOT NULL,
      username text NOT NULL,
      first_seen timestamp NOT NULL DEFAULT now(),
      last_seen timestamp NOT NULL DEFAULT now(),
      CONSTRAINT device_associations_device_user_unique UNIQUE (device_token_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS device_associations_device_idx ON device_associations (device_token_id);
    CREATE INDEX IF NOT EXISTS device_associations_user_idx ON device_associations (user_id);

    CREATE TABLE IF NOT EXISTS device_appeals (
      id serial PRIMARY KEY,
      device_token_id integer NOT NULL,
      user_id integer NOT NULL,
      username text NOT NULL,
      message text NOT NULL,
      status text NOT NULL DEFAULT 'open',
      admin_response text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      reviewed_at timestamp,
      reviewed_by text
    );
    CREATE INDEX IF NOT EXISTS device_appeals_device_idx ON device_appeals (device_token_id);
    CREATE INDEX IF NOT EXISTS device_appeals_status_idx ON device_appeals (status);
    CREATE INDEX IF NOT EXISTS device_appeals_user_idx ON device_appeals (user_id);

    CREATE TABLE IF NOT EXISTS news_posts (
      id serial PRIMARY KEY,
      author text NOT NULL,
      title text NOT NULL DEFAULT '',
      body text NOT NULL DEFAULT '',
      images jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE news_posts ADD COLUMN IF NOT EXISTS images jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE news_posts ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();
    ALTER TABLE news_posts ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';
    ALTER TABLE news_posts ADD COLUMN IF NOT EXISTS body text NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS news_comments (
      id serial PRIMARY KEY,
      news_post_id integer NOT NULL,
      author text NOT NULL,
      body text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS news_comments_post_idx ON news_comments (news_post_id);

    CREATE TABLE IF NOT EXISTS site_settings (
      id serial PRIMARY KEY,
      logo_data_url text NOT NULL DEFAULT '',
      network_icon_data_url text NOT NULL DEFAULT '',
      dark_logo_data_url text NOT NULL DEFAULT '',
      background_data_url text NOT NULL DEFAULT '',
      dark_background_data_url text NOT NULL DEFAULT '',
      mobile_background_data_url text NOT NULL DEFAULT '',
      mobile_dark_background_data_url text NOT NULL DEFAULT '',
      chat_cooldown_enabled boolean NOT NULL DEFAULT true,
      site_name text NOT NULL DEFAULT 'Portfolio 98',
       custom_buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
       username_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
       chat_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
       forum_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
      game_port_icons jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS dark_logo_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS network_icon_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS network_bot_bio text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS network_bot_avatar_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS background_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS dark_background_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS mobile_background_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS mobile_dark_background_data_url text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS chat_cooldown_enabled boolean NOT NULL DEFAULT true;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS site_name text NOT NULL DEFAULT 'Portfolio 98';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS custom_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS archived_features jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS game_port_approvals jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS game_port_icons jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS username_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS chat_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS forum_blocked_phrases jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS vapid_public_key text NOT NULL DEFAULT '';
    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS vapid_private_key text NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS chat_audit_log (
      id serial PRIMARY KEY,
      area text NOT NULL DEFAULT 'chat',
      action text NOT NULL,
      actor text NOT NULL,
      target text NOT NULL DEFAULT '',
      body text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE chat_audit_log ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT 'chat';

    CREATE TABLE IF NOT EXISTS chat_mutes (
      id serial PRIMARY KEY,
      username text NOT NULL UNIQUE,
      muted_by text NOT NULL,
      reason text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS forum_threads (
      id serial PRIMARY KEY,
      title text NOT NULL,
      author text NOT NULL,
      password_hash text,
      pinned boolean NOT NULL DEFAULT false,
      last_activity_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE forum_threads ADD COLUMN IF NOT EXISTS password_hash text;
    ALTER TABLE forum_threads ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
    ALTER TABLE forum_threads ADD COLUMN IF NOT EXISTS last_activity_at timestamp NOT NULL DEFAULT now();

    CREATE TABLE IF NOT EXISTS forum_posts (
      id serial PRIMARY KEY,
      thread_id integer NOT NULL,
      author text NOT NULL,
      body text NOT NULL,
      image_url text,
      created_at timestamp NOT NULL DEFAULT now()
    );
    ALTER TABLE forum_posts ADD COLUMN IF NOT EXISTS image_url text;
    CREATE INDEX IF NOT EXISTS forum_posts_thread_id_idx ON forum_posts (thread_id);
    -- Existing threads predate last_activity_at. Rebuild it from their real
    -- posts so activity sorting does not treat every legacy thread as equally
    -- new after the column is first added.
    UPDATE forum_threads AS t
    SET last_activity_at = COALESCE(
      (SELECT MAX(p.created_at) FROM forum_posts AS p WHERE p.thread_id = t.id),
      t.created_at
    );

    CREATE TABLE IF NOT EXISTS youtube_sync (
      id serial PRIMARY KEY,
      video_id text NOT NULL DEFAULT '',
      started_at timestamp NOT NULL DEFAULT now(),
      set_by text NOT NULL DEFAULT '',
      queue jsonb NOT NULL DEFAULT '[]'::jsonb,
      skip_votes jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    ALTER TABLE youtube_sync ADD COLUMN IF NOT EXISTS queue jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE youtube_sync ADD COLUMN IF NOT EXISTS skip_votes jsonb NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS blackjack_tables (
      id serial PRIMARY KEY,
      name text NOT NULL DEFAULT 'Table 1',
      state jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS pixel_board_pixels (
      x integer NOT NULL,
      y integer NOT NULL,
      color varchar(7) NOT NULL,
      username text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now(),
      PRIMARY KEY (x, y)
    );
    CREATE INDEX IF NOT EXISTS pixel_board_pixels_updated_at_idx ON pixel_board_pixels (updated_at);
    CREATE TABLE IF NOT EXISTS pixel_board_cooldowns (
      username text PRIMARY KEY,
      last_placed_at timestamp NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flappy_players (
      username text PRIMARY KEY,
      y integer NOT NULL DEFAULT 0,
      score integer NOT NULL DEFAULT 0,
      alive boolean NOT NULL DEFAULT true,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS flappy_scores (
      id serial PRIMARY KEY,
      username text NOT NULL,
      score integer NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    -- express-session store table used by connect-pg-simple. Historically
    -- we relied on connect-pg-simple's own \`createTableIfMissing\` to
    -- bootstrap this, but esbuild does not bundle the library's
    -- \`table.sql\` template into our dist output, so the runtime fallback
    -- crashes with ENOENT and the session table is never created. The
    -- visible symptom was that login appeared to succeed but every
    -- subsequent auth-required request (submit a drawing, post in chat,
    -- etc.) came back as 401 "Login required" because the session row was
    -- never persisted. Creating the table here — using the canonical
    -- connect-pg-simple shape — closes that gap on every startup.
    CREATE TABLE IF NOT EXISTS "session" (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" jsonb NOT NULL,
      "expire" timestamp(6) NOT NULL,
      CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
    );
    CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
  `;

  const client = await pool.connect();
  try {
    // One big multi-statement query inside a transaction so that a
    // partial failure leaves the DB unchanged. `IF NOT EXISTS` makes
    // every individual statement a no-op when the object already exists,
    // so the transaction is normally a near-instant batch of cheap
    // metadata reads.
    await client.query("BEGIN");
    await client.query(sql);
    await client.query(cleanupSchema);
    await client.query(plannerSchema);
    await client.query(personalPlaylistsSchema);
    await client.query(renameableUsersSchema);
    await client.query(retiredUsernamesSchema);
    await client.query("COMMIT");
    logger.info("Database schema bootstrap complete");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    // We log and rethrow — if bootstrap fails, the server should NOT come
    // up serving traffic against an unknown DB shape. Crashing here turns
    // a silent prod-data-corruption scenario into a loud deploy failure.
    logger.error({ err }, "Database schema bootstrap failed");
    throw err;
  } finally {
    client.release();
  }
}
