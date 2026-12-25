import { createInsertSchema } from "drizzle-zod";
import { foodCustomersTable } from "./food-customers";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export type FoodOrderStatus =
  | "ordered"
  | "cooking"
  | "ready"
  | "delivering"
  | "completed"
  | "cancelled";

export type FoodPaymentMethod = "cash" | "card-demo" | "online-demo";

export type FoodOrderItem = {
  productId: string;
  title: string;
  quantity: number;
  unitPrice: number;
  modifiers: string[];
};

export const foodOrdersTable = pgTable(
  "food_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderNumber: text("order_number").notNull().unique(),
    customerPhone: text("customer_phone")
      .notNull()
      .references(() => foodCustomersTable.phone),
    customerName: text("customer_name").notNull(),
    deliveryType: text("delivery_type").$type<"delivery" | "pickup">().notNull(),
    districtName: text("district_name").notNull(),
    address: text("address").notNull().default(""),
    pickupPoint: text("pickup_point").notNull().default(""),
    scheduledFor: text("scheduled_for").notNull(),
    items: jsonb("items").$type<FoodOrderItem[]>().notNull(),
    paymentMethod: text("payment_method")
      .$type<FoodPaymentMethod>()
      .notNull(),
    cashChangeFrom: integer("cash_change_from"),
    bonusSpent: integer("bonus_spent").notNull().default(0),
    bonusEarned: integer("bonus_earned").notNull().default(0),
    bonusAwardedAt: timestamp("bonus_awarded_at", { withTimezone: true }),
    totalPrice: integer("total_price").notNull(),
    status: text("status").$type<FoodOrderStatus>().notNull().default("ordered"),
    courierName: text("courier_name").notNull().default("Илья"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("food_orders_status_created_idx").on(table.status, table.createdAt),
    index("food_orders_customer_created_idx").on(
      table.customerPhone,
      table.createdAt,
    ),
  ],
);

export const insertFoodOrderSchema = createInsertSchema(foodOrdersTable);
export type InsertFoodOrder = z.infer<typeof insertFoodOrderSchema>;
export type FoodOrder = typeof foodOrdersTable.$inferSelect;
