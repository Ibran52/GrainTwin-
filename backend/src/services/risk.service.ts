import { Alert } from "../models/Alert.js";
import { GrainProfile } from "../models/GrainProfile.js";
import { StorageCycle } from "../models/StorageCycle.js";
import type { TelemetryInput } from "../validators/telemetry.js";

export interface DeterministicRisk {
  category: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  reasons: string[];
  experimental: false;
}

export async function calculateRisk(input: TelemetryInput): Promise<DeterministicRisk> {
  if (input.sensorStatus.sht41 !== "ok" || input.temperatureC == null || input.humidityPercent == null) {
    return { category: "Insufficient Data", reasons: ["Required SHT41 readings are unavailable"], experimental: false };
  }
  const cycle = await StorageCycle.findById(input.cycleId).select("grainProfileId").lean();
  const profile = cycle ? await GrainProfile.findById(cycle.grainProfileId).lean() : null;
  if (!profile) {
    return { category: "Insufficient Data", reasons: ["No grain profile is configured for this storage cycle"], experimental: false };
  }
  const temperatureHigh = input.temperatureC >= profile.temperatureWarningC;
  const humidityHigh = input.humidityPercent >= profile.humidityWarningPercent;
  const reasons = [
    ...(temperatureHigh ? [`Temperature reached configured warning (${profile.temperatureWarningC}°C)`] : []),
    ...(humidityHigh ? [`Humidity reached configured warning (${profile.humidityWarningPercent}%)`] : []),
  ];
  if (temperatureHigh && humidityHigh) return { category: "Critical", reasons, experimental: false };
  if (temperatureHigh || humidityHigh) return { category: "High", reasons, experimental: false };
  return { category: "Safe", reasons: ["No configured environmental warning threshold was reached"], experimental: false };
}

export async function persistRiskAlert(
  siloId: string,
  cycleId: string,
  risk: DeterministicRisk,
): Promise<void> {
  if (risk.category === "Safe" || risk.category === "Insufficient Data") return;
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const existing = await Alert.exists({
    siloId,
    cycleId,
    category: risk.category,
    acknowledgedAt: null,
    createdAt: { $gte: since },
  });
  if (!existing) {
    await Alert.create({ siloId, cycleId, category: risk.category, message: risk.reasons.join("; ") });
  }
}
