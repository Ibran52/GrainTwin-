import { Alert } from "../models/Alert.js";
import { SecondaryAnalysis } from "../models/SecondaryAnalysis.js";
import { Telemetry } from "../models/Telemetry.js";
import type { Server as SocketIoServer } from "socket.io";
import type { TelemetryInput } from "../validators/telemetry.js";
import { cycleRoom, siloRoom } from "../realtime/socket.js";
import { calculateRisk, persistRiskAlert } from "./risk.service.js";
import { applyRiskIndicators } from "./actuator.service.js";

type Reading = { temperatureC: number; humidityPercent: number };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function trend(values: number[]) {
  const count = values.length;
  const xMean = (count - 1) / 2;
  const yMean = values.reduce((sum, value) => sum + value, 0) / count;
  const denominator = values.reduce((sum, _value, index) => sum + (index - xMean) ** 2, 0);
  const slope = denominator === 0
    ? 0
    : values.reduce((sum, value, index) => sum + (index - xMean) * (value - yMean), 0) / denominator;
  const threshold = Math.max(0.05, Math.abs(yMean) * 0.001);
  return {
    count,
    mean: Number(yMean.toFixed(4)),
    slopePerReading: Number(slope.toFixed(6)),
    direction: slope > threshold ? "rising" : slope < -threshold ? "falling" : "stable",
    exploratoryNextSixReadingProjection: Number((values[count - 1]! + slope * 6).toFixed(3)),
  };
}

function outlierIndexes(values: number[]): number[] {
  const center = median(values);
  const deviation = median(values.map((value) => Math.abs(value - center)));
  if (deviation === 0) return [];
  return values.flatMap((value, index) =>
    Math.abs(value - center) / deviation > 3.5 ? [index] : []);
}

export async function analyzeTelemetry(input: TelemetryInput, io: SocketIoServer): Promise<void> {
  const risk = await calculateRisk(input);
  await persistRiskAlert(input.siloId, input.cycleId, risk);
  try {
    await applyRiskIndicators(input.deviceId, input.siloId, risk.category, io);
  } catch (error) {
    console.error("Risk-driven indicator command failed", {
      deviceId: input.deviceId,
      cycleId: input.cycleId,
      error,
    });
  }
  const history = await Telemetry.find({ cycleId: input.cycleId })
    .sort({ timestamp: -1 })
    .limit(48)
    .select("timestamp temperatureC humidityPercent probeTemperatureC")
    .lean();
  const readings: Reading[] = history.reverse().map((reading) => ({
    temperatureC: reading.temperatureC,
    humidityPercent: reading.humidityPercent,
  }));
  const hasEnoughReadings = readings.length >= 3;
  const interpretation: Record<string, unknown> = {
    experimental: true,
    method: "descriptive statistics and linear trend projection",
    validatedAccuracy: null,
    limitation: "Not trained on a validated labeled dataset; does not detect mycotoxins or confirm grain safety.",
    ...(hasEnoughReadings
      ? {
          temperature: trend(readings.map((reading) => reading.temperatureC)),
          humidity: trend(readings.map((reading) => reading.humidityPercent)),
          temperatureOutlierIndexes: outlierIndexes(readings.map((reading) => reading.temperatureC)),
          humidityOutlierIndexes: outlierIndexes(readings.map((reading) => reading.humidityPercent)),
        }
      : { status: "insufficient_history", requiredReadings: 3, availableReadings: readings.length }),
  };
  const analysis = await SecondaryAnalysis.create({
    cycleId: input.cycleId,
    deviceId: input.deviceId,
    deterministicRiskResult: risk,
    experimentalInterpretation: interpretation,
    processingStatus: hasEnoughReadings ? "completed" : "skipped",
    timestamp: new Date(input.timestamp),
  });
  const event = {
    cycleId: input.cycleId,
    deviceId: input.deviceId,
    risk,
    secondaryAnalysisId: String(analysis._id),
    timestamp: new Date(input.timestamp).toISOString(),
  };
  io.to(siloRoom(input.siloId)).to(cycleRoom(input.cycleId)).emit("storage:risk", event);
  io.to(siloRoom(input.siloId)).to(cycleRoom(input.cycleId)).emit("secondary-analysis:updated", event);
}

export async function updateAlertAcknowledgementEvent(alertId: string, io: SocketIoServer): Promise<void> {
  const alert = await Alert.findById(alertId).select("siloId cycleId acknowledgedAt").lean();
  if (!alert) return;
  const event = { alertId, siloId: String(alert.siloId), cycleId: String(alert.cycleId), acknowledgedAt: alert.acknowledgedAt };
  io.to(siloRoom(String(alert.siloId))).to(cycleRoom(String(alert.cycleId))).emit("alert:updated", event);
}
