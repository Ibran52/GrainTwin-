import mongoose from "mongoose";
import { z } from "zod";
import { env } from "../config/env.js";
import { Forecast, type ForecastMetric } from "../models/Forecast.js";
import { GrainProfile } from "../models/GrainProfile.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry } from "../models/Telemetry.js";
import type { Server as SocketIoServer } from "socket.io";
import { cycleRoom, siloRoom } from "../realtime/socket.js";
import { ApiError } from "../utils/api-error.js";

const responseSchema = z.object({
  mean: z.array(z.number().finite()),
});

type HourlyPoint = { timestamp: Date; value: number };

function hourlyPoints(
  readings: Array<{ timestamp: Date; temperatureC: number; humidityPercent: number }>,
  metric: ForecastMetric,
): HourlyPoint[] {
  const grouped = new Map<number, { sum: number; count: number }>();
  for (const reading of readings) {
    const hour = new Date(reading.timestamp);
    hour.setUTCMinutes(0, 0, 0);
    const key = hour.getTime();
    const group = grouped.get(key) ?? { sum: 0, count: 0 };
    group.sum += reading[metric];
    group.count += 1;
    grouped.set(key, group);
  }
  const points = [...grouped.entries()]
    .sort(([left], [right]) => left - right)
    .map(([timestamp, group]) => ({
      timestamp: new Date(timestamp),
      value: group.sum / group.count,
    }));

  const trailing: HourlyPoint[] = [];
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index];
    if (!point) continue;
    const next = trailing[0];
    if (next && next.timestamp.getTime() - point.timestamp.getTime() !== 60 * 60 * 1000) break;
    trailing.unshift(point);
  }
  return trailing;
}

