import { pgTable, text, integer, timestamp, serial, primaryKey, foreignKey, jsonb, index } from "drizzle-orm/pg-core";

export const appProfiles = pgTable("companion_profiles", {
  userId: integer("user_id").primaryKey(),
  username: text("username").notNull().unique(),
  lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
});

export const appRooms = pgTable("companion_rooms", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  ownerId: integer("owner_id").notNull(),
  owner: text("owner").notNull(),
  avatarMediaKey: text("avatar_media_key"),
  avatarMediaType: text("avatar_media_type"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appChannels = pgTable("companion_channels", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => appRooms.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appMembers = pgTable("companion_members", {
  roomId: text("room_id").notNull().references(() => appRooms.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull(),
  username: text("username").notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.roomId, t.userId] })]);

export const appRoomModerators = pgTable("companion_room_moderators", {
  roomId: text("room_id").notNull(),
  userId: integer("user_id").notNull(),
  assignedBy: integer("assigned_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.roomId, t.userId] }),
  foreignKey({ columns: [t.roomId, t.userId], foreignColumns: [appMembers.roomId, appMembers.userId] }).onDelete("cascade"),
]);

export const appRoomMutes = pgTable("companion_room_mutes", {
  roomId: text("room_id").notNull(),
  userId: integer("user_id").notNull(),
  mutedBy: integer("muted_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.roomId, t.userId] }),
  foreignKey({ columns: [t.roomId, t.userId], foreignColumns: [appMembers.roomId, appMembers.userId] }).onDelete("cascade"),
]);

export const appMessages = pgTable("companion_messages", {
  id: serial("id").primaryKey(),
  channelId: text("channel_id").notNull().references(() => appChannels.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull(),
  author: text("author").notNull(),
  body: text("body").notNull(),
  mediaObjectKey: text("media_object_key"),
  mediaType: text("media_type"),
  mediaExternalUrl: text("media_external_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("companion_message_channel_time").on(t.channelId, t.id)]);

export const appInvites = pgTable("companion_invites", {
  code: text("code").primaryKey(),
  roomId: text("room_id").notNull().references(() => appRooms.id, { onDelete: "cascade" }),
  recipient: text("recipient"),
  createdBy: integer("created_by").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  dmId: integer("dm_id"), // the direct message that brought it
});

export const appNotifications = pgTable("companion_notifications", {
  id: text("id").notNull(),
  userId: integer("user_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  source: text("source").notNull(),
  target: text("target").notNull(),
  channel: text("channel"),
  inviteCode: text("invite_code"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.id, t.userId] })]);

export const appReads = pgTable("companion_reads", {
  userId: integer("user_id").notNull(),
  scope: text("scope").notNull(),
  lastRead: timestamp("last_read", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.scope] })]);

export const appVoicePeers = pgTable("companion_voice_peers", {
  userId: integer("user_id").primaryKey(),
  username: text("username").notNull(),
  roomId: text("room_id").notNull(),
  channelId: text("channel_id").notNull(),
  lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
});

export const appVoiceSignals = pgTable("companion_voice_signals", {
  id: serial("id").primaryKey(),
  roomId: text("room_id").notNull(),
  channelId: text("channel_id").notNull(),
  fromUser: text("from_user").notNull(),
  toUser: text("to_user").notNull(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("companion_signal_recipient").on(t.toUser, t.id)]);

/** Calls between two people. Their voices use the two tables above, with "call" as the room. */
export const appCalls = pgTable("companion_calls", {
  id: text("id").primaryKey(),
  callerId: integer("caller_id").notNull(),
  calleeId: integer("callee_id").notNull(),
  state: text("state").notNull().default("ringing"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
}, (t) => [index("companion_call_people").on(t.calleeId, t.callerId, t.createdAt)]);

/** Phones with the Android app, and where Google's push service reaches them. */
export const appPhones = pgTable("companion_phones", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("companion_phone_owner").on(t.userId)]);
