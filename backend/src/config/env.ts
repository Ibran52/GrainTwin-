import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  MONGODB_URI: z.string().min(1),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173"),
  ACTUATOR_COMMAND_TTL_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  DEVICE_ACK_TIMEOUT_MS: z.coerce.number().int().min(100).max(300000).default(10000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  NIXTLA_API_KEY: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().min(1).optional(),
  ),
  NIXTLA_API_URL: z.string().url().default("https://api.nixtla.io"),
  NIXTLA_MODEL: z.string().default("timegpt-1"),
  NIXTLA_FORECAST_HORIZON: z.coerce.number().int().min(1).max(100).default(24),
  NIXTLA_FORECAST_MIN_POINTS: z.coerce.number().int().min(3).max(10000).default(24),
  NIXTLA_FORECAST_INTERVAL_MS: z.coerce.number().int().min(60000).default(900000),
  NIXTLA_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
});

export const env = envSchema.parse(process.env);
export const corsOrigins = env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean);
