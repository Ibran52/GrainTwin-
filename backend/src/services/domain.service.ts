import mongoose from "mongoose";
import { Alert } from "../models/Alert.js";
import { Device } from "../models/Device.js";
import { Forecast } from "../models/Forecast.js";
import { GrainProfile } from "../models/GrainProfile.js";
import { SecondaryAnalysis } from "../models/SecondaryAnalysis.js";
import { Silo } from "../models/Silo.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry } from "../models/Telemetry.js";
import { getCycleSiloId } from "../utils/associations.js";
import { ApiError } from "../utils/api-error.js";
import { paginationResult, type PaginationQuery } from "../utils/pagination.js";
import type {
  analyticsQuerySchema, cycleCreateSchema, cycleUpdateSchema, grainProfileSchema,
  grainProfileUpdateSchema, siloCreateSchema, siloUpdateSchema,
} from "../validators/domain.js";
import type { telemetryQuerySchema } from "../validators/telemetry.js";
import type { z } from "zod";

type SiloCreate = z.infer<typeof siloCreateSchema>;
type SiloUpdate = z.infer<typeof siloUpdateSchema>;
type CycleCreate = z.infer<typeof cycleCreateSchema>;
type CycleUpdate = z.infer<typeof cycleUpdateSchema>;
type GrainCreate = z.infer<typeof grainProfileSchema>;
type GrainUpdate = z.infer<typeof grainProfileUpdateSchema>;
type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
type TelemetryQuery = z.infer<typeof telemetryQuerySchema>;

function assertId(id: string, label: string): void {
  if (!mongoose.isValidObjectId(id)) {
    const code = label.toUpperCase().replaceAll(" ", "_");
    throw new ApiError(404, `${code}_NOT_FOUND`, `${label} not found`);
  }
}

export async function listSilos(query: PaginationQuery) {
  const filter = {};
  const [items, total] = await Promise.all([
    Silo.find(filter).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Silo.countDocuments(filter),
  ]);
  return paginationResult(items, query.page, query.limit, total);
}

export async function createSilo(input: SiloCreate) {
  return Silo.create(input);
}

export async function updateSilo(id: string, input: SiloUpdate) {
  assertId(id, "Silo");
  const silo = await Silo.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true });
  if (!silo) throw new ApiError(404, "SILO_NOT_FOUND", "Silo not found");
  return silo;
}

export async function deactivateSilo(id: string) {
  assertId(id, "Silo");
  const silo = await Silo.findById(id);
  if (!silo) throw new ApiError(404, "SILO_NOT_FOUND", "Silo not found");
  const activeCycle = await StorageCycle.exists({ siloId: silo._id, status: "active" });
  if (activeCycle) throw new ApiError(409, "SILO_HAS_ACTIVE_CYCLE", "Close the active storage cycle before deactivating this silo");
  silo.active = false;
  await silo.save();
  return silo;
}

