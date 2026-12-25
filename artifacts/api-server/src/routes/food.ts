import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateFoodAdminSessionBody,
  CreateFoodAdminSessionResponse,
  CreateFoodOrderBody,
  CreateFoodOrderResponse,
  DeleteFoodAdminSessionResponse,
  GetFoodAdminSessionResponse,
  GetFoodCatalogResponse,
  ListFoodOrdersResponse,
  UpdateFoodOrderStatusBody,
  UpdateFoodOrderStatusParams,
  UpdateFoodOrderStatusResponse,
  UpdateFoodProductStockBody,
  UpdateFoodProductStockParams,
  UpdateFoodProductStockResponse,
} from "@workspace/api-zod";
import { databaseConfigured } from "@workspace/db";
import {
  clearFoodAdminSession,
  foodAdminLoginConfigured,
  foodPasswordMatches,
  isFoodAdminRequest,
  requireFoodAdmin,
  setFoodAdminSession,
} from "../lib/food-admin-auth";
import {
  createFoodOrder,
  ensureFoodCatalog,
  FoodOrderError,
  getFoodCatalog,
  listFoodOrders,
  updateFoodOrderStatus,
  updateFoodProductStock,
} from "../lib/food-order-service";
import { sendFoodOrderNotification } from "../lib/food-telegram";

const router: IRouter = Router();

function sendFoodError(request: Request, response: Response, error: unknown): void {
  if (error instanceof FoodOrderError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  request.log.error({ err: error }, "Food order operation failed");
  response.status(500).json({ error: "Не удалось выполнить операцию. Попробуйте ещё раз." });
}

router.get("/catalog", async (req, res): Promise<void> => {
  try {
    const catalog = await getFoodCatalog();
    GetFoodCatalogResponse.parse(catalog);
    res.setHeader("Cache-Control", "no-store");
    res.json(catalog);
  } catch (error) {
    sendFoodError(req, res, error);
  }
});

router.post("/orders", async (req, res): Promise<void> => {
  const parsed = CreateFoodOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Проверьте товары, количество и данные для заказа." });
    return;
  }
  try {
    const order = await createFoodOrder(parsed.data);
    try {
      await sendFoodOrderNotification(order);
    } catch {
      req.log.warn({ orderNumber: order.orderNumber }, "Food Telegram notification failed");
    }
    CreateFoodOrderResponse.parse(order);
    res.status(201).json(order);
  } catch (error) {
    sendFoodError(req, res, error);
  }
});

router.get("/orders", requireFoodAdmin, async (req, res): Promise<void> => {
  try {
    const orders = await listFoodOrders();
    ListFoodOrdersResponse.parse(orders);
    res.setHeader("Cache-Control", "no-store");
    res.json(orders);
  } catch (error) {
    sendFoodError(req, res, error);
  }
});

router.patch("/orders/:id/status", requireFoodAdmin, async (req, res): Promise<void> => {
  const params = UpdateFoodOrderStatusParams.safeParse(req.params);
  const parsed = UpdateFoodOrderStatusBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Укажите корректный заказ и следующий статус." });
    return;
  }
  try {
    const order = await updateFoodOrderStatus(params.data.id, parsed.data.status);
    if (!order) {
      res.status(404).json({ error: "Заказ не найден." });
      return;
    }
    UpdateFoodOrderStatusResponse.parse(order);
    res.json(order);
  } catch (error) {
    sendFoodError(req, res, error);
  }
});

router.patch("/products/:id/stock", requireFoodAdmin, async (req, res): Promise<void> => {
  const params = UpdateFoodProductStockParams.safeParse(req.params);
  const parsed = UpdateFoodProductStockBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Укажите товар и новое состояние стоп-листа." });
    return;
  }
  try {
    const product = await updateFoodProductStock(params.data.id, parsed.data.inStock);
    if (!product) {
      res.status(404).json({ error: "Товар не найден." });
      return;
    }
    UpdateFoodProductStockResponse.parse(product);
    res.json(product);
  } catch (error) {
    sendFoodError(req, res, error);
  }
});

router.get("/food-admin/session", (req, res): void => {
  const session = {
    authenticated: databaseConfigured && isFoodAdminRequest(req),
    configured: databaseConfigured && foodAdminLoginConfigured(),
    persistence: databaseConfigured ? "database" : "local",
  };
  GetFoodAdminSessionResponse.parse(session);
  res.setHeader("Cache-Control", "no-store");
  res.json(session);
});

router.post("/food-admin/session", (req, res): void => {
  if (!databaseConfigured || !foodAdminLoginConfigured()) {
    res.status(503).json({
      error: "Настройте ADMIN_PASSWORD и SESSION_SECRET для защищённого входа команды.",
    });
    return;
  }
  const parsed = CreateFoodAdminSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Введите пароль администратора." });
    return;
  }
  if (!foodPasswordMatches(parsed.data.password)) {
    res.status(401).json({ error: "Неверный пароль." });
    return;
  }
  setFoodAdminSession(res);
  const session = {
    authenticated: true,
    configured: true,
    persistence: "database" as const,
  };
  res.setHeader("Cache-Control", "no-store");
  res.json(CreateFoodAdminSessionResponse.parse(session));
});

router.delete("/food-admin/session", (_req, res): void => {
  clearFoodAdminSession(res);
  res.status(204).json(DeleteFoodAdminSessionResponse.parse(undefined));
});

export default router;
