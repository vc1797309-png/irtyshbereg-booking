import { timingSafeEqual } from "node:crypto";
import { Router, type IRouter } from "express";
import { ExpireBookingsHeader, ExpireBookingsResponse } from "@workspace/api-zod";
import { databaseConfigured } from "@workspace/db";
import { expirePendingBookings, ReservationError } from "../lib/booking-service";

const router: IRouter = Router();

function secureEqual(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

router.post("/cron/expire-bookings", async (req, res): Promise<void> => {
  if (!databaseConfigured) {
    res.status(503).json({ error: "Для автоматической отмены требуется база данных." });
    return;
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: "Задайте CRON_SECRET перед подключением планировщика." });
    return;
  }

  const header = ExpireBookingsHeader.safeParse({
    "x-cron-secret": req.get("x-cron-secret"),
  });
  if (!header.success || !secureEqual(secret, header.data["x-cron-secret"])) {
    res.status(401).json({ error: "Неверный ключ планировщика." });
    return;
  }

  try {
    const expiredCount = await expirePendingBookings();
    res.json(ExpireBookingsResponse.parse({ expiredCount }));
  } catch (error) {
    if (error instanceof ReservationError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Could not expire unpaid bookings");
    res.status(500).json({ error: "Не удалось обновить просроченные брони." });
  }
});

export default router;
