import type { RequestHandler } from "express";
import { getTrendSeries, listForecasts } from "../services/forecast.service.js";
import { forecastQuerySchema, trendQuerySchema } from "../validators/forecast.js";

export const list: RequestHandler = async (request, response) => {
  response.json(await listForecasts(forecastQuerySchema.parse(request.query)));
};

export const trends: RequestHandler = async (request, response) => {
  response.json(await getTrendSeries(trendQuerySchema.parse(request.query)));
};
