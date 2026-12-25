import { createInsertSchema } from "drizzle-zod";
import { boolean, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export type FoodCategory =
  | "Пицца"
  | "Выпечка"
  | "Гриль"
  | "Свой магазин"
  | "Напитки";

export type FoodIngredient = {
  name: string;
  amount: number;
  unit: string;
};

export const foodProductsTable = pgTable("food_products", {
  id: text("id").primaryKey(),
  category: text("category").$type<FoodCategory>().notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  weightGrams: integer("weight_grams").notNull(),
  basePrice: integer("base_price").notNull(),
  modifiers: text("modifiers").array().notNull().default([]),
  modifierPrices: jsonb("modifier_prices")
    .$type<Record<string, number>>()
    .notNull()
    .default({}),
  inStock: boolean("in_stock").notNull().default(true),
  ingredients: jsonb("ingredients")
    .$type<FoodIngredient[]>()
    .notNull()
    .default([]),
});

export const insertFoodProductSchema = createInsertSchema(foodProductsTable);
export type InsertFoodProduct = z.infer<typeof insertFoodProductSchema>;
export type FoodProduct = typeof foodProductsTable.$inferSelect;
