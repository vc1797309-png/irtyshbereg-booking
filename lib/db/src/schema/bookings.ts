import { boolean, date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

export type BookingKind = "day" | "hour";
export type BookingStatus =
  | "pending_payment"
  | "paid"
  | "checked_in"
  | "cleaning"
  | "cancelled";
export type BookingDeposit = "not_received" | "received" | "returned";
export type BookingSource = "guest" | "phone" | "demo";

export const bookingsTable = pgTable(
  "bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    bookingNumber: text("booking_number").notNull().unique(),
    propertyId: text("property_id").notNull().references(() => propertiesTable.id),
    kind: text("kind").$type<BookingKind>().notNull(),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    slot: text("slot"),
    guestCount: integer("guest_count").notNull(),
    guestName: text("guest_name").notNull(),
    guestPhone: text("guest_phone").notNull(),
    guestEmail: text("guest_email"),
    telegramUsername: text("telegram_username"),
    payerType: text("payer_type").$type<"individual" | "business">().notNull().default("individual"),
    companyInn: text("company_inn"),
    companyName: text("company_name"),
    companyKpp: text("company_kpp"),
    companyOgrn: text("company_ogrn"),
    companyAddress: text("company_address"),
    companyDataDemo: boolean("company_data_demo").notNull().default(false),
    status: text("status").$type<BookingStatus>().notNull(),
    totalRub: integer("total_rub").notNull(),
    prepaymentRub: integer("prepayment_rub").notNull(),
    deposit: text("deposit").$type<BookingDeposit>().notNull().default("not_received"),
    addonIds: text("addon_ids").array().notNull().default([]),
    source: text("source").$type<BookingSource>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("bookings_property_start_idx").on(table.propertyId, table.startAt),
    index("bookings_expiration_idx").on(table.status, table.expiresAt),
  ],
);