export async function listCycles(query: PaginationQuery) {
  const filter = {};
  const [items, total] = await Promise.all([
    StorageCycle.find(filter).sort({ startedAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    StorageCycle.countDocuments(filter),
  ]);
  return paginationResult(items, query.page, query.limit, total);
}

export async function createCycle(input: CycleCreate) {
  const silo = await Silo.findById(input.siloId).select("_id active").lean();
  if (!silo || !silo.active) throw new ApiError(422, "INVALID_SILO", "Storage silo does not exist or is inactive");
  const grainProfile = await GrainProfile.findById(input.grainProfileId).select("_id").lean();
  if (!grainProfile) throw new ApiError(422, "INVALID_GRAIN_PROFILE", "Grain profile does not exist");
  if (input.status === "active" && await StorageCycle.exists({ siloId: input.siloId, status: "active" })) {
    throw new ApiError(409, "ACTIVE_CYCLE_EXISTS", "This silo already has an active storage cycle");
  }
  return StorageCycle.create({
    ...input,
    startedAt: new Date(input.startedAt),
    ...(input.endedAt !== undefined ? { endedAt: input.endedAt ? new Date(input.endedAt) : null } : {}),
  });
}

export async function updateCycle(id: string, input: CycleUpdate) {
  assertId(id, "Cycle");
  const cycle = await StorageCycle.findById(id);
  if (!cycle) throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
  if (input.grainProfileId && !(await GrainProfile.exists({ _id: input.grainProfileId }))) {
    throw new ApiError(422, "INVALID_GRAIN_PROFILE", "Grain profile does not exist");
  }
  if (input.status === "active" && cycle.status !== "active"
    && await StorageCycle.exists({ siloId: cycle.siloId, status: "active", _id: { $ne: cycle._id } })) {
    throw new ApiError(409, "ACTIVE_CYCLE_EXISTS", "This silo already has an active storage cycle");
  }
  Object.assign(cycle, {
    ...input,
    ...(input.startedAt ? { startedAt: new Date(input.startedAt) } : {}),
    ...(input.endedAt !== undefined ? { endedAt: input.endedAt ? new Date(input.endedAt) : null } : {}),
  });
  await cycle.save();
  return cycle;
}

export async function deleteCycle(id: string) {
  assertId(id, "Cycle");
  const cycle = await StorageCycle.findById(id);
  if (!cycle) throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
  if (cycle.status === "active") throw new ApiError(409, "CYCLE_ACTIVE", "Close the storage cycle before deleting it");
  const [hasTelemetry, hasAlerts, hasAnalysis, hasForecasts] = await Promise.all([
    Telemetry.exists({ cycleId: cycle._id }),
    Alert.exists({ cycleId: cycle._id }),
    SecondaryAnalysis.exists({ cycleId: cycle._id }),
    Forecast.exists({ cycleId: cycle._id }),
  ]);
  if (hasTelemetry || hasAlerts || hasAnalysis || hasForecasts) {
    throw new ApiError(409, "CYCLE_HAS_DATA", "Storage cycle has historical records and cannot be deleted");
  }
  await cycle.deleteOne();
}

export async function listGrainProfiles(query: PaginationQuery) {
  const [items, total] = await Promise.all([
    GrainProfile.find().sort({ name: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    GrainProfile.countDocuments(),
  ]);
  return paginationResult(items, query.page, query.limit, total);
}

export async function createGrainProfile(input: GrainCreate) {
  return GrainProfile.create(input);
}

export async function updateGrainProfile(id: string, input: GrainUpdate) {
  assertId(id, "Grain profile");
  const profile = await GrainProfile.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true });
  if (!profile) throw new ApiError(404, "GRAIN_PROFILE_NOT_FOUND", "Grain profile not found");
  return profile;
}

export async function deleteGrainProfile(id: string) {
  assertId(id, "Grain profile");
  if (await StorageCycle.exists({ grainProfileId: id })) {
    throw new ApiError(409, "PROFILE_IN_USE", "Grain profile is assigned to a storage cycle");
  }
  const profile = await GrainProfile.findByIdAndDelete(id);
  if (!profile) throw new ApiError(404, "GRAIN_PROFILE_NOT_FOUND", "Grain profile not found");
}

export async function getTelemetry(query: TelemetryQuery) {
  const filter: Record<string, unknown> = { siloId: query.siloId };
  if (query.cycleId) {
    const siloId = await getCycleSiloId(query.cycleId);
    if (siloId !== query.siloId) throw new ApiError(422, "CYCLE_SILO_MISMATCH", "Cycle does not belong to the requested silo");
    filter.cycleId = query.cycleId;
  }
  if (query.deviceId) {
    const device = await Device.findOne({ deviceId: query.deviceId, siloId: query.siloId }).select("_id").lean();
    if (!device) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found in the requested silo");
    filter.deviceId = query.deviceId;
  }
  const items = await Telemetry.find(filter).sort({ timestamp: -1 }).limit(query.limit).lean();
  return paginationResult(items, 1, query.limit, items.length);
}

export async function listAlerts(query: PaginationQuery) {
  const filter = {};
  const [items, total] = await Promise.all([
    Alert.find(filter).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Alert.countDocuments(filter),
  ]);
  return paginationResult(items, query.page, query.limit, total);
}

export async function getAlert(id: string) {
  assertId(id, "Alert");
  const alert = await Alert.findById(id).lean();
  if (!alert) throw new ApiError(404, "ALERT_NOT_FOUND", "Alert not found");
  return alert;
}

export async function acknowledgeAlert(id: string) {
  assertId(id, "Alert");
  const alert = await Alert.findById(id);
  if (!alert) throw new ApiError(404, "ALERT_NOT_FOUND", "Alert not found");
  if (!alert.acknowledgedAt) {
    alert.acknowledgedAt = new Date();
    await alert.save();
  }
  return alert;
}

export async function getAnalyticsSummary(query: AnalyticsQuery) {
  const { siloId } = query;
  assertId(siloId, "Silo");
  if (!(await Silo.exists({ _id: siloId }))) throw new ApiError(404, "SILO_NOT_FOUND", "Silo not found");
  if (query.cycleId) {
    const cycleSiloId = await getCycleSiloId(query.cycleId);
    if (cycleSiloId !== siloId) throw new ApiError(422, "CYCLE_SILO_MISMATCH", "Cycle does not belong to the requested silo");
  }

  const dateRange = {
    ...(query.from ? { $gte: new Date(query.from) } : {}),
    ...(query.to ? { $lte: new Date(query.to) } : {}),
  };
  const telemetryFilter: Record<string, unknown> = {
    siloId,
    ...(query.cycleId ? { cycleId: query.cycleId } : {}),
    ...(Object.keys(dateRange).length ? { timestamp: dateRange } : {}),
  };
  const alertFilter: Record<string, unknown> = {
    siloId,
    ...(query.cycleId ? { cycleId: query.cycleId } : {}),
    ...(Object.keys(dateRange).length ? { createdAt: dateRange } : {}),
  };
  const cycleIds = await StorageCycle.distinct("_id", {
    siloId,
    ...(query.cycleId ? { _id: query.cycleId } : {}),
  });
  const analysisFilter = {
    cycleId: { $in: cycleIds },
    ...(Object.keys(dateRange).length ? { timestamp: dateRange } : {}),
  };
  const [telemetrySummary, activeCycles, alertCount, openAlerts, analysisCount, groupedRisk] = await Promise.all([
    Telemetry.aggregate<{
      count: number;
      averageTemperatureC: number | null;
      averageHumidityPercent: number | null;
      averageProbeTemperatureC: number | null;
    }>([
      {
        $match: {
          ...telemetryFilter,
          siloId: new mongoose.Types.ObjectId(siloId),
          ...(query.cycleId ? { cycleId: new mongoose.Types.ObjectId(query.cycleId) } : {}),
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          averageTemperatureC: { $avg: "$temperatureC" },
          averageHumidityPercent: { $avg: "$humidityPercent" },
          averageProbeTemperatureC: { $avg: "$probeTemperatureC" },
        },
      },
    ]),
    StorageCycle.countDocuments({
      siloId,
      status: "active",
      ...(query.cycleId ? { _id: query.cycleId } : {}),
    }),
    Alert.countDocuments(alertFilter),
    Alert.countDocuments({ ...alertFilter, acknowledgedAt: null }),
    SecondaryAnalysis.countDocuments(analysisFilter),
    SecondaryAnalysis.aggregate<{ _id: string; count: number }>([
      { $match: analysisFilter },
      { $group: { _id: "$deterministicRiskResult.category", count: { $sum: 1 } } },
    ]),
  ]);
  const metrics = telemetrySummary[0];
  return {
    siloId,
    ...(query.cycleId ? { cycleId: query.cycleId } : {}),
    telemetryCount: metrics?.count ?? 0,
    averageTemperatureC: metrics?.averageTemperatureC ?? null,
    averageHumidityPercent: metrics?.averageHumidityPercent ?? null,
    averageProbeTemperatureC: metrics?.averageProbeTemperatureC ?? null,
    activeCycles,
    alertCount,
    openAlerts,
    analysisCount,
    riskCounts: Object.fromEntries(groupedRisk.map(({ _id, count }) => [_id, count])),
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
  };
}

export async function listSecondaryAnalysis(
  query: { cycleId?: string | undefined; limit: number },
) {
  const filter: Record<string, unknown> = {};
  if (query.cycleId) {
    await getCycleSiloId(query.cycleId);
    filter.cycleId = query.cycleId;
  }
  const items = await SecondaryAnalysis.find(filter).sort({ timestamp: -1 }).limit(query.limit).lean();
  return paginationResult(items, 1, query.limit, items.length);
}
