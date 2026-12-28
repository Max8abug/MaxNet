import { doublePrecision, integer, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { usersTable } from "./social";

// Notes people leave on the globe. The dots themselves are not stored: they are
// worked out from user_ips. A note keeps its own copy of the place, so it stays
// put when the location data is refreshed. place is "lat,lon".
export const globeNotesTable = pgTable("globe_notes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  place: text("place").notNull(),
  lat: doublePrecision("lat").notNull(),
  lon: doublePrecision("lon").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({ onePerPlace: unique("globe_notes_user_place_key").on(t.userId, t.place) }));
