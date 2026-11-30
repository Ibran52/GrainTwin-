import { Router } from "express";
import { acknowledgeAlertHandler, getAlertById, getAlerts } from "../controllers/domain.controller.js";

const router = Router();
router.get("/", getAlerts);
router.get("/:id", getAlertById);
router.post("/:id/acknowledge", acknowledgeAlertHandler);
export default router;
