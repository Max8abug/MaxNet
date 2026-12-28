import { index, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// Fireside chat lines and pinned notes in the room behind the smashed monitor.
// Posts are anonymous: never add an account, address or device column here.
export const hiddenPostsTable = pgTable("hidden_posts", {
  id: serial("id").primaryKey(),
  kind: text("kind").$type<"chat" | "pin">().notNull(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [index("hidden_posts_kind_idx").on(table.kind, table.id)]);
