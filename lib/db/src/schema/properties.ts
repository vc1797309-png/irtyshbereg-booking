import { integer, pgTable, text } from "drizzle-orm/pg-core";

export type PropertyKind = "day" | "hour";

export const propertiesTable = pgTable("properties", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").$type<PropertyKind>().notNull(),
  capacity: integer("capacity").notNull(),
  weekdayRateRub: integer("weekday_rate_rub").notNull(),
  weekendRateRub: integer("weekend_rate_rub").notNull(),
  cleaningBufferMinutes: integer("cleaning_buffer_minutes").notNull().default(60),
  sessionDurationMinutes: integer("session_duration_minutes").notNull().default(120),
});
