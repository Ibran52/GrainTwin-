import { z } from "zod";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Expected an ObjectId");

export const forecastQuerySchema = z.object({
  cycleId: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const trendQuerySchema = z.object({
  cycleId: objectIdSchema,
  metric: z.enum(["temperatureC", "humidityPercent"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
