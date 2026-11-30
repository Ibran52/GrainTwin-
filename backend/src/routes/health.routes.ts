import { Router } from "express";
import mongoose from "mongoose";
import { env } from "../config/env.js";

const router = Router();
router.get("/", (_request, response) => {
  response.json({ status: "ok", service: "graintwin-backend", timestamp: new Date().toISOString() });
});
router.get("/ready", (_request, response) => {
  const ready = mongoose.connection.readyState === 1;
  response.status(ready ? 200 : 503).json({
    status: ready ? "ok" : "not_ready",
    service: "graintwin-backend",
    dependencies: { mongodb: ready ? "connected" : "disconnected" },
    timestamp: new Date().toISOString(),
  });
});
export default router;