async function reserveForecast(
  cycleId: string,
  siloId: string,
  metric: ForecastMetric,
  sourceTimestamp: Date,
) {
  const latest = await Forecast.findOne({ cycleId, metric }).sort({ createdAt: -1 }).lean();
  if (latest && (
    latest.sourceTimestamp.getTime() >= sourceTimestamp.getTime()
    || (latest.createdAt && Date.now() - latest.createdAt.getTime() < env.NIXTLA_FORECAST_INTERVAL_MS)
  )) return null;

  try {
    return await Forecast.create({
      cycleId,
      siloId,
      metric,
      model: env.NIXTLA_MODEL,
      frequency: "H",
      horizon: env.NIXTLA_FORECAST_HORIZON,
      sourceTimestamp,
      status: "pending",
      values: [],
      experimental: true,
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) return null;
    throw error;
  }
}

async function forecastMetric(
  cycleId: string,
  siloId: string,
  metric: ForecastMetric,
  io?: SocketIoServer,
): Promise<void> {
  const readings = await Telemetry.find({ cycleId })
    .sort({ timestamp: -1 })
    .limit(1000)
    .select("timestamp temperatureC humidityPercent")
    .lean();
  const latest = readings[0];
  if (!latest) return;

  const reservation = await reserveForecast(cycleId, siloId, metric, latest.timestamp);
  if (!reservation) return;
  const update = async (values: Record<string, unknown>) => {
    const record = await Forecast.findByIdAndUpdate(reservation._id, { $set: values }, { new: true }).lean();
    if (record && io) {
      io.to(siloRoom(siloId)).to(cycleRoom(cycleId)).emit("forecast:updated", record);
    }
    return record;
  };

  if (!env.NIXTLA_API_KEY) {
    await update({ status: "disabled", errorCode: "provider_not_configured" });
    return;
  }

  const ordered = readings.reverse();
  const points = hourlyPoints(ordered, metric);
  if (points.length < env.NIXTLA_FORECAST_MIN_POINTS) {
    await update({
      status: "insufficient_history",
      errorCode: null,
      riskAssessment: {
        thresholdCrossed: false,
        message: `Requires ${env.NIXTLA_FORECAST_MIN_POINTS} consecutive hourly observations; found ${points.length}.`,
      },
    });
    return;
  }

  let response: Response;
  try {
    response = await fetch(`${env.NIXTLA_API_URL.replace(/\/+$/, "")}/v2/forecast`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.NIXTLA_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        series: {
          sizes: [points.length],
          start_datetime: [points[0]!.timestamp.toISOString()],
          y: points.map((point) => point.value),
        },
        freq: "H",
        h: env.NIXTLA_FORECAST_HORIZON,
        model: env.NIXTLA_MODEL,
      }),
      signal: AbortSignal.timeout(env.NIXTLA_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    await update({ status: "failed", errorCode: timeout ? "provider_timeout" : "provider_unavailable" });
    console.error("Nixtla forecast provider request could not be completed", {
      cycleId,
      metric,
      errorCode: timeout ? "provider_timeout" : "provider_unavailable",
    });
    return;
  }
  if (!response.ok) {
    await update({ status: "failed", errorCode: `provider_http_${response.status}` });
    console.error("Nixtla forecast request failed", { cycleId, metric, status: response.status });
    return;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    await update({ status: "failed", errorCode: "invalid_provider_response" });
    console.error("Nixtla forecast response was not valid JSON", { cycleId, metric });
    return;
  }
  const result = responseSchema.safeParse(payload);
  if (!result.success || result.data.mean.length !== env.NIXTLA_FORECAST_HORIZON) {
    await update({ status: "failed", errorCode: "invalid_provider_response" });
    console.error("Nixtla forecast response did not match the documented output contract", { cycleId, metric });
    return;
  }

  const timestamps = result.data.mean.map((value, index) => ({
    timestamp: new Date(points[points.length - 1]!.timestamp.getTime() + (index + 1) * 60 * 60 * 1000),
    value,
  }));
  const cycle = await StorageCycle.findById(cycleId).select("grainProfileId").lean();
  const profile = cycle ? await GrainProfile.findById(cycle.grainProfileId).lean() : null;
  const threshold = profile
    ? metric === "temperatureC" ? profile.temperatureWarningC : profile.humidityWarningPercent
    : undefined;
  const thresholdCrossed = threshold !== undefined && timestamps.some((point) => point.value >= threshold);
  await update({
    status: "completed",
    values: timestamps,
    errorCode: null,
    riskAssessment: {
      thresholdCrossed,
      ...(threshold !== undefined ? { threshold } : {}),
      message: thresholdCrossed
        ? `Experimental forecast reaches the configured ${metric === "temperatureC" ? "temperature" : "humidity"} warning threshold.`
        : "Forecast does not reach the configured warning threshold.",
    },
  });
}

export async function scheduleForecastsForCycle(
  cycleId: string,
  siloId: string,
  io?: SocketIoServer,
): Promise<void> {
  await Promise.all([
    forecastMetric(cycleId, siloId, "temperatureC", io),
    forecastMetric(cycleId, siloId, "humidityPercent", io),
  ]);
}

export async function listForecasts(query: { cycleId?: string | undefined; limit: number }) {
  const filter: Record<string, unknown> = {};
  if (query.cycleId) {
    if (!mongoose.isValidObjectId(query.cycleId) || !(await StorageCycle.exists({ _id: query.cycleId }))) {
      throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
    }
    filter.cycleId = query.cycleId;
  }
  const [items, total] = await Promise.all([
    Forecast.find(filter).sort({ createdAt: -1 }).limit(query.limit).lean(),
    Forecast.countDocuments(filter),
  ]);
  return {
    items,
    enabled: Boolean(env.NIXTLA_API_KEY),
    experimental: true,
    pagination: { page: 1, limit: query.limit, total },
  };
}

export async function getTrendSeries(query: {
  cycleId: string;
  metric?: ForecastMetric | undefined;
  limit: number;
}) {
  if (!mongoose.isValidObjectId(query.cycleId) || !(await StorageCycle.exists({ _id: query.cycleId }))) {
    throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
  }
  const readings = await Telemetry.find({ cycleId: query.cycleId })
    .sort({ timestamp: -1 })
    .limit(query.limit)
    .select("timestamp temperatureC humidityPercent")
    .lean();
  const forecastFilter = {
    cycleId: query.cycleId,
    ...(query.metric ? { metric: query.metric } : {}),
  };
  const forecasts = await Forecast.find(forecastFilter).sort({ createdAt: -1 }).limit(10).lean();
  return {
    cycleId: query.cycleId,
    measured: readings.reverse(),
    forecasts,
    riskBasis: "measured telemetry only",
    forecastInterpretation: "experimental only; separate from deterministic operational risk",
  };
}
