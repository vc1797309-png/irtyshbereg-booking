import type { BookingStatus } from "@workspace/db";
import { updateReservation } from "./booking-service";

const addonLabels: Record<string, string> = {
  tub: "Банный чан",
  broom: "Веник дубовый",
  coal: "Угли и розжиг",
};

export type TelegramBooking = {
  id: string;
  bookingNumber: string;
  propertyName: string;
  kind: "day" | "hour";
  startDate: string;
  endDate: string | null;
  slot: string | null;
  guestCount: number;
  guestName: string;
  guestPhone: string;
  payerType: "individual" | "business";
  companyName: string | null;
  companyInn: string | null;
  companyKpp: string | null;
  companyOgrn: string | null;
  companyAddress: string | null;
  addonIds: string[];
  totalRub: number;
  prepaymentRub: number;
  status: BookingStatus;
};

type TelegramLogger = {
  warn: (context: Record<string, unknown>, message: string) => void;
  error: (context: Record<string, unknown>, message: string) => void;
};

type TelegramCallback = {
  id?: string;
  data?: string;
  from?: { id?: number };
  message?: { message_id?: number; chat?: { id?: number } };
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  })[character] ?? character);
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat("ru-RU").format(amount) + " ₽";
}

function bookingCard(booking: TelegramBooking, statusLabel?: string, updatedAt?: string): string {
  const dates = booking.kind === "day"
    ? `${booking.startDate} — ${booking.endDate ?? ""}`
    : `${booking.startDate} · ${booking.slot ?? ""}`;
  const payer = booking.payerType === "business"
    ? `<b>Компания:</b> ${escapeHtml(booking.companyName ?? "—")} · ИНН ${escapeHtml(booking.companyInn ?? "—")}`
    : `<b>Гость:</b> ${escapeHtml(booking.guestName)}`;
  const extras = booking.addonIds.map((id) => addonLabels[id]).filter(Boolean);
  const lines = [
    `🌲 <b>Новая бронь ${escapeHtml(booking.bookingNumber)}</b>`,
    `<b>Объект:</b> ${escapeHtml(booking.propertyName)}`,
    `<b>Даты / слот:</b> ${escapeHtml(dates)} · ${booking.guestCount} гостей`,
    payer,
    `<b>Контакт:</b> ${escapeHtml(booking.guestName)} · ${escapeHtml(booking.guestPhone)}`,
    `<b>Допуслуги:</b> ${escapeHtml(extras.length ? extras.join(", ") : "нет")}`,
    `<b>Итого:</b> ${formatMoney(booking.totalRub)}`,
    `<b>Предоплата 30%:</b> ${formatMoney(booking.prepaymentRub)}`,
  ];
  if (statusLabel) lines.push("", `✅ <b>Статус:</b> ${escapeHtml(statusLabel)}${updatedAt ? ` · ${escapeHtml(updatedAt)}` : ""}`);
  return lines.join("\n");
}

async function telegramRequest<T>(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as { ok?: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram ${method} failed: ${result.description ?? response.status}`);
  }
  return result.result as T;
}

export async function notifyBookingCreated(
  booking: TelegramBooking,
  logger: TelegramLogger,
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chatId) return;

  try {
    await telegramRequest(token, "sendMessage", {
      chat_id: chatId,
      text: bookingCard(booking),
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[
          { text: "Подтвердить предоплату", callback_data: `confirm:${booking.id}` },
          { text: "Гость заехал", callback_data: `checkin:${booking.id}` },
        ], [
          { text: "Отменить бронь", callback_data: `cancel:${booking.id}` },
        ]],
      },
    });
  } catch (error) {
    logger.warn({ err: error, bookingId: booking.id }, "Telegram booking notification failed");
  }
}

export async function handleTelegramCallback(
  callback: TelegramCallback | undefined,
  logger: TelegramLogger,
  allowGroupChat = false,
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chatId || !callback?.id) return;

  const match = /^(confirm|checkin|cancel):([0-9a-f-]{36})$/i.exec(callback.data ?? "");
  if (!match || !callback.message?.message_id || callback.message.chat?.id == null) {
    await telegramRequest(token, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "Неизвестное действие.",
      show_alert: true,
    }).catch((error) => logger.warn({ err: error }, "Telegram callback acknowledgement failed"));
    return;
  }

  if (
    String(callback.message.chat.id) !== chatId ||
    (!allowGroupChat && String(callback.from?.id ?? "") !== chatId)
  ) {
    await telegramRequest(token, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "Действие доступно только администратору в личном чате с ботом.",
      show_alert: true,
    }).catch((error) => logger.warn({ err: error }, "Telegram callback acknowledgement failed"));
    return;
  }

  const statusByAction: Record<string, { status: BookingStatus; label: string }> = {
    confirm: { status: "paid", label: "Предоплата подтверждена" },
    checkin: { status: "checked_in", label: "Гость заехал" },
    cancel: { status: "cancelled", label: "Бронь отменена" },
  };
  const action = statusByAction[match[1]];

  try {
    const booking = await updateReservation(match[2], { status: action.status });
    if (!booking) {
      await telegramRequest(token, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: "Бронь не найдена.",
        show_alert: true,
      });
      return;
    }

    const updatedAt = new Intl.DateTimeFormat("ru-RU", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Europe/Moscow",
    }).format(new Date());
    await telegramRequest(token, "editMessageText", {
      chat_id: chatId,
      message_id: callback.message.message_id,
      text: bookingCard(booking, action.label, updatedAt),
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [] },
    });
    await telegramRequest(token, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: action.label,
    });
  } catch (error) {
    logger.error({ err: error, bookingId: match[2] }, "Telegram callback booking update failed");
    await telegramRequest(token, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "Не удалось обновить бронь. Проверьте соединение и повторите.",
      show_alert: true,
    }).catch((ackError) => logger.warn({ err: ackError }, "Telegram callback acknowledgement failed"));
  }
}
