import type { RequestHandler } from "express";
import { getReport } from "../services/report.service.js";
import { reportQuerySchema } from "../validators/report.js";

export const get: RequestHandler = async (request, response) => {
  response.json(await getReport(reportQuerySchema.parse(request.query)));
};
