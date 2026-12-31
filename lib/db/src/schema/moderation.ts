import { index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export type FlagReason = { rule: string; match: string };

// What the watcher (api-server/src/lib/moderation-watch.ts) thinks an
// administrator should look at. `body` is a copy, because the original may be
// deleted before anyone looks; it is blanked a month after the review.
export const moderationFlagsTable = pgTable("moderation_flags", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  itemId: integer("item_id").notNull(),
  // Which version of the item this is about, so text that was dismissed is not flagged again.
  version: text("version").notNull(),
  author: text("author").notNull(),
  place: text("place").notNull().default(""),
  // The conversation it was part of, so that can be read even once the post is gone.
  chat: text("chat"),
  body: text("body").notNull().default(""),
  reasons: jsonb("reasons").$type<FlagReason[]>().notNull().default([]),
  severity: integer("severity").notNull(),
  status: text("status").$type<"open" | "dismissed" | "handled" | "removed">().notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"),
}, (table) => [
  uniqueIndex("moderation_flags_item_idx").on(table.source, table.itemId, table.version),
  index("moderation_flags_status_idx").on(table.status, table.id),
]);

// How far through each kind of post the watcher has read.
export const moderationCursorsTable = pgTable("moderation_cursors", {
  source: text("source").primaryKey(),
  lastId: integer("last_id").notNull(),
});
