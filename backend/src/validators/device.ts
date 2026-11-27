import { z } from "zod";
import { paginationSchema } from "../utils/pagination.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Expected an ObjectId");

export const deviceInputSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(120),
  siloId: objectIdSchema.nullable().optional(),
  firmwareVersion: z.string().trim().max(80).optional(),
  active: z.boolean().optional(),
});
export type DeviceInput = z.infer<typeof deviceInputSchema>;

export const deviceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  siloId: objectIdSchema.nullable().optional(),
  firmwareVersion: z.string().trim().max(80).optional(),
  active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const deviceListQuerySchema = paginationSchema.extend({
  siloId: objectIdSchema.optional(),
});
