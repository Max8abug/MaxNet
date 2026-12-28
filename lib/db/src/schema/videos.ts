import { bigint, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// Tapes on the shelf in the TV room (/videos). The files themselves are in the
// upload directory under object_key.
export const videosTable = pgTable("videos", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  objectKey: text("object_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
