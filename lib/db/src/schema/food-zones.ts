import { createInsertSchema } from "drizzle-zod";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const foodZonesTable = pgTable("food_zones", {
  id: text("id").primaryKey(),
  districtName: text("district_name").notNull().unique(),
  minFreeAmount: integer("min_free_amount").notNull(),
  deliveryFee: integer("delivery_fee").notNull(),
  avgMinutes: integer("avg_minutes").notNull(),
});

export const insertFoodZoneSchema = createInsertSchema(foodZonesTable);
export type InsertFoodZone = z.infer<typeof insertFoodZoneSchema>;
export type FoodZone = typeof foodZonesTable.$inferSelect;
