import { z } from "zod";
import { paginationSchema } from "../utils/pagination.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Expected an ObjectId");

export const reportQuerySchema = paginationSchema.extend({
  siloId: objectIdSchema,
  cycleId: objectIdSchema.optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
}).refine(
  (value) => !value.from || !value.to || new Date(value.from).getTime() <= new Date(value.to).getTime(),
  { message: "from must be earlier than or equal to to", path: ["to"] },
);
