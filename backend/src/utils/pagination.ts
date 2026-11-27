import { z } from "zod";

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type PaginationQuery = z.infer<typeof paginationSchema>;

export function paginationResult<T>(items: T[], page: number, limit: number, total: number) {
  return { items, pagination: { page, limit, total } };
}
