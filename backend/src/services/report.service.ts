import { Alert } from "../models/Alert.js";
import { SecondaryAnalysis } from "../models/SecondaryAnalysis.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry } from "../models/Telemetry.js";
import type { reportQuerySchema } from "../validators/report.js";
import { paginationResult } from "../utils/pagination.js";
import { getAnalyticsSummary } from "./domain.service.js";
import type { z } from "zod";

type ReportQuery = z.infer<typeof reportQuerySchema>;

export async function getReport(query: ReportQuery) {
  const { siloId, cycleId, from, to, page, limit } = query;
  const dateRange = {
    ...(from ? { $gte: new Date(from) } : {}),
    ...(to ? { $lte: new Date(to) } : {}),
  };
  const telemetryFilter: Record<string, unknown> = {
    siloId,
    ...(cycleId ? { cycleId } : {}),
    ...(Object.keys(dateRange).length ? { timestamp: dateRange } : {}),
  };
  const alertFilter: Record<string, unknown> = {
    siloId,
    ...(cycleId ? { cycleId } : {}),
    ...(Object.keys(dateRange).length ? { createdAt: dateRange } : {}),
  };
  const cycleIds = cycleId
    ? [cycleId]
    : await StorageCycle.distinct("_id", { siloId });
  const analysisFilter = {
    cycleId: { $in: cycleIds },
    ...(Object.keys(dateRange).length ? { timestamp: dateRange } : {}),
  };
  const offset = (page - 1) * limit;
  const [summary, telemetryItems, telemetryTotal, alertItems, alertTotal, analysisItems, analysisTotal] = await Promise.all([
    getAnalyticsSummary({ siloId, ...(cycleId ? { cycleId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }),
    Telemetry.find(telemetryFilter).sort({ timestamp: -1 }).skip(offset).limit(limit).lean(),
    Telemetry.countDocuments(telemetryFilter),
    Alert.find(alertFilter).sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    Alert.countDocuments(alertFilter),
    SecondaryAnalysis.find(analysisFilter).sort({ timestamp: -1 }).skip(offset).limit(limit).lean(),
    SecondaryAnalysis.countDocuments(analysisFilter),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    filters: {
      siloId,
      ...(cycleId ? { cycleId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    },
    summary,
    telemetry: paginationResult(telemetryItems, page, limit, telemetryTotal),
    alerts: paginationResult(alertItems, page, limit, alertTotal),
    analyses: paginationResult(analysisItems, page, limit, analysisTotal),
  };
}
