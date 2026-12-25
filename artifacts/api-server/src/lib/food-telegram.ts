import type { FoodOrderStatus } from "@workspace/db";
import type { createFoodOrder } from "./food-order-service";

type ApiFoodOrder = Awaited<ReturnType<typeof createFoodOrder>>;
type TelegramResponse = { ok: boolean };

const statusNames: Record<FoodOrderStatus, string> = {
  ordered: "Новый",
  cooking: "Готовится",
  ready: "Готов к выдаче",
  delivering: "В пути",
  completed: "Доставлен",
  cancelled: "Отменён",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character]!;
  });
}

function money(value: number): string {
  return `${value.toLocaleString("ru-RU")} ₽`;
}

function omskTime(value: string | Date): string {
  return new Date(value).toLocaleString("ru-RU", {
    timeZone: "Asia/Omsk",
    dateStyle: "short",
    timeStyle: "short",
  });
}

function paymentName(method: ApiFoodOrder["paymentMethod"]): string {
  if (method === "cash") return "Наличными при получении";
  if (method === "card-demo") return "Картой при получении";
  return "Онлайн, демо-режим";
}

function inlineKeyboard(order: ApiFoodOrder) {
  const orderId = order.id;
  const buttons: Array<{ text: string; callback_data: string }> = [];
  if (order.status === "ordered") {
    buttons.push({ text: "🔥 На кухню", callback_data: `status:cooking:${orderId}` });
  } else if (order.status === "cooking") {
    buttons.push({ text: "✅ Готов к выдаче", callback_data: `status:ready:${orderId}` });
  } else if (order.status === "ready") {
    buttons.push({ text: "🛵 Передать курьеру", callback_data: `status:delivering:${orderId}` });
  } else if (order.status === "delivering") {
    buttons.push({ text: "✅ Доставлен", callback_data: `status:completed:${orderId}` });
  }
  if (order.status !== "completed" && order.status !== "cancelled") {
    buttons.push({ text: "❌ Отменить", callback_data: `status:cancelled:${orderId}` });
  }
  return buttons.length ? { inline_keyboard: buttons.map((button) => [button]) } : undefined;
}

function orderMessage(order: ApiFoodOrder, updatedAt?: Date): string {
  const place =
    order.deliveryType === "delivery"
      ? `${order.address}, Омск · ${order.districtName}`
      : `Самовывоз · ${order.pickupPoint}`;
  const items = order.items
    .map((item) => {
      const modifiers = item.modifiers.length ? ` (${item.modifiers.join(", ")})` : "";
      return `• ${item.quantity} × ${escapeHtml(item.title)}${escapeHtml(modifiers)}`;
    })
    .join("\n");
  const lines = [
    `<b>Заказ ${escapeHtml(order.orderNumber)}</b>`,
    `<b>Статус:</b> ${statusNames[order.status]}`,
    `<b>Клиент:</b> ${escapeHtml(order.customerName)}`,
    `<b>Телефон:</b> ${escapeHtml(order.customerPhone)}`,
    `<b>Получение:</b> ${escapeHtml(place)}`,
    `<b>Время:</b> ${escapeHtml(order.scheduledFor)}`,
    `<b>Состав:</b>\n${items}`,
    `<b>К оплате:</b> ${money(order.totalPrice)}`,
    `<b>Оплата:</b> ${paymentName(order.paymentMethod)}`,
    `<b>Создан:</b> ${omskTime(order.createdAt)}`,
  ];
  if (updatedAt) lines.push(`<b>Обновлён:</b> ${omskTime(updatedAt)}`);
  return lines.join("\n");
}

async function telegramRequest(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<TelegramResponse> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error("Telegram Bot API request failed.");
  const result = (await response.json()) as TelegramResponse;
  if (!result.ok) throw new Error("Telegram Bot API rejected the request.");
  return result;
}

export async function sendFoodOrderNotification(order: ApiFoodOrder): Promise<void> {
  const token = process.env.FOOD_TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.FOOD_TELEGRAM_ADMIN_CHAT_ID?.trim();
  if (!token || !chatId) return;

  const webhookConfigured = Boolean(process.env.FOOD_TELEGRAM_WEBHOOK_SECRET?.trim());
  await telegramRequest(token, "sendMessage", {
    chat_id: chatId,
    text: orderMessage(order),
    parse_mode: "HTML",
    ...(webhookConfigured ? { reply_markup: inlineKeyboard(order) } : {}),
    disable_web_page_preview: true,
  });
}

export async function answerFoodTelegramCallback(
  token: string,
  callbackQueryId: string,
  text: string,
): Promise<void> {
  try {
    await telegramRequest(token, "answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
      show_alert: false,
    });
  } catch {
    // A failed answer must not prevent the order status or message from being updated.
  }
}

export async function editFoodTelegramOrderMessage(
  token: string,
  chatId: string,
  messageId: number,
  order: ApiFoodOrder,
): Promise<void> {
  const keyboard = inlineKeyboard(order);
  await telegramRequest(token, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: orderMessage(order, new Date()),
    parse_mode: "HTML",
    ...(keyboard ? { reply_markup: keyboard } : {}),
    disable_web_page_preview: true,
  });
}
