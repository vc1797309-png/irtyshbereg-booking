import { timingSafeEqual } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  ProcessFoodTelegramWebhookBody,
  ProcessFoodTelegramWebhookResponse,
} from "@workspace/api-zod";
import { databaseConfigured, type FoodOrderStatus } from "@workspace/db";
import { updateFoodOrderStatus } from "../lib/food-order-service";
import {
  answerFoodTelegramCallback,
  editFoodTelegramOrderMessage,
} from "../lib/food-telegram";

const router: IRouter = Router();

type TelegramCallback = {
  id?: unknown;
  data?: unknown;
  message?: {
    message_id?: unknown;
    chat?: { id?: unknown };
  };
};

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function parseTelegramCallback(body: unknown): TelegramCallback | undefined {
  if (!body || typeof body !== "object" || !("callback_query" in body)) return undefined;
  const callback = (body as { callback_query?: unknown }).callback_query;
  if (!callback || typeof callback !== "object") return undefined;
  return callback as TelegramCallback;
}

const callbackPattern =
  /^status:(cooking|ready|delivering|completed|cancelled):([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

router.post("/omskvkus/telegram/webhook", async (req, res): Promise<void> => {
  const token = process.env.FOOD_TELEGRAM_BOT_TOKEN?.trim();
  const adminChatId = process.env.FOOD_TELEGRAM_ADMIN_CHAT_ID?.trim();
  const configuredSecret = process.env.FOOD_TELEGRAM_WEBHOOK_SECRET?.trim();

  if (!token || !adminChatId || !configuredSecret) {
    res.json(
      ProcessFoodTelegramWebhookResponse.parse({
        ok: true,
        ignored: "food_telegram_not_configured",
      }),
    );
    return;
  }

  const suppliedSecret = req.header("x-telegram-bot-api-secret-token") ?? "";
  if (!safeEqual(suppliedSecret, configuredSecret)) {
    res.status(401).json({ error: "Invalid Telegram webhook secret." });
    return;
  }

  if (!databaseConfigured) {
    res.json(
      ProcessFoodTelegramWebhookResponse.parse({
        ok: true,
        ignored: "food_database_not_configured",
      }),
    );
    return;
  }

  const parsedUpdate = ProcessFoodTelegramWebhookBody.safeParse(req.body);
  if (!parsedUpdate.success) {
    res.status(400).json({ error: "Invalid Telegram update payload." });
    return;
  }

  const callback = parseTelegramCallback(parsedUpdate.data);
  if (!callback || typeof callback.id !== "string") {
    res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true, ignored: "no_callback" }));
    return;
  }

  const callbackId = callback.id;
  const messageId = callback.message?.message_id;
  const chatId = callback.message?.chat?.id;
  if (
    typeof messageId !== "number" ||
    !Number.isSafeInteger(messageId) ||
    String(chatId) !== adminChatId
  ) {
    await answerFoodTelegramCallback(token, callbackId, "Действие недоступно в этом чате.");
    res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true, ignored: "wrong_chat" }));
    return;
  }

  const match = typeof callback.data === "string" ? callbackPattern.exec(callback.data) : null;
  if (!match) {
    await answerFoodTelegramCallback(token, callbackId, "Неизвестная команда.");
    res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true, ignored: "unknown_action" }));
    return;
  }

  const status = match[1] as FoodOrderStatus;
  const orderId = match[2];
  try {
    const order = await updateFoodOrderStatus(orderId, status);
    if (!order) {
      await answerFoodTelegramCallback(token, callbackId, "Заказ не найден.");
      res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true, ignored: "order_not_found" }));
      return;
    }

    const statusNames: Record<FoodOrderStatus, string> = {
      ordered: "Новый",
      cooking: "Готовится",
      ready: "Готов к выдаче",
      delivering: "В пути",
      completed: "Доставлен",
      cancelled: "Отменён",
    };
    await answerFoodTelegramCallback(token, callbackId, `Статус: ${statusNames[order.status]}`);
    await editFoodTelegramOrderMessage(token, adminChatId, messageId, order);
    res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true }));
  } catch (error) {
    const message =
      error instanceof Error && error.message.startsWith("Нельзя изменить статус")
        ? "Этот переход статуса недоступен."
        : "Не удалось изменить заказ. Повторите действие.";
    await answerFoodTelegramCallback(token, callbackId, message);
    req.log.warn({ orderId }, "Food Telegram status callback failed");
    res.json(ProcessFoodTelegramWebhookResponse.parse({ ok: true, ignored: "status_update_failed" }));
  }
});

export default router;
