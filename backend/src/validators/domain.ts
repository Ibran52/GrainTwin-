import { z } from "zod";
import { paginationSchema } from "../utils/pagination.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Expected an ObjectId");

export const siloCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  location: z.string().trim().max(240).optional(),
  capacityKg: z.number().finite().min(0).nullable().optional(),
  active: z.boolean().optional(),
}).strict();

export const siloUpdateSchema = siloCreateSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required",
);

export const cycleCreateSchema = z.object({
  siloId: objectIdSchema,
  grainProfileId: objectIdSchema,
  startedAt: z.string().datetime({ offset: true }),
  status: z.enum(["active", "closed"]).default("active"),
  endedAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export const cycleUpdateSchema = z.object({
  grainProfileId: objectIdSchema.optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
  endedAt: z.string().datetime({ offset: true }).nullable().optional(),
  status: z.enum(["active", "closed"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const grainProfileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  temperatureWarningC: z.number().finite().min(-50).max(100),
  humidityWarningPercent: z.number().finite().min(0).max(100),
  grainMoistureWarningPercent: z.number().finite().min(0).max(100).nullable().optional(),
  sourceReferences: z.array(z.string().trim().max(500)).max(30).default([]),
  configurationVersion: z.string().trim().min(1).max(80),
  validationStatus: z.enum(["draft", "validated"]).default("draft"),
}).strict();

export const grainProfileUpdateSchema = grainProfileSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required",
);

export const listQuerySchema = paginationSchema;
const dateRange = {
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
};

function hasOrderedDateRange(value: { from?: string | undefined; to?: string | undefined }): boolean {
  return !value.from || !value.to || new Date(value.from).getTime() <= new Date(value.to).getTime();
}

export const analyticsQuerySchema = z.object({
  siloId: objectIdSchema,
  cycleId: objectIdSchema.optional(),
  ...dateRange,
}).refine(hasOrderedDateRange, { message: "from must be earlier than or equal to to", path: ["to"] });

export const analysisQuerySchema = z.object({
  cycleId: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
