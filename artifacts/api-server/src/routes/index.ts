import { Router, type IRouter } from "express";
import healthRouter from "./health";
import adminSessionRouter from "./admin-session";
import bookingsRouter from "./bookings";
import maintenanceRouter from "./maintenance";
import integrationsRouter from "./integrations";

const router: IRouter = Router();

router.use(healthRouter);
router.use(adminSessionRouter);
router.use(bookingsRouter);
router.use(maintenanceRouter);
router.use(integrationsRouter);

export default router;
