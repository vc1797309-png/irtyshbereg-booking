import { Router, type IRouter } from "express";
import {
  CreateAdminSessionBody,
  CreateAdminSessionResponse,
  DeleteAdminSessionResponse,
  GetAdminSessionResponse,
} from "@workspace/api-zod";
import {
  adminLoginConfigured,
  clearAdminSession,
  isAdminRequest,
  passwordMatches,
  setAdminSession,
} from "../lib/admin-auth";

const router: IRouter = Router();

router.get("/admin/session", (req, res) => {
  res.json(
    GetAdminSessionResponse.parse({
      authenticated: isAdminRequest(req),
      configured: adminLoginConfigured(),
    }),
  );
});

router.post("/admin/session", (req, res) => {
  if (!adminLoginConfigured()) {
    res.status(503).json({ error: "Задайте ADMIN_PASSWORD и SESSION_SECRET в настройках проекта." });
    return;
  }

  const parsed = CreateAdminSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Введите пароль администратора." });
    return;
  }
  if (!passwordMatches(parsed.data.password)) {
    res.status(401).json({ error: "Неверный пароль." });
    return;
  }

  setAdminSession(res);
  res.json(CreateAdminSessionResponse.parse({ authenticated: true, configured: true }));
});

router.delete("/admin/session", (_req, res) => {
  clearAdminSession(res);
  res.status(204).json(DeleteAdminSessionResponse.parse(undefined));
});

export default router;
