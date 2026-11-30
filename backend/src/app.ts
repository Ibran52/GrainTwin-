import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { env, corsOrigins } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { ApiError } from "./utils/api-error.js";
import actuatorRoutes from "./routes/actuator.routes.js";
import alertRoutes from "./routes/alert.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import cycleRoutes from "./routes/cycle.routes.js";
import deviceRoutes from "./routes/device.routes.js";
import grainProfileRoutes from "./routes/grain-profile.routes.js";
import healthRoutes from "./routes/health.routes.js";
import siloRoutes from "./routes/silo.routes.js";
import secondaryAnalysisRoutes from "./routes/secondary-analysis.routes.js";
import telemetryRoutes from "./routes/telemetry.routes.js";
import forecastRoutes from "./routes/forecast.routes.js";
import reportRoutes from "./routes/report.routes.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new ApiError(403, "CORS_ORIGIN_DENIED", "Origin is not allowed by CORS"));
  },
}));
app.use(express.json({ limit: "100kb", strict: true }));
app.use(rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
  standardHeaders: "draft-8",
  legacyHeaders: false,
}));

const api = express.Router();
api.use("/health", healthRoutes);
api.use("/silos", siloRoutes);
api.use("/devices", deviceRoutes);
api.use("/storage-cycles", cycleRoutes);
api.use("/grain-profiles", grainProfileRoutes);
api.use("/telemetry", telemetryRoutes);
api.use("/forecasts", forecastRoutes);
api.use("/reports", reportRoutes);
api.use("/alerts", alertRoutes);
api.use("/analytics", analyticsRoutes);
api.use("/secondary-analysis", secondaryAnalysisRoutes);
api.use("/actuator-commands", actuatorRoutes);
app.use("/api/v1", api);
app.use(notFoundHandler);
app.use(errorHandler);
