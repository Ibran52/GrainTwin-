import { Device } from "../models/Device.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry } from "../models/Telemetry.js";
import type { Server as SocketIoServer } from "socket.io";
import type { TelemetryInput } from "../validators/telemetry.js";
import { ApiError } from "../utils/api-error.js";
import { analyzeTelemetry } from "./analysis.service.js";
import { scheduleForecastsForCycle } from "./forecast.service.js";

export async function persistTelemetry(deviceId: string, input: TelemetryInput, io: SocketIoServer) {
  const device = await Device.findOne({ deviceId }).select("_id deviceId siloId active").lean();
  if (!device || !device.active) throw new ApiError(404, "DEVICE_INACTIVE", "Device is not registered or active");
  if (input.deviceId !== device.deviceId) {
    throw new ApiError(422, "DEVICE_MISMATCH", "Telemetry deviceId does not match the connected device");
  }
  if (!device.siloId || String(device.siloId) !== input.siloId) {
    throw new ApiError(422, "SILO_MISMATCH", "Telemetry silo does not match the device assignment");
  }
  const cycle = await StorageCycle.findOne({
    _id: input.cycleId,
    siloId: device.siloId,
    status: "active",
  }).select("_id").lean();
  if (!cycle) throw new ApiError(422, "INVALID_CYCLE", "Storage cycle is not active in the device's assigned silo");

  const timestamp = new Date(input.timestamp);
  if (timestamp.getTime() > Date.now() + 5 * 60 * 1000) {
    throw new ApiError(422, "INVALID_TIMESTAMP", "Telemetry timestamp cannot be more than five minutes in the future");
  }
  if (timestamp.getTime() < Date.now() - 30 * 24 * 60 * 60 * 1000) {
    throw new ApiError(422, "STALE_TIMESTAMP", "Telemetry timestamp is older than the accepted 30-day window");
  }

  let telemetry;
  try {
    telemetry = await Telemetry.create({
      ...input,
      timestamp,
      siloId: device.siloId,
      cycleId: cycle._id,
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      throw new ApiError(409, "DUPLICATE_TELEMETRY", "messageId has already been processed for this device");
    }
    throw error;
  }

  await Device.updateOne(
    { _id: device._id },
    { $set: { lastSeenAt: new Date(), connectionStatus: "online", ...(input.firmwareVersion ? { firmwareVersion: input.firmwareVersion } : {}) } },
  );
  void analyzeTelemetry(input, io).catch((error: unknown) => console.error("Telemetry analysis failed", error));
  void scheduleForecastsForCycle(input.cycleId, input.siloId, io)
    .catch((error: unknown) => console.error("Forecast scheduling failed", error));
  return telemetry.toObject();
}

export async function markDeviceOffline(deviceId: string): Promise<void> {
  await Device.updateOne({ deviceId }, { $set: { connectionStatus: "offline" } });
}
