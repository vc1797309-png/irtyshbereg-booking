import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, lte, lt, ne, sql } from "drizzle-orm";
import {
  bookingsTable,
  databaseConfigured,
  db,
  propertiesTable,
  type BookingDeposit,
  type BookingSource,
  type BookingStatus,
} from "@workspace/db";
import { CreateBookingBody } from "@workspace/api-zod";

type ParsedBookingInput = ReturnType<typeof CreateBookingBody.parse>;
type Database = NonNullable<typeof db>;

export class ReservationError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ReservationError";
  }
}

const seedProperties = [
  {
    id: "aframe",
    name: "A-Frame Сосновый бор",
    kind: "day" as const,
    capacity: 4,
    weekdayRateRub: 6800,
    weekendRateRub: 8200,
    cleaningBufferMinutes: 180,
    sessionDurationMinutes: 120,
  },
  {
    id: "log",
    name: "Сруб у Иртыша",
    kind: "day" as const,
    capacity: 6,
    weekdayRateRub: 9200,
    weekendRateRub: 10800,
    cleaningBufferMinutes: 180,
    sessionDurationMinutes: 120,
  },
  {
    id: "cedar",
    name: "Кедровая баня с чаном",
    kind: "hour" as const,
    capacity: 6,
    weekdayRateRub: 3200,
    weekendRateRub: 3900,
    cleaningBufferMinutes: 60,
    sessionDurationMinutes: 120,
  },
  {
    id: "panorama",
    name: "Панорамная баня Люкс",
    kind: "hour" as const,
    capacity: 8,
    weekdayRateRub: 4600,
    weekendRateRub: 5400,
    cleaningBufferMinutes: 60,
    sessionDurationMinutes: 120,
  },
];

const addonPrices = new Map([
  ["tub", 3500],
  ["broom", 450],
  ["coal", 600],
]);
const allowedBathStartTimes = new Set(["09:00", "12:00", "15:00", "18:00"]);

function requireDatabase(): Database {
  if (!databaseConfigured || !db) {
    throw new ReservationError("База данных сейчас не настроена.", 503);
  }
  return db;
}

export async function ensureProperties(): Promise<void> {
  const database = requireDatabase();
  await database.insert(propertiesTable).values(seedProperties).onConflictDoNothing();
}

export function toApiProperty(property: typeof propertiesTable.$inferSelect) {
  return {
    id: property.id,
    name: property.name,
    kind: property.kind,
    capacity: property.capacity,
    weekdayRateRub: property.weekdayRateRub,
    weekendRateRub: property.weekendRateRub,
    cleaningBufferMinutes: property.cleaningBufferMinutes,
    sessionDurationMinutes: property.sessionDurationMinutes,
  };
}

