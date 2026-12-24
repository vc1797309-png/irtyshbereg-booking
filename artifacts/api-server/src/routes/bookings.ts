import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateBookingBody,
  CreateBookingResponse,
  CreatePhoneBookingBody,
  CreatePhoneBookingResponse,
  GetAdminBookingsResponse,
  GetAppConfigResponse,
  GetPublicBookingStatusQueryParams,
  GetPublicBookingStatusResponse,
  GetPropertiesResponse,
  ListAvailabilityQueryParams,
  ListAvailabilityResponse,
  UpdateBookingBody,
  UpdateBookingParams,
  UpdateBookingResponse,
} from "@workspace/api-zod";
import { databaseConfigured } from "@workspace/db";
import { requireAdmin, adminLoginConfigured } from "../lib/admin-auth";
import {
  createReservation,
  ensureProperties,
  expirePendingBookings,
  getPublicBookingStatus,
  listAdminBookings,
  listOccupiedIntervals,
  listProperties,
  ReservationError,
  updateReservation,
} from "../lib/booking-service";
import { notifyBookingCreated } from "../lib/telegram";

const router: IRouter = Router();

function sendReservationError(
  request: Request,
  response: Response,
  error: unknown,
): void {
  if (error instanceof ReservationError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  request.log.error({ err: error }, "Reservation operation failed");
  response.status(500).json({ error: "Не удалось выполнить операцию. Попробуйте ещё раз." });
}

router.get("/config", (_req, res) => {
  res.json(
    GetAppConfigResponse.parse({
      persistence: databaseConfigured ? "database" : "local",
      adminLoginEnabled: databaseConfigured && adminLoginConfigured(),
      telegramEnabled: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID),
    }),
  );
});

router.get("/properties", async (req, res): Promise<void> => {
  try {
    res.json(GetPropertiesResponse.parse(await listProperties()));
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.get("/availability", async (req, res): Promise<void> => {
  const fromRaw = req.query.fromDate;
  const toRaw = req.query.toDate;
  if (typeof fromRaw !== "string" || typeof toRaw !== "string") {
    res.status(400).json({ error: "Укажите период проверки доступности." });
    return;
  }
  const from = new Date(`${fromRaw}T00:00:00.000Z`);
  const to = new Date(`${toRaw}T00:00:00.000Z`);
  const params = ListAvailabilityQueryParams.safeParse({ fromDate: from, toDate: to });
  if (!params.success || fromRaw > toRaw) {
    res.status(400).json({ error: "Период доступности указан неверно." });
    return;
  }

  try {
    await expirePendingBookings();
    res.json(ListAvailabilityResponse.parse(await listOccupiedIntervals(params.data.fromDate, params.data.toDate)));
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.post("/bookings", async (req, res): Promise<void> => {
  const parsed = CreateBookingBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Проверьте даты, объект и данные гостя." });
    return;
  }
  try {
    const booking = await createReservation(parsed.data, "guest");
    await notifyBookingCreated(booking, req.log);
    CreateBookingResponse.parse(booking);
    res.status(201).json(booking);
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.get("/booking-status", async (req, res): Promise<void> => {
  const params = GetPublicBookingStatusQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: "Укажите корректный номер брони и код проверки." });
    return;
  }
  try {
    const booking = await getPublicBookingStatus(params.data.id, params.data.code);
    if (!booking) {
      res.status(404).json({ error: "Бронирование не найдено." });
      return;
    }
    GetPublicBookingStatusResponse.parse(booking);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.json(booking);
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.get("/admin/bookings", requireAdmin, async (req, res): Promise<void> => {
  try {
    const bookings = await listAdminBookings();
    GetAdminBookingsResponse.parse(bookings);
    res.json(bookings);
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.post("/admin/bookings", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreatePhoneBookingBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Проверьте объект, даты и данные гостя." });
    return;
  }
  try {
    const booking = await createReservation(parsed.data, "phone");
    await notifyBookingCreated(booking, req.log);
    CreatePhoneBookingResponse.parse(booking);
    res.status(201).json(booking);
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

router.patch("/admin/bookings/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateBookingParams.safeParse(req.params);
  const parsed = UpdateBookingBody.safeParse(req.body);
  if (!params.success || !parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Укажите корректный статус или состояние залога." });
    return;
  }
  try {
    const booking = await updateReservation(params.data.id, parsed.data);
    if (!booking) {
      res.status(404).json({ error: "Бронирование не найдено." });
      return;
    }
    UpdateBookingResponse.parse(booking);
    res.json(booking);
  } catch (error) {
    sendReservationError(req, res, error);
  }
});

export default router;
