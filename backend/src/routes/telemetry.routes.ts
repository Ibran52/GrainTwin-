import { Router } from "express";
import { getTelemetryHandler } from "../controllers/domain.controller.js";

const router = Router();
router.get("/", getTelemetryHandler);
export default router;