function toApiBooking(
  booking: typeof bookingsTable.$inferSelect,
  propertyName: string,
) {
  return {
    id: booking.id,
    bookingNumber: booking.bookingNumber,
    propertyId: booking.propertyId,
    propertyName,
    kind: booking.kind,
    startAt: booking.startAt.toISOString(),
    endAt: booking.endAt.toISOString(),
    startDate: booking.startDate,
    endDate: booking.endDate,
    slot: booking.slot,
    guestCount: booking.guestCount,
    guestName: booking.guestName,
    guestPhone: booking.guestPhone,
    guestEmail: booking.guestEmail,
    telegramUsername: booking.telegramUsername,
    payerType: booking.payerType,
    companyInn: booking.companyInn,
    companyName: booking.companyName,
    companyKpp: booking.companyKpp,
    companyOgrn: booking.companyOgrn,
    companyAddress: booking.companyAddress,
    companyDataDemo: booking.companyDataDemo,
    status: booking.status,
    totalRub: booking.totalRub,
    prepaymentRub: booking.prepaymentRub,
    deposit: booking.deposit,
    addonIds: booking.addonIds,
    source: booking.source,
    expiresAt: booking.expiresAt?.toISOString() ?? null,
    createdAt: booking.createdAt.toISOString(),
  };
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function shiftIsoDate(value: string, amount: number): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function moscowDateTime(value: string, time: string): Date {
  return new Date(`${value}T${time}:00+03:00`);
}

function rateForDate(
  property: typeof propertiesTable.$inferSelect,
  date: string,
): number {
  const dayOfWeek = new Date(`${date}T12:00:00.000Z`).getUTCDay();
  return dayOfWeek === 0 || dayOfWeek === 6
    ? property.weekendRateRub
    : property.weekdayRateRub;
}

function getBookingWindow(input: ParsedBookingInput, property: typeof propertiesTable.$inferSelect) {
  const startDate = isoDate(input.startDate);
  if (input.kind !== property.kind) {
    throw new ReservationError("Выбранный объект не подходит для этого типа отдыха.", 400);
  }
  if (!Number.isInteger(input.guestCount) || input.guestCount < 1 || input.guestCount > property.capacity) {
    throw new ReservationError(`Для этого объекта можно указать от 1 до ${property.capacity} гостей.`, 400);
  }
  if (input.guestName.trim().length < 2 || !/^\+?[\d\s()-]{10,}$/.test(input.guestPhone)) {
    throw new ReservationError("Проверьте имя и номер телефона гостя.", 400);
  }
  if (input.guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.guestEmail)) {
    throw new ReservationError("Проверьте адрес электронной почты.", 400);
  }
  if (
    input.telegramUsername &&
    !/^@?[A-Za-z0-9_]{5,32}$/.test(input.telegramUsername.trim())
  ) {
    throw new ReservationError("Проверьте имя пользователя Telegram.", 400);
  }
  if (input.payerType === "business") {
    if (!input.companyInn || !/^\d{10}(\d{2})?$/.test(input.companyInn)) {
      throw new ReservationError("Для счёта укажите корректный ИНН организации или ИП.", 400);
    }
    if (
      !input.companyName?.trim() ||
      !input.companyOgrn?.trim() ||
      !input.companyAddress?.trim()
    ) {
      throw new ReservationError("Найдите и заполните реквизиты организации по ИНН.", 400);
    }
  }
  if (new Set(input.addonIds).size !== input.addonIds.length || input.addonIds.some((id) => !addonPrices.has(id))) {
    throw new ReservationError("В списке допуслуг есть неизвестная позиция.", 400);
  }

  let endDate: string | null = null;
  let slot: string | null = null;
  let startAt: Date;
  let endAt: Date;
  let amount = 0;

  if (property.kind === "day") {
    if (!input.endDate || input.startTime || isoDate(input.endDate) <= startDate) {
      throw new ReservationError("Дата выезда должна быть позже даты заезда.", 400);
    }
    endDate = isoDate(input.endDate);
    startAt = moscowDateTime(startDate, "15:00");
    endAt = moscowDateTime(endDate, "12:00");
    for (let date = startDate; date < endDate; date = shiftIsoDate(date, 1)) {
      amount += rateForDate(property, date);
    }
  } else {
    if (input.endDate || !input.startTime || !allowedBathStartTimes.has(input.startTime)) {
      throw new ReservationError("Выберите доступное время начала банного сеанса.", 400);
    }
    slot = input.startTime;
    startAt = moscowDateTime(startDate, slot);
    endAt = new Date(startAt.getTime() + property.sessionDurationMinutes * 60_000);
    amount = rateForDate(property, startDate) * (property.sessionDurationMinutes / 60);
  }

  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || startAt < new Date()) {
    throw new ReservationError("Дата и время должны быть в будущем.", 400);
  }

  amount += input.addonIds.reduce((sum, id) => sum + (addonPrices.get(id) ?? 0), 0);
  return { startDate, endDate, slot, startAt, endAt, amount };
}

async function cancelExpired(database: Database): Promise<number> {
  const rows = await database
    .update(bookingsTable)
    .set({ status: "cancelled", expiresAt: null })
    .where(
      and(
        eq(bookingsTable.status, "pending_payment"),
        lte(bookingsTable.expiresAt, new Date()),
      ),
    )
    .returning({ id: bookingsTable.id });
  return rows.length;
}

export async function expirePendingBookings(): Promise<number> {
  return cancelExpired(requireDatabase());
}

export async function listProperties() {
  await ensureProperties();
  const rows = await requireDatabase().select().from(propertiesTable).orderBy(asc(propertiesTable.id));
  return rows.map(toApiProperty);
}

export async function listOccupiedIntervals(fromDate: Date, toDate: Date) {
  await ensureProperties();
  const fromIso = isoDate(fromDate);
  const toExclusiveIso = shiftIsoDate(isoDate(toDate), 1);
  const fromAt = moscowDateTime(fromIso, "00:00");
  const toAt = moscowDateTime(toExclusiveIso, "00:00");
  const rows = await requireDatabase()
    .select({
      propertyId: bookingsTable.propertyId,
      startAt: bookingsTable.startAt,
      endAt: bookingsTable.endAt,
      cleaningBufferMinutes: propertiesTable.cleaningBufferMinutes,
    })
    .from(bookingsTable)
    .innerJoin(propertiesTable, eq(bookingsTable.propertyId, propertiesTable.id))
    .where(
      and(
        ne(bookingsTable.status, "cancelled"),
        lt(bookingsTable.startAt, toAt),
        sql`${bookingsTable.endAt} + (${propertiesTable.cleaningBufferMinutes} * interval '1 minute') > ${fromAt}`,
      ),
    );
  return rows.map((row) => ({
    propertyId: row.propertyId,
    startAt: row.startAt.toISOString(),
    endAt: new Date(row.endAt.getTime() + row.cleaningBufferMinutes * 60_000).toISOString(),
  }));
}

