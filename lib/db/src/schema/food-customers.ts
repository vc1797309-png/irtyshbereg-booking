import { createInsertSchema } from "drizzle-zod";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const foodCustomersTable = pgTable("food_customers", {
  phone: text("phone").primaryKey(),
  name: text("name").notNull(),
  bonusBalance: integer("bonus_balance").notNull().default(250),
  ordersCount: integer("orders_count").notNull().default(0),
  lastAddress: text("last_address").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertFoodCustomerSchema = createInsertSchema(foodCustomersTable);
export type InsertFoodCustomer = z.infer<typeof insertFoodCustomerSchema>;
export type FoodCustomer = typeof foodCustomersTable.$inferSelect;