export async function createReservation(
  input: ParsedBookingInput,
  source: BookingSource,
) {
  await ensureProperties();
  const database = requireDatabase();
  const candidateProperty = await database
    .select()
    .from(propertiesTable)
    .where(eq(propertiesTable.id, input.propertyId))
    .limit(1);
  const property = candidateProperty[0];
  if (!property) throw new ReservationError("Объект размещения не найден.", 404);
  const window = getBookingWindow(input, property);
  const now = new Date();

  const created = await database.transaction(async (transaction) => {
    const lockedRows = await transaction
      .select()
      .from(propertiesTable)
      .where(eq(propertiesTable.id, property.id))
      .for("update");
    const lockedProperty = lockedRows[0];
    if (!lockedProperty) throw new ReservationError("Объект размещения не найден.", 404);

    await cancelExpired(transaction as Database);

    const bufferMs = lockedProperty.cleaningBufferMinutes * 60_000;
    const conflict = await transaction
      .select({ id: bookingsTable.id })
      .from(bookingsTable)
      .where(
        and(
          eq(bookingsTable.propertyId, lockedProperty.id),
          ne(bookingsTable.status, "cancelled"),
          lt(bookingsTable.startAt, new Date(window.endAt.getTime() + bufferMs)),
          gt(bookingsTable.endAt, new Date(window.startAt.getTime() - bufferMs)),
        ),
      )
      .limit(1);
    if (conflict.length) {
      throw new ReservationError(
        "Это время уже занято с учётом технического перерыва на уборку. Выберите другие даты или время.",
        409,
      );
    }

    const bookingNumber = `IB-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const expiresAt = new Date(now.getTime() + 30 * 60_000);
    const rows = await transaction
      .insert(bookingsTable)
      .values({
        bookingNumber,
        propertyId: lockedProperty.id,
        kind: lockedProperty.kind,
        startAt: window.startAt,
        endAt: window.endAt,
        startDate: window.startDate,
        endDate: window.endDate,
        slot: window.slot,
        guestCount: input.guestCount,
        guestName: input.guestName.trim(),
        guestPhone: input.guestPhone.trim(),
        guestEmail: input.guestEmail?.trim() || null,
        telegramUsername: input.telegramUsername?.trim()
          ? `@${input.telegramUsername.trim().replace(/^@/, "")}`
          : null,
        payerType: input.payerType,
        companyInn: input.payerType === "business" ? input.companyInn ?? null : null,
        companyName: input.payerType === "business" ? input.companyName?.trim() ?? null : null,
        companyKpp: input.payerType === "business" ? input.companyKpp?.trim() ?? null : null,
        companyOgrn: input.payerType === "business" ? input.companyOgrn?.trim() ?? null : null,
        companyAddress: input.payerType === "business" ? input.companyAddress?.trim() ?? null : null,
        companyDataDemo: input.payerType === "business" && input.companyDataDemo === true,
        status: "pending_payment",
        totalRub: window.amount,
        prepaymentRub: Math.round(window.amount * 0.3),
        deposit: "not_received",
        addonIds: input.addonIds,
        source,
        expiresAt,
      })
      .returning();
    return rows[0];
  });

  return toApiBooking(created, property.name);
}

export async function listAdminBookings() {
  await ensureProperties();
  const database = requireDatabase();
  await cancelExpired(database);
  const rows = await database
    .select({ booking: bookingsTable, propertyName: propertiesTable.name })
    .from(bookingsTable)
    .innerJoin(propertiesTable, eq(bookingsTable.propertyId, propertiesTable.id))
    .orderBy(desc(bookingsTable.createdAt));
  return rows.map(({ booking, propertyName }) => toApiBooking(booking, propertyName));
}

export async function getPublicBookingStatus(id: string, bookingNumber: string) {
  const database = requireDatabase();
  await cancelExpired(database);
  const [row] = await database
    .select({ booking: bookingsTable, propertyName: propertiesTable.name })
    .from(bookingsTable)
    .innerJoin(propertiesTable, eq(bookingsTable.propertyId, propertiesTable.id))
    .where(
      and(
        eq(bookingsTable.id, id),
        eq(bookingsTable.bookingNumber, bookingNumber),
      ),
    )
    .limit(1);
  if (!row) return null;

  return {
    bookingNumber: row.booking.bookingNumber,
    propertyName: row.propertyName,
    kind: row.booking.kind,
    startDate: row.booking.startDate,
    endDate: row.booking.endDate,
    slot: row.booking.slot,
    guestCount: row.booking.guestCount,
    status: row.booking.status,
    totalRub: row.booking.totalRub,
    prepaymentRub: row.booking.prepaymentRub,
  };
}

export async function updateReservation(
  id: string,
  changes: { status?: BookingStatus; deposit?: BookingDeposit },
) {
  const database = requireDatabase();
  const [existing] = await database
    .select()
    .from(bookingsTable)
    .where(eq(bookingsTable.id, id))
    .limit(1);
  if (!existing) return null;

  const expiresAt =
    changes.status === "pending_payment"
      ? new Date(Date.now() + 30 * 60_000)
      : changes.status
        ? null
        : existing.expiresAt;
  const [updated] = await database
    .update(bookingsTable)
    .set({ ...changes, expiresAt })
    .where(eq(bookingsTable.id, id))
    .returning();
  if (!updated) return null;

  const [property] = await database
    .select({ name: propertiesTable.name })
    .from(propertiesTable)
    .where(eq(propertiesTable.id, updated.propertyId))
    .limit(1);
  return toApiBooking(updated, property?.name ?? updated.propertyId);
}
